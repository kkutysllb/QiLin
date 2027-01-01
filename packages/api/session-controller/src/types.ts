/** Browser-safe request, result, and lifecycle vocabulary for the Session Remote service. */
import type { NativeFileApplication } from '@qilin-agent/native-command/types'

import type {
  AttachmentIdType, ImageAttachmentLimits, ImageAttachmentRef, ImageMediaType,
} from '@qilin-agent/attachment'
import type { AuxiliarySlotDescriptor } from '@qilin-agent/auxiliary-model/types'
import type { Branded } from '@qilin-agent/brand'
import type { LlmAttemptId, MessageId } from '@qilin-agent/llm/brand'
import type { LlmModelBadge, ModelModality, TextBlock } from '@qilin-agent/llm/types'
import type { SessionId, SessionOrigin, SessionSeqCursor } from '@qilin-agent/session/types'
import type { SessionProjectionMap } from '@qilin-agent/session-projection/types'
import type {
  SessionSearchField, SessionSearchHighlightSpan, SessionSearchStreamFrame,
} from '@qilin-agent/session-search/types'
import type { Principal } from '@qilin-agent/typert-protocol'
import type { JsonValue } from '@qilin-agent/util-values'
import type { WorkspaceId } from '@qilin-agent/workspace/types'

declare module '@qilin-agent/session-projection/types' {
  interface SessionProjectionStateMap {
    /** Host state persisted for cold Session list summaries. */
    sessionListMetadata: SessionListMetadata
    /** Host state for the boot-constant image-limit view. */
    imageLimits: null
    /** Durable model selection already used by a request and still pending for a later request. */
    modelSelection: ModelSelectionProjectionState
  }
  interface SessionProjectionMap {
    /** Persisted facts used to summarize a Session without activating it. */
    sessionListMetadata: SessionListMetadata
    /** Image-intake limits enforced by the Session prompt endpoint. */
    imageLimits: ImageAttachmentLimits
    /** Durable model selection already used and selected for the next request. */
    modelSelection: ModelSelectionProjection
  }
}

/** Persisted hints used to summarize a cold Session. */
export interface SessionListMetadata {
  /** Whether the folded prefix contains no turn. */
  readonly blank: boolean
  /** Latest human-authored prompt time in the folded prefix. */
  readonly lastPromptAt: number | null
}

/**
 * Summary wire values a Session-list row carries. A `sequenced` block carries
 * every summary key computed at its `asOfSeq`; a `cached` block carries the
 * values the persisted cache holds and may omit keys or trail the Session.
 * The block omits the keys whose unit declares `summary: false`. `kind` and
 * `asOfSeq` are independent facts: `kind` says which sequence space
 * `asOfSeq` belongs to, and therefore how a client may merge the block;
 * `asOfSeq` is the producer's watermark in that space.
 */
export interface SessionProjectionHints {
  /**
   * `sequenced`: the Host's live registry produced the block for an attached
   * Session, so `asOfSeq` is comparable with baselines and frames of the same
   * connection. `cached`: a header-only listing viewed the block from the
   * persisted projection cache, so `asOfSeq` is the stored record's own
   * watermark and must not be compared with the connected Session's values.
   */
  readonly kind: 'cached' | 'sequenced'
  /** Watermark of the block in the sequence space named by `kind`. */
  readonly asOfSeq: number
  /** Provider-validated values present in the block; omitted keys remain unknown. */
  readonly values: SessionProjectionValues
}

/** Complete projection values at an exact Session event cursor. */
export interface SessionProjectionBaseline {
  readonly asOfSeq: number
  /** Provider-validated values; omitted keys are absent capabilities at this cut. */
  readonly values: SessionProjectionValues
}

/** Typed known projections plus JSON-safe values contributed outside this compilation face. */
export type SessionProjectionValues = Partial<SessionProjectionMap>
  & Readonly<Record<string, SessionProjectionValue>>

/**
 * Browser-submitted prompt content; the Host promotes image bytes to durable
 * references. File parts carry the opaque receipt returned by a preceding
 * `uploadFile` call on the same Session.
 */
export type PromptContentPart =
  | { readonly type: 'text'; readonly text: string }
  | {
    readonly type: 'image'
    readonly mediaType: ImageMediaType
    readonly data: string
    readonly name?: string
  }
  | { readonly type: 'file'; readonly receiptId: Branded<'file-upload-receipt-id'> }

/** Complete model selection for one Session. */
export interface ModelSelection {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

/** Host fold state for durable model selection. */
export interface ModelSelectionProjectionState {
  /** Selection consumed by the latest recorded model request. */
  readonly lastUsed: ModelSelection | null
  /** Later user selection not yet consumed by a matching model request. */
  readonly pending: ModelSelection | null
}

/** Client view of the durable model-selection fold. */
export interface ModelSelectionProjection {
  /** Selection consumed by the latest recorded model request. */
  readonly lastUsed: ModelSelection | null
  /** Selection the next request should use, falling back to {@link lastUsed}. */
  readonly next: ModelSelection | null
}

/** One adapter-owned reasoning effort for an exact model route. */
export interface ModelReasoningEffort {
  readonly id: string
  readonly name: string
  readonly description?: string
}

/** Selectable reasoning metadata for one exact model route. */
export interface ModelReasoning {
  readonly efforts: readonly ModelReasoningEffort[]
  readonly defaultEffort?: string
}

/** One model displayed inside its provider group. */
export interface ModelCatalogModel {
  readonly id: string
  readonly name: string
  readonly description?: string
  readonly reasoning?: ModelReasoning
  /** Maximum combined request and response context, when the route reports one. */
  readonly contextWindow?: number
  /** Accepted request modalities; absent means the route did not disclose them. */
  readonly inputModalities?: readonly ModelModality[]
  /** Selector label the provider advertises; absent for a route that advertises none. */
  readonly badge?: LlmModelBadge
}

/** One provider and its successfully loaded model catalog. */
export interface ModelProviderGroup {
  readonly id: string
  readonly name: string
  readonly models: readonly ModelCatalogModel[]
}

/** One provider whose model catalog lookup failed. */
export interface ModelCatalogFailure {
  readonly id: string
  readonly name: string
  readonly message: string
}

/** Host-generation model catalog and the default used by unconfigured Sessions. */
export interface ModelCatalog {
  readonly default: ModelSelection
  /** Provider routes currently able to serve a request, including empty catalogs. */
  readonly routableProviders: readonly string[]
  readonly groups: readonly ModelProviderGroup[]
  readonly failures: readonly ModelCatalogFailure[]
  /** Active auxiliary tasks in declaration order; present only when the auxiliary model service is mounted. */
  readonly auxiliarySlots?: readonly AuxiliarySlotDescriptor[]
  /** The Automatic preview over this catalog: the first listed candidate, 'primary' after exhausting them, or null on a blocked lookup. */
  readonly auxiliaryAutomatic?: { readonly provider: string; readonly model: string } | 'primary' | null
}

/** One client-requested mutation of a still-pending queue item. */
export type QueueAction =
  | {
    readonly kind: 'edit'
    /** Non-empty text-only replacement content. */
    readonly content: readonly TextBlock[]
  }
  | { readonly kind: 'remove' }
  | { readonly kind: 'steer' }

/** One Session list entry. */
export interface SessionSummary {
  /** Whether this Session currently owns a live Agent. */
  readonly agentAvailable: boolean
  readonly sessionId: SessionId
  readonly updatedAt: number
  readonly running: boolean
  readonly blank: boolean
  readonly parentSessionId?: SessionId
  readonly origin?: SessionOrigin
  readonly cwd?: string
  readonly projections?: SessionProjectionHints
}

/** One ranked Session search hit with its strongest highlighted excerpt. */
export interface SessionSearchItem {
  readonly sessionId: SessionId
  /**
   * Latest title the search index holds for the Session, when it has one. A Session list that has not read the
   * Session's title yet can show this one.
   */
  readonly title?: string
  /** Field the excerpt comes from. */
  readonly field: SessionSearchField
  readonly snippet: string
  /** Ascending, non-overlapping UTF-16 `[start, end)` intervals of `snippet` that matched. */
  readonly highlights: readonly SessionSearchHighlightSpan[]
}

/** Hits requested for the first page of a streamed Session search. */
export const SESSION_SEARCH_RESULT_LIMIT = 20

declare module '@qilin-agent/typert-protocol' {
  interface RemoteErrorDetailsMap {
    'session/model-unavailable': { readonly provider: string; readonly model: string }
    'session/conflict': {
      readonly sessionId: SessionId
      readonly requestedCwd: string
      readonly existingCwd?: string
    }
    'session/projections-unavailable': Record<string, never>
    'session/writer-held': { readonly sessionId: SessionId }
    'session/agent-busy': { readonly reason: string }
    'session/invalid-time-zone': { readonly value: string }
    'session/retry-rejected': { readonly turn: number }
    'session/workspace-attach-failed': { readonly sessionId: SessionId; readonly workspaceId: string }
    'agent-preset/conflict': {
      readonly sessionId: SessionId
      readonly requestedPreset: string
      readonly existingPreset?: string
    }
    'session/attachment-invalid': { readonly reason: string }
    'session/queue-item-not-found': { readonly itemId: MessageId }
    'session/steer-unavailable': { readonly itemId: MessageId }
    'session/title-invalid': { readonly sessionId: SessionId }
    'session/fork-unavailable': { readonly sessionId: SessionId }
    'subagent/not-found': {
      readonly parentSessionId: SessionId
      readonly childSessionId: SessionId
    }
    'subagent/catalog-diagnostic': {
      readonly parentSessionId: SessionId
      readonly childSessionId: SessionId
      readonly reason: 'corrupt' | 'unsupported' | 'unavailable'
    }
  }
}

/** Session-addressed request for the human-invocable skill catalog. */
export interface SkillListRequest {
  readonly sessionId: SessionId
}

/** One skill available to the Session's human-facing composer. */
export interface SkillEntry {
  /** Absolute SKILL.md path when supplied by a filesystem provider. */
  readonly path?: string
  /** Kebab-case identifier referenced as `/name`. */
  readonly name: string
  /** Short routing description. */
  readonly description: string
  /** Optional extra routing guidance. */
  readonly whenToUse?: string
  /** Whether the same skill is also advertised to the model. */
  readonly modelInvocable: boolean
  /** Discovery bucket that produced this winning skill; a deployment may add its own. */
  readonly source: string
  /** Provider that owns this skill body. */
  readonly provider: string
}

/** Human-invocable skills visible through one Session's composition. */
export interface SkillListValue {
  readonly skills: readonly SkillEntry[]
}

/** Session list request. */
export interface SessionListRequest {
  readonly cursor?: string
}

/** Session list response value. */
export interface SessionListValue {
  readonly items: readonly SessionSummary[]
}

/** Which archived Sessions a streamed search returns. */
export type SessionSearchArchived = 'exclude' | 'include' | 'only'

/** Streamed Session search request. */
export interface SessionSearchStreamRequest {
  /** Search text; surrounding whitespace is ignored. */
  readonly query: string
  /** Whether archived Sessions are left out, included, or the only results. Defaults to `exclude`. */
  readonly archived?: SessionSearchArchived
  /** Request the larger bounded result window after the initial page. */
  readonly expanded?: boolean
  /** Skip previously delivered matches when fetching another bounded page. */
  readonly seen?: readonly SessionId[]
  /** Follow an existing query without starting a new discovery sweep. */
  readonly continuation?: boolean
}

/** One frame of a streamed Session search. */
export type SessionSearchFrame =
  | {
    readonly type: 'matches'
    /** Newly ranked hits, best first, continuing the order of earlier batches. */
    readonly items: readonly SessionSearchItem[]
  }
  | {
    readonly type: 'done'
    /** Whether more Sessions matched than the result bound. */
    readonly hasMore: boolean
    /** Whether this deployment has a full-text index; `false` sends no matches and is not an error. */
    readonly available: boolean
    /**
     * Whether the search covered every stored Session; `false` while some stored history is not indexed, such as
     * during the build or while archived history awaits restoration.
     */
    readonly complete: boolean
    /** Index coverage state while `complete` is `false`; store-wide counts stay on the Host. */
    readonly progress?: Pick<NonNullable<Extract<SessionSearchStreamFrame, { type: 'done' }>['progress']>, 'state'>
  }

/** Session creation or explicit-id adoption request. */
export interface SessionCreateRequest {
  readonly workspaceId?: WorkspaceId
  readonly cwd?: string
  readonly sessionId?: SessionId
  readonly agentPreset?: string
}

/** Session creation response value. */
export interface SessionCreateValue {
  readonly sessionId: SessionId
  readonly agentPreset?: string
}

/** Session model-selection request. */
export interface SessionSelectModelRequest extends ModelSelection {
  readonly sessionId: SessionId
}

/** Accepted model selection after Host resolution. */
export interface SessionSelectModelValue {
  readonly selected: ModelSelection
}

/** Session rename request. */
export interface SessionRenameRequest {
  readonly sessionId: SessionId
  readonly title: string
}

/** Normalized title and the durable event position that committed it. */
export interface SessionRenameValue {
  readonly title: string
  readonly seq: number
}

/** Session fork request. */
export interface SessionForkRequest {
  readonly sessionId: SessionId
  /** Exact inclusive source event seq; omission selects the latest completed-turn prefix. */
  readonly atSeq?: number
}

/** Identity of a newly forked Session. */
export interface SessionForkValue {
  readonly sessionId: SessionId
}

/** Sidechat start request: seed one thread from the parent's log up to the cut. */
export interface SessionSidechatStartRequest {
  /** Parent Session whose log the thread inherits. */
  readonly sessionId: SessionId
  /** Exact inclusive source event seq; omission selects the latest completed-turn prefix. */
  readonly atSeq?: number
  /** Optional first question; omission opens an empty thread whose first prompt delivers the boundary. */
  readonly question?: string
}

/** Identity of a newly started sidechat thread. */
export interface SessionSidechatStartValue {
  readonly threadId: SessionId
}

/** Sidechat prompt request: one follow-up message to one thread. */
export interface SessionSidechatPromptRequest {
  /** Sidechat thread receiving the message. */
  readonly sessionId: SessionId
  /** Non-empty message text; whitespace-only text is refused. */
  readonly text: string
  /** Caller correlation id; a repeated id on pending or delivered work is accepted idempotently. */
  readonly requestId?: SessionRequestId
}

/** Outcome of aligning the thread's model selection to its parent before delivery. */
export type SessionSidechatModelFollow =
  | { readonly ok: true; readonly provider: string; readonly model: string }
  | { readonly ok: false; readonly reason: string }

/** Sidechat prompt acknowledgement with the earned label and the model-follow outcome. */
export interface SessionSidechatPromptValue {
  readonly accepted: true
  /** Durable thread label after this prompt, when this prompt renamed it. */
  readonly label?: string
  readonly modelFollow?: SessionSidechatModelFollow
}

/** Sidechat cancel request: abort the thread's running turn, keeping queued work. */
export interface SessionSidechatCancelRequest {
  readonly sessionId: SessionId
}

/** Sidechat cancel acknowledgement. */
export interface SessionSidechatCancelValue {
  readonly accepted: true
}

/** Sidechat snapshot request: one thread's own events and live state. */
export interface SessionSidechatSnapshotRequest {
  readonly sessionId: SessionId
}

/** Live runtime state and durable label of one sidechat thread. */
export interface SidechatThreadInfo {
  readonly sessionId: SessionId
  /** Display label: durable title, else the descriptor's creation label. */
  readonly label: string
  /** A live Agent drives the thread right now; `false` names a cold thread. */
  readonly live: boolean
  /** Whether the live Agent is inside a turn; always `false` when cold. */
  readonly running: boolean
  /** Provider route of the thread's effective selection, when one is recorded. */
  readonly provider?: string
  /** Model of the thread's effective selection, when one is recorded. */
  readonly model?: string
  /** Recorded Agent preset, live or persisted. */
  readonly preset?: string
}

/** Sidechat snapshot value: thread header facts plus the thread's own event tail. */
export interface SessionSidechatSnapshotValue {
  readonly info: SidechatThreadInfo
  /** Thread-own durable events (after the inherited fork seed), oldest first, tail-bounded. */
  readonly records: readonly SessionHistoryRecord[]
}

/** Sidechat release request: dispose the thread's live Agent, keeping its persisted history. */
export interface SessionSidechatReleaseRequest {
  readonly sessionId: SessionId
}

/** Sidechat release acknowledgement. */
export interface SessionSidechatReleaseValue {
  readonly accepted: true
}

/** Sidechat delete-unused request: permanently delete a side conversation closed before any usage. */
export interface SessionSidechatDeleteUnusedRequest {
  readonly sessionId: SessionId
}

/** Sidechat delete-unused value: whether the Host permanently deleted the side conversation. */
export interface SessionSidechatDeleteUnusedValue {
  readonly deleted: boolean
}

/** Sidechat thread listing request: threads of one parent Session. */
export interface SessionSidechatThreadsRequest {
  readonly sessionId: SessionId
}

/** One listed sidechat thread of a parent Session. */
export interface SidechatThreadRow {
  readonly id: SessionId
  readonly createdAt: number
  /** Display label: durable title, else the descriptor's creation label. */
  readonly label: string
  readonly live: boolean
  readonly running: boolean
}

/** Sidechat thread listing value in creation order. */
export interface SessionSidechatThreadsValue {
  readonly threads: readonly SidechatThreadRow[]
}

/** Session prompt request. */
export interface SessionPromptRequest {
  /** Client-minted identity persisted on the exact accepted user message. */
  readonly requestId: SessionRequestId
  readonly sessionId: SessionId
  readonly mode: 'queue' | 'steer'
  /** At least one non-whitespace text part or attachment. */
  readonly content: readonly PromptContentPart[]
  readonly clientTimeZone?: string
}

/** Receipt after one prompt enters the target Agent inbox or direct step admission. */
export interface SessionPromptValue {
  readonly accepted: true
  /** True when the prompt bypassed the pending queue directly into step admission. */
  readonly admitted?: boolean
}

/** Request to re-run the last ended turn over its existing surface with no new input. */
export interface SessionRetryRequest {
  readonly sessionId: SessionId
  /** Exact last ended turn to re-run; the Host refuses any other coordinate. */
  readonly turn: number
}

/** Receipt after one retry directive enters the target Agent. */
export interface SessionRetryValue {
  readonly accepted: true
}

/** Durable image read request. */
export interface SessionAttachmentRequest {
  readonly sessionId: SessionId
  readonly attachmentId: AttachmentIdType
}

/** Durable image read response value. */
export interface SessionAttachmentValue {
  /** Verified image reference with the supplied `name`, `originalDimensions`, and `coordinateSpace` unchanged. */
  readonly attachment: ImageAttachmentRef
  readonly data: string
}

/** Pending queue mutation request. */
export interface SessionUpdateQueueRequest {
  readonly sessionId: SessionId
  readonly itemId: MessageId
  readonly action: QueueAction
}

/** Receipt after one pending queue mutation commits. */
export interface SessionUpdateQueueValue {
  readonly accepted: true
}

/** Idle-queue resume request: wakes the Agent to consume existing pending inbox work in order. */
export interface SessionResumeQueueRequest {
  readonly sessionId: SessionId
}

/** Receipt after resuming an idle Agent's pending queue. */
export interface SessionResumeQueueValue {
  readonly accepted: true
}

/** Active-turn cancellation request. */
export interface SessionCancelRequest {
  readonly sessionId: SessionId
}

/** Receipt after cancellation is admitted to the live Agent. */
export interface SessionCancelValue {
  readonly accepted: true
}

/** Request to open one path prepared by a Session-aware caller on the Host desktop. */
export interface SessionOpenWorkspacePathRequest {
  /** File-manager navigation when requested; omission uses the default application. */
  readonly action?: 'reveal'
  /** Registered application identifier; ignored for reveal. Omission preserves the operating system default. */
  readonly application?: string
  /** Path after best-effort Session workspace resolution, in Host filesystem syntax. */
  readonly path: string
}

/** Confirmation that the Host handed a workspace path to its native opener. */
export interface SessionOpenWorkspacePathValue {
  readonly opened: true
}

/** Client-minted prompt identity used to reconcile optimistic and durable messages. */
export type SessionRequestId = Branded<'session-request-id'>

declare module '@qilin-agent/llm/types' {
  interface MessageSourceMap {
    /**
     * Browser prompt correlation, optional Host-validated time zone, and the
     * caller that submitted the prompt. `principal` is written only for a
     * caller other than the owner, so an absent `principal` means the owner.
     */
    'user-rpc': { kind: 'user'; rpcId: SessionRequestId; clientTimeZone?: string; principal?: Principal }
    /**
     * Sidechat boundary context injected ahead of a thread's first prompt.
     * The source kind is the structural boundary marker: transcript readers
     * render it as one collapsible inheritance row, never as a user bubble.
     * @persistenceAttribution
     */
    'sidechat-boundary': { kind: 'sidechat-boundary' }
  }
}

/** Durable identity selecting an ordinary Session or one direct subagent child. */
export type SessionAddress =
  | { readonly kind: 'session'; readonly sessionId: SessionId }
  | {
    readonly kind: 'subagent'
    readonly parentSessionId: SessionId
    readonly childSessionId: SessionId
    readonly mode: 'one-shot' | 'continuable' | 'unknown' | 'external'
  }

/** One non-activating Session projection read. */
export interface SessionProjectionsRequest {
  readonly sessionId: SessionId
}

/** Complete Session projection baseline; null when the Session does not exist. */
export type SessionProjectionsValue = SessionProjectionBaseline | null

/** One raw Session event in the Remote journal. */
export interface SessionEventEntry {
  readonly type: 'event'
  readonly event: SessionWireEvent
}

/** Current logical Session metadata carried on the browser wire. */
export interface SessionWireHeader {
  readonly version: number
  readonly id: SessionId
  readonly createdAt: number
  readonly cwd?: string
  readonly parentSession?: SessionId
  /** Whether the Session contains a fork-inherited prefix. */
  readonly isSeeded: boolean
  readonly origin?: SessionOrigin
  readonly delegationDepth?: number
  readonly agentPreset?: string
}

/** Browser wire surface operation; replacement endpoints are earlier event seqs in surface order. */
export type SessionWireSurfaceOp =
  | 'append'
  | { readonly op: 'replace'; readonly startSeq: number; readonly endSeq: number }

/** One history-page record with compact Assistant streams embedded inside events. */
export type SessionHistoryRecord = SessionEventEntry

/**
 * Exact Session event envelope accepted by the Client journal adapter.
 * Surface events require surfaceOp; only non-Assistant surface events may cite earlier sources.
 * Durable readers own recognition of merge-extensible event names.
 */
export interface SessionWireEvent {
  readonly type: string
  readonly seq: number
  readonly time: number
  readonly data: JsonValue
  readonly ignorable?: true
  /** Earlier sources on current surface events; opaque JSON on unknown ignorable events. */
  readonly sourceEventSeqs?: JsonValue
  /** Canonical placement on current surface events; opaque JSON on unknown ignorable events. */
  readonly surfaceOp?: JsonValue
}

/** One message-aligned backwards-history request. */
export interface SessionPageRequest {
  readonly address: SessionAddress
  /** Inclusive log cut obtained from the corresponding follow opening frame. */
  readonly throughSeq: number
  readonly beforeSeq?: number
  readonly maxMessages?: number
}

/** One live event request for a durable Session address. */
export interface SessionFollowRequest {
  readonly address: SessionAddress
  readonly maxMessages?: number
  /** Include process-local assistant presentation frames for the Web client. */
  readonly assistantStream?: true
}

/** One active assistant attempt in a reconnect opening snapshot. */
export interface SessionAssistantStreamAttempt {
  readonly attemptId: LlmAttemptId
  /** Last durable Session seq observed when this attempt started. */
  readonly startedAfterSeq: SessionSeqCursor
  readonly turn: number
  readonly step: number
  /** Dense position expected for the next live chunk frame. */
  readonly nextIndex: number
  /** Compact detached stream accumulated at this opening revision. */
  readonly stream: readonly JsonValue[]
}

/** Complete process-local assistant state at one follow opening. */
export interface SessionAssistantStreamBaseline {
  readonly revision: number
  readonly activeAttempt?: SessionAssistantStreamAttempt
}

/** Browser wire form of one process-local assistant frame. */
export type SessionAssistantStreamFrame =
  | {
    readonly type: 'start'
    readonly attemptId: LlmAttemptId
    readonly revision: number
    readonly startedAfterSeq: SessionSeqCursor
    readonly turn: number
    readonly step: number
  }
  | {
    readonly type: 'chunk'
    readonly attemptId: LlmAttemptId
    readonly revision: number
    readonly index: number
    readonly time: number
    readonly chunk: JsonValue
  }
  | {
    readonly type: 'end'
    readonly attemptId: LlmAttemptId
    readonly revision: number
    /** Number of chunk frames represented by this terminal marker. */
    readonly index: number
    readonly outcome:
      | {
        readonly kind: 'committed'
        readonly eventType: 'assistant/message' | 'assistant/attempt'
        readonly seq: number
      }
      | { readonly kind: 'abandoned' }
  }

/** One contiguous backwards page of a Session log. */
export interface SessionPage {
  readonly records: readonly SessionHistoryRecord[]
  readonly hasMore: boolean
}

/** Complete opening window followed by ordered durable events and opted-in assistant frames. */
export type SessionFollowFrame =
  | {
    readonly type: 'snapshot'
    readonly header: SessionWireHeader
    readonly cursor: number
    readonly records: readonly SessionHistoryRecord[]
    readonly hasMore: boolean
    readonly projections: SessionProjectionBaseline
    readonly assistantStream?: SessionAssistantStreamBaseline
  }
  | SessionEventEntry
  | { readonly type: 'assistant-stream'; readonly frame: SessionAssistantStreamFrame }

/** Complete live control baseline emitted once per control stream generation. */
export interface SessionControlBaseline {
  readonly projections: Readonly<Record<SessionId, SessionProjectionBaseline>>
}

/**
 * Projection changes caused by one committed Session event; the Host emits one
 * update per event that changed at least one client-visible projection view.
 */
export interface SessionProjectionUpdate {
  readonly sessionId: SessionId
  /** Seq of the committed event that caused every listed change. */
  readonly seq: number
  /**
   * One entry per client-visible key whose view the event changed, in
   * registration order without duplicate keys, with the key's new value as
   * `val`. A key absent from `changes` is unchanged; unlike a baseline, absence
   * does not mean an absent capability.
   */
  readonly changes: readonly { readonly key: string; readonly val: SessionProjectionValue }[]
}

/** Host-wide live state stream. Each generation starts with exactly one baseline. */
export type SessionControlFrame =
  | { readonly type: 'baseline'; readonly value: SessionControlBaseline }
  | ({ readonly type: 'projection' } & SessionProjectionUpdate)

declare module '@qilin-agent/kylin' {
  interface Events {
    /**
     * A Session became visible, its Agent was created or disposed, or it left the
     * Host registry while storage still holds it, which lists it as a cold row.
     * Consumers upsert the summary and replace its current running and availability state.
     * @mode emit
     * @param summary - current list row for the Session.
     */
    'api-session/added'(summary: SessionSummary): void
    /**
     * A Session is gone for clients: its stored history was permanently deleted,
     * or it left the Host registry without a listable stored record. Clients drop
     * the row in every case, including a durable subagent row.
     * @mode emit
     * @param sessionId - removed Session identity.
     */
    'api-session/removed'(sessionId: SessionId): void
    /**
     * One Agent changed running state.
     * @mode emit
     * @param sessionId - Agent and Session identity.
     * @param running - whether the Agent is running.
     */
    'api-session/status'(sessionId: SessionId, running: boolean): void
    /**
     * One user-authored durable message advanced Session list activity.
     * @mode emit
     * @param sessionId - addressed Session identity.
     * @param updatedAt - durable message time used for list ordering.
     */
    'api-session/activity'(sessionId: SessionId, updatedAt: number): void
    /**
     * One Agent failed outside a durable turn position.
     * @mode emit
     * @param sessionId - Agent and Session identity.
     * @param message - user-safe failure chain.
     */
    'api-session/error'(sessionId: SessionId, message: string): void
  }
}

/** JSON-compatible projection value accepted by list consumers. */
export type SessionProjectionValue = JsonValue

/** Application metadata returned by the serving desktop for one file. */
export type SessionWorkspacePathApplication = NativeFileApplication
