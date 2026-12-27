# HTTP Server

English | [中文](web-server.zh.md)

[qilin-host-webserver](../../packages/host/webserver) is the browser HTTP carrier for the GUI host: a single `node:http` plugin providing `ctx.webServer`, a named-route registry, optional gzip response compression, index.html transform callbacks, and one fallback handler that a plugin may claim. It is not part of the agent loop and not a capability seam; it knows no harness concepts, and another plugin registers every feature route, including the `/api` bridge, plugin bundles, and the HMR event stream ([layering note](../../.agents/notes/implemented/architecture/2026-07-24-web-config-tree-boot-and-transport-layering.md)). It serves browsers only: Electron loads the built files over `file://` and sends fetch requests through an IPC bridge instead of this server.

Source: [`packages/host/webserver/src/index.ts`](../../packages/host/webserver/src/index.ts)

## Routes

```ts type-equiv
/** Route match kind: 'exact' matches the pathname verbatim; 'prefix' p matches p and p/<anything>. */
type WebRouteKind = 'exact' | 'prefix'
```

```ts type-equiv
/** One named route registration. */
interface WebRoute {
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
```

Match order is fixed: exact table first, then longest matching prefix, then the registered fallback. Registration order carries no request-facing semantics — named routes are composed to be disjoint, and the fallback seat answers anything no named route claims; one owner only, a second registration throws. The shipped Web composition claims the seat with [`qilin-host-frontend-static`](../../packages/host/frontend-static/src/index.ts), the SPA dist server with locked semantics: Connection authenticates each configured index path — the transport's entry path plus `/index.html` by default — before its HTML is read; configured public documents (the landing page at `/` and the sign-in document at `/login` and `/setup`) ship as their own bytes before that gate, each under a `<base href="/">` anchor and none of them running index taps; other assets remain public; non-GET/HEAD is 405, traversal outside the dist root is 403, existing files are served directly, absent or non-file targets are empty 404 responses, and unknown extensions ship as octet-stream.

## Config

```ts type-equiv
/** Web server listen, TLS, and response-compression config. */
interface Config {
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
```

```ts type-equiv
/**
 * TLS material for the HTTPS listener: one certificate chain file and the
 * private key file it pairs with. Both hold PEM text and both resolve against
 * the process working directory.
 */
interface TlsConfig {
  /** Certificate chain file, leaf certificate first, PEM, no passphrase. */
  certFile: string
  /** Private key file for the chain's leaf certificate; unencrypted PEM. */
  keyFile: string
}
```

`host` names one interface literal. A loopback literal — any address in `127/8`, `::1`, or a mapped form of either — keeps the server on this machine; any other literal serves the network that address belongs to. The unspecified address is rejected at load, so exposing every interface takes a deliberate literal rather than a wildcard default. `tls` names the certificate chain and private key for HTTPS; without it the listener serves plain HTTP. The carrier itself owns no authentication or Origin policy, so a non-loopback bind exposes the server unless the composition supplies those controls. `compression` defaults to `none`; the shipped Web bundle selects gzip level 1 with a 1024-byte threshold and `listenOn: settle`, so the port opens only after the whole tree has settled and every route owner has registered. The shipped `qilin web` command selects loopback, and the carrier refuses the wildcard address; its Connection plugin supplies Host/Origin checks plus browser-session authentication for every Host API route and stream. Other compositions own their bind and route-authentication policy. The dist location, the index paths, and the public documents are assembly facts of the frontend plugin that claims the seat.

## The service

`WebServer` (`ctx.webServer`) listens immediately on activation; a listen failure (EADDRINUSE…) rejects initialization, and the boot process reports the failed fiber. The `tls` pair is read once before the listener binds, so an unreadable, empty, invalid, or mismatched pair rejects initialization the same way instead of falling back to HTTP. `register(route)` adds one named route and returns its disposer; the registration is owned by the calling fiber, so a plugin row's disposal or failed `apply` reclaims it, and a duplicate `(kind, path)` throws with the incumbent owner named because route patterns are a composition-level contract and a collision is a misconfiguration; an incumbent whose fiber is already disposed is reclaimed. Gzip wraps eligible socket-backed responses inside the server, so route handlers retain direct `ServerResponse` ownership and no response-writing API is added to the service. Existing content encodings, `Cache-Control: no-transform`, ranges, SSE, ZIP, and the packaged `.gz` Worker image remain identity responses. `collectIndexInjections()` gathers structured `IndexInjection` rows over one `webserver/index-inject` emit, and `renderIndex(html)` renders them into successful root and configured index responses before applying the raw `tapIndex(transform)` escape-hatch transforms in registration order; [qilin-client-modules](../../packages/client/modules) answers the event with the boot manifest rows. `port` reads the listening port, including the port assigned by the OS when `config.port` is 0.

A request whose handling throws (a malformed %-escape hitting `decodeURIComponent`, a client dropping mid-body) is logged as a warning and answered 400 — or the socket destroyed when headers are already out — never a process exit. Disposal pairs `close()` with `closeAllConnections()` because a handler may hold its response open (SSE) and such connections never end on their own; without the force-close, teardown would hang. The package never prints: the URL line belongs to the shell. Per-package operational detail, including the dev-mode bundle watch pipeline, stays in the [README](../../packages/host/webserver/README.md).

<!-- BEGIN GENERATED kylin-surface (gen-kylin-catalog.ts) — do not edit between markers -->

<a id="kylin-surface"></a>

## Cordis API

Generated from source by `scripts/gen-kylin-catalog.ts` (verified fresh by `pnpm run verify-kylin-catalog` in doc-sync; regenerate with `pnpm run gen-kylin-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../kylin-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [kylin-api/inherited.md](../kylin-api/inherited.md).

<a id="ctxconnection--hostconnectionhandle"></a>

### `ctx.connection` — `HostConnectionHandle`

Host `ctx.connection` members consumed by transport-independent adapters.

```ts cordis-catalog
/**
 * Compose exact Fetch routes and the shared-channel RPC interceptor.
 * @param channel - shared channel mounted by Connection.
 * @returns Fetch handler for trusted, authenticated requests.
 */
createSharedFetchHandler(channel: '/api'): ConnectionFetchHandler

/**
 * Apply Connection's Host/Origin checks and browser authentication to
 * another Web route.
 * @param request - request headers from the HTTP or upgrade request.
 * @returns rejection status, or undefined when the route may accept the request.
 */
requestRejection(request: ConnectionTrustRequest): ConnectionRequestRejection

/**
 * Admit an HTTP request against its signed browser or API credential and live Peer.
 * @param request - request headers from the HTTP or upgrade request.
 * @returns the credential's Peer, or the rejection status.
 */
admit(request: ConnectionTrustRequest): PeerAdmission

/**
 * Create an independent in-process Peer, disposed with the Context that read `ctx.connection`.
 * @param options - fixed principal and optional interaction participation (default `answer`).
 * @returns a new Peer distinct from every other Peer.
 */
createPeer(options: { readonly principal: Principal; readonly interactions?: 'answer' | 'none' }): PeerScope

/**
 * Claim a physical socket for an API Peer; browser sockets share their owner Peer.
 * @param request - authenticated upgrade request headers.
 * @returns the Peer and idempotent release, or 409 for duplicate API ownership.
 * The carrier releases on socket termination or failed upgrade; release removes
 * API admission synchronously without cancelling independent HTTP calls.
 */
admitConnection(request: ConnectionTrustRequest): ConnectionAdmission

/**
 * Authenticate one frontend index request, owning a token redirect or 401.
 * The cookie this mints is `Secure` when the mounted Web carrier serves TLS,
 * which only that listener's protocol decides.
 * @param request - root or configured-index HTTP request.
 * @param response - response owned when the result is false.
 * @returns true only when the frontend may serve index.html.
 */
authorizeIndex(request: ConnectionIndexRequest, response: ConnectionIndexResponse): boolean

/**
 * Add the fresh process token to an ordinary Web application URL.
 * @param baseUrl - clean canonical browser origin.
 * @param displayName - optional operator name carried into the device cookie for display.
 * @returns root URL accepted by {@link authorizeIndex} for initial login.
 */
authenticatedUrl(baseUrl: string, displayName?: string): string
```

Types: [Principal](typert.md)

Source: [`packages/client/connection/src/rpc.ts`](../../packages/client/connection/src/rpc.ts)

<a id="ctxthemeboot--themebootregistry"></a>

### `ctx.themeBoot` — `ThemeBootRegistry`

Registry of skin canvas colors for the pre-plugin interval. A skin provider's node half registers its palette here before the first index render; the bootstrap resolves the selected skin against it so first paint matches the user's palette instead of the platform canvas.

```ts cordis-catalog
/**
 * Register one skin's canvas colors, replacing an earlier registration.
 * @param id - skin id; the empty id is the platform palette selector, not a skin.
 * @param colors - background for each base palette.
 * @returns disposer removing exactly this registration; a no-op once the id was re-registered.
 */
register(id: string, colors: SkinBootColors): () => void

/**
 * Resolve the selected skin's canvas colors.
 * @param id - persisted skin selection.
 * @returns the registered colors, or {@link PLATFORM_BOOT_COLORS} for an unregistered or empty id.
 */
resolve(id: string): SkinBootColors
```

Source: [`packages/client/ui-theme/src/index.ts`](../../packages/client/ui-theme/src/index.ts)

<a id="ctxwebserver--webserver"></a>

### `ctx.webServer` — `WebServer`

The browser HTTP carrier service. `listenOn` (see Config) decides when the socket binds; `activate` binds during init, `settle` defers the bind past Loader settlement. Route registration order does not affect requests because configured named routes must be distinct, and the fallback handler answers anything not yet claimed during startup with 404 until its owner registers. A bind failure before init resolves rejects initialization, and the boot process reports the failed fiber.

```ts cordis-catalog
/**
 * Resolve once the socket is bound and `port` is readable; reject on bind
 * failure. Readiness consumers await this instead of reading `port` off a
 * settlement that merely STARTED the bind — the two raced on microtask
 * order, and the loser crashed or silently swallowed the URL line and the
 * browser handoff (issue #8).
 */
whenListened(): Promise<void>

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
register(route: WebRoute): () => void

/**
 * Register an exact-path HTTP upgrade route, owned by the calling fiber:
 * the route leaves the table when the returned disposer runs or that fiber
 * unloads. Duplicate paths throw and name the incumbent owner because one
 * socket can have only one protocol owner, unless the incumbent's fiber is
 * already disposed, which reclaims the stale entry.
 * @param route - pathname and handler owning negotiation plus socket use.
 * @returns the disposer removing the route.
 */
registerUpgrade(route: WebUpgradeRoute): () => void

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
registerFallback(handler: WebRoute['handler']): () => void

/**
 * Register a raw-HTML index transform, the escape hatch for markup no
 * {@link IndexInjection} row expresses: {@link renderIndex} applies taps in
 * registration order after rendering the structured rows.
 * @param transform - pure html-to-html function.
 * @returns the disposer removing the transform.
 */
tapIndex(transform: (html: string) => string): () => void

/**
 * The root URL local clients use to reach the bound listener: the protocol,
 * the {@link bindUrlHost} form of the bind address, and the listening port.
 * @returns the origin, for example `http://127.0.0.1:3080`.
 * @throws before `listen` binds a port, or when the bind address has no URL form.
 */
getOrigin(): string

/**
 * Run an index.html body through the registered taps in registration order
 * — called by the fallback owner on every index response it renders.
 * @param html - the raw index.html body.
 * @returns the transformed body.
 */
applyIndexTaps(html: string): string

/**
 * Gather the structured injection table: one `webserver/index-inject` emit,
 * every subscriber pushes its current rows. Fresh per call, so subscribers
 * read live state (module graph, theme preference) at emit time.
 * @returns rows in subscriber activation order.
 */
collectIndexInjections(): IndexInjection[]

/**
 * Render one index.html body: the structured injection table first, then
 * the raw `tapIndex` transforms over the result.
 * @param html - the raw index.html body.
 * @returns the transformed body.
 */
renderIndex(html: string): string
```

Source: [`packages/host/webserver/src/index.ts`](../../packages/host/webserver/src/index.ts)

<a id="connection-events"></a>

### `connection/*` events

<a id="connectionrequest--waterfall"></a>

#### `connection/request` — waterfall

Admit or wrap an authenticated shared API request, including body transfer. Existing requests continue when a listener refuses subsequent requests.

```ts cordis-catalog
/**
 * Admit or wrap an authenticated shared API request, including body transfer.
 * Existing requests continue when a listener refuses subsequent requests.
 * @param request - Authenticated incoming HTTP request.
 * @param response - Response owned until the delegated bridge settles.
 * @param next - Delegate to the next listener or the shared API bridge.
 * @mode waterfall
 */
'connection/request'(request: IncomingMessage, response: ServerResponse, next: () => Promise<void>): Promise<void>
```

Source: [`packages/client/connection/src/index.ts`](../../packages/client/connection/src/index.ts)

<a id="webserver-events"></a>

### `webserver/*` events

<a id="webserverauthorize--waterfall"></a>

#### `webserver/authorize` — waterfall

Answer one authenticated route's admission. Every listener either returns an admission or calls `next()`; when none answers, an `anonymous` policy admits and every other policy denies with 503 — a deployment composing no authorizer cannot silently open routes.

```ts cordis-catalog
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
```

Source: [`packages/host/webserver/src/index.ts`](../../packages/host/webserver/src/index.ts)

<a id="webserverindex-inject--emit"></a>

#### `webserver/index-inject` — emit

Collect the structured index injection table. Emitted on every index render and every worker boot-payload request; listeners push their current rows, so a row's data is read fresh at emit time.

```ts cordis-catalog
/**
 * Collect the structured index injection table. Emitted on every index
 * render and every worker boot-payload request; listeners push their
 * current rows, so a row's data is read fresh at emit time.
 * @param table - Mutable row table; listeners append in activation order.
 * @mode emit
 */
'webserver/index-inject'(table: IndexInjection[]): void
```

Source: [`packages/host/webserver/src/index.ts`](../../packages/host/webserver/src/index.ts)

<a id="webserverrequest--waterfall"></a>

#### `webserver/request` — waterfall

Handle an HTTP request before named-route and fallback dispatch.

```ts cordis-catalog
/**
 * Handle an HTTP request before named-route and fallback dispatch.
 * @param request - original incoming HTTP request.
 * @param response - response owned by the listener or its delegated handler.
 * @param next - dispatch to the next listener or the matching route.
 * @mode waterfall
 */
'webserver/request'(request: IncomingMessage, response: ServerResponse, next: () => Promise<void>): Promise<void>
```

Source: [`packages/host/webserver/src/index.ts`](../../packages/host/webserver/src/index.ts)
<!-- END GENERATED kylin-surface -->
