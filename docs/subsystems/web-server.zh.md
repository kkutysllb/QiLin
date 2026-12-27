# HTTP 服务器

[English](web-server.md) | 中文

[qilin-host-webserver](../../packages/host/webserver) 是 GUI Host 的浏览器 HTTP 载体：它是一个提供 `ctx.webServer` 的 `node:http` 插件，包含具名路由注册表、可选的 gzip 响应压缩、index.html 转换回调，以及一个可由插件认领的回退处理器。它不属于 agent loop（智能体循环），也不是能力 seam；它不了解任何 harness 概念。其他插件负责注册所有功能路由，包括 `/api` 桥接、插件 bundle 和 HMR（热模块替换）事件流（[分层说明](../../.agents/notes/implemented/architecture/2026-07-24-web-config-tree-boot-and-transport-layering.zh.md)）。该服务器只服务浏览器：Electron 通过 `file://` 加载已构建文件，并经 IPC 桥接发送 fetch 请求，不使用本服务器。

源码：[`packages/host/webserver/src/index.ts`](../../packages/host/webserver/src/index.ts)

## 路由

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

匹配顺序固定：先查 exact 表，再取最长匹配前缀，最后落到已注册的回退。注册顺序不携带任何面向请求的语义：具名路由在组合上互不相交，任何未被具名路由认领的请求都由回退席位应答；席位只有一个所有者，第二次注册会抛出异常。发布的 Web 组合用 [`qilin-host-frontend-static`](../../packages/host/frontend-static/src/index.ts) 认领席位，即遵循固定语义的 SPA dist 服务器：Connection 在读取每个配置 index 路径的 HTML 前完成认证——默认是 transport 的入口路径加 `/index.html`；配置的公开文档（站点根 `/` 的落地页，以及 `/login` 与 `/setup` 上的登录文档）在该门禁之前按自身字节提供，各自带 `<base href="/">` 锚点且都不运行 index 转换器；其他资产保持公开；非 GET/HEAD 返回 405，越出 dist 根目录的遍历返回 403，现有文件直接提供，缺失或不是文件的目标返回空的 404，未知扩展名按 octet-stream 发送。

## 配置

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

`host` 是一个具体接口字面量。回环字面量——`127/8` 内的任意地址、`::1`，或二者的映射形式——让服务器留在本机；其他任何字面量都会服务该地址所属的网络。未指定地址在装载期即被拒绝，因此「暴露所有接口」必须显式写出具体地址，而不是用通配符默认值。`tls` 给出 HTTPS 的证书链与私钥；省略时监听明文 HTTP。载体本身不拥有认证或 Origin 策略，因此绑定到非回环地址会暴露服务器，除非组合层提供这些控制。`compression` 默认为 `none`；随附的 Web 组合选择 gzip level 1、1024 字节阈值和 `listenOn: settle`，因此端口要等整棵树 settle、每个路由所有者注册完毕后才打开。随附的 `qilin web` 命令选择 loopback，通配地址由载体自身拒绝；其 Connection 插件为每个 Host API route 与 stream 提供 Host/Origin 校验和浏览器会话认证。其他组合自行拥有绑定与路由认证策略。dist 位置、index 路径与公开文档都是认领席位的前端插件的组装事实。

## 服务

`WebServer`（`ctx.webServer`）在激活时立即监听；监听失败（EADDRINUSE 等）会使初始化被拒绝，启动进程会报告失败的 fiber。`tls` 这一对文件在监听器绑定前读取一次，因此不可读、为空、非法或不匹配都会以同样方式拒绝初始化，而不会回落到 HTTP。`register(route)` 添加一条具名路由并返回其 disposer；注册归属于发起调用的 fiber，因此插件行被释放或 `apply` 失败时会回收该注册；重复的 `(kind, path)` 抛出异常并指明当前占用者，因为路由模式是组合层约定，冲突即配置错误；占用者 fiber 已被释放时则回收该注册。Gzip 在服务器内部包装符合条件且基于 socket 的响应，因此 route handler 继续直接持有 `ServerResponse`，服务也不新增响应写出 API。已有内容编码、`Cache-Control: no-transform`、范围响应、SSE、ZIP 与打包后的 `.gz` Worker 镜像均保持 identity 响应。`collectIndexInjections()` 经一次 `webserver/index-inject` emit 收集结构化 `IndexInjection` 行，`renderIndex(html)` 把它们渲染进成功的根路径和配置 index 响应，随后再按注册顺序应用原始的 `tapIndex(transform)` 逃生口转换；[qilin-client-modules](../../packages/client/modules) 以启动 manifest（元数据清单）行回应该事件。`port` 读取监听端口，包括 `config.port` 为 0 时操作系统分配的端口。

处理过程中抛出异常的请求（畸形的 % 转义撞上 `decodeURIComponent`、客户端在请求体中途断开）会记录为警告并应答 400（响应头已发出时则销毁 socket），绝不导致进程退出。dispose（资源释放）把 `close()` 与 `closeAllConnections()` 配对使用，因为处理器可能像 SSE（Server-Sent Events）那样保持响应打开，而这类连接永远不会自行结束；没有强制关闭，拆卸就会挂起。该包从不打印输出：URL 行归 shell 所有。逐包运维细节（含开发模式的 bundle 监视流水线）留在 [README](../../packages/host/webserver/README.zh.md) 中。

<!-- BEGIN GENERATED kylin-surface (gen-kylin-catalog.ts) — do not edit between markers -->

<a id="kylin-surface"></a>

## Cordis API

Generated from source by `scripts/gen-kylin-catalog.ts` (verified fresh by `pnpm run verify-kylin-catalog` in doc-sync; regenerate with `pnpm run gen-kylin-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../kylin-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [kylin-api/inherited.md](../kylin-api/inherited.md).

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

Types: [Principal](typert.zh.md)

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
