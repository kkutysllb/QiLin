/**
 * Client-safe complete-descendant rows and browser continuation requests,
 * receipts, and failures.
 *
 * @module @qilin-agent/subagent/control-types
 */

import type { PromptContentPart } from '@qilin-agent/attachment/types'
import type { Branded } from '@qilin-agent/brand'
import type { MessageId } from '@qilin-agent/llm/brand'
import type { SessionId } from '@qilin-agent/session/types'
// Type-only: the Workspace registry's archive-admission family map this runtime merges `subagent` into.
import type {} from '@qilin-agent/workspace/types'

/**
 * Client-minted identity of one browser prompt, persisted on the exact accepted
 * message. It carries the Session Controller's `session-request-id` brand so a
 * subagent prompt and an ordinary Session prompt share one identity
 * vocabulary; that package depends on this one, so the brand is spelled here
 * rather than imported.
 */
export type SubagentPromptRequestId = Branded<'session-request-id'>

/** Shared child fields for complete-descendant listing. */
export type SubagentCatalogRow =
  & {
    /** The durable child session id, stable across Activations. */
    readonly id: SessionId
    /** Child name recorded by catalog v3; absent on older rows. */
    readonly name?: string
    /**
     * Whether complete-descendant listing observed a resident Session. This
     * does not encode a durable outcome or guarantee continuation delivery.
     */
    readonly activity: 'running' | 'inactive'
  } & (
    | {
      /** A terminal one-shot child. */
      readonly mode: 'one-shot'
      /** Optional durable creation label from the owning catalog or child descriptor. */
      readonly label?: string
    }
    | {
      /** A resumable conversation. */
      readonly mode: 'continuable'
      /** Durable creation label from the owning catalog or child descriptor. */
      readonly label: string
    }
    | {
      /** An execution owned by an external backend, with no local child Session. */
      readonly mode: 'external'
      /** Optional durable creation label from the owning catalog. */
      readonly label?: string
    }
  )

/**
 * One complete-descendant row. Enumeration may also return diagnostics for
 * child identity observations from the complete Session corpus.
 */
export type SubagentListEntry =
  | SubagentCatalogRow & {
    readonly kind: 'child'
    /** Whether complete-corpus enumeration observed a direct child. */
    readonly hasChildren: boolean
  }
  | {
    readonly kind: 'diagnostic'
    /** The candidate's session id. */
    readonly id: SessionId
    /**
     * Why the candidate has no `child` row: `corrupt` for a settled candidate
     * whose projection fold served no identity (a missing, malformed, or
     * unrecognized-version descriptor — deliberately undistinguished), and
     * for any candidate whose log makes a registered unit's fold or schema
     * throw (deterministic data damage, contained per child); `unavailable`
     * when the candidate's Session observation was absent or transiently
     * unreadable (retried on the next listing). `unsupported` is never produced; it remains in the
     * union for consumers that route on it.
     */
    readonly reason: 'corrupt' | 'unsupported' | 'unavailable'
  }

/**
 * Durable parent/child browsing address; unknown mode is resolved when child
 * history is read. An external execution has no local child Session, so its
 * address names the provider-owned execution rather than a browsable log.
 */
export type SubagentAddress =
  & {
    readonly parentSessionId: SessionId
    readonly childSessionId: SessionId
  }
  & (
    | { readonly mode: 'one-shot' }
    | { readonly mode: 'continuable' }
    | { readonly mode: 'unknown' }
    | { readonly mode: 'external' }
  )

/** One human message addressed to a continuable direct child. */
/** How one accepted message reaches its target's inbox. */
export type SubagentDelivery = SubagentPromptRequest['delivery']

/** One human message addressed to a continuable direct child. */
export interface SubagentPromptRequest {
  /** Identity persisted on the accepted message, minted before the call. */
  readonly requestId: SubagentPromptRequestId
  readonly parentSessionId: SessionId
  readonly childSessionId: SessionId
  /** Required discriminator retained from the browser control address. */
  readonly mode: 'continuable'
  /** Whether this message queues a later turn or targets the nearest step. */
  readonly delivery: 'queue' | 'steer'
  /**
   * Browser prompt parts delivered as the child's user message. The Host
   * admits and persists image parts before delivery, so the wire never
   * carries a durable attachment reference the caller could fabricate.
   */
  readonly content: readonly PromptContentPart[]
  /** Optional browser zone sampled for this exact human prompt. */
  readonly clientTimeZone?: string
}

/** Inbox identity returned once the continuation accepts one human message. */
export interface SubagentPromptReceipt {
  readonly messageId: MessageId
}

/** Uniform acknowledgement that one interrupt request was admitted. */
export interface SubagentInterruptReceipt {
  readonly accepted: true
}

/** Complete human-selected model choice for a local continuable child. */
export interface SubagentSelectModelRequest {
  readonly childSessionId: SessionId
  readonly provider: string
  readonly model: string
  /** Omission clears an explicit effort and uses the selected model's default. */
  readonly reasoningEffort?: string
}

/** Choice returned after the child's persistence barrier confirms it. */
export interface SubagentSelectModelReceipt {
  readonly selected: {
    readonly provider: string
    readonly model: string
    readonly reasoningEffort?: string
  }
}

/** Browser request to switch one local child's permission preset. */
export interface SubagentSetPermissionRequest {
  readonly childSessionId: SessionId
  readonly preset: string
}

/** Effective permission value after the child's switch persisted. */
export interface SubagentSetPermissionReceipt {
  readonly currentValue: string
}

/**
 * Failure details the control surface answers with. Prompts and interrupts
 * share these failures with the Client Remote result.
 */
declare module '@qilin-agent/workspace/types' {
  interface SessionActivityKindMap {
    /** A subagent session delegated from this session (at any depth) is inside a turn. */
    subagent: true
  }
}

declare module '@qilin-agent/typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** A browser-supplied zone is neither UTC nor a canonical IANA name. */
    'subagent/invalid-time-zone': { readonly value: string }
    /** No live Agent carries the addressed parent session. */
    'subagent/parent-unavailable': { readonly parentSessionId: SessionId }
    /** The addressed child cannot take a continuation. */
    'subagent/not-resumable': { readonly childSessionId: SessionId }
    /** The claimed parent does not own the addressed child. */
    'subagent/unauthorized': { readonly childSessionId: SessionId }
    /** Image admission or model image-capability refusal. */
    'subagent/attachment-invalid': { readonly reason: string }
    /** The child exists but its inbox cannot admit the message now. */
    'subagent/delivery-unavailable': { readonly childSessionId: SessionId }
    /** A continuation address has no Host-owned turn to re-run. */
    'subagent/retry-unavailable': { readonly reason: string }
    /** The requested route or effort is unavailable; the previous choice is unchanged. */
    'subagent/model-unavailable': { readonly childSessionId: SessionId }
    /** The child cannot accept a model selection now. */
    'subagent/model-selection-unavailable': { readonly childSessionId: SessionId }
    /** Selection may have changed; reload child state before deciding whether to retry. */
    'subagent/model-selection-unconfirmed': { readonly childSessionId: SessionId }
  }
}
