/**
 * Durable agent session-event vocabulary shared with type-only consumers.
 *
 * @module @qilin-agent/agent/types
 */

import type { MessageId } from '@qilin-agent/llm/brand'
import type { UserMessage } from '@qilin-agent/llm/types'
// Type-only: the Workspace registry's archive-admission family map this registry merges `turn` into.
import type {} from '@qilin-agent/workspace/types'
import type { OptionalSessionSeq, SessionId, SessionSeq } from '@qilin-agent/session/types'
import type { SessionProjectionSummaryExcluded } from '@qilin-agent/session-projection/types'
import type { TypertContext, TypertLookup } from '@qilin-agent/typert-protocol'
import type { JsonValue } from '@qilin-agent/util-values'

/** Public live-agent handle; the runtime face augments its live capabilities. */
export interface Agent {
  /** Session-backed Agent identity. */
  readonly id: SessionId
}

declare module '@qilin-agent/workspace/types' {
  interface SessionActivityKindMap {
    /** The session's own Agent is inside a turn, including one waiting for an approval or an answer. */
    turn: true
  }
}

declare module '@qilin-agent/typert-protocol' {
  interface TypertLookupMap {
    agent: TypertLookup<Agent, SessionId>
  }

  interface TypertContextMap {
    /** Agent Context identity shared by Host and Client adapters. */
    agent: TypertContext<SessionId>
  }
}

/** One of the two ordered pending-message lists owned by an agent. */
export type InboxTarget = 'next-turn' | 'next-step'

/** One recent message that left the Inbox (committed as `user/message` or canceled). */
export interface InboxSettlement {
  readonly id: MessageId
  /** Client prompt correlation id when the message originated from a browser prompt RPC. */
  readonly rpcId?: string
  readonly outcome: 'committed' | 'canceled'
  readonly seq: SessionSeq
}

/** Complete pending Inbox value reconstructed from durable splices. */
export interface InboxState {
  readonly 'next-turn': readonly UserMessage[]
  readonly 'next-step': readonly UserMessage[]
}

/**
 * Wire-JSON pending Inbox value. Each message round-trips the session log
 * losslessly, but the fold state's full `UserMessage` type cannot cross a
 * typert Remote boundary (its source union carries an `unknown` replay
 * field), so the typed projection table keeps this JSON-safe form.
 */
export interface InboxWireState {
  readonly 'next-turn': readonly JsonValue[]
  readonly 'next-step': readonly JsonValue[]
}

/** Step-admitting messages awaiting durable `user/message` commits and recent Inbox settlements. */
export interface AdmittingState {
  /** Messages admitted for an active step before their durable `user/message` lands. */
  readonly admitting: readonly UserMessage[]
  /** Recent messages that left the Inbox (committed or canceled), oldest first. */
  readonly settled: readonly InboxSettlement[]
}

/** JSON-safe wire view of {@link AdmittingState} carried on `session/control`. */
export interface AdmittingWireState {
  readonly admitting: readonly JsonValue[]
  readonly settled: readonly InboxSettlement[]
}

declare module '@qilin-agent/session-projection/types' {
  interface SessionProjectionStateMap {
    /** Pending agent input reconstructed from durable inbox splices. */
    inbox: InboxState
  }
  interface SessionProjectionMap {
    /** Pending agent input reconstructed from durable inbox splices. */
    inbox: InboxWireState
    /** Step-admitting messages and recent settlements, excluded from Session summaries. */
    admitting: SessionProjectionSummaryExcluded<AdmittingWireState>
  }
}

/**
 * Turn and step boundaries folded from one agent session log.
 *
 * Reader contract: the key is registered by `qilin-agent-loop` and absent
 * otherwise. Without agent-loop no turn events exist, so readers treat an
 * absent key as "no open turn / no boundaries" — capability absence, not a
 * corrupt state. A reader whose behavior has no safe fallback for that
 * absence (the step-open decision, for example) may fail loud instead.
 */
export interface TurnBoundaryProjection {
  /** Seq of the open turn's `turn/start`, or null between turns. */
  readonly openTurnStartSeq: OptionalSessionSeq
  /** Seq of the latest `step/start` event, or null before the first step. */
  readonly lastStepStartSeq: OptionalSessionSeq
  /** The latest step boundary (`step/start` or `step/end`) and its seq, or null before the first step boundary. */
  readonly lastStepBoundary: { readonly kind: 'start' | 'end'; readonly seq: SessionSeq } | null
  /** Turn number of the latest `turn/start`; 0 before the first turn. */
  readonly lastTurn: number
}

declare module '@qilin-agent/session/types' {
  interface SessionEventMap {
    /**
     * One normalized mutation of an agent's durable pending-message lists.
     * The session-projection registry applies the committed event before
     * `Session.append()` returns; Inbox live notifications follow that commit.
     */
    'agent/inbox/spliced': {
      target: InboxTarget
      start: number
      removedCount?: number
      inserted: UserMessage[]
      outcome?: 'canceled'
    }
  }
}
