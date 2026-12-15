/** Configuration for explicit MCP OAuth authorization. */

import { MAX_TIMER_DELAY_MS } from '@qilin-agent/timeout'
import z from 'zod'

/** One server's credential identity and authorization budgets. */
export interface McpOAuthConfig {
  /** Stable `mcp-client/<id>` credential-record address, unique per configured server entry. */
  credentialKey: string
  /** Pre-registered public client; omission enables explicit dynamic registration. */
  clientId?: string | undefined
  /** Requested scope; omission uses the server's challenge. */
  scope?: string | undefined
  /** Deadline for each authorization-server request, in milliseconds (default 10000). */
  requestTimeoutMs: number
  /** Deadline through the browser callback and token exchange, in milliseconds (default 600000). */
  authorizationTimeoutMs: number
  /** Deadline for cleanup of one authorization attempt, in milliseconds (default 5000). */
  closeTimeoutMs: number
}

/** Input before authorization budgets receive their defaults. */
export type McpOAuthConfigInput = Pick<McpOAuthConfig, 'credentialKey'> & Partial<Omit<McpOAuthConfig, 'credentialKey'>>

/**
 * Validate explicit OAuth configuration and resolve its request and interaction
 * budgets. Plain zod rather than Schemastery: the sub-object is validated once
 * at plugin load, and its fields are not surfaced in configuration UIs.
 */
export const OAuthConfigSchema = z.object({
  credentialKey: z.string().regex(/^mcp-client\//),
  clientId: z.string().regex(/\S/).optional(),
  scope: z.string().optional(),
  requestTimeoutMs: z.number().min(1).max(MAX_TIMER_DELAY_MS).default(10_000),
  authorizationTimeoutMs: z.number().min(1).max(MAX_TIMER_DELAY_MS).default(600_000),
  closeTimeoutMs: z.number().min(1).max(MAX_TIMER_DELAY_MS).default(5_000),
})

/**
 * Resolve raw OAuth configuration to its budgets.
 * @param config - raw configuration from cordis.yml or programmatic construction.
 * @param path - diagnostic prefix naming the configuration location in thrown messages.
 * @returns the resolved configuration; throws with `path` context on invalid input.
 */
export function resolveOAuthConfig(config: McpOAuthConfigInput, path: string): McpOAuthConfig {
  const parsed = OAuthConfigSchema.safeParse(config)
  if (!parsed.success) {
    throw new Error(`${path}: invalid oauth configuration: ${parsed.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`)
  }
  return parsed.data as McpOAuthConfig
}
