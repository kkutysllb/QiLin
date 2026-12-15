/**
 * MCP client bridge plugin: connects to an external MCP server and registers
 * its tools on `ctx.tools` under server-qualified public names
 * (`mcp__<serverName>__<rawName>`). Each plugin instance connects to one MCP
 * server; load multiple instances in `cordis.yml` for multiple servers.
 *
 * Namespace plugin (named exports, no default export). Lifecycle is
 * effect-scoped: disposal disconnects from the server, unregisters all tools,
 * and releases the `serverName` namespace reservation. HMR hot-swaps by
 * disposing the old instance and creating a new one; identical `serverName`
 * reproduces identical public tool names.
 *
 * @module @qilin-agent/mcp-client
 */

import type { Context } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import { scopeOf } from '@qilin-agent/scope'
import { MAX_TIMER_DELAY_MS } from '@qilin-agent/timeout'
import { DEFAULT_MAX_INSTRUCTION_BYTES, RECONNECT_DEFAULTS, resolveReconnectPolicy, startConnection } from './connection.ts'
import type { ReconnectConfig } from './connection.ts'
import { McpOAuthCredentials } from './oauth-credentials.ts'
import { resolveOAuthConfig } from './oauth-options.ts'
import type { McpOAuthConfigInput } from './oauth-options.ts'
import type { CredentialProvider } from '@qilin-agent/credentials'
import { registerServerContext } from './server-context.ts'
// Side-effect type import: declaration-merges `ctx.tools` onto Context.
import type {} from '@qilin-agent/tools'

export { createMcpToolDefinition } from './tools.ts'
export { McpSessionRefused, publicToolName, type McpCallRecovery, type McpResult, type McpToolDefinitionOptions, type McpToolSend } from './tools.ts'
export type { McpOAuthAuthorization } from './oauth.ts'
export { McpOAuthCredentials, safeOAuthError } from './oauth-credentials.ts'
export type { McpOAuthGrant } from './oauth-credentials.ts'
export { resolveOAuthConfig, OAuthConfigSchema } from './oauth-options.ts'
export type { McpOAuthConfig, McpOAuthConfigInput } from './oauth-options.ts'
export { McpToolLoader, LOADER_RAW_NAME } from './tool-loading.ts'
export { MCP_LOCAL_ERROR_CODES, MCP_TOOL_ERROR_CODES, McpAuthorizationRequired, McpLocalError, McpToolError, mcpRequestError, oauthFailure } from './diagnostic.ts'
export type { McpAuthorizationReason, McpLocalErrorCode, McpToolErrorCode } from './diagnostic.ts'
export type { McpCloseResult, McpOAuthAttemptId, McpOAuthAttemptPhase, McpOAuthAttemptView } from './types.ts'
export { oauthAttemptId } from './types.ts'
export type { ReconnectConfig, ResolvedReconnectPolicy } from './connection.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'mcp-client'

/** Services required by this plugin. */
export const inject = ['tools']

/** Default timeout for individual MCP tool calls and resource requests (ms). */
const DEFAULT_TOOL_CALL_TIMEOUT_MS = 60_000

/** Default deadline for OAuth authorization cleanup and settlement (ms). */
const DEFAULT_CLOSE_TIMEOUT_MS = 5_000

/** Default maximum characters of one on-demand catalog entry's summary. */
const DEFAULT_CATALOG_DESCRIPTION_MAX_LENGTH = 160

/** Valid `serverName`, kept below the public tool-name budget. */
const SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

/**
 * Live `serverName` reservations per registration scope. Agent-scoped MCP
 * servers may reuse a namespace in another Agent, while global instances and
 * duplicates inside one Agent remain mutually exclusive.
 */
const activeServerNames = new WeakMap<object, Set<string>>()

// ---- Config ----

/** Config for connecting to an MCP server via a spawned child process over stdio. */
export interface StdioConfig {
  /** Selects child-process stdio transport. */
  transport: 'stdio'
  /**
   * Stable local namespace for this server's model-facing tool names
   * (`mcp__<serverName>__<rawName>`). Must match `[A-Za-z0-9_-]{1,32}` and be
   * unique across live mcp-client instances.
   */
  serverName: string
  /** Executable used to start the server. */
  command: string
  /** Arguments passed directly, without shell interpolation. */
  args: string[]
  /** Extra env vars merged on top of scrubbed ambient env. */
  env: Record<string, string>
  /** Working directory for the child process. */
  cwd: string
  /** Timeout per tool call or resource request in milliseconds. */
  toolCallTimeoutMs: number
  /** Fail plugin activation when the initial connection or tool synchronization fails. */
  failOnStartupError: boolean
  /** Maximum UTF-8 bytes of attributed server instructions (default 32768). */
  maxInstructionBytes?: number
  /** Automatic reconnect policy after a lost connection; omission uses the defaults. */
  reconnect?: ReconnectConfig
  /** Tool delivery: `eager` registers every tool, `on-demand` lists them in the prompt behind a loader tool. */
  toolLoading?: 'eager' | 'on-demand'
  /** Maximum characters of one on-demand catalog entry's summary (default 160). */
  catalogDescriptionMaxLength?: number
}

/** Config for connecting to an MCP server over Streamable HTTP (SSE). */
export interface StreamableHttpConfig {
  /** Selects Streamable HTTP transport. */
  transport: 'streamable-http'
  /**
   * Stable local namespace for this server's model-facing tool names
   * (`mcp__<serverName>__<rawName>`). Must match `[A-Za-z0-9_-]{1,32}` and be
   * unique across live mcp-client instances.
   */
  serverName: string
  /** MCP endpoint URL. */
  url: string
  /** Additional headers attached to MCP requests. */
  headers: Record<string, string>
  /** Timeout per tool call or resource request in milliseconds. */
  toolCallTimeoutMs: number
  /** Fail plugin activation when the initial connection or tool synchronization fails. */
  failOnStartupError: boolean
  /** Maximum UTF-8 bytes of attributed server instructions (default 32768). */
  maxInstructionBytes?: number
  /** Automatic reconnect policy after a lost connection; omission uses the defaults. */
  reconnect?: ReconnectConfig
  /**
   * OAuth authorization for this server; presence authenticates every connection
   * through the credential store and requires `@qilin-agent/credentials` to be mounted.
   */
  oauth?: McpOAuthConfigInput
  /** Deadline for OAuth authorization cleanup and settlement (default 5000). */
  closeTimeoutMs?: number
  /** Tool delivery: `eager` registers every tool, `on-demand` lists them in the prompt behind a loader tool. */
  toolLoading?: 'eager' | 'on-demand'
  /** Maximum characters of one on-demand catalog entry's summary (default 160). */
  catalogDescriptionMaxLength?: number
}

/** Configuration for one stdio or Streamable HTTP MCP server. */
export type Config = StdioConfig | StreamableHttpConfig

type StdioConfigInput = Omit<StdioConfig, 'args' | 'env' | 'cwd' | 'toolCallTimeoutMs' | 'failOnStartupError' | 'toolLoading' | 'catalogDescriptionMaxLength'>
  & Partial<Pick<StdioConfig, 'args' | 'env' | 'cwd' | 'toolCallTimeoutMs' | 'failOnStartupError' | 'toolLoading' | 'catalogDescriptionMaxLength'>>
type StreamableHttpConfigInput = Omit<StreamableHttpConfig, 'headers' | 'toolCallTimeoutMs' | 'failOnStartupError' | 'oauth' | 'closeTimeoutMs' | 'toolLoading' | 'catalogDescriptionMaxLength'>
  & Partial<Pick<StreamableHttpConfig, 'headers' | 'toolCallTimeoutMs' | 'failOnStartupError' | 'oauth' | 'closeTimeoutMs' | 'toolLoading' | 'catalogDescriptionMaxLength'>>
type ConfigInput = StdioConfigInput | StreamableHttpConfigInput

const Reconnect: z<ReconnectConfig> = z.object({
  enabled: z.boolean().default(RECONNECT_DEFAULTS.enabled),
  initialDelayMs: z.number().min(1).max(MAX_TIMER_DELAY_MS).default(RECONNECT_DEFAULTS.initialDelayMs),
  maxDelayMs: z.number().min(1).max(MAX_TIMER_DELAY_MS).default(RECONNECT_DEFAULTS.maxDelayMs),
  maxAttempts: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(RECONNECT_DEFAULTS.maxAttempts),
})

export const Config = z.union([
  z.object({
    transport: z.const('stdio'),
    serverName: z.string().required().pattern(SERVER_NAME_PATTERN),
    command: z.string().required(),
    args: z.array(String).default([]),
    env: z.dict(String).default({}),
    cwd: z.string().default(''),
    toolCallTimeoutMs: z.number().default(DEFAULT_TOOL_CALL_TIMEOUT_MS),
    failOnStartupError: z.boolean().default(false),
    maxInstructionBytes: z.number().step(1).min(1).default(DEFAULT_MAX_INSTRUCTION_BYTES),
    reconnect: Reconnect,
    toolLoading: z.union([z.const('eager'), z.const('on-demand')]).default('eager'),
    catalogDescriptionMaxLength: z.natural().min(4).default(DEFAULT_CATALOG_DESCRIPTION_MAX_LENGTH),
  }),
  z.object({
    transport: z.const('streamable-http'),
    serverName: z.string().required().pattern(SERVER_NAME_PATTERN),
    url: z.string().required(),
    headers: z.dict(String).default({}),
    toolCallTimeoutMs: z.number().default(DEFAULT_TOOL_CALL_TIMEOUT_MS),
    failOnStartupError: z.boolean().default(false),
    maxInstructionBytes: z.number().step(1).min(1).default(DEFAULT_MAX_INSTRUCTION_BYTES),
    reconnect: Reconnect,
    oauth: z.object({
      credentialKey: z.string().required().pattern(/^mcp-client\//),
      clientId: z.string().pattern(/\S/),
      scope: z.string(),
      requestTimeoutMs: z.number().min(1).max(MAX_TIMER_DELAY_MS).default(10_000),
      authorizationTimeoutMs: z.number().min(1).max(MAX_TIMER_DELAY_MS).default(600_000),
      closeTimeoutMs: z.number().min(1).max(MAX_TIMER_DELAY_MS).default(DEFAULT_CLOSE_TIMEOUT_MS),
    }).default(undefined as never),
    closeTimeoutMs: z.number().min(1).max(MAX_TIMER_DELAY_MS).default(DEFAULT_CLOSE_TIMEOUT_MS),
    toolLoading: z.union([z.const('eager'), z.const('on-demand')]).default('eager'),
    catalogDescriptionMaxLength: z.natural().min(4).default(DEFAULT_CATALOG_DESCRIPTION_MAX_LENGTH),
  }),
]) as unknown as z<ConfigInput, Config>

// ---- Plugin apply ----

/**
 * Connect one MCP server and publish its initial tool generation before activation.
 * This entry remains explicitly `async`: Cordis treats a prototype-bearing
 * ordinary function as a constructor, whose returned Promise is not startup work.
 * @param ctx - plugin context carrying the tool registry.
 * @param config - resolved transport and server namespace configuration.
 * @returns startup readiness after connection and initial tool discovery settle.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  // Fail loud at load: reconnect misconfiguration (including programmatic
  // construction that bypassed Schemastery) rejects THIS instance before any
  // effect registers.
  const reconnect = resolveReconnectPolicy(config.reconnect, `mcp-client(${config.serverName}): reconnect`)

  // Fail loud at load: OAuth misconfiguration or a missing credential store
  // rejects THIS instance before any effect registers.
  const oauth = config.transport === 'streamable-http' && config.oauth !== undefined
    ? (() => {
      const store = ctx.get('credentials') as CredentialProvider | undefined
      if (store === undefined) {
        throw new Error('mcp-client: oauth configuration requires a credentials provider — load @qilin-agent/credentials-local in this composition')
      }
      return new McpOAuthCredentials(resolveOAuthConfig(config.oauth, `mcp-client(${config.serverName}): oauth`), store)
    })()
    : undefined

  // Reserve the namespace next: a duplicate `serverName` fails THIS instance
  // at load with an actionable error and leaves the earlier instance intact.
  ctx.effect(() => {
    const owner = scopeOf(ctx) ?? ctx.root
    let names = activeServerNames.get(owner)
    if (!names) {
      names = new Set()
      activeServerNames.set(owner, names)
    }
    if (names.has(config.serverName)) {
      throw new Error(
        `mcp-client: serverName "${config.serverName}" is already in use by another mcp-client instance — pick a unique serverName in cordis.yml`,
      )
    }
    names.add(config.serverName)
    return () => void names.delete(config.serverName)
  }, 'mcp-client.serverName')

  // The supervisor owns the client/transport generations, the reconnect
  // loop, and the live tool registrations; disposal stops reconnection,
  // quiesces in-flight work, and unregisters the current generation.
  const connection = startConnection(ctx, config, reconnect, ...(oauth === undefined ? [] : [{ oauth } as const]))
  registerServerContext(ctx, config.serverName, connection)
  let stopping: Promise<void> | undefined
  const dispose = (): Promise<void> => stopping ??= connection.dispose()
  // Cordis announces unload before awaiting an unfinished apply(). Closing
  // the transport here releases startup requests that are still awaiting a reply.
  // oxlint-disable-next-line typescript/no-misused-promises -- Cordis contains observer failures; the effect also awaits this promise.
  ctx.on('internal/plugin', (fiber) => {
    if (fiber !== ctx.fiber || fiber.uid !== null) return
    return dispose()
  }, { global: true })
  ctx.effect(() => dispose, 'mcp-client.connection')

  // Block plugin activation on the initial connection + tool discovery so
  // Cordis consumers observe the tools immediately after the fiber activates.
  // When failOnStartupError is true, a failed initial attempt rejects the
  // fiber (Cordis rolls it back); otherwise the error is logged and the
  // supervisor enters its reconnect loop.
  const outcome = await connection.ready
  if (outcome.error !== undefined && config.failOnStartupError) {
    throw new Error(`mcp-client(${config.serverName}): initial connection or tool synchronization failed`, { cause: outcome.error })
  }
}
