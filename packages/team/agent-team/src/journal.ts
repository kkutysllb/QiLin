/** Serialized Team transactions over the exact live Lead Session log. */

import type { Agent } from '@qilin-agent/agent'
import type { Context } from '@qilin-agent/kylin'
import type { SessionEventMap, SessionId } from '@qilin-agent/session'
import type { TeamEventType, TeamState } from './projection.ts'
import type { TeamMode } from './types.ts'

type AppendTeamEvent = <T extends TeamEventType>(type: T, data: SessionEventMap[T]) => void
type MutableTeamEventType = 'team/member' | 'team/task'
/** Raw non-surface Session append; the narrow capability drops Session.append's conditional surface argument. */
function rawAppend(root: Agent): AppendTeamEvent {
  const append = root.session.append.bind(root.session) as unknown as AppendTeamEvent
  return append
}

/** Owns per-Lead transaction order and committed Team event publication. */
export class TeamJournal {
  private readonly tails = new Map<SessionId, Promise<void>>()

  /**
   * @param ctx - Team service context with the injected Session service.
   * @param onCommit - synchronous notification after the Team event flush succeeds.
   */
  constructor(
    private readonly ctx: Context,
    private readonly onCommit: (root: Agent) => void,
  ) {}

  /**
   * Read authoritative Team state for one exact live Lead.
   * @param root - exact live Team Lead.
   * @returns current projected state selected by the Lead Team id.
   */
  state(root: Agent): TeamState {
    const projection = this.ctx.sessionProjections.stateOf(root.session, 'agentTeam')
    if (projection === undefined) throw new Error('Agent Teams projection is not registered')
    if (projection.failure !== undefined) throw new Error(projection.failure)
    return projection
  }

  /**
   * Serialize one Lead's asynchronous mutation operation.
   * @param rootId - Lead Session identity selecting the transaction queue.
   * @param operation - complete read-check-append operation.
   * @returns the operation result.
   */
  async transact<T>(rootId: SessionId, operation: () => Promise<T>): Promise<T> {
    const prior = this.tails.get(rootId) ?? Promise.resolve()
    const run = prior.then(operation, operation)
    const tail = run.then(() => undefined, () => undefined)
    this.tails.set(rootId, tail)
    try {
      return await run
    } finally {
      if (this.tails.get(rootId) === tail) this.tails.delete(rootId)
    }
  }

  /**
   * Commit one conversation-level Team mode transition for one exact live
   * Lead. Only an actual transition appends, so repeated requests with the
   * same value are idempotent. Unlike {@link TeamJournal.appendAndFlush}, this
   * face records the user's value verbatim and never force-enables the mode.
   * @param root - exact live Lead whose Session owns the event.
   * @param enabled - whether Team collaboration is enabled for the Session.
   */
  async setEnabled(root: Agent, enabled: boolean): Promise<void> {
    const mode: TeamMode = enabled ? 'on' : 'off'
    if (this.state(root).mode === mode) return
    rawAppend(root)('team/mode', { mode, source: 'user' })
    await this.ctx.sessions.flush(root.session)
    this.onCommit(root)
  }

  /**
   * Apply the deployment default to one startup root without a saved selection.
   * A Session that already carries a mode record keeps it, so restarts and
   * explicit switches never re-apply the default. A flush failure rejects the
   * caller so Agent creation surfaces it.
   * @param root - exact live startup root whose Session owns the event.
   * @param signal - cancellation signal from the creation announcement.
   */
  async enableByDefault(root: Agent, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return
    const state = this.state(root)
    if (state.hasModeSelection === true) return
    // v8 ignore next -- a restored checkpoint predating the flag can carry mode on without it.
    if (state.mode === 'on') return
    rawAppend(root)('team/mode', { mode: 'on', source: 'composition' })
    await this.ctx.sessions.flush(root.session)
    this.onCommit(root)
  }

  /**
   * Append and checkpoint one root-owned Team event before publication.
   * @param root - exact live Lead whose Session owns the event.
   * @param type - Team event discriminant.
   * @param data - payload correlated with the event type.
   */
  async appendAndFlush<T extends MutableTeamEventType>(
    root: Agent,
    type: T,
    data: SessionEventMap[T],
  ): Promise<void> {
    // Team events never enter the conversation surface. This narrower local
    // capability removes Session.append's conditional surface argument while
    // preserving the event-key/payload correlation.
    const append = rawAppend(root)
    // Every durable Team mutation runs with Team mode on: composition enables
    // the domain, so the first mutation records it before its own event.
    if (this.state(root).mode === 'off') append('team/mode', { mode: 'on', source: 'composition' })
    append(type, data)
    await this.ctx.sessions.flush(root.session)
    this.onCommit(root)
  }
}
