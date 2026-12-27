/**
 * @qilin-agent/host-webserver — node:http route registration — node:https
 * when `tls` names a certificate and key — with optional
 * gzip, index injection, and one fallback seat. It knows no harness concepts
 * and serves no files; the composing application owns dist serving. Electron
 * uses file:// plus IPC instead, and this package never prints the URL.
 * Route handlers retain direct response ownership.
 */

import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse, Server } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { isIP, type AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import type { Duplex } from 'node:stream'
import { Context, Service, type Fiber } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import compressionMiddleware from 'compression'
import ipaddr from 'ipaddr.js'
import Negotiator from 'negotiator'
import { renderIndexInjections, type IndexInjection } from './injections.ts'

export { renderIndexInjections } from './injections.ts'
export type { IndexInjection, IndexInjectionPlacement } from './injections.ts'

declare module '@qilin-agent/kylin' {
  interface Context {
    webServer: WebServer
  }
  interface Events {
    /**
     * Collect the structured index injection table. Emitted on every index
     * render and every worker boot-payload request; listeners push their
     * current rows, so a row's data is read fresh at emit time.
     * @param table - Mutable row table; listeners append in activation order.
     * @mode emit
     */
    'webserver/index-inject'(table: IndexInjection[]): void
    /**
     * Handle an HTTP request before named-route and fallback dispatch.
     * @param request - original incoming HTTP request.
     * @param response - response owned by the listener or its delegated handler.
     * @param next - dispatch to the next listener or the matching route.
     * @mode waterfall
     */
    'webserver/request'(request: IncomingMessage, response: ServerResponse, next: () => Promise<void>): Promise<void>
    /**
     * Answer one authenticated route's admission. Every listener either
     * returns an admission or calls `next()`; when none answers, an
     * `anonymous` policy admits and every other policy denies with 503 —
     * a deployment composing no authorizer cannot silently open routes.
     * @param request - request facts the policy and fence decisions read.
     * @param policy - the route's resolved auth policy.
     * @param next - delegate to later listeners; resolves to no admission.
     * @mode waterfall
     */
    'webserver/authorize'(request: WebAuthRequest, policy: WebAuthPolicy, next: () => Promise<WebAdmission | undefined>): Promise<WebAdmission | undefined>
  }
}

/** Route match kind: 'exact' matches the pathname verbatim; 'prefix' p matches p and p/<anything>. */
export type WebRouteKind = 'exact' | 'prefix'

/** How a route admits requests: open to everyone, authenticated only, or closed. */
export type WebAuthPolicy = 'anonymous' | 'required' | 'deny'

/** A static policy or a per-request classifier answering the policy. */
export type WebAuthenticationRule = WebAuthPolicy | ((request: WebAuthRequest) => WebAuthPolicy)

/** The request facts an auth rule and the `webserver/authorize` waterfall read. */
export interface WebAuthRequest {
  readonly method: string
  readonly url: URL
  readonly headers: IncomingMessage['headers']
}

/** First authorization decision; `deny` names the pre-handler response status. */
export type WebAdmission = { kind: 'allow' } | { kind: 'deny'; status: 401 | 403 | 503 }

/** One named route registration. */
export interface WebRoute {
  kind: WebRouteKind
  /** Absolute pathname, no trailing slash. */
  path: string
  /** Owns the full response lifecycle (may hold the response open, e.g. SSE). */
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
  /**
   * Admission gate run before the handler; omitted routes keep the
   * historical unauthenticated dispatch. The `webserver/authorize`
   * waterfall answers the gate; see its JSDoc for the unanswered default.
   */
  auth?: WebAuthenticationRule
}

/** One exact-path HTTP upgrade registration. */
export interface WebUpgradeRoute {
  /** Absolute pathname, no trailing slash. */
  path: string
  /** Owns protocol negotiation and the upgraded socket after dispatch. */
  handler: (req: IncomingMessage, socket: Duplex, head: Buffer) => void | Promise<void>
}

/**
 * TLS material for the HTTPS listener: one certificate chain file and the
 * private key file it pairs with. Both hold PEM text and both resolve against
 * the process working directory.
 */
export interface TlsConfig {
  /** Certificate chain file, leaf certificate first, PEM, no passphrase. */
  certFile: string
  /** Private key file for the chain's leaf certificate; unencrypted PEM. */
  keyFile: string
}

/** Web server listen, TLS, and response-compression config. */
export interface Config {
  /**
   * Listen address: a concrete IPv4 or IPv6 literal of one local interface.
   * A loopback literal (any address in 127/8, `::1`, or a mapped form of
   * either) keeps the server on this machine; any other literal serves the
   * network that address belongs to, over plain HTTP unless `tls` is set. The
   * unspecified address — IPv4 any, IPv6 any, and the IPv4-mapped forms of
   * IPv4 any — is rejected at load: it would expose the port on every
   * interface at once.
   */
  host: string
  /** Listen port; zero requests an OS-assigned port. */
  port: number
  /**
   * Serve HTTPS with this certificate and key instead of plain HTTP. Both files
   * are read once, before the listener binds: an unreadable or empty file,
   * invalid PEM, or a key that does not match the certificate rejects
   * initialization rather than falling back to HTTP. Omitted listens over
   * plain HTTP.
   */
  tls?: TlsConfig
  /** Response compression for socket-backed HTTP requests. @default 'none' */
  compression?: 'none' | 'gzip'
  /** Gzip DEFLATE level from 0 through 9. @default 1 */
  compressionLevel?: number
  /** Minimum known response length eligible for gzip; unknown-length streams are eligible. @default 1024 */
  compressionThresholdBytes?: number
  /**
   * When the socket binds. `activate` binds during init: the port exists as
   * soon as the row runs, and requests for routes that later rows register
   * answer 404 until then. `settle` binds once the whole Loader tree has
   * settled, so the first external connection sees the complete route set;
   * route owners still mount against the idle server, because init resolves
   * before they run. A `settle` profile must read `port` only after
   * `whenListened()` resolves — settlement itself only starts the bind.
   * @default 'activate'
   */
  listenOn?: 'activate' | 'settle'
}

const DEFAULT_COMPRESSION = 'none' as const
const DEFAULT_COMPRESSION_LEVEL = 1
const DEFAULT_COMPRESSION_THRESHOLD_BYTES = 1024
const DEFAULT_LISTEN_ON = 'activate' as const

/**
 * Request-header budget, above Node's 16 KiB default. A boot request carries the
 * combo URL naming every client plugin (bounded at 3 KiB by `client-modules`)
 * plus the cookies the browser holds for this host, and a browser on a
 * development machine accumulates cookies from every other local application;
 * the default cap answers such a request with 431 and the client never boots.
 */
const MAX_HEADER_BYTES = 64 * 1024

interface ResolvedConfig extends Config {
  compression: 'none' | 'gzip'
  compressionLevel: number
  compressionThresholdBytes: number
}

type NodeMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
) => void

/** One registration's owning fiber and its diagnostic label. */
interface RegistrationOwner {
  /** Diagnostic label built from the registering fiber at registration time. */
  label: string
  /** The owning fiber; `uid === null` means it was disposed before its cleanup settled. */
  fiber: Fiber
}

/** One stored registration: its route or handler and the fiber that owns it. */
interface RegistrationClaim<T> {
  /** Route object or fallback handler at the table key. */
  value: T
  /** Registering fiber, retained for diagnostics and dead-owner reclamation. */
  owner: RegistrationOwner
}

/**
 * Name the fiber that owns one registration, for duplicate diagnostics: the
 * Loader entry id when the fiber runs an entry, the plugin runtime name, and
 * the fiber id.
 * @param fiber - the fiber whose effect holds the registration.
 * @returns a one-clause owner description without surrounding parentheses.
 */
function ownerName(fiber: Fiber): string {
  // The Loader augments Fiber with its entry; reading it structurally keeps
  // this package independent of the Loader's types.
  const entry = (fiber as { entry?: { id?: unknown } }).entry
  const entryId = typeof entry?.id === 'string' ? entry.id : undefined
  const plugin = fiber.runtime?.name
  const parts: string[] = []
  if (entryId !== undefined) parts.push(`entry "${entryId}"`)
  if (plugin !== undefined) parts.push(`plugin "${plugin}"`)
  if (parts.length === 0) parts.push('an unnamed source')
  parts.push(`fiber #${String(fiber.uid)}`)
  return parts.join(', ')
}

/** Dotted-quad tail of the IPv6 mixed notation: `::0.0.0.1`, `1:2:3:4:5:6:127.0.0.1`. */
const IPV4_TAIL = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

/**
 * Rewrite a dotted-quad tail as the two hex groups holding the same bytes.
 * ipaddr.js reads an all-zero prefix plus a quad (`::0.0.0.1`) as the IPv4-mapped
 * form `::ffff:0:1`, while `getaddrinfo` — and so `listen` — reads that tail as
 * the low 32 bits of the address itself, which makes `::0.0.0.1` the loopback
 * literal `::1`. Parsing the rewritten text keeps the parsed value equal to the
 * value the socket binds.
 */
function withHexTail(host: string): string {
  const tail = IPV4_TAIL.exec(host)
  if (tail === null) return host
  const [, head = '', a = '', b = '', c = '', d = ''] = tail
  const high = ((Number(a) << 8) | Number(b)).toString(16)
  const low = ((Number(c) << 8) | Number(d)).toString(16)
  return `${head}${high}:${low}`
}

/**
 * Parse a concrete IP literal, normalizing IPv4-mapped IPv6 to IPv4.
 * `node:net` decides what a value must look like for `listen` to accept it, and
 * a trailing `%zone` (a local interface selector, never address text) comes off
 * before parsing; the value handed to `listen` keeps its zone.
 */
function parseIpLiteral(host: string): ipaddr.IPv4 | ipaddr.IPv6 | undefined {
  if (isIP(host) === 0) return undefined
  const zoneAt = host.indexOf('%')
  const parsed = ipaddr.parse(withHexTail(zoneAt === -1 ? host : host.slice(0, zoneAt)))
  return parsed instanceof ipaddr.IPv6 && parsed.isIPv4MappedAddress() ? parsed.toIPv4Address() : parsed
}

/** Rejection for a bind address that is no concrete IP literal. */
function notLiteralError(value: string): Error {
  return new Error(`webserver: host ${JSON.stringify(value)} is not a concrete IPv4 or IPv6 address literal`)
}

/** ipaddr's IPv4 unspecified range covers all of 0/8; only the all-zero address binds every interface. */
function isWildcardAddress(parsed: ipaddr.IPv4 | ipaddr.IPv6): boolean {
  const parts = parsed instanceof ipaddr.IPv4 ? parsed.octets : parsed.parts
  return parts.every(part => part === 0)
}

/**
 * Whether a bind address requests every interface at once.
 * @param host - bind address from configuration.
 * @returns true for IPv4 any, IPv6 any, and an IPv4-mapped form of IPv4 any.
 */
export function isWildcardHost(host: string): boolean {
  const parsed = parseIpLiteral(host)
  return parsed !== undefined && isWildcardAddress(parsed)
}

/**
 * Whether a bind address names the local loopback authority.
 * @param host - bind address from configuration.
 * @returns true for any address in 127/8, `::1`, and their IPv4-mapped forms.
 */
export function isLoopbackHost(host: string): boolean {
  const parsed = parseIpLiteral(host)
  return parsed !== undefined && parsed.range() === 'loopback'
}

/**
 * Canonical text of the address a bind literal names: IPv4 and IPv4-mapped
 * literals read as dotted quad, every other literal as its compressed IPv6
 * value. The text names the address `listen` binds, so `::0.0.0.1` reads as
 * `::1`. A `%zone` selects an interface and never appears in the text.
 * @param host - concrete IPv4 or IPv6 literal, with or without a zone.
 * @returns the address text, ready to be a URL host.
 * @throws when `host` is no concrete IPv4 or IPv6 address literal.
 */
export function normalizeBindAddress(host: string): string {
  const parsed = parseIpLiteral(host)
  if (parsed === undefined) throw notLiteralError(host)
  return parsed.toString()
}

/**
 * The URL host form of a bind address. Loopback addresses use their canonical
 * text, so browsers treat them as local, trustworthy origins: a mapped literal
 * such as `::ffff:127.0.0.1` reads as `127.0.0.1`, and `::0.0.0.1` reads as
 * `::1`. A redundant loopback zone is dropped; other addresses keep their text,
 * and IPv6 text is bracketed.
 * @param host - concrete IPv4 or IPv6 bind literal.
 * @returns the URL host, or `undefined` when a non-loopback interface zone id makes the address inexpressible in a URL.
 */
export function bindUrlHost(host: string): string | undefined {
  const zoneAt = host.indexOf('%')
  const bare = zoneAt === -1 ? host : host.slice(0, zoneAt)
  if (!isLoopbackHost(bare) && zoneAt !== -1) return undefined
  const text = isLoopbackHost(bare) ? normalizeBindAddress(bare) : host
  return isIP(text) === 6 ? `[${text}]` : text
}
function createGzipMiddleware(config: ResolvedConfig): NodeMiddleware {
  // `compression` is typed for Express, but its runtime uses only the
  // node:http request and response members supplied here.
  const middleware = compressionMiddleware({
    level: config.compressionLevel,
    threshold: config.compressionThresholdBytes,
    filter(request, response) {
      if (response.getHeader('content-range') !== undefined) return false
      const contentType = response.getHeader('content-type')
      if (typeof contentType === 'string' && contentType.toLowerCase().startsWith('text/event-stream')) return false
      return compressionMiddleware.filter(request, response)
    },
  }) as unknown as NodeMiddleware

  return (req, res, next) => {
    // The Web Worker tunnel has no socket and transfers identity bytes.
    if ((res as { socket?: unknown }).socket === undefined) {
      next()
      return
    }
    const encoding = new Negotiator(req).encoding(['gzip', 'identity'])
    const gzipRequest = Object.create(req) as IncomingMessage
    Object.defineProperty(gzipRequest, 'headers', {
      value: { ...req.headers, 'accept-encoding': encoding === 'gzip' ? 'gzip' : 'identity' },
    })
    middleware(gzipRequest, res, next)
  }
}

/**
 * Read one TLS material file for activation. The error names the config field
 * and the resolved path; empty content is rejected here because node:tls
 * silently accepts it, which would bind a listener that can never complete a
 * handshake.
 * @param field - the config field being read, for the diagnostic.
 * @param path - absolute path to read.
 * @returns the file's text.
 */
async function readTlsFile(field: 'certFile' | 'keyFile', path: string): Promise<string> {
  let content: string
  try {
    content = await readFile(path, 'utf8')
  } catch (error) {
    throw new Error(`webserver: cannot read tls.${field} ${path}: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (content.trim().length === 0) {
    throw new Error(`webserver: tls.${field} ${path} is empty`)
  }
  return content
}

/**
 * The browser HTTP carrier service. `listenOn` (see {@link Config}) decides
 * when the socket binds; `activate` binds during init, `settle` defers the
 * bind past Loader settlement. Route registration order does not affect
 * requests because configured named routes must be distinct, and the fallback
 * handler answers anything not yet claimed during startup with 404 until its
 * owner registers. A bind failure before init resolves rejects
 * initialization, and the boot process reports the failed fiber.
 */
export class WebServer extends Service {
  static Config: z<Config> = z.object({
    host: z.transform(z.string(), (value) => {
      const parsed = parseIpLiteral(value)
      if (parsed === undefined) throw notLiteralError(value)
      if (isWildcardAddress(parsed)) {
        throw new Error(`webserver: host ${JSON.stringify(value)} is an unspecified (wildcard) address, which is not supported: binding every interface would expose remote code execution to the network; bind one concrete IPv4 or IPv6 address of a local interface instead`)
      }
      return value
    }).required(),
    port: z.natural().max(65535).required(),
    // An omitted object must not become `{}` and fail the required pair fields.
    tls: z.object({
      certFile: z.string().required(),
      keyFile: z.string().required(),
    }).default(undefined as never),
    compression: z.union([z.const('none'), z.const('gzip')]).default(DEFAULT_COMPRESSION),
    compressionLevel: z.number().step(1).min(0).max(9).default(DEFAULT_COMPRESSION_LEVEL),
    compressionThresholdBytes: z.natural().default(DEFAULT_COMPRESSION_THRESHOLD_BYTES),
    listenOn: z.union([z.const('activate'), z.const('settle')]).default(DEFAULT_LISTEN_ON),
  })

  private readonly exact = new Map<string, RegistrationClaim<WebRoute>>()
  private readonly prefixes = new Map<string, RegistrationClaim<WebRoute>>()
  private readonly upgrades = new Map<string, RegistrationClaim<WebUpgradeRoute>>()
  private readonly upgradedSockets = new Set<Duplex>()
  /**
   * Raw connections of a TLS listener, held until they close. A TLS connection
   * joins closeAllConnections()'s table only once its handshake completes, so a
   * socket still handshaking — or one whose peer never sends a ClientHello —
   * would otherwise keep `close()` waiting on the TLS handshake timeout. Empty
   * for the plain listener, whose connections closeAllConnections() reaches.
   */
  private readonly tlsConnections = new Set<Duplex>()
  private readonly indexTaps: ((html: string) => string)[] = []
  private fallback: RegistrationClaim<WebRoute['handler']> | undefined
  private server!: Server
  private listenedPort!: number
  private readonly gzip: NodeMiddleware | undefined
  private readonly tlsConfig: TlsConfig | undefined
  private listened: Promise<void>
  private listenedResolve: (() => void) | undefined
  private listenedReject: ((error: Error) => void) | undefined

  constructor(ctx: Context, private config: Config) {
    super(ctx, 'webServer')
    const resolved = config as ResolvedConfig
    // Schemastery passes an explicit `tls: null` through; only a real object serves TLS.
    this.tlsConfig = resolved.tls ?? undefined
    this.gzip = resolved.compression === 'gzip' ? createGzipMiddleware(resolved) : undefined
    this.listened = new Promise<void>((resolve, reject) => {
      this.listenedResolve = resolve
      this.listenedReject = reject
    })
    // A bind failure with no readiness consumer must not surface as an
    // unhandled rejection; consumers awaiting whenListened() still see it.
    this.listened.catch(() => {})
  }

  /** The listening port (the OS-assigned value when config.port is 0). */
  get port(): number {
    return this.listenedPort
  }

  /**
   * Resolve once the socket is bound and `port` is readable; reject on bind
   * failure. Readiness consumers await this instead of reading `port` off a
   * settlement that merely STARTED the bind — the two raced on microtask
   * order, and the loser crashed or silently swallowed the URL line and the
   * browser handoff (issue #8).
   */
  whenListened(): Promise<void> {
    return this.listened
  }

  /** The configured bind address (one concrete local interface). */
  get host(): Config['host'] {
    return this.config.host
  }

  /**
   * The protocol the listener speaks: `'https:'` when `tls` is configured. The
   * value follows configuration, never a socket or a request header, so a
   * consumer reads it before any request and no proxy can change it.
   */
  get protocol(): 'http:' | 'https:' {
    return this.tlsConfig === undefined ? 'http:' : 'https:'
  }

  /**
   * Register a named route, owned by the calling fiber: the route leaves the
   * table when the returned disposer runs or that fiber unloads, including a
   * plugin that throws after registering. Duplicate (kind, path) throws and
   * names the incumbent owner — route patterns are a composition-level
   * contract, so a collision is a misconfiguration — unless the incumbent's
   * fiber is already disposed, which reclaims the stale entry.
   * @param route - kind, path, and the owning handler.
   * @returns the disposer removing the route.
   */
  register(route: WebRoute): () => void {
    const table = route.kind === 'exact' ? this.exact : this.prefixes
    return this.claim(table, route.path, route,
      `webServer.register(${route.kind} ${JSON.stringify(route.path)})`,
      () => `duplicate ${route.kind} route ${JSON.stringify(route.path)}`)
  }

  /**
   * Register an exact-path HTTP upgrade route, owned by the calling fiber:
   * the route leaves the table when the returned disposer runs or that fiber
   * unloads. Duplicate paths throw and name the incumbent owner because one
   * socket can have only one protocol owner, unless the incumbent's fiber is
   * already disposed, which reclaims the stale entry.
   * @param route - pathname and handler owning negotiation plus socket use.
   * @returns the disposer removing the route.
   */
  registerUpgrade(route: WebUpgradeRoute): () => void {
    return this.claim(this.upgrades, route.path, route,
      `webServer.registerUpgrade(${JSON.stringify(route.path)})`,
      () => `duplicate upgrade route ${JSON.stringify(route.path)}`)
  }

  /**
   * Claim the fallback seat: the handler answering every request no named
   * route matches (the SPA dist server in the shipped Web composition), owned
   * by the calling fiber and released with its disposer or on unload. One
   * owner only — a second registration throws and names the incumbent because
   * two fallbacks cannot compose, unless the incumbent's fiber is already
   * disposed, which reclaims the stale seat.
   * @param handler - owns the full response lifecycle of unmatched requests.
   * @returns the disposer releasing the seat.
   */
  registerFallback(handler: WebRoute['handler']): () => void {
    // Same caller-fiber binding as claim().
    const dispose = this.ctx.effect(() => {
      const incumbent = this.fallback
      if (incumbent !== undefined && incumbent.owner.fiber.uid !== null) {
        throw new Error(`webserver: fallback already registered (owned by ${incumbent.owner.label})`)
      }
      // A disposed owner's queued cleanup cannot reclaim the seat, so the new
      // claim replaces it; the superseded disposer checks claim identity.
      const claim: RegistrationClaim<WebRoute['handler']> = {
        value: handler,
        owner: { label: ownerName(this.ctx.fiber), fiber: this.ctx.fiber },
      }
      this.fallback = claim
      return () => {
        if (this.fallback === claim) this.fallback = undefined
      }
    }, 'webServer.registerFallback()')
    return () => void dispose()
  }

  /**
   * Add a table entry under the calling fiber's effect, so disposal of the
   * effect or unload of that fiber removes it. The owner label survives on the
   * entry for duplicate diagnostics.
   * @param table - exact, prefix, or upgrade route table.
   * @param path - registration key within the table.
   * @param value - route stored at the key.
   * @param label - effect label for fiber diagnostics.
   * @param conflict - duplicate diagnostic phrase naming kind and path.
   * @returns the effect disposer removing the entry.
   */
  private claim<T>(
    table: Map<string, RegistrationClaim<T>>,
    path: string,
    value: T,
    label: string,
    conflict: () => string,
  ): () => void {
    // The traceable service proxy resolves `this.ctx` to the calling context,
    // so this effect and its cleanup belong to the registering fiber.
    const dispose = this.ctx.effect(() => {
      const incumbent = table.get(path)
      // A disposed owner's queued cleanup can no longer reclaim the entry, so
      // a replacement replaces it; the old disposer checks claim identity.
      if (incumbent !== undefined && incumbent.owner.fiber.uid !== null) {
        throw new Error(`webserver: ${conflict()} (owned by ${incumbent.owner.label})`)
      }
      const claim: RegistrationClaim<T> = {
        value,
        owner: { label: ownerName(this.ctx.fiber), fiber: this.ctx.fiber },
      }
      table.set(path, claim)
      return () => {
        if (table.get(path) === claim) table.delete(path)
      }
    }, label)
    return () => void dispose()
  }

  /**
   * Register a raw-HTML index transform, the escape hatch for markup no
   * {@link IndexInjection} row expresses: {@link renderIndex} applies taps in
   * registration order after rendering the structured rows.
   * @param transform - pure html-to-html function.
   * @returns the disposer removing the transform.
   */
  tapIndex(transform: (html: string) => string): () => void {
    this.indexTaps.push(transform)
    return () => {
      const at = this.indexTaps.indexOf(transform)
      if (at !== -1) this.indexTaps.splice(at, 1)
    }
  }

  /**
   * The root URL local clients use to reach the bound listener: the protocol,
   * the {@link bindUrlHost} form of the bind address, and the listening port.
   * @returns the origin, for example `http://127.0.0.1:3080`.
   * @throws before `listen` binds a port, or when the bind address has no URL form.
   */
  getOrigin(): string {
    const host = bindUrlHost(this.config.host)
    if (host === undefined) {
      throw new Error(`webserver: bind address ${JSON.stringify(this.config.host)} carries an interface zone id, which no URL can express`)
    }
    if (this.listenedPort === undefined) throw new Error('webserver: origin read before the listener bound a port')
    return `${this.protocol}//${host}:${String(this.listenedPort)}`
  }

  /**
   * Resolve one route's auth rule against the request facts, then ask the
   * `webserver/authorize` waterfall for the admission decision.
   */
  private async authorize(req: IncomingMessage, auth: WebAuthenticationRule): Promise<WebAdmission> {
    const request: WebAuthRequest = {
      method: req.method ?? 'GET',
      url: new URL(req.url ?? '/', 'http://x'),
      headers: req.headers,
    }
    const policy = typeof auth === 'function' ? auth(request) : auth
    if (policy === 'deny') return { kind: 'deny', status: 403 }
    const admission = await this.ctx.waterfall(
      this, 'webserver/authorize', request, policy,
      () => Promise.resolve<WebAdmission | undefined>(undefined),
    )
    return admission ?? (policy === 'anonymous' ? { kind: 'allow' } : { kind: 'deny', status: 503 })
  }

  /** Listen; resolves once the socket is bound (rejection = FAILED fiber). */
  async [Service.init](): Promise<void> {
    const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
      /* v8 ignore next -- `?? '/'` arm: node:http always sets url on server
      requests; the field is only optional on the client-side IncomingMessage type */
      const rawPath = new URL(req.url ?? '/', 'http://x').pathname
      const route = this.match(rawPath)
      if (route !== undefined) {
        if (route.auth !== undefined) {
          const admission = await this.authorize(req, route.auth)
          if (admission.kind === 'deny') {
            res.writeHead(admission.status)
            res.end(admission.status === 401 ? 'unauthorized' : admission.status === 503 ? 'authentication unavailable' : 'forbidden')
            return
          }
        }
        await route.handler(req, res)
        return
      }
      const fallback = this.fallback?.value
      if (fallback === undefined) {
        res.writeHead(404)
        res.end()
        return
      }
      await fallback(req, res)
    }
    // Last-resort guard: handle() rejecting would otherwise be an unhandled
    // rejection killing the process on one malformed request (bad %-escape,
    // client dropping mid-body). Per-request failures log and answer 400 —
    // never a process exit.
    const listener = (req: IncomingMessage, res: ServerResponse): void => {
      const next = (): void => {
        const dispatch = async (): Promise<void> => { await this.ctx.waterfall(this, 'webserver/request', req, res, () => handle(req, res)) }
        void dispatch().catch((err: unknown) => {
          this.ctx.logger.warn(err instanceof Error ? err : new Error(String(err)))
          if (res.headersSent) {
            res.destroy()
            return
          }
          res.writeHead(400)
          res.end()
        })
      }
      if (this.gzip === undefined) next()
      else this.gzip(req, res, next)
    }
    const tls = this.tlsConfig
    if (tls === undefined) {
      this.server = createServer({ maxHeaderSize: MAX_HEADER_BYTES }, listener)
    } else {
      const certFile = resolve(tls.certFile)
      const keyFile = resolve(tls.keyFile)
      const [cert, key] = await Promise.all([
        readTlsFile('certFile', certFile),
        readTlsFile('keyFile', keyFile),
      ])
      try {
        this.server = createSecureServer({ cert, key, maxHeaderSize: MAX_HEADER_BYTES }, listener)
      } catch (error) {
        throw new Error(`webserver: tls.certFile ${certFile} and tls.keyFile ${keyFile} are not a usable certificate and key pair: ${error instanceof Error ? error.message : String(error)}`)
      }
      this.server.on('connection', (socket) => {
        this.tlsConnections.add(socket)
        socket.once('close', () => { this.tlsConnections.delete(socket) })
      })
    }
    this.server.on('upgrade', (req, socket, head) => {
      const onError = (error: Error): void => {
        this.ctx.logger.warn(error)
        socket.destroy()
      }
      socket.on('error', onError)
      socket.once('close', () => {
        socket.off('error', onError)
        this.upgradedSockets.delete(socket)
      })
      let claim: RegistrationClaim<WebUpgradeRoute> | undefined
      try {
        /* v8 ignore next -- node:http always sets url on server requests. */
        claim = this.upgrades.get(new URL(req.url ?? '/', 'http://x').pathname)
      } catch (error) {
        this.ctx.logger.warn(error instanceof Error ? error : new Error(String(error)))
        socket.destroy()
        return
      }
      if (claim === undefined) {
        socket.destroy()
        return
      }
      this.upgradedSockets.add(socket)
      try {
        Promise.resolve(claim.value.handler(req, socket, head)).catch((error: unknown) => {
          this.ctx.logger.warn(error instanceof Error ? error : new Error(String(error)))
          socket.destroy()
        })
      } catch (error) {
        this.ctx.logger.warn(error instanceof Error ? error : new Error(String(error)))
        socket.destroy()
      }
    })

    // Teardown owns the server from creation, so a dispose racing a deferred
    // bind still closes it. Node does not include upgraded sockets in
    // closeAllConnections(), and a TLS connection joins that table only after
    // its handshake. The service owns both kinds with the other connections, so
    // it tracks and destroys them explicitly.
    this.ctx.effect(() => async () => {
      const serverClosed = new Promise<void>((resolve) => {
        this.server.close(() => { resolve() })
      })
      this.server.closeAllConnections()
      const socketsClosed = [...this.upgradedSockets, ...this.tlsConnections].map(socket => new Promise<void>((resolve) => {
        socket.once('close', () => { resolve() })
        socket.destroy()
      }))
      await Promise.all([serverClosed, ...socketsClosed])
    }, 'webServer.listen')

    if (this.config.listenOn === 'settle') {
      // Fail loud while init can still reject: probe the bind, so a port
      // taken meanwhile fails the fiber exactly like `activate` would. A bind
      // lost after settlement (a race against another process) logs instead —
      // the fiber is already live and the URL line reports the dead port.
      await this.probeBind()
      // The Loader declares `loader.await()` as the tree's settlement promise
      // (vendor/loader); a hand-built tree without one is already complete.
      // Read it structurally: importing the loader's types would pull the
      // frozen vendored source into this program's compilation.
      const loader = this.ctx.get('loader') as { await(): Promise<void> } | undefined
      const settled = loader?.await() ?? Promise.resolve()
      void settled.then(() => this.bind()).catch((error: unknown) => {
        this.ctx.logger.error(error instanceof Error ? error : new Error(String(error)))
      })
      return
    }
    await this.bind()
  }

  /** Pre-flight one bind on the configured address and release it immediately. */
  private probeBind(): Promise<void> {
    const probe = createServer()
    return new Promise<void>((resolve, reject) => {
      probe.once('error', reject)
      probe.listen(this.config.port, this.config.host, () => {
        probe.close((error) => {
          if (error !== undefined) reject(error)
          else resolve()
        })
      })
    })
  }

  /** Bind the socket and record the OS-assigned port. */
  private bind(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const fail = (error: Error): void => {
        this.listenedReject?.(error)
        reject(error)
      }
      this.server.once('error', fail)
      this.server.listen(this.config.port, this.config.host, () => {
        this.server.off('error', fail)
        this.server.on('error', (err) => { this.ctx.logger.error(err) })
        this.listenedPort = (this.server.address() as AddressInfo).port
        this.listenedResolve?.()
        resolve()
      })
    })
  }

  /** Longest-prefix-wins over the prefix table after an exact-table miss. */
  private match(pathname: string): WebRoute | undefined {
    const exact = this.exact.get(pathname)?.value
    if (exact !== undefined) return exact
    let best: WebRoute | undefined
    let bestLength = -1
    for (const [prefix, claim] of this.prefixes) {
      if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) continue
      if (prefix.length > bestLength) {
        best = claim.value
        bestLength = prefix.length
      }
    }
    return best
  }

  /**
   * Run an index.html body through the registered taps in registration order
   * — called by the fallback owner on every index response it renders.
   * @param html - the raw index.html body.
   * @returns the transformed body.
   */
  applyIndexTaps(html: string): string {
    let out = html
    for (const transform of this.indexTaps) out = transform(out)
    return out
  }

  /**
   * Gather the structured injection table: one `webserver/index-inject` emit,
   * every subscriber pushes its current rows. Fresh per call, so subscribers
   * read live state (module graph, theme preference) at emit time.
   * @returns rows in subscriber activation order.
   */
  collectIndexInjections(): IndexInjection[] {
    const table: IndexInjection[] = []
    this.ctx.emit('webserver/index-inject', table)
    return table
  }

  /**
   * Render one index.html body: the structured injection table first, then
   * the raw `tapIndex` transforms over the result.
   * @param html - the raw index.html body.
   * @returns the transformed body.
   */
  renderIndex(html: string): string {
    return this.applyIndexTaps(renderIndexInjections(html, this.collectIndexInjections()))
  }
}

export default WebServer
