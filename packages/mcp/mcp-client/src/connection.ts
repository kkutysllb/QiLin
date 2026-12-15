/**
 * Connection supervisor: owns the MCP client/transport generations for one
 * plugin instance, keeps the harness tool registry in sync with the live
 * generation, and — when the connection drops — restarts the configured
 * server with bounded exponential backoff.
 *
 * One outage shares one attempt budget (`maxAttempts` consecutive failed
 * attempts, delays doubling from `initialDelayMs` up to `maxDelayMs`). A
 * connection that stays up past the stability window closes the outage, so
 * the next disconnect starts a fresh budget while a crash-looping server —
 * even one whose connects briefly succeed — still exhausts the cap instead of
 * restarting forever. Exhaustion unregisters the server's tools and stops;
 * disposal (including HMR) is the only way back from that state.
 *
 * A generation whose Streamable HTTP session the server forgot stays current
 * and open for one reconnect delay: every request the server refuses for the
 * session rejects with {@link McpSessionRefused} and its tool call is replayed
 * on the replacement connection, while requests the server still accepts
 * return their results.
 *
 * With OAuth configured, a saved grant authenticates every generation through
 * the credential store; a committed replacement grant — from passive refresh
 * or the explicit browser authorization flow — restarts the connection with
 * the new grant. A missing or rejected grant stops reconnection until one
 * commits.
 *
 * @module
 */

import { Client, type AuthProvider, type FetchLike, type Transport } from '@modelcontextprotocol/client'
import type { Context } from '@qilin-agent/kylin'
import { assertNever, type JsonValue } from '@qilin-agent/util-values'
import type { ServerContext } from './server-context.ts'
import { MAX_TIMER_DELAY_MS } from '@qilin-agent/timeout'
import { eventStreamRefused, McpAuthorizationRequired, mcpRequestError, McpLocalError, McpToolError, oauthFailure, sessionRejected } from './diagnostic.ts'
import type { McpOAuthCredentials } from './oauth-credentials.ts'
import { McpSessionRefused, syncTools } from './tools.ts'
import type { McpCallRecovery, McpToolSend, ToolBridgeOptions, ToolDisposers } from './tools.ts'
import { McpToolLoader } from './tool-loading.ts'
import { createTransport } from './transport.ts'
import type { Config } from './index.ts'

/** Automatic reconnect policy for one MCP server connection. */
export interface ReconnectConfig {
  /** Reconnect automatically after a lost connection (default true). */
  enabled?: boolean
  /** First reconnect delay in milliseconds; doubles per consecutive failed attempt (default 500). */
  initialDelayMs?: number
  /** Backoff ceiling in milliseconds; also the uptime after which the attempt budget resets (default 30000). */
  maxDelayMs?: number
  /** Consecutive failed attempts per outage before giving up for good (default 10). */
  maxAttempts?: number
}

/** Defaults shared by the Config schema and {@link resolveReconnectPolicy}. */
export const RECONNECT_DEFAULTS: Required<ReconnectConfig> = Object.freeze({
  enabled: true,
  initialDelayMs: 500,
  maxDelayMs: 30_000,
  maxAttempts: 10,
})

/** Default UTF-8 byte limit for attributed server instructions. */
export const DEFAULT_MAX_INSTRUCTION_BYTES = 32_768

// The SDK's stdio transport owns two two-second termination grace periods.
// Keep one additional second for the process-close event that proves the old
// generation is gone; timing out fails closed instead of overlapping children.
const GENERATION_CLOSE_TIMEOUT_MS = 5_000

/** Fully resolved reconnect policy captured at plugin load. */
export type ResolvedReconnectPolicy = Readonly<Required<ReconnectConfig>>

/**
 * The one explicit resolve step from raw reconnect config to the policy the
 * supervisor runs. Programmatic construction may bypass Schemastery
 * normalization, so every default and bound is re-judged here — misconfiguration
 * fails the plugin instance at load.
 *
 * @param config - Raw `reconnect` config; omission uses the defaults.
 * @param path - Diagnostic prefix naming the config location in thrown messages.
 * @returns The frozen resolved policy.
 */
export function resolveReconnectPolicy(config: ReconnectConfig | undefined, path: string): ResolvedReconnectPolicy {
  if (config !== undefined) {
    for (const key of Object.keys(config)) {
      if (!Object.hasOwn(RECONNECT_DEFAULTS, key)) throw new Error(`${path}.${key} is not a reconnect option`)
    }
  }
  const enabled = config?.enabled ?? RECONNECT_DEFAULTS.enabled
  const initialDelayMs = config?.initialDelayMs ?? RECONNECT_DEFAULTS.initialDelayMs
  const maxDelayMs = config?.maxDelayMs ?? RECONNECT_DEFAULTS.maxDelayMs
  const maxAttempts = config?.maxAttempts ?? RECONNECT_DEFAULTS.maxAttempts
  /* jscpd:ignore-start — domain-specific delay validation parallels llm retry-policy; not extractable */
  if (!Number.isFinite(initialDelayMs) || initialDelayMs <= 0 || initialDelayMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`${path}.initialDelayMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`)
  }
  if (!Number.isFinite(maxDelayMs) || maxDelayMs <= 0 || maxDelayMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`${path}.maxDelayMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`)
  }
  if (initialDelayMs > maxDelayMs) {
    throw new Error(`${path}.initialDelayMs must be less than or equal to maxDelayMs`)
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new Error(`${path}.maxAttempts must be a positive integer`)
  }
  /* jscpd:ignore-end */
  return Object.freeze({ enabled, initialDelayMs, maxDelayMs, maxAttempts })
}

/** Result from the initial connection attempt, for startup-await semantics. */
export interface ConnectionOutcome {
  /** If the initial connection or tool sync failed, the error; otherwise absent. */
  error?: unknown
}

/** Handle for one plugin instance's supervised connection. */
export interface ConnectionHandle extends ServerContext {
  /**
   * Settles when the first connection attempt completes (success or failure).
   * The supervisor enters its reconnect loop regardless; the caller decides
   * whether a failed startup is fatal via `failOnStartupError`.
   */
  ready: Promise<ConnectionOutcome>
  /**
   * Render the on-demand tool catalog.
   * @returns catalog text, or an empty string when on-demand loading is off or no generation is published.
   */
  catalog(): string
  /**
   * Stop reconnection, close the negotiating transport or live client, wait
   * for the in-flight attempt and queued tool syncs to quiesce, then
   * unregister every tool this server still owns.
   */
  dispose(): Promise<void>
}

/** Supervisor options beyond config and policy. */
export interface ConnectionOptions {
  /** Credential-backed OAuth grants for a streamable-http server; absence runs unauthenticated. */
  oauth?: McpOAuthCredentials
}

/**
 * Start the supervised connection for one MCP server and keep it alive per
 * the reconnect policy.
 *
 * @param ctx - Cordis context providing the `tools` registry and logger.
 * @param config - Resolved plugin config selecting the transport and server identity.
 * @param policy - Resolved reconnect policy from {@link resolveReconnectPolicy}.
 * @param options - OAuth credentials when the server configures `oauth`.
 * @returns Handle with a `ready` promise for startup-await and a `dispose` for teardown.
 */
export function startConnection(
  ctx: Context,
  config: Config,
  policy: ResolvedReconnectPolicy,
  options: ConnectionOptions = {},
): ConnectionHandle {
  const label = `mcp-client(${config.serverName})`
  const incompleteDisposalMessage = `${label}: transport closure could not be confirmed during disposal — server shutdown may be incomplete`
  const oauth = options.oauth
  const loader = config.toolLoading === 'on-demand'
    ? new McpToolLoader(ctx, config.serverName, config.catalogDescriptionMaxLength ?? 160, {
      register: (inner, definition) => inner.tools.register(definition),
    })
    : undefined
  const opts: ToolBridgeOptions = {
    registrationFailure: 'contain',
    serverName: config.serverName,
    toolCallTimeoutMs: config.toolCallTimeoutMs,
  }
  // The initial sync uses 'throw' when failOnStartupError is configured, so
  // a registration conflict propagates to the startup-await path. Re-syncs
  // and reconnect syncs always contain conflicts.
  const startupOpts: ToolBridgeOptions = config.failOnStartupError
    ? { ...opts, registrationFailure: 'throw' }
    : opts

  let disposed = false
  const maxInstructionBytes = config.maxInstructionBytes ?? DEFAULT_MAX_INSTRUCTION_BYTES
  let serverInstructions = ''
  /** Current generation: the connecting or connected client; undefined during backoff waits and after final failure. */
  let client: Client | undefined
  /** Transport-aware close operation paired with {@link client}. */
  let closeClient: (() => Promise<boolean>) | undefined
  /** Lifetime of the current generation; aborted when the generation goes down so in-flight work fails promptly. */
  let generationLifetime: AbortController | undefined
  /**
   * Present once the server refused a request for the current generation's session. The generation then stays
   * current and open until the armed reconnect timer closes it.
   */
  let expiredReplacement: Promise<ReadonlyMap<string, McpToolSend> | undefined> | undefined
  /** Live tool registrations owned by this server; only {@link enqueueSync} and dispose swap it. */
  let disposers: ToolDisposers = new Map()
  /** Resolvers of {@link McpSessionRefused.replacement} promises still waiting for a replacement generation. */
  const pendingReplacements = new Set<(sends: ReadonlyMap<string, McpToolSend> | undefined) => void>()
  let reconnectTimer: NodeJS.Timeout | undefined
  /** Consecutive failed connection attempts within the current outage. */
  let failedAttempts = 0
  /** When the current generation finished connect + initial sync; undefined while down. */
  let connectedAt: number | undefined
  /** The real error from the first connection attempt, for startup-await diagnostics. */
  let firstAttemptError: unknown
  /** Set once authorization is required and no saved grant satisfies it: reconnection stops until a grant commits. */
  let waitingForAuthorization = false
  /** The in-flight (or last settled) connection attempt; dispose awaits it for quiescence. */
  let settling: Promise<void> = Promise.resolve()
  /** Serializes grant-replacement restarts so concurrent commits restart once each, in order. */
  let restartChain: Promise<void> = Promise.resolve()

  /** A generation may act only while it is the current one on a live plugin. */
  const isCurrent = (generation: Client): boolean => !disposed && client === generation

  /** Fail every replacement promise still open; used on disposal and give-up. */
  function abandonReplacements(): void {
    for (const resolve of pendingReplacements) resolve(undefined)
    pendingReplacements.clear()
  }

  /** Publish a replacement generation's attempts to every refused call still waiting. */
  function publishSends(next: ReadonlyMap<string, McpToolSend>): void {
    for (const resolve of pendingReplacements) resolve(next)
    pendingReplacements.clear()
  }

  /**
   * Serializes every syncTools call — initial syncs and notification re-syncs
   * across all generations — so two syncs can never interleave their
   * dispose-previous/register-next swap (which would double-dispose one
   * generation and leak another).
   */
  let syncChain: Promise<void> = Promise.resolve()
  function enqueueSync(generation: Client, syncOpts: Readonly<ToolBridgeOptions> = opts): Promise<void> {
    const run = syncChain.then(async () => {
      if (!isCurrent(generation)) return
      const recovery: McpCallRecovery = {
        refusal: error => refusal(generation, error),
        publish: publishSends,
      }
      disposers = await syncTools(
        generation, ctx,
        { ...syncOpts, signal: generationLifetime?.signal ?? new AbortController().signal, recovery },
        disposers,
      )
    })
    // The chain tail must survive a failed sync; the enqueuing caller owns reporting.
    syncChain = run.catch(() => {})
    return run
  }

  /** The outcome of the connection attempt that follows a lost connection. */
  function replacement(): Promise<ReadonlyMap<string, McpToolSend> | undefined> {
    const outcome = Promise.withResolvers<ReadonlyMap<string, McpToolSend> | undefined>()
    pendingReplacements.add(outcome.resolve)
    return outcome.promise
  }

  /**
   * Classify the rejection of one request sent on the current generation.
   * @returns the failure to report when that generation's session expired and the server refused the request; undefined otherwise.
   */
  function refusal(generation: Client, error: unknown): McpSessionRefused | undefined {
    return client === generation && expiredReplacement !== undefined && sessionRejected(error)
      ? new McpSessionRefused(expiredReplacement)
      : undefined
  }

  /** Abort the generation lifetime so its in-flight requests fail promptly. */
  function generationLifetimeDown(): void {
    // The abort reason is the closure failure itself: an in-flight request's
    // outcome is unknown, and classification must report MCP_CONNECTION_CLOSED
    // rather than a bare cancellation.
    generationLifetime?.abort(new McpLocalError(`${label}: the connection closed while a request was in flight`, 'MCP_CONNECTION_CLOSED'))
    generationLifetime = undefined
    expiredReplacement = undefined
  }

  /** Detach the current generation and return its close operation, if it had one. */
  function detachCurrent(): (() => Promise<boolean>) | undefined {
    const close = closeClient
    client = undefined
    closeClient = undefined
    generationLifetimeDown()
    return close
  }

  /** One disconnect decision per generation: the isCurrent guard makes racing close/error signals idempotent. */
  function generationDown(generation: Client): void {
    if (!isCurrent(generation)) return
    detachCurrent()
    scheduleReconnect()
  }

  /** Decide retry ownership after a failed connection's close barrier settles. */
  function settleFailedGeneration(generation: Client, quiesced: boolean): void {
    if (!isCurrent(generation)) return
    if (!quiesced) {
      detachCurrent()
      ctx.logger.error(`${label}: failed generation could not confirm transport closure — reconnect stopped to avoid overlapping server processes; reload the plugin or restart the Host to retry`)
      return
    }
    generationDown(generation)
  }

  /** The server needs an authorization no saved grant satisfies: stop reconnection until a grant commits. */
  function authorizationRequired(error: McpAuthorizationRequired): void {
    if (disposed || waitingForAuthorization) return
    waitingForAuthorization = true
    stopTimers()
    abandonReplacements()
    clearTools()
    const close = detachCurrent()
    if (firstAttemptError === undefined) firstAttemptError = error
    ctx.logger.error(`${label}: ${error.message} — authorize this server (a committed grant restarts the connection), or reload the plugin to retry now`)
    if (close !== undefined) {
      void close().then((confirmed) => {
        if (!confirmed && !disposed) ctx.logger.error(incompleteDisposalMessage)
      })
    }
  }

  /** A committed grant replaced the stored one: restart the connection with it, in order with other restarts. */
  function restartForNewGrant(): void {
    if (disposed) return
    restartChain = restartChain.then(async () => {
      if (disposed) return
      stopTimers()
      waitingForAuthorization = false
      failedAttempts = 0
      connectedAt = undefined
      const close = detachCurrent()
      const attempt = settling
      if (close !== undefined && !await close()) ctx.logger.error(incompleteDisposalMessage)
      await attempt
      await syncChain
      clearTools()
      if (disposed) return
      settling = connectGeneration(false)
      await settling
    })
    restartChain = restartChain.catch(() => {})
  }

  /** Remove every live registration and forget the generation's derived state. */
  function clearTools(): void {
    for (const dispose of disposers.values()) dispose()
    disposers = new Map()
    serverInstructions = ''
  }

  function stopTimers(): void {
    if (reconnectTimer !== undefined) {
      clearTimeout(reconnectTimer)
      reconnectTimer = undefined
    }
  }

  /** Wait for the transport-owned close signal without letting a broken transport wedge teardown forever. */
  function waitForClose(closed: Promise<void>): Promise<boolean> {
    return new Promise((resolve) => {
      const timeout = setTimeout(() => { resolve(false) }, GENERATION_CLOSE_TIMEOUT_MS)
      timeout.unref()
      void closed.then(() => {
        clearTimeout(timeout)
        resolve(true)
      })
    })
  }

  /**
   * Arm the reconnect timer after a disconnect.
   *
   * With `keepOpen`, the current generation just learned its session expired:
   * it stays current and open for the delay — each request the server refuses
   * receives its own {@link McpSessionRefused}, and a request the server still
   * accepts returns its result — and the timer closes it before dialing.
   * Without it, the generation is already down and only the retry follows.
   *
   * @param keepOpen - the still-connected generation whose session expired, when that is the trigger.
   */
  function scheduleReconnect(keepOpen?: Client): void {
    if (keepOpen === undefined) abandonReplacements()
    const lostEstablishedConnection = connectedAt !== undefined
    if (!policy.enabled) {
      const message = lostEstablishedConnection
        ? 'connection lost and reconnect is disabled — registered tools will fail until an HMR reload or Host restart'
        : 'connection failed and reconnect is disabled — no tools were registered; reload the plugin or restart the Host to connect'
      ctx.logger.error(`${label}: ${message}`)
      return
    }
    if (waitingForAuthorization) return
    // A connection that stayed up past the stability window (= maxDelayMs, the
    // longest backoff spacing) ended the previous outage: start a fresh budget.
    if (connectedAt !== undefined && Date.now() - connectedAt >= policy.maxDelayMs) failedAttempts = 0
    connectedAt = undefined
    failedAttempts += 1
    if (failedAttempts > policy.maxAttempts) {
      // Enqueue the give-up disposal so it cannot race an in-flight sync's
      // phase-2 swap (which checks isCurrent inside the queue).
      syncChain = syncChain.then(clearTools)
      abandonReplacements()
      if (keepOpen !== undefined) void closeCurrentOf(keepOpen)
      ctx.logger.error(`${label}: giving up after ${policy.maxAttempts} consecutive failed reconnect attempts — tools unregistered; reload the plugin or restart the Host to reconnect`)
      return
    }
    const delayMs = delayForAttempt(failedAttempts)
    const action = keepOpen !== undefined
      ? 'server session expired; reconnecting'
      : lostEstablishedConnection ? 'connection lost; reconnecting' : 'connection failed; retrying'
    ctx.logger.warn(`${label}: ${action} in ${delayMs}ms (attempt ${failedAttempts}/${policy.maxAttempts})`)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined
      // Only a generation whose session expired stays current during the delay.
      settling = (keepOpen === undefined ? Promise.resolve() : releaseGeneration(keepOpen))
        .then(() => connectGeneration(false))
    }, delayMs)
    // An armed reconnect timer must never hold the process open on its own.
    reconnectTimer.unref()
  }

  /** Backoff delay for one attempt count, shared by the lost-connection and expired-session paths. */
  function delayForAttempt(attempt: number): number {
    return Math.min(policy.maxDelayMs, policy.initialDelayMs * 2 ** (attempt - 1))
  }

  /** Close a generation that is no longer current (or is about to be released) through its close operation. */
  async function closeCurrentOf(generation: Client): Promise<boolean> {
    if (client === generation && closeClient !== undefined) return await closeClient()
    return true
  }

  /**
   * Close a generation whose session expired. Its requests still awaiting an
   * answer fail with the closure reason instead of an unknown outcome.
   */
  async function releaseGeneration(generation: Client): Promise<void> {
    if (isCurrent(generation)) detachCurrent()
    await closeCurrentOf(generation)
  }

  /**
   * One connection attempt: fresh transport + client (the MCP SDK binds a
   * Protocol to one transport for life), connect — authenticated by the saved
   * OAuth grant when configured — then queue the initial tool sync. The
   * startup flag belongs to the attempt rather than the shared sync
   * queue, so an early notification cannot consume strict startup semantics.
   * Every failure funnels through {@link generationDown}; success arms the
   * onclose-driven disconnect path. Never rejects.
   *
   * @param startup - Whether this is the plugin's activation attempt.
   */
  async function connectGeneration(startup: boolean): Promise<void> {
    if (disposed || waitingForAuthorization) return
    const generation = new Client(
      { name: 'qilin-mcp-client', version: '0.0.1' },
      {
        capabilities: {},
        versionNegotiation: { mode: 'auto' },
        listChanged: {
          tools: {
            autoRefresh: false,
            debounceMs: 0,
            onChanged: () => { void refreshTools() },
          },
        },
      },
    )
    const closed: PromiseWithResolvers<void> = Promise.withResolvers()
    let attemptSettled = false
    let closeObserved = false
    let transport: Transport | undefined
    const hasClosed = (): boolean => closeObserved
    const lifetime = new AbortController()
    client = generation
    generationLifetime = lifetime
    expiredReplacement = undefined
    /** Unattached probes close through their transport; attached clients must also report transport closure. */
    const closeAttached = async (): Promise<boolean> => {
      lifetime.abort(new McpLocalError(`${label}: the connection closed while a request was in flight`, 'MCP_CONNECTION_CLOSED'))
      const attached = generation.transport !== undefined
      try {
        await (attached ? generation.close() : transport?.close())
      } catch (_error) {
        if (!attached) return hasClosed()
      }
      return !attached || hasClosed() || await waitForClose(closed.promise)
    }
    closeClient = closeAttached
    generation.onclose = () => {
      closeObserved = true
      closed.resolve()
      // A failed connect owns its close barrier in the catch path below. An
      // established generation can transition down directly from this signal.
      if (attemptSettled) generationDown(generation)
    }
    generation.onerror = (error) => {
      // Before startup completes, and on a connection without a session id, these statuses are ordinary answers
      // except for an authorization failure, which stops reconnection.
      if (connectedAt === undefined || generation.transport?.sessionId === undefined) {
        const failure = oauth === undefined ? undefined : oauthFailure(error)
        if (failure !== undefined) authorizationRequired(failure)
        return
      }
      if (sessionRejected(error)) {
        // The SDK transport keeps the stale session id and reports the rejection only through onerror.
        if (!isCurrent(generation) || expiredReplacement !== undefined) return
        expiredReplacement = replacement()
        scheduleReconnect(generation)
        return
      }
      if (eventStreamRefused(error)) {
        // A ping the server rejects for its session reports through this handler; any other outcome changes nothing.
        void generation.ping({ signal: undefined, timeout: config.toolCallTimeoutMs } as never).catch(() => undefined)
        return
      }
      const failure = oauth === undefined ? undefined : oauthFailure(error)
      // A committed grant replacement fails this generation's later requests with
      // `binding` before the record-updated restart replaces the generation; that
      // restart owns recovery, so a restart already pending owns this failure too.
      if (failure !== undefined) authorizationRequired(failure)
    }
    async function refreshTools(): Promise<void> {
      if (!isCurrent(generation)) return
      ctx.logger.info(`${label}: tool list changed, re-syncing`)
      try {
        await enqueueSync(generation)
      } catch (error) {
        if (!disposed) ctx.logger.error(`${label}: tool re-sync failed: ${String(error)}`)
      }
    }
    let instructions: string
    try {
      let transportAuth: { authProvider: Required<AuthProvider>; fetch: FetchLike } | undefined
      if (oauth !== undefined && config.transport === 'streamable-http') {
        // A missing or incompatible grant rejects here; the catch path reports
        // waiting-authorization instead of entering the reconnect loop.
        const grant = await oauth.read(new URL(config.url).href, lifetime.signal)
        const auth = oauth.transport(grant, lifetime.signal, (url, init) => globalThis.fetch(url, init))
        transportAuth = { authProvider: auth.authProvider, fetch: auth.fetch }
      }
      transport = createTransport(config, transportAuth)
      await generation.connect(transport)
      if (hasClosed()) {
        attemptSettled = true
        generationDown(generation)
        return
      }
      if (!isCurrent(generation)) {
        if (!await closeAttached()) ctx.logger.error(incompleteDisposalMessage)
        return
      }
      const serverText = generation.getInstructions()?.trimEnd() ?? ''
      instructions = serverText ? `### MCP server: ${config.serverName}\n\n${serverText}` : ''
      if (Buffer.byteLength(instructions) > maxInstructionBytes) {
        throw new McpLocalError(`${label}: server instructions exceed maxInstructionBytes (${maxInstructionBytes})`, 'MCP_INSTRUCTIONS_TOO_LARGE')
      }
      await enqueueSync(generation, startup ? startupOpts : opts)
    } catch (error) {
      if (error instanceof McpAuthorizationRequired) {
        attemptSettled = true
        authorizationRequired(error)
        return
      }
      if (firstAttemptError === undefined) firstAttemptError = error
      // Disposal clears current ownership before it closes the generation, so
      // only a live supervisor reports an attempt failure.
      if (isCurrent(generation)) ctx.logger.warn(`${label}: connection attempt failed: ${String(error)}`)
      const quiesced = await closeAttached()
      attemptSettled = true
      settleFailedGeneration(generation, quiesced)
      return
    }
    attemptSettled = true
    if (hasClosed()) {
      generationDown(generation)
      return
    }
    if (!isCurrent(generation)) return
    serverInstructions = instructions
    connectedAt = Date.now()
    waitingForAuthorization = false
    if (failedAttempts > 0) ctx.logger.info(`${label}: reconnected and re-synced tools (attempt ${failedAttempts}/${policy.maxAttempts})`)
  }

  if (oauth !== undefined) {
    ctx.on('credentials/record-updated', (key) => {
      if (String(key) !== String(oauth.key)) return
      restartForNewGrant()
    })
  }

  settling = connectGeneration(true)

  // The ready promise settles when the first attempt finishes (regardless of
  // success). If the first attempt fails and reconnect is enabled, the
  // supervisor is already scheduling a retry — ready just reports the outcome.
  // Note: settling.then() is a microtask; stdio onclose is a macrotask — so
  // a server that crashes AFTER a successful initial sync cannot flip client
  // to undefined before this continuation runs.
  const ready: Promise<ConnectionOutcome> = settling.then(() => {
    if (client !== undefined) return {}
    /* v8 ignore next -- defensive: firstAttemptError is always set when connect/sync fails */
    return { error: firstAttemptError ?? new Error(`${label}: initial connection failed`) }
  })

  return {
    ready,
    instructions: () => serverInstructions,
    catalog: () => loader?.catalog() ?? '',
    resources: {
      async request(request, exec): Promise<JsonValue> {
        const generation = client
        if (!generation || connectedAt === undefined) throw new McpToolError(`${label}: server is disconnected`, 'MCP_SERVER_UNAVAILABLE')
        const options = { signal: exec.signal, timeout: config.toolCallTimeoutMs }
        try {
          // The SDK answers an unadvertised capability with the same empty page, but
          // writes a console.debug line to stdout, which the ACP profile reserves for JSON-RPC.
          const listable = generation.getServerCapabilities()?.resources !== undefined
          switch (request.method) {
            case 'resources/list':
              return listable
                ? await generation.listResources(
                  request.cursor === undefined ? undefined : { cursor: request.cursor }, options,
                ) as JsonValue
                : { resources: [] }
            case 'resources/templates/list':
              return listable
                ? await generation.listResourceTemplates(
                  request.cursor === undefined ? undefined : { cursor: request.cursor }, options,
                ) as JsonValue
                : { resourceTemplates: [] }
            case 'resources/read':
              return await generation.readResource({ uri: request.uri }, options) as JsonValue
            /* v8 ignore next 2 -- resource requests are the closed, typed tool operation union */
            default:
              return assertNever(request)
          }
        } catch (error) {
          exec.signal.throwIfAborted()
          throw refusal(generation, error) ?? mcpRequestError(error, request.method)
        }
      },
    },
    async dispose(): Promise<void> {
      disposed = true
      serverInstructions = ''
      stopTimers()
      abandonReplacements()
      const close = detachCurrent()
      if (close !== undefined && !await close()) {
        ctx.logger.error(incompleteDisposalMessage)
      }
      // Quiesce, don't just request it: the in-flight attempt enqueues its
      // sync before settling, so awaiting both leaves `disposers` final.
      await settling
      await syncChain
      await restartChain
      for (const dispose of disposers.values()) dispose()
      disposers = new Map()
    },
  }
}
