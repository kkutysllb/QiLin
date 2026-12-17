/**
 * One tenant's Web runtime: its own Harness home under the deployment home, the
 * child process that serves it, and the launch-token URL a browser follows into
 * it.
 *
 * A tenant is a deployment of its own. The child runs with `QILIN_HOME` set to
 * this tenant's directory, so plugins, model settings, credentials, sessions,
 * storages, attachments, skills, and presets all resolve inside it and nowhere
 * else. The only shared file is the deployment's account roster, which the
 * tenant's home layer points at while admitting exactly its own account.
 * @module @qilin-agent/cli/tenant-runtime
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { SENSITIVE_ENV_PATTERN } from '@qilin-agent/subprocess'

/** Any startup line whose label is followed by the served URL. */
const READY_URL = /(?:^|\n)[A-Za-z][\w -]*: (https?:\/\/\S+)/u

/** Resolution base for a loader named by a bare specifier. */
const require = createRequire(import.meta.url)

/**
 * Workspace path map a source-mode child resolves against.
 *
 * A source launch's entry imports workspace packages by name. The child runs in
 * its own tenant directory, where the loader would otherwise fall back to built
 * `lib` output; this is the same map the repository's own subprocess runner
 * gives a `.ts` entry (see `@qilin-agent/subprocess-local`).
 */
const SOURCE_TSCONFIG_PATH = fileURLToPath(new URL('../../../tsconfig.base.json', import.meta.url))

/** Deadline for one tenant runtime to print its URL; first run may build the Computer Use native helper. */
const START_DEADLINE_MS = 300_000

/** Node options whose value names a module the child must load. */
const LOADER_FLAGS = new Set(['--import', '--loader', '--experimental-loader', '-r', '--require'])

/**
 * Resolve every bare module name in the hub's own Node options to an absolute
 * path.
 *
 * The child starts in its own tenant directory, so a bare specifier such as the
 * `tsx/esm` a source launch passes to `--import` resolves against the wrong
 * tree and the child dies before it prints anything. Resolving here keeps the
 * child on the hub's own loader regardless of where it runs.
 * @param execArgv - the hub's `process.execArgv`.
 * @returns the same options with loader values made absolute.
 */
export function resolveLoaderArguments(execArgv: readonly string[]): string[] {
  const resolved: string[] = []
  for (const [index, argument] of execArgv.entries()) {
    const previous = execArgv[index - 1]
    if (previous !== undefined && LOADER_FLAGS.has(previous) && !argument.startsWith('.') && !argument.startsWith('/')) {
      try {
        resolved.push(pathToFileURL(require.resolve(argument)).href)
        continue
      } catch (error: unknown) {
        // Not resolvable as a file: --import also accepts a builtin or a bare
        // specifier the child may resolve itself, so the argument passes through.
        if (!(error instanceof Error)) throw error
      }
    }
    resolved.push(argument)
  }
  return resolved
}

/** Interface a tenant runtime binds when the deployment names none. */
const DEFAULT_TENANT_HOST = '127.0.0.1'

/** What one tenant runtime's child process is launched with. */
export interface TenantLaunch {
  /** Profile the child boots. */
  readonly profile: string
  /** Interface the child binds. */
  readonly host: string
  /** Overlay files the child composes with, as absolute paths. */
  readonly patches: readonly string[]
  /** Arguments the served application receives, in argv order. */
  readonly appArguments: readonly string[]
}

/**
 * One tenant runtime's arguments, after the Node executable.
 *
 * The launcher stops reading its own flags at the first token it does not own,
 * and `--host` belongs to the served application: everything from there on
 * reaches that application. An overlay belongs to the launcher, so it travels
 * before it, and the deployment's own application arguments follow `--no-open`
 * so a runtime never opens a browser of its own.
 * @param launch - the profile, interface, overlays, and application arguments.
 * @returns argv for one child process.
 */
export function tenantChildArguments(launch: TenantLaunch): string[] {
  return [
    '--profile', launch.profile,
    ...launch.patches.flatMap(path => ['--patch', path]),
    '--host', launch.host,
    '--port', '0',
    '--no-open',
    ...launch.appArguments,
  ]
}

/** Deadline for one tenant runtime to exit after SIGTERM, before SIGKILL. */
const STOP_DEADLINE_MS = 15_000

/** Retained child output; enough for the failing lines and no more. */
const OUTPUT_LIMIT = 64_000

/**
 * Ceiling the retry wait reaches. A tenant runtime that cannot start is broken
 * in a way a browser reload does not fix, so the wait grows up to this bound
 * instead of retrying on every visit.
 */
const BACKOFF_CEILING_MS = 300_000

/** Lifecycle state of one tenant runtime, as the hub's status read reports it. */
export type TenantRuntimeState = 'stopped' | 'starting' | 'running' | 'failed'

/** What one tenant runtime needs from the hub. */
export interface TenantRuntimeOptions {
  /**
   * Deployment home: it holds the account roster and one directory per tenant,
   * and every tenant runtime's own harness home lives under it.
   */
  readonly home: string
  /** Account identity this runtime serves, which also names its tenant directory. */
  readonly accountId: string
  /**
   * Directory this runtime's harness home lives in, when it is not the account
   * identity: a deployment with no accounts yet has no identity to name one.
   */
  readonly directoryName?: string
  /**
   * Whether this runtime exists so a deployment with no accounts can be
   * initialized, which selects the first-run layer it boots with.
   */
  readonly bootstrap?: boolean
  /**
   * Registration policy the first-run runtime applies: a deployment that
   * accepts new accounts lets the product create them there, one that does
   * not admits only the accounts its roster already holds.
   */
  readonly registration?: 'open' | 'closed'
  /**
   * Whether the browser reaches this runtime through an address that terminates
   * TLS, so its account surface marks every session cookie `Secure`.
   */
  readonly sessionCookieSecure?: boolean
  /** Endpoint this runtime reports its account's token spend to, and its token. */
  readonly usage?: { readonly url: string; readonly token: string } | undefined
  /** Profile each runtime boots. */
  readonly profile: string
  /**
   * Overlay files each runtime's composition applies, as absolute paths: the
   * child starts in its own tenant directory, where an operator's relative path
   * names nothing.
   */
  readonly patches: readonly string[]
  /** Arguments the served application receives, in argv order. */
  readonly appArguments: readonly string[]
  /** Node entry of the qilin CLI the hub re-executes. */
  readonly binPath: string
  /**
   * Node options the hub itself started with, so the child runs the same way.
   *
   * A source launch reaches the CLI through a loader named by a bare specifier
   * (`--import tsx/esm`). The child starts in its own tenant directory, where
   * that name does not resolve, so the hub resolves every bare loader name to an
   * absolute path before spawning. See {@link resolveLoaderArguments}.
   */
  readonly execArgv: readonly string[]
  /**
   * Interface this runtime binds. It defaults to loopback, which is what a
   * single-address deployment wants: the hub's address is the only reachable
   * one. A deployment that gives every account an origin of its own names the
   * interface a browser reaches instead.
   */
  readonly host?: string | undefined
  /**
   * First wait before retrying a runtime that failed to start. It doubles per
   * consecutive failure, up to {@link BACKOFF_CEILING_MS}.
   */
  readonly restartBackoffMilliseconds: number
  /**
   * Where one line of this runtime's own diagnostics goes.
   * @param line - one line the runtime wrote to its standard error.
   */
  readonly log?: (line: string) => void
}

/** What the hub's status read reports about one tenant runtime. */
export interface TenantRuntimeStatus {
  /** Account identity this runtime serves. */
  readonly accountId: string
  /** Lifecycle state. */
  readonly state: TenantRuntimeState
  /** Process id while a child is running. */
  readonly pid: number | undefined
  /** Origin the browser is handed to, without the launch token. */
  readonly origin: string | undefined
  /** How many times this tenant's runtime has started. */
  readonly starts: number
  /** Why the last start failed, when it did. */
  readonly detail: string
  /** Consecutive failed starts since the last one that reached its URL. */
  readonly consecutiveFailures: number
  /** Epoch milliseconds before which a start is refused, after failures. */
  readonly retryAt: number | undefined
}

/**
 * Character set an account identity may use as a tenant directory name. The
 * document each layer carries is built from it, so it never needs quoting.
 */
const IDENTITY_PATTERN = /^[A-Za-z0-9._-]+$/u

/** Prefix the deployment reserves for directories of its own under `tenants/`. */
const RESERVED_IDENTITY_PREFIX = '.'

/**
 * Whether an account identity may name one tenant directory.
 *
 * A leading dot is reserved: the deployment keeps its own directories beside the
 * tenants (`tenants/.usage` holds the token ledger, `tenants/.bootstrap` the
 * first-run runtime), so an identity that read as one would take over the
 * deployment's own bookkeeping instead of a home of its own.
 *
 * The account file is a shared document, so its ids reach path construction in
 * more than one process; an id that is a path segment or names a directory would
 * place a tenant's home somewhere other than under the deployment's own tenants.
 * @param accountId - the identity stored in the roster.
 * @returns true when the identity is one plain directory name.
 */
export function isTenantIdentity(accountId: string): boolean {
  return IDENTITY_PATTERN.test(accountId) && !accountId.startsWith(RESERVED_IDENTITY_PREFIX)
}

/** Environment variable naming the deployment home to a tenant runtime. */
export const DEPLOYMENT_HOME_VARIABLE = 'QILIN_DEPLOYMENT_HOME'

/** Environment variable naming the agent-config root (user skills and agent documents). */
export const AGENTS_HOME_VARIABLE = 'QILIN_AGENTS_HOME'

/**
 * Environment variable naming the account one tenant runtime serves.
 *
 * The served document carries it back to the browser, and the client keeps its
 * own local storage inside that account's space: one origin can serve several
 * accounts behind this deployment, so a storage name that does not carry an
 * account would be shared by all of them. Absent for the first-run runtime,
 * which serves no account yet.
 */
export const ACCOUNT_VARIABLE = 'QILIN_ACCOUNT_ID'

/** Environment variable naming the deployment's usage endpoint, when it has one. */
export const USAGE_URL_VARIABLE = 'QILIN_USAGE_URL'

/**
 * Environment variable carrying the token that endpoint accepts.
 *
 * It identifies the runtime that presents it, so the hub books the report to the
 * account that token was minted for rather than to whatever the body claims.
 */
export const USAGE_TOKEN_VARIABLE = 'QILIN_USAGE_TOKEN'

/**
 * The environment one tenant runtime starts with.
 *
 * The tenant's harness home is the isolation: every root the runtime resolves
 * comes from `QILIN_HOME`. The agent-config root is the exception that has to be
 * named explicitly, because it defaults to the shared `~/.agents` (or whatever
 * the hub inherited), and user skills and agent documents belong to one account.
 * The deployment home arrives by name so the roster layer can read the shared
 * account file; nothing else of the deployment's is exposed.
 *
 * Credential-shaped names do not cross either: a key the hub was launched with
 * authenticates the hub, and handing it to every account would bill one
 * account's requests to whoever started the deployment. A tenant reaches a
 * provider through its own credential record, or through an entry the
 * deployment layers for that tenant on purpose. The rule is the harness's one
 * credential heuristic; every other inherited name, including the deployment's
 * own `QILIN_*` policy, still crosses.
 * @param tenantDir - the tenant's own harness home.
 * @param deploymentHome - the shared deployment home holding the account roster.
 * The account this runtime serves is named too, so the document it hands the
 * browser can say whose storage the page may use.
 * @param base - the environment the hub itself runs with.
 * @param accountId - the account this runtime serves, or undefined for the
 * first-run runtime that serves no account yet.
 * @param usage - endpoint the runtime reports its account's token spend to, and
 * the token that endpoint accepts; absent when the deployment keeps no ledger.
 * @returns the environment mapping for the child process.
 */
export function tenantChildEnvironment(
  tenantDir: string,
  deploymentHome: string,
  base: NodeJS.ProcessEnv = process.env,
  accountId?: string,
  usage?: { readonly url: string; readonly token: string },
): NodeJS.ProcessEnv {
  const inherited: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(base)) {
    if (value === undefined || SENSITIVE_ENV_PATTERN.test(name)) continue
    inherited[name] = value
  }
  return {
    ...inherited,
    QILIN_HOME: tenantDir,
    ...accountId === undefined ? {} : { [ACCOUNT_VARIABLE]: accountId },
    [TENANT_VARIABLE]: '1',
    [DEPLOYMENT_HOME_VARIABLE]: deploymentHome,
    [AGENTS_HOME_VARIABLE]: join(tenantDir, 'agents'),
    ...usage === undefined ? {} : { [USAGE_URL_VARIABLE]: usage.url, [USAGE_TOKEN_VARIABLE]: usage.token },
  }
}

/** Addresses that only the machine itself reaches. */
export const LOOPBACK_HOSTS: readonly string[] = ['127.0.0.1', '::1', 'localhost']

/**
 * Marks the process as one account's runtime rather than the entry that serves
 * the public address. The supervisor sets it for every child it starts; a
 * deployment that starts a single-account runtime directly sets it too.
 */
export const TENANT_VARIABLE = 'QILIN_TENANT'

/**
 * Layer of the runtime a deployment uses before it has any account.
 *
 * That runtime reads and writes the same roster, and admits whoever the roster
 * holds: the product's own first-run form creates the first account, and the
 * hub then serves it from a runtime of its own.
 * @param secureCookies - whether the browser reaches this deployment over
 * TLS, so its account surface marks session cookies `Secure`.
 * @returns the layer document as YAML.
 */
export function bootstrapPatchYaml(registration: 'open' | 'closed' = 'open', secureCookies = false): string {
  return [
    '# First-run layer for a deployment with no accounts yet.',
    '# This runtime admits whoever the roster holds, so the product can create',
    '# the first account and, when the deployment accepts new accounts, the ones',
    '# after it; the hub then routes each of them to a runtime of its own.',
    '- id: accounts',
    '  config:',
    `    qilinHome: !!js process.env.${DEPLOYMENT_HOME_VARIABLE}`,
    `    registration: ${registration}`,
    ...secureCookies ? ['    sessionCookieSecure: true'] : [],
    '',
  ].join('\n')
}

/** Directory name of the runtime a deployment without accounts uses. */
export const BOOTSTRAP_DIRECTORY = '.bootstrap'

/**
 * One tenant's harness home under the deployment home.
 *
 * The name is one path segment — an account identity, or the first-run
 * directory — so a tenant home is always a sibling of every other one.
 * @param home - deployment home.
 * @param name - account identity or first-run directory name.
 * @returns the tenant's harness home.
 */
export function tenantDirectory(home: string, name: string): string {
  return join(home, 'tenants', name)
}

/**
 * Build one tenant's harness-home layer: the account roster it reads and the
 * single account it admits.
 *
 * The roster stays in the deployment home so one command manages every account,
 * while the tenant's own home holds everything else. The deployment home
 * arrives through the environment rather than as a literal, so a path with
 * quotes or a trailing backslash cannot change the document's meaning.
 * @param accountId - account identity this tenant serves.
 * @param secureCookies - whether the browser reaches this deployment over
 * TLS, so its account surface marks session cookies `Secure`.
 * @returns the layer document as YAML.
 * @throws Error when the identity is not usable as one tenant directory name.
 */
export function tenantPatchYaml(accountId: string, secureCookies = false): string {
  if (!isTenantIdentity(accountId)) {
    throw new Error(`qilin tenants: ${accountId} is not usable as a tenant directory name`)
  }
  return [
    `# Tenant harness-home layer for account ${accountId}.`,
    '# This runtime admits exactly that account and reads the deployment roster;',
    '# its plugins, model settings, credentials, sessions, and storages live in',
    '# this tenant home.',
    '- id: accounts',
    '  config:',
    `    qilinHome: !!js process.env.${DEPLOYMENT_HOME_VARIABLE}`,
    '    admittedAccounts:',
    `      - '${accountId}'`,
    '    registration: closed',
    ...secureCookies ? ['    sessionCookieSecure: true'] : [],
    '',
  ].join('\n')
}

/** One tenant's Web runtime, started on demand and reclaimed when idle. */
/**
 * What a deployment supervisor needs from one account's runtime: the handoff
 * clock, the lifecycle facts its status read reports, starting and stopping it,
 * and the origin to forward a browser request to.
 *
 * {@link TenantRuntime} is the process-spawning implementation. A caller that
 * owns the process boundary — a deployment embedding the supervisor, or a test
 * driving the routing, the cap, and the handoffs — supplies its own.
 */
export interface TenantHandle {
  /** Epoch milliseconds of the last browser handoff; idle reclamation measures it. */
  lastUsedAt: number
  /** Lifecycle and diagnostic facts the status read reports. */
  status(): TenantRuntimeStatus
  /** Start this runtime if it is not serving, resolving once it answers its URL. */
  ensure(): Promise<string>
  /** Stop it and wait until it is gone. */
  stop(): Promise<void>
  /** Origin to forward one browser request to, when it is serving. */
  proxyTarget(): string | undefined
}

export class TenantRuntime implements TenantHandle {
  private child: ChildProcess | undefined
  private exited: Promise<void> | undefined
  private launchUrl: string | undefined
  private state: TenantRuntimeState = 'stopped'
  private detail = ''
  private output = ''
  private starting: Promise<string> | undefined
  private consecutiveFailures = 0
  private retryAt: number | undefined
  private intentional = false

  /** Epoch milliseconds of the last browser handoff; idle reclamation measures it. */
  lastUsedAt = 0

  /** How many times this tenant's runtime has started. */
  starts = 0

  /**
   * @param options - the shared home, the account this runtime serves, and how to start it.
   */
  constructor(private readonly options: TenantRuntimeOptions) {}

  /**
   * Where the hub sends this runtime's traffic.
   *
   * The runtime's own URL carries a launch token, which the hub never spends:
   * every request keeps the path the browser asked for, so the application's
   * account gate answers it. Only the origin is a target.
   * @returns the runtime's origin, or undefined when it is not serving yet.
   */
  proxyTarget(): string | undefined {
    if (this.launchUrl === undefined) return undefined
    return new URL(this.launchUrl).origin
  }

  /** Absolute path of this tenant's harness-home layer. */
  get patchPath(): string {
    return join(this.tenantDir, 'cordis.patch.yml')
  }

  /**
   * This tenant's harness home: everything the runtime owns lives under it,
   * and the deployment home holds only the roster and these directories.
   */
  get tenantDir(): string {
    return tenantDirectory(this.options.home, this.options.directoryName ?? this.options.accountId)
  }

  /** What the hub's status read reports about this tenant. */
  status(): TenantRuntimeStatus {
    return {
      accountId: this.options.accountId,
      state: this.state,
      pid: this.child?.pid,
      origin: this.launchUrl === undefined ? undefined : new URL(this.launchUrl).origin,
      starts: this.starts,
      detail: this.detail,
      consecutiveFailures: this.consecutiveFailures,
      retryAt: this.retryAt,
    }
  }

  /**
   * Return this tenant's launch URL, starting the runtime when it is not serving.
   * @returns the launch-token URL of the running runtime.
   * @throws Error when the runtime did not become ready; the state then reports `failed`.
   */
  async ensure(): Promise<string> {
    this.lastUsedAt = Date.now()
    if (this.state === 'running' && this.launchUrl !== undefined) return this.launchUrl
    const retryAt = this.retryAt
    if (this.consecutiveFailures > 0 && retryAt !== undefined && Date.now() < retryAt) {
      throw new Error(`qilin tenants: the runtime for ${this.options.accountId} failed ${String(this.consecutiveFailures)} time(s) and is not retried before ${new Date(retryAt).toISOString()}: ${this.detail}`)
    }
    this.starting ??= this.start()
    try {
      return await this.starting
    } finally {
      this.starting = undefined
    }
  }

  /**
   * Count one failed start or one crash of a runtime that had been serving, and
   * schedule the earliest time the next attempt may run.
   * @param reason - what to report as the current detail.
   */
  private recordFailure(reason: string): void {
    this.detail = reason
    this.consecutiveFailures += 1
    const wait = Math.min(
      this.options.restartBackoffMilliseconds * 2 ** (this.consecutiveFailures - 1),
      BACKOFF_CEILING_MS,
    )
    this.retryAt = Date.now() + wait
  }

  /** Ask this tenant's runtime to exit, holding it to the shutdown deadline. */
  async stop(): Promise<void> {
    const child = this.child
    const exited = this.exited
    if (child === undefined || exited === undefined) {
      // A failed runtime stays failed until a start succeeds, so its detail and
      // retry time survive the stop that follows the failure.
      if (this.state !== 'failed') this.state = 'stopped'
      return
    }
    // A requested stop is not a crash, so it neither records a failure nor
    // delays the next start.
    this.intentional = true
    child.kill('SIGTERM')
    const killed = setTimeout(() => { child.kill('SIGKILL') }, STOP_DEADLINE_MS)
    try {
      await exited
    } finally {
      clearTimeout(killed)
    }
  }

  /** Start one child, wait for its URL, and keep its handles. */
  private async start(): Promise<string> {
    await mkdir(this.tenantDir, { recursive: true })
    await this.writePatch()
    this.state = 'starting'
    this.detail = ''
    this.output = ''
    this.launchUrl = undefined
    this.starts += 1

    // The entry runs under this process's own Node, exactly as the launcher
    // started it: spawning the entry itself works only when it is an executable
    // file, and a source launch's entry is a TypeScript module.
    const child = spawn(process.execPath, [
      ...resolveLoaderArguments(this.options.execArgv),
      this.options.binPath,
      ...tenantChildArguments({
        profile: this.options.profile,
        host: this.options.host ?? DEFAULT_TENANT_HOST,
        patches: this.options.patches,
        appArguments: this.options.appArguments,
      }),
    ], {
      cwd: this.tenantDir,
      env: {
        ...tenantChildEnvironment(
          this.tenantDir,
          this.options.home,
          process.env,
          // The first-run runtime serves no account yet, so its documents name none.
          this.options.bootstrap === true ? undefined : this.options.accountId,
          this.options.bootstrap === true ? undefined : this.options.usage,
        ),
        ...this.options.binPath.endsWith('.ts') ? { TSX_TSCONFIG_PATH: SOURCE_TSCONFIG_PATH } : {},
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const ready = Promise.withResolvers<string>()
    // Readiness is matched on complete lines of standard output alone. Standard
    // error is the runtime's diagnostics, and folding both streams into one
    // buffer lets an interleaved write land inside the line that carries the
    // URL, which would hold the start open until its deadline.
    let banner = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      banner += chunk
      const lines = banner.split('\n')
      banner = lines.pop() ?? ''
      for (const line of lines) {
        const found = READY_URL.exec(line)?.[1]
        if (found !== undefined) ready.resolve(found)
      }
    })
    // Only standard error is retained and forwarded: the standard output line
    // carries the launch token, and a supervisor's log is not where a capability
    // belongs.
    let pending = ''
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      this.output = `${this.output}${chunk}`.slice(-OUTPUT_LIMIT)
      pending += chunk
      const lines = pending.split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) {
        if (line.trim() !== '') this.options.log?.(line)
      }
    })
    const exited = Promise.withResolvers<void>()
    child.once('error', (error: Error) => {
      this.output = `${this.output}\nspawn failed: ${String(error)}`.slice(-OUTPUT_LIMIT)
    })
    child.once('close', (code) => {
      if (this.child !== child) return
      const crashed = this.launchUrl !== undefined && !this.intentional
      this.child = undefined
      this.launchUrl = undefined
      this.exited = undefined
      this.intentional = false
      this.state = crashed ? 'failed' : 'stopped'
      if (crashed) this.recordFailure(`the runtime for ${this.options.accountId} exited with code ${String(code)} after it was ready`)
      ready.reject(new Error(`qilin tenants: the runtime for ${this.options.accountId} exited before its URL\n${this.output.slice(-2000)}`))
      exited.resolve()
    })
    this.child = child
    this.exited = exited.promise

    const deadline = setTimeout(() => {
      ready.reject(new Error(`qilin tenants: the runtime for ${this.options.accountId} printed no URL within ${String(START_DEADLINE_MS)}ms\n${this.output}`))
    }, START_DEADLINE_MS)
    try {
      const url = await ready.promise
      this.launchUrl = url
      this.state = 'running'
      this.consecutiveFailures = 0
      this.retryAt = undefined
      this.detail = ''
      return url
    } catch (error) {
      this.state = 'failed'
      this.recordFailure(error instanceof Error ? error.message : String(error))
      await this.stop()
      throw error
    } finally {
      clearTimeout(deadline)
    }
  }

  /** Write this tenant's home layer when the file does not already hold it. */
  private async writePatch(): Promise<void> {
    const secureCookies = this.options.sessionCookieSecure === true
    const document = this.options.bootstrap === true
      ? bootstrapPatchYaml(this.options.registration ?? 'open', secureCookies)
      : tenantPatchYaml(this.options.accountId, secureCookies)
    const current = await readFile(this.patchPath, 'utf8').catch(() => undefined)
    if (current === document) return
    await writeFile(this.patchPath, document)
  }
}
