/** Public value types of the OAuth authorization surface. Types only. */

import { brandString, type Branded } from '@qilin-agent/brand'

/** One explicit authorization attempt's opaque identity. */
export type McpOAuthAttemptId = Branded<'McpOAuthAttemptId'>

/**
 * Create one attempt identity.
 * @param value - UUID text minted by the caller.
 * @returns the branded attempt id.
 */
export function oauthAttemptId(value: string): McpOAuthAttemptId {
  return brandString<McpOAuthAttemptId>(value)
}

/** The phases one explicit authorization attempt passes through. */
export type McpOAuthAttemptPhase =
  | 'starting'
  /** The browser is at the authorization server; `authorizationUrl` names the page. */
  | 'waiting-browser'
  /** The callback arrived; the code is being exchanged for tokens. */
  | 'exchanging'
  /** The grant is being committed to the credential store. */
  | 'committing'
  | 'authorized'
  | 'cancelled'
  | 'failed'

/** Read-only progress view of one authorization attempt. */
export interface McpOAuthAttemptView {
  /** The attempt's opaque identity; cancel and status reads address attempts by it. */
  readonly id: McpOAuthAttemptId
  /** The phase the attempt is in. */
  readonly phase: McpOAuthAttemptPhase
  /** The authorization server's consent page while the phase is `waiting-browser`. */
  readonly authorizationUrl?: string
  /** Safe failure text once the phase is `failed`; never carries tokens or upstream response bodies. */
  readonly lastError?: string
}

/** The outcome of closing one connection generation's local work. */
export interface McpCloseResult {
  /** Whether local closure finished; a transport that could not confirm closure reports false. */
  closeConfirmed: boolean
  /** Safe cleanup failure text when local cleanup failed or did not settle. */
  cleanupError?: string
}
