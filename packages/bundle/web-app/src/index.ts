/**
 * @qilin-agent/web-app — the browser-surface bundle's runtime glue plugin
 * plus the bundle patch (`cordis.patch.yml`, declared by the `qilin.bundle.patch`
 * manifest field). The plugin owns the browser-surface glue: it resolves
 * the built frontend dist (workspace knowledge of this bundle, never user
 * config), mounts the `frontend-static` fallback owner over it, registers the
 * harness-source and web-surface prompt sections, the bash-visible web runtime
 * variable, the process-token URL line, and the default-browser handoff. An
 * advertised `publicUrl` replaces the published root — the loopback URL
 * otherwise. The published URL is the listener's own bind address under the
 * active scheme, so an HTTPS listener is never advertised as plain HTTP and a
 * concrete bind is
 * reachable as printed. The
 * model and shell retain the clean URL. App command-line values arrive through
 * the `webStartup` service expressions in the bundle patch.
 * @module @qilin-agent/web-app
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { createRequire } from 'node:module'
import { isIP } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import { addHarnessSourceSection, auditStartupEntries } from '@qilin-agent/app-boot'
import type {} from '@qilin-agent/client-connection'
import * as FrontendStatic from '@qilin-agent/host-frontend-static'
import type { StaticDocument } from '@qilin-agent/host-frontend-static'
import { launchedThroughSsh, launchEnvironmentOf } from '@qilin-agent/launch-environment'
import { scrubbedParentEnv } from '@qilin-agent/subprocess'
import { parsePublicUrl } from './public-url.ts'
import type {} from '@qilin-agent/kylin-plugin-loader'
import { isLoopbackHost, normalizeBindAddress } from '@qilin-agent/host-webserver'
import type {} from '@qilin-agent/host-webserver'
import type {} from '@qilin-agent/shell-env'

/** Stable Cordis plugin name. */
export const name = 'web-app'

/** This qilin installation's root, from either this package's source or built entry. */
const SOURCE_ROOT = fileURLToPath(new URL('../../../..', import.meta.url))
const ANNOUNCED_ROOTS = new WeakSet<Context>()

/** Services required before the web runtime can mount. */
export const inject = ['webServer']

/** Plugin config: composed deployment settings plus per-invocation command-line values. */
export interface Config {
  /** Permit default-browser handoff after the Loader tree settles; an SSH launch suppresses it. */
  openBrowser: boolean
  /**
   * Canonical HTTP(S) root to advertise in the printed and opened URL,
   * `QILIN_WEB_URL`, and the web-surface orientation, e.g.
   * `https://app.example/ui/`, normalized to end in `/`. Advertisement only;
   * see [public deployments](../README.md#public-deployments). Absent or YAML
   * `null` advertises the loopback URL.
   */
  publicUrl?: string
  /** Product label prefixed to the startup URL line, the browser handoff line, and the launch-failure hint. */
  label: string
  /** Print the URL line on activation; a non-interactive layer can turn it off. */
  printUrl: boolean
  /**
   * Register the model-visible surface context (the `app:web-surface` prompt
   * section and the `QILIN_WEB_URL` bash variable). A one-shot non-interactive
   * layer can turn it off when its user is not in the GUI, so the
   * orientation text would be false.
   */
  surfaceContext: boolean
}

export const Config: z<Config> = z.object({
  label: z.string().default('qilin web'),
  openBrowser: z.boolean().default(true),
  printUrl: z.boolean().default(true),
  publicUrl: z.transform(z.string(), value => parsePublicUrl(value).href),
  surfaceContext: z.boolean().default(true),
})

/** Environment variable naming the advertised URL of this Web GUI. */
const QILIN_WEB_URL = 'QILIN_WEB_URL' as const

/**
 * Public documents of this bundle, served before the index gate: the site root
 * shows the landing page, and the two paths the account surface redirects a
 * browser to show the sign-in document. They are assembly facts of this bundle,
 * never user config — and the redirect targets must be listed here, because a
 * gate that sends a browser to a path this server does not answer lands it on a
 * 404. The application document itself is served at the transport's entry path
 * by the index default.
 */
const PUBLIC_DOCUMENTS: readonly StaticDocument[] = [
  { path: '/', file: 'landing.html' },
  { path: '/login', file: 'auth.html' },
  { path: '/setup', file: 'auth.html' },
]

const BROWSER_OPENER_MODULE = import.meta.resolve('open')

const BROWSER_OPENER_PROGRAM = `
try {
  const { default: open } = await import(${JSON.stringify(BROWSER_OPENER_MODULE)})
  const launcher = await open(process.argv[1])
  if (process.platform === 'win32') {
    // open resolves at PowerShell spawn; keep it referenced until that launcher hands the URL to Windows.
    const code = launcher.exitCode ?? await new Promise((resolve, reject) => {
      function onError(error) {
        launcher.off('close', onClose)
        reject(error)
      }
      function onClose(code) {
        launcher.off('error', onError)
        resolve(code)
      }
      launcher.ref()
      launcher.once('error', onError)
      launcher.once('close', onClose)
    })
    if (code !== 0) throw new Error('browser operating-system launcher exited with code ' + String(code))
  }
  process.exitCode = 0
} catch (error) {
  // The parent turns this exit into the manual-URL warning.
  console.error(error)
  process.exitCode = 1
}
`

/**
 * Bind address in a URL. Loopback addresses use their canonical address text,
 * so browsers treat them as local, trustworthy origins: a genuinely mapped
 * literal such as `::ffff:127.0.0.1` reads as `127.0.0.1`, and a dotted-quad
 * tail reads as the address it names, so `::0.0.0.1` reads as `::1` rather
 * than as `0.0.0.1`. Interface zone IDs cannot appear in a URL; only a
 * redundant loopback zone can be dropped.
 * @param host - webserver bind address.
 * @returns the zone-free URL host.
 * @throws when a non-loopback zone id leaves no address a URL can name.
 */
function advertisedBindHost(host: string): string {
  const zoneAt = host.indexOf('%')
  const bare = zoneAt === -1 ? host : host.slice(0, zoneAt)
  if (isLoopbackHost(bare)) return normalizeBindAddress(bare)
  if (zoneAt === -1) return host
  throw new Error(
    `web-app: bind address ${JSON.stringify(host)} carries an interface zone id, which no URL can express;`
    + ' bind the zone-free address browsers reach it through',
  )
}

/** Model-visible orientation and acceptance boundary for sessions created through `qilin web`. */
function webSurfacePrompt(webUrl: string): string {
  const updateContract = 'The client-plugin HMR receiver is active, but client-plugin changes reload without a refresh only while '
    + '`pnpm run dev:web` is also running from this same checkout to rebuild their bundles; verify that watcher before promising automatic updates. '
    + 'Every other change — the apps/web shell and plain packages — requires rebuilding the affected Web artifacts and verifying this existing URL after a page refresh. '
  return `You are interacting with the user through the QiLin Web GUI at ${webUrl}. `
    + 'When the user refers to "this page", "this GUI", or "this app" without naming another target, they mean this GUI. '
    + 'The browser provides no implicit DOM, route, or screenshot context. '
    + updateContract
    + 'Starting another server does not update this GUI. '
    + 'The apps/web Vite entry builds the shell but is not a standalone application because only qilin web injects window.__QILIN_BOOT__. '
    + 'Do not start a replacement server unless the user asks; if one is needed, use a managed background job and verify its exact URL.'
}

/** Resolve the canonical URL, in the active listener's scheme, from the active Web server. */
function localWebUrl(ctx: Context): string {
  const webServer = ctx.get('webServer')
  const port = webServer?.port
  if (webServer === undefined || port === undefined) throw new Error('web-app: webServer service missing while resolving Web runtime')
  const host = advertisedBindHost(webServer.host)
  return `${webServer.protocol}//${isIP(host) === 6 ? `[${host}]` : host}:${String(port)}`
}

/** The advertised root: the configured public URL, or the listener's own local URL. */
function appRootUrl(ctx: Context, publicUrl: string | undefined): string {
  if (publicUrl !== undefined) return publicUrl
  return localWebUrl(ctx)
}

/**
 * Dist location is workspace knowledge of this bundle: anchored on the
 * frontend package manifest, not configured. Existence is a request-time
 * concern — the fallback owner reads files per request, so a composition
 * whose page never reaches the fallback seat (the static worker preview
 * ships its own page and carries no dist) boots without one.
 */
function resolveDistIndex(): string {
  const require = createRequire(import.meta.url)
  try {
    return join(dirname(require.resolve('@qilin-agent/web-frontend/package.json')), 'dist', 'index.html')
  } catch {
    /* v8 ignore next 2 -- reachable only when the frontend package is absent from the checkout */
    throw new Error('web-app: @qilin-agent/web-frontend is not resolvable from this composition')
  }
}

/** Start the maintained platform opener without forwarding Harness credentials. */
function spawnBrowserLauncher(url: string): ChildProcess {
  return spawn(process.execPath, [
    '--input-type=module',
    '--eval', BROWSER_OPENER_PROGRAM,
    '--', url,
  ], {
    env: scrubbedParentEnv(),
    stdio: ['ignore', 'inherit', 'pipe'],
  })
}

/** Hand one URL to the operating system's default browser. */
async function openBrowser(url: string): Promise<void> {
  const launcher = spawnBrowserLauncher(url)
  let launcherStderr = ''
  launcher.stderr?.setEncoding('utf8')
  launcher.stderr?.on('data', (chunk: string) => { launcherStderr += chunk })
  await new Promise<void>((resolve, reject) => {
    function onError(error: Error): void {
      launcher.off('close', onClose)
      reject(error)
    }
    function onClose(code: number | null): void {
      launcher.off('error', onError)
      if (code !== 0) {
        const firstLine = launcherStderr.trim().split(/\r?\n/u)[0]
        const reason = firstLine === undefined || firstLine === ''
          ? `browser launcher exited with code ${String(code)}`
          : firstLine.replace(/^(?:[A-Za-z]*Error):\s*/u, '')
        reject(new Error(reason))
        return
      }
      if (launcherStderr !== '') process.stderr.write(launcherStderr)
      resolve()
    }
    launcher.once('error', onError)
    launcher.once('close', onClose)
  })
}

/** Test hooks for the built dist and native browser handoff; production never mutates them. */
export const internals: {
  resolveDistIndex: () => string
  openBrowser: (url: string) => Promise<void>
} = { resolveDistIndex, openBrowser }

/**
 * Mount the Web runtime: dist serving, surface prompt, the bash runtime
 * variable, the URL line, and the default-browser handoff.
 * @param ctx - plugin context carrying the webServer service.
 * @param config - validated {@link Config}.
 */
export function apply(ctx: Context, config: Config): void {
  // Fail the load, not every consumer, when the bind address has no URL form.
  advertisedBindHost(ctx.webServer.host)
  // The schema validates a present string; an explicit YAML `null` bypasses
  // the string transform and reaches here, meaning unset.
  const publicUrl = config.publicUrl ?? undefined
  // The printed URL belongs to this host. Under SSH, the operator reaches it
  // through a local forwarding address that this process cannot derive.
  const handoffBrowser = config.openBrowser && !launchedThroughSsh(launchEnvironmentOf(ctx))
  ctx.use(FrontendStatic, {
    distIndex: internals.resolveDistIndex(),
    documents: [...PUBLIC_DOCUMENTS],
  })
  if (config.surfaceContext) {
    ctx.inject(['systemPrompt'], (promptCtx) => {
      addHarnessSourceSection(promptCtx, SOURCE_ROOT)
      promptCtx.systemPrompt.section({
        name: 'app:web-surface',
        order: promptCtx.systemPrompt.getSectionOrder('WEB_SURFACE'),
        text: () => webSurfacePrompt(appRootUrl(promptCtx, publicUrl)),
      })
    })
    ctx.inject(['shellEnv'], (runtimeCtx) => {
      runtimeCtx.shellEnv.register({
        name: 'web-runtime',
        variables: {
          [QILIN_WEB_URL]: { description: 'Advertised URL of the QiLin Web GUI serving this session.' },
        },
        resolve: () => ({ [QILIN_WEB_URL]: appRootUrl(runtimeCtx, publicUrl) }),
      })
    })
  }
  if (config.printUrl || handoffBrowser) {
    ctx.inject(['connection'], (connectionCtx) => {
      const root = connectionCtx[Context.root]
      // The injected server remains accessible while dependents delay our disposer.
      const stopping = (): boolean => connectionCtx.fiber.signal.aborted || !ctx.fiber.isLive || !root.fiber.isLive
      // The URL line and browser handoff are readiness signals: supervisors RPC
      // as soon as they observe the line, while a browser requests the page as
      // soon as it opens. Neither may run while sibling rows such as the /api
      // route owner are still mounting. Await Loader settlement first; a
      // hand-built tree without a Loader is already the complete tree.
      const announceReady = (): void => {
        if (stopping() || ANNOUNCED_ROOTS.has(root)) return
        // The launcher can withdraw the server value while the audit is pending.
        const server = connectionCtx.get('webServer')
        if (connectionCtx.get('connection') === undefined) return
        if (publicUrl === undefined && server === undefined) return
        const webUrl = appRootUrl(connectionCtx, publicUrl)
        const authenticatedUrl = connectionCtx.connection.authenticatedUrl(webUrl)
        ANNOUNCED_ROOTS.add(root)
        if (config.printUrl) {
          console.log(`${config.label}: ${authenticatedUrl}`)
        }
        if (handoffBrowser) {
          console.log(`${config.label}: opening the default browser; pass --no-open to disable`)
          void internals.openBrowser(authenticatedUrl).catch((error: unknown) => {
            const reason = error instanceof Error ? error.message : String(error)
            console.error(`web-app: could not open the default browser because ${reason}; use the ${config.label} URL printed at startup`)
          })
        }
      }
      // This row's own activation can precede a sibling failure. The app owns
      // readiness by waiting for its Loader tree and then the bound socket,
      // or announces once the socket binds in a hand-built tree without
      // Loader. Awaiting `whenListened()` matters under `listenOn: 'settle'`:
      // settlement only STARTS the bind, so reading `port` straight off the
      // settlement raced the bind on microtask order — the loser threw
      // "webServer service missing" and the silent catch swallowed the URL
      // line, the browser handoff, and the only error (issue #8).
      const webServer = connectionCtx.get('webServer')
      const settled = connectionCtx.get('loader')?.await()
      const announceWhenBound = async (): Promise<void> => {
        if (stopping()) return
        await auditStartupEntries(root, 'qilin web', () => {})
        // The tree can be disposed while the boot was in flight (early
        // SIGTERM); a URL line or browser tab for a dead server would only
        // mislead, and reading torn-down services would turn a clean shutdown
        // into a crash.
        if (stopping()
          || connectionCtx.get('webServer') === undefined
          || connectionCtx.get('connection') === undefined) return
        await connectionCtx.get('webServer')?.whenListened()
        announceReady()
      }
      const reportReadinessFailure = (error: unknown): void => {
        // Boot owns activation diagnostics, but readiness is this row's own
        // promise — its failure must name its cause, never vanish.
        const reason = error instanceof Error ? error.message : String(error)
        console.error(`${config.label}: startup readiness failed: ${reason}`)
      }
      if (settled === undefined) {
        if (webServer === undefined) announceReady()
        else void webServer.whenListened().then(() => { announceReady() }).catch(reportReadinessFailure)
      } else {
        void settled.then(() => announceWhenBound()).catch(reportReadinessFailure)
      }
    })
  }
}
