/**
 * Driver-owned durable agent queue (`inbox`) and step-admission (`admitting`)
 * projections and command facade.
 *
 * @module @qilin-agent/agent-loop/inbox
 */

import type { MessageId } from '@qilin-agent/llm'
import type { ProjectionDefinition } from '@qilin-agent/session-projection'
import type SessionProjectionRegistry from '@qilin-agent/session-projection'
import type { Session, SessionEvent, SessionEventMap, SessionSeq, UserMessage } from '@qilin-agent/session'
import type {
  AdmittingState,
  AdmittingWireState,
  AgentEventDispatch,
  Inbox as InboxContract,
  InboxSettlement,
  InboxState,
  InboxTarget,
  InboxWireState,
} from '@qilin-agent/agent'
import type { JsonValue } from '@qilin-agent/util-values'
import { z } from 'zod'

/** Fixed sliding-window capacity for recently settled Inbox entries. */
const MAX_SETTLED = 16

const messages = z.array(z.custom<UserMessage>(
  value => typeof value === 'object' && value !== null && typeof Reflect.get(value, 'id') === 'string',
)).readonly()

const jsonMessageValues = z.array(z.custom<JsonValue>(
  value => typeof value === 'object' && value !== null && typeof Reflect.get(value, 'id') === 'string',
)).readonly()

const settledEntries = z.array(z.custom<InboxSettlement>(
  value => typeof value === 'object' && value !== null
    && typeof Reflect.get(value, 'id') === 'string'
    && (Reflect.get(value, 'outcome') === 'committed' || Reflect.get(value, 'outcome') === 'canceled')
    && typeof Reflect.get(value, 'seq') === 'number',
)).readonly()

/** Wire validation for pending agent input reconstructed from durable inbox splices. */
export const inboxProjectionSchema = z.object({
  'next-turn': messages,
  'next-step': messages,
}).readonly()

const admittingViewSchema = z.object({
  admitting: messages,
  settled: settledEntries,
}).readonly()

const admittingWireSchema: z.ZodType<AdmittingWireState> = z.object({
  admitting: jsonMessageValues,
  settled: settledEntries,
}).readonly()

/** `view` is the wire view; tracking `queues` lets canceled queue splices record settlements while pure queue writes reuse `view`. */
const admittingStateSchema = z.object({
  queues: inboxProjectionSchema,
  view: admittingViewSchema,
}).readonly()

/** Step-admitting fold state and queue mirror for cancellation settlements. */
export type AdmittingProjectionState = z.infer<typeof admittingStateSchema>

type InboxSplice = SessionEventMap['agent/inbox/spliced']

/** Apply a normalized splice and check message identities across both queues. */
function spliceQueue(inbox: InboxState, splice: InboxSplice, removedCount: number) {
  const { target, start, inserted } = splice
  const queue = inbox[target].slice()
  const removed = queue.splice(start, removedCount, ...inserted)
  const queues: InboxState = { ...inbox, [target]: queue }
  const ids = new Set<MessageId>()
  for (const pending of [queues['next-turn'], queues['next-step']]) {
    for (const { id } of pending) {
      if (ids.has(id)) throw new Error(`message "${id}" is already pending`)
      ids.add(id)
    }
  }
  return { queues, removed }
}

function validateAndSpliceQueue(
  queues: InboxState,
  event: SessionEvent<'agent/inbox/spliced'>,
): { queues: InboxState; removed: UserMessage[] } {
  const { data: splice, seq } = event
  try {
    const { start, target } = splice
    const removedCount = splice.removedCount ?? 0
    const length = queues[target].length
    if (!Number.isSafeInteger(start) || start < 0 || start > length
      || !Number.isSafeInteger(removedCount) || removedCount < 0 || start + removedCount > length) {
      throw new Error('invalid inbox splice')
    }
    return spliceQueue(queues, splice, removedCount)
  } catch (error: unknown) {
    throw new Error(`invalid persisted inbox splice at session seq ${seq}`, { cause: error })
  }
}

function rpcIdOf(message: UserMessage): string | undefined {
  return message.source.kind === 'user' && 'rpcId' in message.source && typeof message.source.rpcId === 'string'
    ? message.source.rpcId
    : undefined
}

function settlementOf(
  message: UserMessage,
  outcome: InboxSettlement['outcome'],
  seq: SessionSeq,
): InboxSettlement {
  const rpcId = rpcIdOf(message)
  return rpcId === undefined
    ? { id: message.id, outcome, seq }
    : { id: message.id, rpcId, outcome, seq }
}

function appendSettled(
  current: readonly InboxSettlement[],
  entries: readonly InboxSettlement[],
): readonly InboxSettlement[] {
  const next = [...current, ...entries]
  return next.length > MAX_SETTLED ? next.slice(next.length - MAX_SETTLED) : next
}

function cancelAdmittingView(view: AdmittingState, seq: SessionSeq): AdmittingState {
  const canceled = view.admitting.map(message => settlementOf(message, 'canceled', seq))
  return { admitting: [], settled: appendSettled(view.settled, canceled) }
}

function foldAdmittingSplice(
  state: AdmittingProjectionState,
  event: SessionEvent<'agent/inbox/spliced'>,
): AdmittingProjectionState {
  const { queues, removed } = validateAndSpliceQueue(state.queues, event)
  const { inserted, outcome } = event.data
  const { view } = state
  const insertedIds = inserted.length === 0 ? undefined : new Set(inserted.map(message => message.id))
  if (removed.length === 0) {
    if (insertedIds === undefined) return { queues, view }
    const nextAdmitting = view.admitting.some(message => insertedIds.has(message.id))
      ? view.admitting.filter(message => !insertedIds.has(message.id))
      : view.admitting
    const nextSettled = view.settled.some(entry => insertedIds.has(entry.id))
      ? view.settled.filter(entry => !insertedIds.has(entry.id))
      : view.settled
    return nextAdmitting === view.admitting && nextSettled === view.settled
      ? { queues, view }
      : { queues, view: { admitting: nextAdmitting, settled: nextSettled } }
  }
  // A removal without an outcome records a step claim.
  if (outcome !== 'canceled') {
    return {
      queues,
      view: { admitting: [...view.admitting, ...removed], settled: view.settled },
    }
  }
  const discardedMessages = insertedIds === undefined
    ? removed
    : removed.filter(message => !insertedIds.has(message.id))
  if (discardedMessages.length === 0) return { queues, view }
  return {
    queues,
    view: {
      admitting: view.admitting,
      settled: appendSettled(
        view.settled,
        discardedMessages.map(message => settlementOf(message, 'canceled', event.seq)),
      ),
    },
  }
}

/** The Session log stores losslessly serializable messages. Reuse the fold view object for wire change detection. */
function toInboxWireState(state: InboxState): InboxWireState
function toInboxWireState(state: AdmittingState): AdmittingWireState
function toInboxWireState(state: InboxState | AdmittingState): InboxWireState | AdmittingWireState {
  return state as unknown as InboxWireState | AdmittingWireState
}

/** Standard fold that reconstructs pending input and rejects invalid durable splice history. */
export const inboxProjectionDefinition = {
  key: 'inbox',
  stateSchema: inboxProjectionSchema,
  init: (): InboxState => ({ 'next-turn': [], 'next-step': [] }),
  apply(state: InboxState, event): InboxState {
    if (event.type !== 'agent/inbox/spliced') return state
    return validateAndSpliceQueue(state, event).queues
  },
  wire: {
    // The wire value is the fold state itself: every pending message already
    // round-trips the session log as lossless JSON. Only the static type
    // narrows to the JSON-safe projection table entry.
    viewSchema: inboxProjectionSchema as unknown as z.ZodType<InboxWireState>,
    view: (state: InboxState) => toInboxWireState(state),
  },
  stateVersion: 1,
} satisfies ProjectionDefinition<'inbox', InboxState>

/** Reconstruct step-admitting messages and the bounded settlement window for live clients. */
export const admittingProjectionDefinition = {
  key: 'admitting',
  stateSchema: admittingStateSchema,
  init: (): AdmittingProjectionState => ({
    queues: { 'next-turn': [], 'next-step': [] },
    view: { admitting: [], settled: [] },
  }),
  apply(state: AdmittingProjectionState, event): AdmittingProjectionState {
    switch (event.type) {
      case 'agent/inbox/spliced':
        return foldAdmittingSplice(state, event)
      case 'user/message': {
        if (state.view.admitting.length === 0) return state
        const { id } = event.data
        const admitted = state.view.admitting.find(message => message.id === id)
        if (admitted === undefined) return state
        return {
          ...state,
          view: {
            admitting: state.view.admitting.filter(message => message.id !== id),
            settled: appendSettled(state.view.settled, [settlementOf(admitted, 'committed', event.seq)]),
          },
        }
      }
      case 'request/context':
      case 'step/end':
      case 'turn/end':
        if (state.view.admitting.length === 0) return state
        return { ...state, view: cancelAdmittingView(state.view, event.seq) }
      case 'session/end-seed': {
        if (event.data.inherited !== true || (state.view.admitting.length === 0 && state.view.settled.length === 0)) {
          return state
        }
        return { ...state, view: { admitting: [], settled: [] } }
      }
      default:
        return state
    }
  },
  wire: {
    viewSchema: admittingWireSchema,
    view: ({ view }) => toInboxWireState(view),
    summary: false,
  },
  stateVersion: 1,
} satisfies ProjectionDefinition<'admitting', AdmittingProjectionState>

/**
 * Driver-owned durable Inbox implementation used by ReactLoopAgent and focused
 * provider tests.
 * @param projections - registry with the standard Inbox projection registered by AgentLoop.
 * @param session - session whose durable events store pending input.
 * @param dispatch - agent-scoped notifications for Inbox lifecycle events.
 */
export class ReactLoopInbox implements InboxContract {
  constructor(
    private readonly projections: SessionProjectionRegistry,
    private readonly session: Session,
    private readonly dispatch: AgentEventDispatch,
  ) {}

  /** Prompts awaiting individual turns. */
  get nextTurn(): readonly UserMessage[] {
    return this.current()['next-turn']
  }

  /** Input awaiting the next step boundary. */
  get nextStep(): readonly UserMessage[] {
    return this.current()['next-step']
  }

  /** Whether either pending-message list contains work. */
  get hasPending(): boolean {
    const state = this.current()
    return state['next-turn'].length > 0 || state['next-step'].length > 0
  }

  /** Durably cancel all pending input, clearing next-step before next-turn. */
  clear(): void {
    this.splice('next-step', 0, this.nextStep.length, [])
    this.splice('next-turn', 0, this.nextTurn.length, [])
  }

  /**
   * Remove and return the complete batch proposed for one step.
   * @param target - whether this boundary also consumes one queued turn.
   * @param turn - turn that will own the claimed batch.
   * @returns next-step input followed by the queued turn, when requested.
   */
  claim(target: InboxTarget, turn: number): UserMessage[] {
    const claimed = this.mutate('next-step', 0, this.nextStep.length, [], false)
    if (target === 'next-turn') claimed.push(...this.mutate('next-turn', 0, 1, [], false))
    for (const message of claimed) this.dispatch.emit('agent/inbox/claimed', { message, turn })
    return claimed
  }

  /**
   * Append one message to a pending list.
   * @param target - pending list to extend.
   * @param message - message to append.
   */
  append(target: InboxTarget, message: UserMessage): void {
    this.splice(target, this.current()[target].length, 0, [message])
  }

  /**
   * Prepend one message to a pending list.
   * @param target - pending list to extend.
   * @param message - message to prepend.
   */
  prepend(target: InboxTarget, message: UserMessage): void {
    this.splice(target, 0, 0, [message])
  }

  /**
   * Replace one pending message in place.
   * @param messageId - identity of the pending message to replace.
   * @param newMessage - replacement message.
   * @returns whether the message was still pending.
   */
  replace(messageId: MessageId, newMessage: UserMessage): boolean {
    const location = this.locate(messageId)
    if (location === undefined) return false
    this.splice(location.target, location.index, 1, [newMessage])
    return true
  }

  /**
   * Remove one pending message.
   * @param messageId - identity of the pending message to remove.
   * @returns whether the message was still pending.
   */
  remove(messageId: MessageId): boolean {
    const location = this.locate(messageId)
    if (location === undefined) return false
    this.splice(location.target, location.index, 1, [])
    return true
  }

  /**
   * Apply standard splice semantics and durably record the normalized result.
   * @param target - pending list to mutate.
   * @param start - splice position.
   * @param deleteCount - maximum number of messages to remove.
   * @param inserted - messages to insert at the resolved position.
   * @returns messages removed by the splice.
   */
  splice(
    target: InboxTarget,
    start: number,
    deleteCount: number,
    inserted: UserMessage[],
  ): UserMessage[] {
    return this.mutate(target, start, deleteCount, inserted, true)
  }

  /** Locate one pending identity across both owned lists. */
  private locate(messageId: MessageId): { target: InboxTarget; index: number } | undefined {
    const state = this.current()
    for (const target of ['next-turn', 'next-step'] as const) {
      const index = state[target].findIndex(message => message.id === messageId)
      if (index >= 0) return { target, index }
    }
    return undefined
  }

  /** Read the current durable projection state. */
  private current(): InboxState {
    const state = this.projections.stateOf(this.session, 'inbox')
    if (state === undefined) {
      throw new Error(
        `agent "${this.session.id}" cannot read inbox state: its projection registration is not active`,
      )
    }
    return state
  }

  /** Commit one normalized mutation and publish its live events. */
  private mutate(
    target: InboxTarget,
    start: number,
    deleteCount: number,
    inserted: UserMessage[],
    discardRemoved: boolean,
  ): UserMessage[] {
    const state = this.current()
    const inbox = state[target]
    const truncatedStart = Math.trunc(start)
    const offset = Number.isNaN(truncatedStart) ? 0 : truncatedStart
    const actualStart = offset < 0
      ? Math.max(inbox.length + offset, 0)
      : Math.min(offset, inbox.length)
    const truncatedDeleteCount = Math.trunc(deleteCount)
    const actualDeleteCount = Math.min(
      Math.max(Number.isNaN(truncatedDeleteCount) ? 0 : truncatedDeleteCount, 0),
      inbox.length - actualStart,
    )
    if (actualDeleteCount === 0 && inserted.length === 0) return []
    const candidate = inbox.toSpliced(actualStart, actualDeleteCount, ...inserted)
    const ids = new Set<string>()
    for (const message of target === 'next-turn'
      ? [...candidate, ...state['next-step']]
      : [...state['next-turn'], ...candidate]) {
      if (ids.has(message.id)) throw new Error(`message "${message.id}" is already pending`)
      ids.add(message.id)
    }
    const outcome = discardRemoved && actualDeleteCount > 0 ? 'canceled' as const : undefined
    const splice: SessionEventMap['agent/inbox/spliced'] = {
      target,
      start: actualStart,
      ...(actualDeleteCount === 0 ? {} : { removedCount: actualDeleteCount }),
      inserted,
      ...(outcome === undefined ? {} : { outcome }),
    }
    const removed = inbox.slice(actualStart, actualStart + actualDeleteCount)
    const event = this.session.append('agent/inbox/spliced', splice)
    if (discardRemoved) {
      for (const message of removed) this.dispatch.emit('agent/inbox/discarded', { message })
    }
    for (const message of event.data.inserted) {
      this.dispatch.emit('agent/inbox/inserted', { message })
    }
    return removed
  }
}
