<!-- 由 scripts/gen-config-catalog.ts 生成——请勿手工编辑。
     运行 `pnpm run gen-config-catalog` 重新生成。 -->

# 插件配置目录

[English](config-catalog.md) | 中文

每个 `config:` 块均可由 `cordis.yml` 条目设置：针对每个可加载的 harness 包，原样列出其 `apply` 函数或服务构造函数接收的配置声明（包括 JSDoc），并附上所有引用类型——包内类型直接粘贴，其他类型则提供链接。粘贴的内容是插件声明的完整配置类型——运行时 schema 有意排除的字段是仅供运行时使用的 seam（其自身的 JSDoc 会如此说明），不能通过 `cordis.yml` 设置。这是以**部署**为轴的参考文档——插件作者所依据的连接方式请参阅各[子系统页面](subsystems/core.zh.md)中的生成 `kylin-surface` 区域，面向模型的工具 schema 请参阅[工具目录](tool-catalog.zh.md)，而 [subsystems/](subsystems/core.zh.md) 则记录了这些声明所引用的类型。

本文件的两种语言版本都由源代码（`scripts/gen-config-catalog.ts`）生成，并通过 `pnpm run verify-config-catalog`（`doc-sync` 的一部分）验证新鲜度——请勿手工编辑。声明块使用 `ts config-catalog` 围栏（doc-typecheck 会跳过它，因为单独引用导入项的声明无法独立编译）。生成器还会将运行时 schemastery schema 与粘贴的声明进行交叉核对——每个经 schema 验证的键（包括嵌套键）都必须能在声明的配置类型中找到——因此，粘贴内容无法隐藏加载器接受的字段。

每个包的条目用三个标识符标注：`inject` 列出插件注入的服务键，其 `cordis.yml` 树还必须加载这些服务的提供者；`refs` 列出声明引用、但未粘贴在此处的类型；`source` 链接到声明配置的源文件。范围限定为 harness 层级（`packages/`）；配置树还可能加载的 vendored cordis 插件（`hmr`、控制台日志记录器等）固定为上游源代码（参见 [vendoring policy](../vendor/README.md)），未收录于此目录。

<!-- BEGIN GENERATED config-catalog:@qilin-agent/accounts-local -->
<a id="qilin-agentaccounts-local"></a>

## `@qilin-agent/accounts-local`

- `inject`: `connection`
- `source`: [`packages/identity/accounts-local/src/index.ts:49`](../packages/identity/accounts-local/src/index.ts)

```ts config-catalog
/** Plugin config: the account surface's deployment choices. */
export interface Config {
  /**
   * Require an account session for every gated index document and every
   * `/api` request. A disabled gate leaves the endpoints mounted and returns
   * the launch-token authentication of the transport in its place.
   * @default true
   */
  enabled?: boolean
  /**
   * Whether an anonymous visitor may create an additional account. An open
   * registration lets anyone who can reach this server use the harness, so a
   * deployment binding beyond loopback closes it.
   * @default 'open'
   */
  registration?: 'open' | 'closed'
  /** Absolute browser-session lifetime in days. @default 7 */
  sessionMaxAgeDays?: number
  /**
   * Failed sign-ins one authority may accumulate for the same identifier before
   * further attempts are refused with `429` and `Retry-After`. One runtime
   * serves one account, so this is that account's limit.
   * @default 10
   */
  loginMaxAttempts?: number
  /**
   * Window in seconds that a failed sign-in counts toward that refusal, and the
   * wait a refused caller is told to take. @default 900
   */
  loginAttemptWindowSeconds?: number
  /**
   * Mark the session cookie `Secure`, so a browser returns it only over TLS.
   * A deployment whose public address terminates TLS sets this, even though the
   * runtime behind that address speaks HTTP.
   * @default false
   */
  sessionCookieSecure?: boolean
  /** Explicit harness home; omitted follows `QILIN_HOME`, then `~/.qilin`. */
  qilinHome?: string
  /**
   * Account identities this deployment admits: sign-in and every already-issued
   * session are refused for an account the list does not name.
   * @default every account in the harness home's account file
   */
  admittedAccounts?: string[] | undefined
}
```
<!-- END GENERATED config-catalog:@qilin-agent/accounts-local -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/acp -->
<a id="qilin-agentacp"></a>

## `@qilin-agent/acp`

- `inject`: `agents` · `llm` · `sessionPersistence` · `sessions`
- `refs`: `Stream` (`@agentclientprotocol/sdk`)
- `source`: [`packages/acp/acp/src/index.ts:75`](../packages/acp/acp/src/index.ts)

```ts config-catalog
/** Plugin config: the provider/model selection used for each ACP-created agent. */
export interface AcpConfig {
  /** Provider route for created agents. */
  provider?: string
  /** Model name for created agents. */
  model?: string
  /** Maximum summaries returned by one session/list page. */
  sessionListPageSize?: number
  /** Runtime-only transport override; production uses stdio. */
  stream?: Stream
}
```
<!-- END GENERATED config-catalog:@qilin-agent/acp -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/agent-default-model -->
<a id="qilin-agentagent-default-model"></a>

## `@qilin-agent/agent-default-model`

- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/core/agent-default-model/src/index.ts:24`](../packages/core/agent-default-model/src/index.ts)

```ts config-catalog
/** Default model selection supplied by plugin configuration. */
export interface Config {
  /** Registered provider route. */
  provider: Volatile<string>
  /** Provider-owned model id. */
  model: Volatile<string>
  /** Adapter-owned reasoning effort; omission follows the provider default. */
  reasoningEffort: Volatile<string | undefined>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/agent-default-model -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/agent-instructions -->
<a id="qilin-agentagent-instructions"></a>

## `@qilin-agent/agent-instructions`

- `inject`: `sessionProjections`
- `source`: [`packages/context/agent-instructions/src/config.ts:18`](../packages/context/agent-instructions/src/config.ts)

```ts config-catalog
/** User-facing workspace instruction loader configuration. */
export interface Config {
  /** Harness home containing the first user-global `AGENTS.md`; defaults to `$QILIN_HOME` or `~/.qilin`. */
  qilinHome?: string
  /** Shared agents root containing the second user-global `AGENTS.md`; defaults to `$QILIN_AGENTS_HOME` or `~/.agents`. */
  agentsHome?: string
  /** Directory entries that identify the project root while walking upward from the session cwd. */
  projectRootMarkers?: string[]
  /** UTF-8 byte cap for one rendered baseline or dynamic batch; non-positive or non-finite disables loading. */
  maxBytes: number
  /** Maximum UTF-8 bytes read from one instruction file; larger files are ignored. */
  maxSourceBytes?: number
  /**
   * Ordered same-directory project candidates; every existing file loads, with
   * per-directory trimmed-content duplicates collapsed to the earliest candidate.
   */
  instructionFileCandidates?: string[]
  /**
   * Ordered same-directory local-overlay candidates loaded after the base files
   * under the same per-directory trimmed-content dedup; empty disables the overlay.
   */
  localInstructionFileCandidates?: string[]
}
```
<!-- END GENERATED config-catalog:@qilin-agent/agent-instructions -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/agent-loop -->
<a id="qilin-agentagent-loop"></a>

## `@qilin-agent/agent-loop`

- `inject`: `agents` · `sessions` · `llm` · `tools` · `systemPrompt` · `sessionProjections`
- `refs`: [`AgentOptions`](subsystems/core.zh.md) · [`SessionId`](subsystems/core.zh.md) · `Volatile` (`@qilin-agent/cosmokit`)
- `source`: [`packages/core/agent-loop/src/index.ts:298`](../packages/core/agent-loop/src/index.ts)

```ts config-catalog
/** Agent-loop plugin configuration. */
export interface Config {
  /**
   * Maximum parallel-safe calls in flight per agent step. `1` is serial;
   * omission defaults to {@link DEFAULT_MAX_PARALLEL_TOOL_CALLS}.
   */
  maxParallelToolCalls: Volatile<number>
  /** Agents created or resumed at plugin startup. */
  agents: (AgentOptions & {
    /** Stable config label used in logs and as the fresh combined-id prefix. */
    id: string
    /** Optional stable identity; remounts resume its materialized history, while first use creates it fresh. */
    sessionId?: SessionId
    /** Optional workspace for a fresh session. */
    cwd?: string
    /** Persisted session to resume instead of creating a fresh session. */
    resumeSessionId?: SessionId
  })[]
}
```
<!-- END GENERATED config-catalog:@qilin-agent/agent-loop -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/agent-presets -->
<a id="qilin-agentagent-presets"></a>

## `@qilin-agent/agent-presets`

- `inject`: `loader` · `sessionProjections`
- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/preset/agent-presets/src/preset.ts:54`](../packages/preset/agent-presets/src/preset.ts)

```ts config-catalog
/** Plugin config: which preset is the default, and where presets live. */
export interface Config {
  /** Preset id mounted when a caller names none. Missing at mount time fails loud. */
  default: Volatile<string>
  /** Scanned roots in precedence order; an earlier root wins a duplicate id. */
  roots: PresetRoot[]
  /**
   * Prepend this package's bundled shipped presets as a `system` root, before
   * every configured root, so the shipped set always mounts and wins a
   * duplicate id. The default survives a whole-`config` patch replacement;
   * only an explicit `false` — a deployment supplying purely its own presets,
   * or an embedder using the roster as bare machinery — drops the set.
   */
  includeShippedRoot: boolean
  /**
   * Append the harness home's `USER_PRESET_DIR` as a `user` root, after every
   * configured root. False mounts a roster without the derived writable root.
   */
  includeUserRoot: boolean
}

/** One directory scanned for preset subdirectories. */
export interface PresetRoot {
  /** Directory holding one subdirectory per preset; a leading `~` expands. */
  path: string
  /** Trust recorded on every preset discovered under this root. */
  trust: PresetTrust
}

/**
 * Where a preset's composition came from. A `system` preset ships with the
 * deployment; a `user` preset was authored locally, by a person or by an
 * agent, and therefore carries the same trust as shell access.
 */
export type PresetTrust = 'system' | 'user'
```
<!-- END GENERATED config-catalog:@qilin-agent/agent-presets -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/agent-team -->
<a id="qilin-agentagent-team"></a>

## `@qilin-agent/agent-team`

- `inject`: `agents` · `sessions` · `sessionPersistence` · `sessionProjections` · `subagents`
- `source`: [`packages/team/agent-team/src/index.ts:42`](../packages/team/agent-team/src/index.ts)

```ts config-catalog
/** Plain options for direct construction or live settings supplied by Cordis. */
export type TeamServiceConfig = Config | ReturnType<typeof TeamService.Config>

/** Team-service deployment limits. */
export interface Config {
  /**
   * Enable new startup roots that carry no saved selection, before their first step; defaults to false.
   * Resumes retain saved mode; Settings writes replace the value live.
   */
  readonly defaultEnabled?: boolean
  /** Maximum immutable teammate names retained by one Team. */
  readonly maxMembers?: number
  /** Maximum non-deleted tasks retained by one Team. */
  readonly maxTasks?: number
  /** Maximum UTF-8 bytes in one complete sender-framed delivery. */
  readonly maxMessageBytes?: number
  /** Maximum milliseconds for shared operation settlement and for each Team child drain. */
  readonly disposalTimeoutMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/agent-team -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/agent-tool-presentation -->
<a id="qilin-agentagent-tool-presentation"></a>

## `@qilin-agent/agent-tool-presentation`

- `inject`: `tools`
- `refs`: [`ToolPresentationMode`](subsystems/tools.zh.md)
- `source`: [`packages/core/agent-tool-presentation/src/index.ts:43`](../packages/core/agent-tool-presentation/src/index.ts)

```ts config-catalog
/** Plugin config. */
export interface Config {
  /**
   * The form this agent's model sees. `native` sends every visible schema,
   * `coding` sends only `run_code` plus a generated SDK.
   * Required rather than defaulted: the deployment default is what a preset
   * without this row already gets, so an omitted value would mean the row was
   * composed for nothing.
   */
  mode: ToolPresentationMode
}
```
<!-- END GENERATED config-catalog:@qilin-agent/agent-tool-presentation -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/api-gateway -->
<a id="qilin-agentapi-gateway"></a>

## `@qilin-agent/api-gateway`

- `inject`: `typert` · `remoteAccess`
- `source`: [`packages/api/gateway/src/index.ts:154`](../packages/api/gateway/src/index.ts)

```ts config-catalog
/** Gateway transport configuration. */
export interface Config {
  /** WebSocket Ping interval from 1 through 2,147,483,647 milliseconds. @default 2000 */
  readonly websocketHeartbeatIntervalMs?: number
  /** Buffered uplink frame bytes one logical stream may hold before it fails with `gateway/uplink-overflow`. @default 262144 */
  readonly streamInboxBytes?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/api-gateway -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/api-job-controller -->
<a id="qilin-agentapi-job-controller"></a>

## `@qilin-agent/api-job-controller`

- `inject`: `jobs` · `typert`
- `source`: [`packages/api/job-controller/src/index.ts:35`](../packages/api/job-controller/src/index.ts)

```ts config-catalog
/** Job Controller deployment policy. */
export interface Config {
  /** Coalescing window after a registry commit before the next rows or output read, in milliseconds (default 100). */
  readonly observeFlushMs?: number
  /** Soft byte budget per observation output frame (default 65536); one larger chunk ships whole. */
  readonly observeMaxFrameBytes?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/api-job-controller -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/api-session-controller -->
<a id="qilin-agentapi-session-controller"></a>

## `@qilin-agent/api-session-controller`

- `inject`: `agentDefaultModel` · `agents` · `attachments` · `fileUploads` · `fs` · `llm` · `sessions` · `sessionProjections` · `sessionQuery` · `typert` · `workspaceRegistry`
- `source`: [`packages/api/session-controller/src/index.ts:100`](../packages/api/session-controller/src/index.ts)

```ts config-catalog
/** Session Controller deployment policy. */
export interface Config {
  /** Override platform desktop-opener detection. */
  readonly nativeOpen?: boolean
  /** Maximum own-event records one sidechat snapshot returns. */
  readonly sidechatMaxSnapshotEvents?: number
  /** Maximum UTF-16 code units one sidechat prompt text accepts. */
  readonly sidechatMaxPromptChars?: number
  /** Positive integral milliseconds of list work before yielding between complete rows. */
  readonly listWorkSliceMs?: number
  /** Maximum hits requested per expanded continuation window in `session/searchStream`. Defaults to 100. */
  readonly searchExpandedLimit?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/api-session-controller -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/api-settings-controller -->
<a id="qilin-agentapi-settings-controller"></a>

## `@qilin-agent/api-settings-controller`

- `source`: [`packages/api/settings-controller/src/index.ts:36`](../packages/api/settings-controller/src/index.ts)

```ts config-catalog
/** Native document-opening policy. */
export interface Config {
  /** Override platform desktop-opener detection. */
  readonly nativeOpen?: boolean
}
```
<!-- END GENERATED config-catalog:@qilin-agent/api-settings-controller -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/api-terminal-controller -->
<a id="qilin-agentapi-terminal-controller"></a>

## `@qilin-agent/api-terminal-controller`

- `inject`: `subprocess` · `sandboxPolicy` · `typert`
- `source`: [`packages/api/terminal-controller/src/index.ts:26`](../packages/api/terminal-controller/src/index.ts)

```ts config-catalog
/** Deployment limits and an optional shell profile. */
export interface Config {
  /** Explicit shell profile; omission uses the execution environment's default shell. */
  readonly shell?: {
    /** Executable path or PATH name, verified by the subprocess provider. */
    path: string
    /** User-visible profile name. */
    name: string
    /** Arguments passed to the interactive shell. */
    args: string[]
  } | undefined
  /** Executable names or paths checked for the new-terminal shell selector. */
  readonly shellCandidates: string[]
  /** Maximum retained terminals and pending allocations per Session. */
  readonly maxTerminals: number
  /** Maximum terminal width in columns. */
  readonly maxCols: number
  /** Maximum terminal height in rows. */
  readonly maxRows: number
  /** Screen history rows retained for reconnecting clients. */
  readonly scrollback: number
  /** Maximum queued UTF-8 frame bytes per output follower before disconnection. */
  readonly maxBufferedBytes: number
  /** Maximum UTF-8 bytes in one input request. */
  readonly maxInputBytes: number
  /** Provider process-termination grace period in milliseconds. */
  readonly disposeGraceMs: number
  /** Continuous confirmed idle time without window holds before reclamation; zero disables reclamation. */
  readonly unattendedTimeoutMs: number
  /** Interval between unattended shell and process observations. */
  readonly activityPollIntervalMs: number
  /** Delay before retrying failed owned terminal cleanup. */
  readonly cleanupRetryMs: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/api-terminal-controller -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/api-workspace-controller -->
<a id="qilin-agentapi-workspace-controller"></a>

## `@qilin-agent/api-workspace-controller`

- `inject`: `typert` · `workspaceRegistry`
- `source`: [`packages/api/workspace-controller/src/index.ts:50`](../packages/api/workspace-controller/src/index.ts)

```ts config-catalog
/** Workspace directory policy for the Host account. */
export interface Config {
  /**
   * Fully qualified Windows path of the directory that an application update replaces as a whole; only the
   * installed Windows application has one. A request to create a Workspace in it or below it, or to add such a
   * directory to an environment, is refused as `workspace/installation-directory` until the request accepts that
   * location; an already registered Workspace still resolves, and a directory an environment already holds
   * stays. Omitted, no path is refused for this reason.
   */
  installationDirectory?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/api-workspace-controller -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/api-workspace-files -->
<a id="qilin-agentapi-workspace-files"></a>

## `@qilin-agent/api-workspace-files`

- `inject`: `fs` · `sandboxPolicy` · `sessions` · `typert`
- `source`: [`packages/api/workspace-files/src/index.ts:93`](../packages/api/workspace-files/src/index.ts)

```ts config-catalog
/** Deployment caps on one page or one listing. */
export interface Config {
  /**
   * Inclusive byte cap on one page's text and on one byte window.
   *
   * A page above this fails; it is not shortened, because a silently cut page
   * reads as the whole page. A byte window asking for more is refused the same
   * way. The file itself has no size cap: a caller pages through it.
   */
  readonly maxBytes: number
  /** Inclusive byte cap on a complete-file read; larger files are refused, never truncated. */
  readonly maxFileBytes: number
  /** Default and largest page size in lines; a request asking for more is refused. */
  readonly maxLines: number
  /** Cap on returned directory entries; the rest is dropped and reported cut. */
  readonly maxEntries: number
  /** Cap on returned filename-search matches; the walk stops at this many and reports the cut. */
  readonly maxSearchMatches: number
  /** Cap on directory entries one filename search visits; past it the walk reports the cut. */
  readonly maxSearchVisited: number
  /**
   * Directory basenames a filename search neither matches nor descends into.
   *
   * Version-control and dependency stores plus build outputs carry generated
   * names that crowd out project files, so the default skips them; a workspace
   * that keeps sources in one of them narrows the list here.
   */
  readonly searchExcludedDirectories: string[]
}
```
<!-- END GENERATED config-catalog:@qilin-agent/api-workspace-files -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/api-workspace-git -->
<a id="qilin-agentapi-workspace-git"></a>

## `@qilin-agent/api-workspace-git`

- `source`: [`packages/api/workspace-git/src/index.ts:37`](../packages/api/workspace-git/src/index.ts)

```ts config-catalog
/** Deployment knobs on the git and gh binaries, the spawn timeouts, and the answer caps. */
export interface Config {
  /** Git executable spawned for every repository call. */
  readonly gitBin: string
  /** gh executable spawned for every pull-request call. */
  readonly ghBin: string
  /** Timeout on one content or mutation command; a command past it is killed and reported as command-failed. */
  readonly timeoutMs: number
  /** Timeout on one repository-discovery command (`rev-parse` and upstream resolution). */
  readonly discoveryTimeoutMs: number
  /** Timeout on one `gh` call; gh talks to the GitHub API and is slower than local git. */
  readonly ghTimeoutMs: number
  /** Inclusive byte cap on one diff; a larger diff fails with too-large, never shortened. */
  readonly maxDiffBytes: number
  /** Character cap on the stderr one command failure carries. */
  readonly maxStderrChars: number
  /** Cap on returned branch and pull-request entries; pull requests are capped in the gh `--limit`. */
  readonly maxListEntries: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/api-workspace-git -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/app-cast -->
<a id="qilin-agentapp-cast"></a>

## `@qilin-agent/app-cast`

- `inject`: `subprocess` · `agents` · `sessionProjections`
- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/computer-use/app-cast/src/config.ts:7`](../packages/computer-use/app-cast/src/config.ts)

```ts config-catalog
/** Deployment-specific capture limits, independent of model screenshot dimensions. */
export interface Config extends AppCastClientConfig {
  /** Maximum captured frames per second while visible. */
  frameRate: number
  /** Delay before applying changed capture dimensions; visibility changes apply immediately. */
  resizeSettleMs: number
  /** Maximum recent windows displayed in a Session. */
  maxWindowsPerSession: number
  /** Smallest width and height, in points, that a window needs to open a preview of its own. */
  minWindowSize: number
  /** Time a preview remains visible after its last operation finishes, in milliseconds. */
  idleTimeoutMs: number
  /** Time visible previews remain open after their Session's turn ends, in milliseconds. */
  turnEndTimeoutMs: number
  /** Deadline for helper readiness, commands and graceful shutdown. */
  helperTimeoutMs: number
  /** Maximum duration of one macOS accessibility message during document lookup. */
  axTimeoutMs: number
  /** Deadline for connecting a producer to its frame-forwarding receiver. */
  connectTimeoutMs: number
}

/** Subscription timing published to the Desktop client. */
export interface AppCastClientConfig {
  /** Delay before reopening an interrupted preview subscription. */
  reconnectDelayMs: Volatile<number>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/app-cast -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/attachment-local -->
<a id="qilin-agentattachment-local"></a>

## `@qilin-agent/attachment-local`

- `source`: [`packages/attachment/attachment-local/src/index.ts:61`](../packages/attachment/attachment-local/src/index.ts)

```ts config-catalog
/** Local attachment backend configuration. */
export interface Config {
  /** Explicit harness home; omitted follows `QILIN_HOME`, then `~/.qilin`. */
  qilinHome?: string
  /** Maximum encoded bytes accepted for one submitted image. Default: 20 MiB. */
  maxImageBytes?: number
  /** Maximum image count accepted in one submitted message. Default: 20. */
  maxImagesPerMessage?: number
  /** Maximum aggregate encoded image bytes accepted in one submitted message. Default: 200 MiB. */
  maxMessageImageBytes?: number
  /** Maximum intrinsic width multiplied by height accepted for one submitted image. Default: 64,000,000. */
  maxImagePixels?: number
  /** Maximum intrinsic width and maximum intrinsic height accepted for one submitted image. Default: 8192px. */
  maxImageDimension?: number
  /** Total-pixel budget of the stored provider-independent normalized image. */
  normalizedImageMaxPixels?: number
  /** Long-edge pixel cap of the stored provider-independent normalized image, applied after the total-pixel budget. */
  normalizedImageMaxDimension?: number
  /**
   * Encoded-byte target of the stored provider-independent normalized image;
   * the smallest quality-ladder output is kept when no quality fits.
   */
  normalizedImageMaxBytes?: number
  /** Maximum simultaneous normalization or request-image transformations in this service instance. */
  imageCompressionConcurrency?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/attachment-local -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/auxiliary-model -->
<a id="qilin-agentauxiliary-model"></a>

## `@qilin-agent/auxiliary-model`

- `inject`: `llm`
- `refs`: [`LlmCallConfig`](subsystems/llm-streaming.zh.md) · `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/llm/auxiliary-model/src/index.ts:36`](../packages/llm/auxiliary-model/src/index.ts)

```ts config-catalog
/** Shared default for all tasks that follow the auxiliary model. */
export interface Config {
  /** Automatic selects the first listed candidate, then the caller's primary model. */
  model: Volatile<Route | 'automatic'>
  /** Preferred level for tasks that inherit the shared model's effort. */
  reasoningEffort: Volatile<string | undefined>
  /** Deployment order for Automatic. Missing entries allow the next candidate. */
  candidates: readonly Route[]
}

type Route = Pick<LlmCallConfig, 'provider' | 'model'>
```
<!-- END GENERATED config-catalog:@qilin-agent/auxiliary-model -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/bash-local -->
<a id="qilin-agentbash-local"></a>

## `@qilin-agent/bash-local`

- `inject`: `subprocess`
- `refs`: [`LocalShellConfig`](../packages/shell/shell-local/src/index.ts)
- `source`: [`packages/shell/bash-local/src/index.ts:25`](../packages/shell/bash-local/src/index.ts)

```ts config-catalog
/** Validated plugin configuration with live command budgets. */
export interface Config extends LocalShellConfig {}
```
<!-- END GENERATED config-catalog:@qilin-agent/bash-local -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/bash-sandbox -->
<a id="qilin-agentbash-sandbox"></a>

## `@qilin-agent/bash-sandbox`

- `inject`: `subprocess` · `sandbox` · `sandboxPolicy`
- `refs`: [`LocalConfig`](#qilin-agentbash-local)
- `source`: [`packages/shell/bash-sandbox/src/index.ts:36`](../packages/shell/bash-sandbox/src/index.ts)

```ts config-catalog
/**
 * Plugin config: the local executor's knobs, verbatim. The sandbox policy —
 * the default mode and fallback `workspace-write` root — is NOT here: it lives
 * on `ctx.sandboxPolicy` (`@qilin-agent/sandbox-policy`), which resolves
 * each calling session's mode and cwd for every enforcing capability. The runner
 * choice is likewise the `ctx.sandbox` provider's config, not this executor's.
 */
export type Config = LocalConfig
```
<!-- END GENERATED config-catalog:@qilin-agent/bash-sandbox -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/cli-account -->
<a id="qilin-agentcli-account"></a>

## `@qilin-agent/cli-account`

- `inject`: `subprocess` · `systemPrompt`
- `source`: [`packages/connector/cli-account/src/index.ts:33`](../packages/connector/cli-account/src/index.ts)

```ts config-catalog
/** Settings that apply to every registered CLI. */
export interface Config {
  /** Deadline in milliseconds for a command that does not wait for the user, including executable lookup. */
  commandTimeoutMs: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/cli-account -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/client-connection -->
<a id="qilin-agentclient-connection"></a>

## `@qilin-agent/client-connection`

- `inject`: `credentials`
- `source`: [`packages/client/connection/src/index.ts:97`](../packages/client/connection/src/index.ts)

```ts config-catalog
/** Browser authentication, request limits, and connection recovery configuration. */
export interface ConnectionConfig {
  /** Browser recovery timing, injected into each served page. */
  recovery?: ConnectionRecoveryConfig
  /**
   * Authorities this deployment serves beyond loopback: exact `host:port`, or
   * port-less `host` matching any port. The /api trust fence refuses any
   * request whose Host is neither loopback nor listed here, so a
   * non-loopback (`0.0.0.0`) deployment must declare the names it is reached
   * by; the Web runtime derives LAN IP literals from an active all-interface
   * bind. An entry that is not a bare, canonical authority fails plugin load.
   */
  trustedHosts?: string[]
  /** Absolute browser and API cookie lifetime in days. Default: 30. */
  cookieMaxAgeDays?: number
  /** Maximum buffered JSON body for every `/api` request. Default: 300 MiB. */
  maxRequestBodyBytes?: number
}

/** Timing for generation readiness and automatic reconnection. */
export interface ConnectionRecoveryConfig {
  /** First-retry delay cap in ms; actual delay is 50–100% of the cap. Default: 500. */
  backoffBaseMs?: number
  /** Finite growth factor of at least 1 per failed attempt; 1 keeps a fixed cap. Default: 2. */
  backoffFactor?: number
  /** Maximum retry delay cap in ms; retries continue at this cap. Default: 10000. */
  backoffMaxMs?: number
  /**
   * Delay before reporting a slow handshake, without cancelling it. Default: 3000.
   * Omitted when readiness, failure, cancellation, or the hard deadline occurs first.
   */
  generationReadyWarnMs?: number
  /** Deadline in ms for readiness, including physical connection setup. Default: 15000. */
  generationReadyTimeoutMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/client-connection -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/client-hmr -->
<a id="qilin-agentclient-hmr"></a>

## `@qilin-agent/client-hmr`

- `inject`: `clientModules` · `webServer`
- `source`: [`packages/client/hmr/src/index.ts:30`](../packages/client/hmr/src/index.ts)

```ts config-catalog
/** Plugin config, validated by the same-named schemastery schema. */
export interface Config {
  /** Bundle stat-poll interval in milliseconds (default 500, the build-side watcher's polling default). */
  pollIntervalMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/client-hmr -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/client-shortcuts -->
<a id="qilin-agentclient-shortcuts"></a>

## `@qilin-agent/client-shortcuts`

- `source`: [`packages/client/shortcuts/src/config.ts:5`](../packages/client/shortcuts/src/config.ts)

```ts config-catalog
/** Fixed shortcut sequence settings. */
export interface Config {
  /** Maximum interval between independent Escape presses for stopping a reply, in milliseconds. */
  stopSequenceMs: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/client-shortcuts -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/client-ui-plugin-manager -->
<a id="qilin-agentclient-ui-plugin-manager"></a>

## `@qilin-agent/client-ui-plugin-manager`

- `source`: [`packages/client/ui-plugin-manager/src/index.ts:15`](../packages/client/ui-plugin-manager/src/index.ts)

```ts config-catalog
/** Registry-probe deadline and process-local cache policy. */
export interface Config {
  /** Whether the dialog can compare the public npm registries. */
  registryProbeEnabled: boolean
  /** Deadline for the parallel HTTPS probes, including response cleanup. */
  registryProbeTimeoutMs: number
  /** Lifetime of a winning registry or unavailable result. */
  registryProbeCacheTtlMs: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/client-ui-plugin-manager -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/client-ui-settings-models -->
<a id="qilin-agentclient-ui-settings-models"></a>

## `@qilin-agent/client-ui-settings-models`

- `source`: [`packages/client/ui-settings-models/src/onboarding-config.ts:6`](../packages/client/ui-settings-models/src/onboarding-config.ts)

```ts config-catalog
/** Onboarding options after schema defaults are applied. */
export interface Config {
  /** Offer the browser API-key step when no native shell owns credential onboarding. */
  credentialOnboarding: boolean
}
```
<!-- END GENERATED config-catalog:@qilin-agent/client-ui-settings-models -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/client-ui-sidebar-documentpreview -->
<a id="qilin-agentclient-ui-sidebar-documentpreview"></a>

## `@qilin-agent/client-ui-sidebar-documentpreview`

- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/client/ui-sidebar-documentpreview/src/config.ts:6`](../packages/client/ui-sidebar-documentpreview/src/config.ts)

```ts config-catalog
/** Transient Office conversion reuse within one Client connection. */
export interface Config {
  /** Retained PDF limits; pending conversions share cancellation by reader lifetime. */
  office: {
    /** Maximum retained completed PDFs. */
    maxCachedEntries: number
    /** Maximum retained PDF bytes, counted by each binary buffer's byteLength. */
    maxCachedBytes: number
    /** Maximum unsettled Host conversion RPCs, including cancellation teardown. */
    maxPending: number
    /** Maximum readers including source and renderer metadata lookups. */
    maxReaders: number
    /** Milliseconds for the authorization and version checks of one remote execution-host file, before conversion. */
    remoteReadTimeoutMs: number
  }
  /** Browser spreadsheet parser and dense cell allocation limits. */
  excel: {
    /** Maximum source file bytes. */
    maxBytes: number
    /** Maximum combined rectangular cell area across worksheets. */
    maxCells: number
    /** Maximum parser Worker lifetime in milliseconds. */
    timeoutMs: number
  }
  /** Legacy profile field, accepted for compatibility. Code always opens in the read-only CodeMirror viewer. */
  newFilePreview: Volatile<boolean>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/client-ui-sidebar-documentpreview -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/client-ui-theme -->
<a id="qilin-agentclient-ui-theme"></a>

## `@qilin-agent/client-ui-theme`

- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/client/ui-theme/src/index.ts:80`](../packages/client/ui-theme/src/index.ts)

```ts config-catalog
/** Runtime preferences projected to the browser. */
export interface Config {
  /** Browser palette preference. */
  preference: Volatile<ThemePreference>
  /** Selected color skin id; an empty id keeps the platform palette. */
  skin: Volatile<string>
  /** Browser font size in pixels. */
  fontSize: Volatile<number>
  /** Code-block font size in pixels. */
  codeFontSize: Volatile<number>
  /** Sidebar terminal font size in pixels. */
  terminalFontSize: Volatile<number>
  /** Interface and body text font list; `''` keeps the built-in stack. */
  textFontFamily: Volatile<string>
  /** Code font list; `''` keeps the built-in stack. */
  codeFontFamily: Volatile<string>
  /** Sidebar terminal font list; `''` keeps the built-in stack. */
  terminalFontFamily: Volatile<string>
  /** Surface density selected in the Appearance row. */
  density: Volatile<Density>
}

/** Theme preference persisted by the product Appearance row. */
export type ThemePreference = typeof THEME_PREFERENCES[number]

/** One accepted surface density level. */
export type Density = typeof DENSITIES[number]
```
<!-- END GENERATED config-catalog:@qilin-agent/client-ui-theme -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/coding-runtime-node -->
<a id="qilin-agentcoding-runtime-node"></a>

## `@qilin-agent/coding-runtime-node`

- `inject`: `fs` · `subprocess` · `sandbox` · `sandboxPolicy`
- `source`: [`packages/coding-runtime/coding-runtime-node/src/config.ts:7`](../packages/coding-runtime/coding-runtime-node/src/config.ts)

```ts config-catalog
/** Deployment-varying runtime bounds and launch choices. */
export interface Config {
  /** Worker invocation in the subprocess world; omitted selects the local carrier. */
  launch?: LaunchConfig
  /** per-call starts fresh async function bodies; persistent-in-memory retains a REPL per owner; vm-script runs VM Script evaluations. */
  executionMode?: 'per-call' | 'persistent-in-memory' | 'vm-script'
  /** Retain a Script process and context per stateOwner; only supported with executionMode: vm-script. */
  scriptPersistence?: boolean
  /** Run persistent-in-memory programs as scoped REPL statements; omitted keeps the legacy retained REPL. */
  replScoped?: boolean
  /** Restrict VM-backed modes to ECMAScript built-ins, timers, console, inspect and host bindings; unsupported with per-call. */
  disableNodeApi?: boolean
  /** Default elapsed deadline, including nested tool and approval waits. */
  timeoutMs?: number
  /** Maximum numeric elapsed budget accepted by resolve. */
  maxTimeoutMs?: number
  /** Combined serialized logs, completion and diagnostic byte cap. */
  maxOutputBytes?: number
  /** V8 old-generation heap limit in MiB; native allocations are excluded. */
  maxOldGenerationSizeMb?: number
  /** Maximum control frame, outstanding argument and queued control-output bytes. */
  maxMessageBytes?: number
  /** Maximum simultaneous host binding calls accepted from a program. */
  maxPendingCalls?: number
  /** Managed process termination and output-drain grace in milliseconds. */
  graceMs?: number
}

/** Deployment-owned worker invocation in the subprocess execution world. */
export type LaunchConfig = {
  /** Start a separately installed Node executable and JavaScript bootstrap. */
  kind: 'node-script'
  /** Executable name or path resolved by the subprocess provider. */
  executable: string
  /** Absolute preinstalled bootstrap; omitted maps this package's bootstrap into the execution world. */
  bootstrapPath?: string
} | {
  /** Start the private coding worker embedded in a packaged executable. */
  kind: 'embedded'
  /** Packaged executable name or path resolved by the subprocess provider. */
  executable: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/coding-runtime-node -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/compaction-basic -->
<a id="qilin-agentcompaction-basic"></a>

## `@qilin-agent/compaction-basic`

- `inject`: `llm` · `tokenMeter` · `sessions` · `sessionProjections`
- `source`: [`packages/compaction/compaction-basic/src/types.ts:97`](../packages/compaction/compaction-basic/src/types.ts)

```ts config-catalog
/** Basic compaction configuration with an optional exact-target policy table. */
export interface BasicCompactionConfig extends CompactionPolicyConfig {
  /** Exact provider/model overrides; duplicate targets fail plugin load. */
  modelPolicies?: ModelCompactPolicyConfig[]
  /** Enable automatic step-boundary pressure and overflow-recovery listeners. Defaults to `true`. */
  auto?: boolean
}

/** Policy fields shared by the default policy and exact model overrides. */
export interface CompactionPolicyConfig {
  /** Window fraction for pressure; capped at context window minus `headroomTokens`. Defaults to `0.9`. */
  thresholdRatio?: number
  /** Tokens of the context window the pressure trigger keeps free. Non-negative integer; defaults to `32768`. */
  headroomTokens?: number
  /**
   * `true` keeps the newest messages after the checkpoint; `false` records the newest messages and tool calls in
   * the checkpoint as text. Defaults to `false`.
   */
  retainTail?: boolean
  /** With `retainTail`: recent context retained as a fraction of context window minus reserved output tokens. Defaults to `0.16`. */
  retainRatio?: number
  /** With `retainTail`: absolute recent-context budget; mutually exclusive with `retainRatio`. */
  retainTokens?: number
  /**
   * Without `retainTail`: window fraction capping the quoted dialogue; the smaller of this and `quoteTokens` applies.
   * Defaults to `0.16`.
   */
  quoteRatio?: number
  /** Without `retainTail`: absolute cap on that dialogue. Non-negative integer; `0` omits the dialogue. Defaults to `32768`. */
  quoteTokens?: number
  /** Without `retainTail`: `true` places the quoted dialogue before the summary instead of after it. Defaults to `false`. */
  quoteBeforeSummary?: boolean
  /**
   * Without `retainTail`: `true` records a tool call whose result is an error, with that result as `[Tool error]`;
   * `false` leaves the call and its result out. Defaults to `false`.
   */
  includeFailedToolCalls?: boolean
  /** Summary provider; set together with `summarizationModel`, or inherit the conversation target. */
  summarizationProvider?: string
  /** Summary model; set together with `summarizationProvider`, or inherit the conversation target. */
  summarizationModel?: string
  /**
   * Provider generation cap for summarization. Defaults to a configured `headroomTokens`,
   * otherwise `65536`; an explicit cap must be positive.
   */
  maxTokens?: number
  /**
   * Smallest output cap a summary request is sent with; an input that leaves less in the summary model's context
   * window is made smaller first. Defaults to `16384`, or `maxTokens` when lower; an explicit value must be positive
   * and at most `maxTokens`. Unless a summarization model is configured, a routed model whose pressure trigger
   * leaves less is rejected when first used.
   */
  minSummaryTokens?: number
  /** Most times one compaction drops its oldest messages from a summary request that did not fit; `0` never drops. Defaults to `3`. */
  maxSummaryOmissions?: number
  /**
   * Budgets for cutting long tool arguments and results in the recent messages a checkpoint records, and long tool
   * results in a summary request that did not fit. Missing budgets inherit the default policy, then `2048`,
   * `1536`, and `448`.
   */
  summaryToolResultLimits?: Partial<ToolResultLimits>
  /**
   * Consecutive failed step-boundary compactions on one routed model before steps stop requesting summaries; one
   * failure because the summary request does not fit the context window stops them at once. A committed compaction
   * or a model change resumes them. Positive integer; defaults to `3`.
   */
  maxPressureFailures?: number
  /** Maximum retries after canonical context overflow; `0` disables recovery. Defaults to `1`. */
  maxOverflowRetries?: number
}

/** Exact provider/model override merged over the default compaction policy. */
export interface ModelCompactPolicyConfig extends CompactionPolicyConfig {
  /** Registered provider route to match. */
  provider: string
  /** Exact routed model id to match within `provider`. */
  model: string
}

/** Character budgets for one tool argument string or result, counted in Unicode code points. */
export interface ToolResultLimits {
  /** Text length above which the middle of a result is cut. Positive integer. */
  readonly thresholdChars: number
  /** Leading characters kept. Non-negative integer. */
  readonly headChars: number
  /** Trailing characters kept. Non-negative integer; head, the cut marker, and tail must fit `thresholdChars`. */
  readonly tailChars: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/compaction-basic -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/compaction-tool-result-pruner -->
<a id="qilin-agentcompaction-tool-result-pruner"></a>

## `@qilin-agent/compaction-tool-result-pruner`

- `inject`: `tokenMeter`
- `source`: [`packages/compaction/compaction-tool-result-pruner/src/types.ts:5`](../packages/compaction/compaction-tool-result-pruner/src/types.ts)

```ts config-catalog
/** Character-budget policy for deterministic tool-result pruning. */
export interface ToolResultPruneConfig {
  /** Prune when total text exceeds this many Unicode code points. Defaults to `8192`. */
  thresholdChars?: number
  /** Maximum leading Unicode code points retained. Defaults to `4096`. */
  headChars?: number
  /** Maximum trailing Unicode code points retained. Defaults to `1024`. */
  tailChars?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/compaction-tool-result-pruner -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/credentials-local -->
<a id="qilin-agentcredentials-local"></a>

## `@qilin-agent/credentials-local`

- `source`: [`packages/credentials/credentials-local/src/index.ts:64`](../packages/credentials/credentials-local/src/index.ts)

```ts config-catalog
/** Plugin config: file location and hot-reload behavior. */
export interface Config {
  /** Credentials document path; defaults to `.credentials.yaml` under the harness home. */
  path?: string
  /** Harness home used when `path` is omitted; defaults to `$QILIN_HOME` or `~/.qilin`. */
  qilinHome?: string
  /** Watch the document and hot-publish external edits; defaults to true. */
  watch?: boolean
  /** Watcher write-settle window in milliseconds; defaults to 100. */
  debounceMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/credentials-local -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/cua -->
<a id="qilin-agentcua"></a>

## `@qilin-agent/cua`

- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/computer-use/cua/src/index.ts:627`](../packages/computer-use/cua/src/index.ts)

```ts config-catalog
/** Settings owned by the ui-cua profile entry. */
export interface Config {
  /** Load the native provider and window previews for this profile. */
  enabled: Volatile<boolean>
  /** Hide and reject explicit requests for the system mouse or keyboard. */
  blockSystemInput: Volatile<boolean>
  /** Stop the window previews that other plugins display for CUA operations. */
  blockPreview: Volatile<boolean>
  /** Switch the border and pointer animations that other plugins display for CUA operations to static reduced motion. */
  blockAnimations: Volatile<boolean>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/cua -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/cua-animations -->
<a id="qilin-agentcua-animations"></a>

## `@qilin-agent/cua-animations`

- `inject`: `subprocess`
- `source`: [`packages/computer-use/cua-animations/src/index.ts:27`](../packages/computer-use/cua-animations/src/index.ts)

```ts config-catalog
/** Animation limits. */
export interface Config {
  /**
   * Longest time in milliseconds that one pointer animation holds back the input of its operation, and the time an
   * animator has to exit after the plugin stops it.
   */
  timeoutMs: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/cua-animations -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/cua-macos -->
<a id="qilin-agentcua-macos"></a>

## `@qilin-agent/cua-macos`

- `inject`: `computerUse` · `tools` · `systemPrompt` · `subprocess` · `agents`
- `refs`: [`CuaConfig`](../packages/computer-use/cua/src/index.ts)
- `source`: [`packages/computer-use/cua-macos/src/index.ts:46`](../packages/computer-use/cua-macos/src/index.ts)

```ts config-catalog
/** Native preparation, source-build signing, operation bounds, and profile-local application grants. */
export interface Config extends CuaConfig {
  /** Window watch lifetime in milliseconds after each use. The literal "off" disables watches for this connection. */
  recentActivityWindowMs: number | 'off'
  /** Desktop input checked before dispatching each foreground action. */
  inputGap: {
    /** Before showing an application or window. */
    show: InputGap
    /** Before bringing an application to the foreground. */
    activate: InputGap
    /** Before dispatching system keyboard or pointer input. */
    useSystemInput: InputGap
  }
  /** Interval in milliseconds between permission and position checks while the native guide is open. */
  permissionPollIntervalMs: number
  /**
   * Source-build signing: `ad-hoc` (default) binds grants to the code hash;
   * an object selects an existing certificate in an explicitly configured keychain.
   * Installed packages and `helperPath` keep their own signature.
   */
  sourceSigning: SourceSigning
}

interface InputGap {
  /** Required idle time and recheck interval, in milliseconds. */
  quietForMs: number
  /** Maximum time to wait before dispatch, in milliseconds. */
  maxWaitMs: number
  /** Input events that restart the idle interval. */
  events: 'keyboard' | 'all'
}

/** Signature selected for source builds; certificates are created and unlocked by the developer. */
export type SourceSigning = 'ad-hoc' | {
  /** Existing codesign certificate name or SHA-1 fingerprint, without a leading dash or whitespace. */
  identity: string
  /** Absolute keychain path. */
  keychain: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/cua-macos -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/cua-mcp -->
<a id="qilin-agentcua-mcp"></a>

## `@qilin-agent/cua-mcp`

- `inject`: `cmdlineArgs` · `appReady` · `appExit` · `profileContext` · `agents` · `tools` · `systemPrompt` · `attachments`
- `source`: [`packages/computer-use/cua-mcp/src/index.ts:25`](../packages/computer-use/cua-mcp/src/index.ts)

```ts config-catalog
/** Connection policy configurable from the profile patch. */
export interface Config {
  /**
   * Who grants application and pointer consent for the connection's Agent: `allow` grants every request for
   * this session without a human; `elicit` forwards each request to the MCP client as a form elicitation.
   */
  consent: ConsentMode
  /**
   * Absolute directory the connection's Agent works in: its programs start there, and it is their
   * `workspace-write` root. Startup creates it when missing; a relative path or a directory that cannot be
   * created is reported on stderr and ends the process with exit code 1.
   */
  workspace: string
}

/** Who decides application and pointer consent for the connection's Agent. */
export type ConsentMode = 'allow' | 'elicit'
```
<!-- END GENERATED config-catalog:@qilin-agent/cua-mcp -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/cua-windows -->
<a id="qilin-agentcua-windows"></a>

## `@qilin-agent/cua-windows`

- `inject`: `computerUse` · `tools` · `systemPrompt` · `subprocess` · `agents`
- `refs`: [`CuaConfig`](../packages/computer-use/cua/src/index.ts)
- `source`: [`packages/computer-use/cua-windows/src/index.ts:36`](../packages/computer-use/cua-windows/src/index.ts)

```ts config-catalog
/** Windows native waiting policy, alongside shared CUA resource limits. */
export interface Config extends CuaConfig {
  /** Per-action quiet interval, wait budget and input events checked before desktop dispatch. */
  inputGap: ReturnType<typeof InputGapConfig>
  /** Window watch duration after a successful read or dispatch, in milliseconds. 'off' retains pre-dispatch input protection. */
  recentActivityWindowMs: number | 'off'
  /** Windows PowerShell executable used to query WSL interoperation and the Windows architecture. */
  windowsPowerShellPath: string
  /** Milliseconds between application-readiness and clipboard-release observations. */
  pollIntervalMs: number
  /** Maximum distinct UIA notifications per diff read. The Windows helper defaults to 50. */
  maxDiffNotifications?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/cua-windows -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/dingtalk -->
<a id="qilin-agentdingtalk"></a>

## `@qilin-agent/dingtalk`

- `inject`: `cliAccounts` · `skills`
- `source`: [`packages/connector/dingtalk/src/index.ts:34`](../packages/connector/dingtalk/src/index.ts)

```ts config-catalog
/** Where dws and its skills come from, and how long one download may take. */
export interface Config {
  /** Absolute directory holding the `dws` executable; when set, dws is not downloaded. */
  binDir?: string
  /** Directory holding the upstream skills laid out as `multi/` in the release's `dws-skills.zip`; when set, they are not downloaded. */
  skillsDir?: string
  /** Release download prefixes tried in order for what `binDir` and `skillsDir` do not provide; each serves `v<version>/<asset name>`. */
  releaseUrls: string[]
  /** How long one prefix may take to deliver an asset before the next one is tried. */
  releaseTimeoutMs: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/dingtalk -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-api-speech-to-text -->
<a id="qilin-agentexperimental-api-speech-to-text"></a>

## `@qilin-agent/experimental-api-speech-to-text`

- `inject`: `speechToText` · `typert`
- `source`: [`packages/experimental/api-speech-to-text/src/index.ts:20`](../packages/experimental/api-speech-to-text/src/index.ts)

```ts config-catalog
/** Limits applied before decoding or calling a provider. */
export interface Config {
  /** Maximum decoded WAV bytes per request. */
  maxAudioBytes: number
  /** Maximum PCM recording duration in seconds. */
  maxDurationSeconds: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-api-speech-to-text -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-auto-review -->
<a id="qilin-agentexperimental-auto-review"></a>

## `@qilin-agent/experimental-auto-review`

- `inject`: `approval` · `llm` · `permissionPresets` · `sessionProjections` · `sessions` · `tools`
- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/experimental/auto-review/src/index.ts:60`](../packages/experimental/auto-review/src/index.ts)

```ts config-catalog
/** Plugin config. */
export interface Config {
  /** Let a response whose calls are all safe run without a review. */
  safeCalls: Volatile<boolean>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-auto-review -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-browser-use-chrome-devtools-mcp -->
<a id="qilin-agentexperimental-browser-use-chrome-devtools-mcp"></a>

## `@qilin-agent/experimental-browser-use-chrome-devtools-mcp`

- `inject`: `browserUse` · `agents` · `tools` · `systemPrompt`
- `refs`: `BrowserMcpConfig` (`@qilin-agent/experimental-browser-use-runtime/mcp`)
- `source`: [`packages/experimental/browser-use-chrome-devtools-mcp/src/index.ts:14`](../packages/experimental/browser-use-chrome-devtools-mcp/src/index.ts)

```ts config-catalog
/** Fixed Chromium launch or existing-browser attachment settings. */
export type Config = BrowserMcpConfig
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-browser-use-chrome-devtools-mcp -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-browser-use-playwright-mcp -->
<a id="qilin-agentexperimental-browser-use-playwright-mcp"></a>

## `@qilin-agent/experimental-browser-use-playwright-mcp`

- `inject`: `browserUse` · `agents` · `tools` · `systemPrompt`
- `refs`: `BrowserMcpConfig` (`@qilin-agent/experimental-browser-use-runtime/mcp`)
- `source`: [`packages/experimental/browser-use-playwright-mcp/src/index.ts:15`](../packages/experimental/browser-use-playwright-mcp/src/index.ts)

```ts config-catalog
/** Fixed Chromium launch or existing-browser attachment settings. */
export type Config = BrowserMcpConfig
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-browser-use-playwright-mcp -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-browser-use-stagehand-native -->
<a id="qilin-agentexperimental-browser-use-stagehand-native"></a>

## `@qilin-agent/experimental-browser-use-stagehand-native`

- `inject`: `browserUse` · `agents` · `tools` · `systemPrompt`
- `refs`: `ModelConfig` (`@browserbasehq/stagehand`)
- `source`: [`packages/experimental/browser-use-stagehand-native/src/index.ts:28`](../packages/experimental/browser-use-stagehand-native/src/index.ts)

```ts config-catalog
/** Profile-owned browser connection and independent Stagehand model credentials. */
export interface Config {
  /** Native Stagehand model and credentials; independent of the Session model. */
  model: StagehandModelConfig
  /** Launch a fresh browser or attach to the configured existing endpoint. */
  mode: 'launch' | 'attach'
  /** CDP HTTP or WebSocket endpoint, required only for attach mode. */
  cdpEndpoint?: string
  /** Optional Stagehand extension id for an existing browser. */
  extensionId?: string
  /** Installed Chrome/Chromium executable used in launch mode. */
  executablePath?: string
  /** Hide an owned browser's window. */
  headless?: boolean
  /** Deadline for Chromium startup and Stagehand navigation/action operations. */
  operationTimeoutMs?: number
  /** Grace for native SDK cleanup before its connection Worker is terminated. */
  shutdownGraceMs?: number
}

/** Profile-owned model settings accepted by the pinned Stagehand SDK. */
export interface StagehandModelConfig {
  /** Provider-prefixed model name from Stagehand's supported model catalog. */
  modelName: ModelConfig['modelName']
  /** Explicit API key sent to Stagehand's browser extension. */
  apiKey: string
  /** Additional headers sent with the extension's model requests. */
  headers?: Record<string, string>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-browser-use-stagehand-native -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-claude-code-mods -->
<a id="qilin-agentexperimental-claude-code-mods"></a>

## `@qilin-agent/experimental-claude-code-mods`

- `inject`: `workingDirectory`
- `source`: [`packages/experimental/claude-code-mods/src/index.ts:53`](../packages/experimental/claude-code-mods/src/index.ts)

```ts config-catalog
/** Plugin config: the limits mod hooks run under. */
export interface Config {
  /** A hook's own running-time limit in milliseconds (Claude Code: 10 seconds). */
  hookTimeoutMs?: number
  /** A `.catch` handler's running-time limit in milliseconds (Claude Code: 1 second). */
  catchTimeoutMs?: number
  /** Default `$.process.run` and `$.http.fetch` timeout in milliseconds (Claude Code: 30 seconds). */
  processTimeoutMs?: number
  /** Claude Code tool name → harness tool name entries added to the built-in alias table. */
  toolAliases?: Record<string, string>
  /** Columns the band above the prompt reports to `ui.render` as `bodyColumns` and `viewport.columns`. */
  bandColumns?: number
  /** Rows the band reports as `maxRows`. */
  bandRows?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-claude-code-mods -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-client-ui-cot-translation -->
<a id="qilin-agentexperimental-client-ui-cot-translation"></a>

## `@qilin-agent/experimental-client-ui-cot-translation`

- `inject`: `translator` · `typert` · `sessionController`
- `refs`: [`TranslationProvider`](subsystems/translation.zh.md) · `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/experimental/client-ui-cot-translation/src/index.ts:14`](../packages/experimental/client-ui-cot-translation/src/index.ts)

```ts config-catalog
/** Live preferences presented on the bundle's Plugins page. */
export interface Config {
  /** Explicit translation provider, defaulting to Bing. */
  provider: Volatile<CotTranslationPreferences['provider']>
  /** Target language code; auto follows the browser UI locale. */
  targetLanguage: Volatile<string>
}

/** Translation choices; auto targets the active browser UI language. */
export interface CotTranslationPreferences {
  /** Explicit provider selection; requests never fall back to another provider. */
  provider: TranslationProvider
  /** BCP 47 language code, or auto to follow the UI language. */
  targetLanguage: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-client-ui-cot-translation -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-client-ui-forge -->
<a id="qilin-agentexperimental-client-ui-forge"></a>

## `@qilin-agent/experimental-client-ui-forge`

- `inject`: `forge` · `forge:status` · `forge:actions` · `forge:code` · `forge:review` · `forge:discussion` · `forge:viewer` · `forgeSession` · `sessionProjections` · `workingDirectory` · `fs` · `subprocess` · `sandbox` · `sandboxPolicy` · `agents`
- `source`: [`packages/experimental/client-ui-forge/src/types.ts:708`](../packages/experimental/client-ui-forge/src/types.ts)

```ts config-catalog
/** Host settings of the forge panel Remote. */
export interface Config {
  /** Git executable name or absolute path in the Session's execution world. */
  gitCommand?: string
  /** Deadline in milliseconds for one Git command, including confinement. */
  gitTimeoutMs?: number
  /** Termination grace period in milliseconds for each Git process. */
  graceMs?: number
  /** Maximum captured bytes per Git output stream. */
  maxOutputBytes?: number
  /** Deadline in milliseconds for one provider sign-in probe. */
  readinessTimeoutMs?: number
  /** Most local branches listed as worktree bases, and most branches in each group of base branches listed for the `branch` scope. */
  maxBranches?: number
  /**
   * Removed option kept loadable: the released default is ignored, and any other value logs a warning. Generated
   * branch names start from the worktree row's `namePrefix`.
   */
  worktreePrefix?: string
  /** Largest diff, file read to show unchanged lines, or list of base branch refs, in bytes. */
  maxDiffBytes?: number
  /** Most untracked files a local diff or the local changes row includes. */
  maxUntrackedFiles?: number
  /** Most UTF-8 bytes of change request diffs kept in memory for later reads at the same head commit and base branch. */
  maxCachedDiffBytes?: number
  /** Most commits of the `branch` scope listed; a longer branch lists its newest ones. */
  maxCommits?: number
  /**
   * Globs of files in the `test` layer, which the changes view can hide, beside the built-in rules and checked before
   * them; matched against repository-relative paths with dot files included. A repository's `.gitattributes` overrides both.
   */
  testPaths?: string[]
  /**
   * Globs of files in the `interface` layer beside the built-in rules, matched like `testPaths`; checked after
   * `testPaths` and before the built-in rules.
   */
  interfacePaths?: string[]
  /**
   * Most UTF-8 bytes, as JSON, of change request review threads kept in memory for later reads at the same head commit
   * and update time, and, counted apart, of viewed marks kept for later reads at the same head commit.
   */
  maxCachedReviewBytes?: number
  /**
   * Age in milliseconds at which review threads and viewed marks kept in memory are read from the code host again; a
   * GitHub pull request's update time does not change when a thread is resolved, and nothing announces a mark changed
   * on the code host itself.
   */
  reviewRefreshMs?: number
  /**
   * Age in milliseconds past which the status of a change request is read at once when a Session's panel or the
   * review page starts to show it.
   */
  statusMaxAgeMs?: number
  /** Deadline in milliseconds for one lens `classify` call. */
  lensTimeoutMs?: number
  /** Most UTF-8 bytes of file text one lens `classify` call may read. */
  maxLensReadBytes?: number
  /** Most UTF-8 bytes, as JSON, of lens results kept in memory for later requests with the same files, lens, and lens version. */
  maxCachedLensBytes?: number
  /** Most line annotations a changes view shows in one file, across every annotation source. */
  maxAnnotationsPerFile?: number
  /**
   * Milliseconds between two reads of the review page's lists while the page is open, and how old a host's lists may
   * be when the page opens again without reading them anew.
   */
  reviewListIntervalMs?: number
  /** Milliseconds between two reads of the review page's navigation count while it is shown. */
  reviewCountIntervalMs?: number
  /** Largest delay in milliseconds between two reads of the review page's lists or count on one host after its consecutive failed reads. */
  reviewMaxBackoffMs?: number
  /** Most change requests one review page list shows, capped by each provider's own limit. */
  reviewPageSize?: number
  /** GitHub CLI executable name or absolute path for the workspace GitHub actions. */
  ghCommand?: string
  /** Deadline in milliseconds for one GitHub CLI call. */
  ghTimeoutMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-client-ui-forge -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-client-ui-office-frame-forwarding -->
<a id="qilin-agentexperimental-client-ui-office-frame-forwarding"></a>

## `@qilin-agent/experimental-client-ui-office-frame-forwarding`

- `source`: [`packages/experimental/client-ui-office-frame-forwarding/src/config.ts:34`](../packages/experimental/client-ui-office-frame-forwarding/src/config.ts)

```ts config-catalog
/** Resolved settings passed to the Host service. */
export interface Config {
  /** Render-window margin on each side, as a fraction of the visible viewport, from 0 to 1. */
  overscanViewports: number
  /** Fraction of the overscan margin reserved before reanchoring, from 0 to 1. */
  reanchorHysteresis: number
  /** Milliseconds without a zoom change before requesting a new render window; 0 redraws immediately. */
  zoomSettleMs: number
  /** Consecutive texture-credit timeouts before requesting a visibility reset to reclaim idle surfaces. */
  creditRetryLimit: number
  /**
   * Kit's editor output limit: maximum RGBA bytes in one painted frame and in one page preview, and total bytes
   * retained in the document's page-preview cache. The Client shrinks overscan margins to keep each frame within it,
   * then lowers render DPR when the visible area alone exceeds it.
   */
  maxPagePreviewBytes: number
  /**
   * Native GPU rendering backend: `ganesh` selects Skia Ganesh and `graphite` selects Skia Graphite through WebGPU.
   * Opening fails when the selected GPU backend is unavailable; the view uses its format-specific fallback.
   */
  renderBackend: OfficeRenderBackend
  /** Native slideshow scheduling target in frames per second; delivery may be slower. */
  presentationFrameRate: number
  /** Maximum source document size in bytes. */
  maxDocumentBytes: number
  /** Milliseconds an open document can wait for its first or next renderer lease. */
  orphanRetentionMs: number
  /** Deadline for the initial open and for each native operation after an editor has started. */
  operationTimeoutMs: number
  /**
   * Deadline for an engine to connect to its frame-forwarding channel; shorter than `operationTimeoutMs`, whose expiry
   * ends the engine.
   */
  channelConnectTimeoutMs: number
  /** Renderer deadline for a requested frame and for the first slideshow frame of each viewport, in milliseconds. */
  frameTimeoutMs: number
  /**
   * Channels a document may replace without the user asking within `automaticReconnectWindowMs`, after Desktop lost
   * its frames; 0 leaves every replacement to the user. A frame of the new channel can crash Chromium's GPU process
   * again, and Chromium stops compositing on the GPU after 3 recent crashes, forgiving one every 5 minutes; one
   * replacement per 10 minutes keeps the crashes such replacements cause below that limit.
   */
  automaticReconnects: number
  /** Sliding window of `automaticReconnects`, in milliseconds. */
  automaticReconnectWindowMs: number
}

/** Native GPU drawing backend: Skia Ganesh or Skia Graphite through WebGPU. */
export type OfficeRenderBackend = 'ganesh' | 'graphite'
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-client-ui-office-frame-forwarding -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-coding-runtime-python -->
<a id="qilin-agentexperimental-coding-runtime-python"></a>

## `@qilin-agent/experimental-coding-runtime-python`

- `inject`: `sandbox` · `sandboxPolicy`
- `source`: [`packages/experimental/coding-runtime-python/src/index.ts:45`](../packages/experimental/coding-runtime-python/src/index.ts)

```ts config-catalog
/** Plugin config: every cap, changeable from `cordis.yml` (no hardcoded tunables). */
export interface Config {
  /**
   * RLIMIT_CPU in whole seconds (a positive integer — `setrlimit` in the child
   * rejects a float). The child sets the soft limit to `cpuSeconds` and the
   * hard limit to `cpuSeconds + 1`: the kernel delivers SIGXCPU at the soft
   * limit, which the host classifies as a `timeout`; the +1s hard limit is a
   * SIGKILL backstop for a program that traps SIGXCPU. Granularity is whole seconds.
   */
  cpuSeconds?: number
  /** Wall-clock ceiling in milliseconds; backstops CPU time for programs awaiting a promise nobody resolves. */
  maxWallMs?: number
  /**
   * RLIMIT_AS in mebibytes; caps address space so a runaway allocation fails
   * cleanly. Not applied on Darwin, where the dyld shared cache mapped into
   * every process at exec exceeds any practical cap and the kernel rejects
   * the call; `cpuSeconds` and `maxWallMs` still bound the run there. Bounds
   * `maxLogBytes`/`maxValueBytes` at load on EVERY platform (this static check
   * runs on Darwin too, where only the runtime `setrlimit` is skipped): each
   * budget times a worst-case Unicode expansion must fit this byte count minus a
   * fixed interpreter baseline, so a near-budget output cannot breach the address
   * space during the child's build-and-encode.
   */
  addressSpaceMb?: number
  /**
   * Shared byte budget for captured log text (host-side ledger). Bounded at load
   * against `addressSpaceMb`: the child builds and encodes a near-budget entry
   * under RLIMIT_AS with several copies live at once, so this cap times the
   * worst-case Unicode expansion must fit the address space left after the
   * interpreter baseline (see `addressSpaceMb`) — a load-time rejection, not a
   * runtime clamp. Also bounded at load by the host's configured heap like
   * `maxValueBytes` (see its JSDoc): the effective frame cap minus the frame
   * envelope.
   */
  maxLogBytes?: number
  /**
   * Byte cap for the completion value. Bounded at load against `addressSpaceMb`
   * the same way `maxLogBytes` is: the child builds and encodes a near-budget
   * value under RLIMIT_AS with several copies live at once, so this cap times the
   * worst-case Unicode expansion must fit the address space left after the
   * interpreter baseline. Both budgets are ALSO bounded at load by the host's
   * configured heap: the effective frame cap (the protocol cap, or a lower
   * heap-derived ceiling when the host heap cannot safely parse a near-cap
   * frame — see `hostFrameParseCeiling`) minus the frame envelope, so a budget
   * whose honest frame could OOM the host's own JSON.parse is rejected up
   * front.
   */
  maxValueBytes?: number
  /** SIGTERM→SIGKILL grace period on kill, matching bash-local's default. */
  graceMs?: number
  /**
   * Absolute path, relative path, or basename of a CPython 3.10+ interpreter.
   * Resolved and validated once at plugin load under a five-second force-kill
   * deadline; a basename searches `PATH`.
   */
  pythonBin?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-coding-runtime-python -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-computer-use-cua-driver-mcp -->
<a id="qilin-agentexperimental-computer-use-cua-driver-mcp"></a>

## `@qilin-agent/experimental-computer-use-cua-driver-mcp`

- `inject`: `computerUse` · `tools`
- `refs`: [`McpClient`](../packages/mcp/mcp-client/src/index.ts)
- `source`: [`packages/experimental/computer-use-cua-driver-mcp/src/index.ts:20`](../packages/experimental/computer-use-cua-driver-mcp/src/index.ts)

```ts config-catalog
/** Installed executable and MCP connection overrides. */
export interface Config {
  /** Executable path or PATH command; defaults to `cua-driver`. */
  command: string
  /** Arguments passed without a shell; defaults to `['mcp']`. */
  args: string[]
  /** Per-call timeout in milliseconds; omission uses the MCP client's default. */
  toolCallTimeoutMs?: number
  /** Reconnection overrides; defaults to the MCP client's policy. */
  reconnect: McpClient.ReconnectConfig
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-computer-use-cua-driver-mcp -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-deepseek-chat-import -->
<a id="qilin-agentexperimental-deepseek-chat-import"></a>

## `@qilin-agent/experimental-deepseek-chat-import`

- `inject`: `typert` · `connection` · `sessionPersistence` · `workspaceRegistry`
- `source`: [`packages/experimental/deepseek-chat-import/src/index.ts:36`](../packages/experimental/deepseek-chat-import/src/index.ts)

```ts config-catalog
/** Deployment limits of the importer. */
export interface Config {
  /** Most Sessions one import writes, choosing the conversations the export index lists as most recently updated. */
  maxSessions: number
  /** Largest export archive, in bytes, one upload may carry; the whole archive is held in memory while it is imported. */
  maxUploadBytes: number
  /** Largest declared uncompressed size, in bytes, of one archive entry; larger entries are not decompressed. */
  maxEntryBytes: number
  /** Largest UTF-8 size, in bytes, of an imported title, matching the session-title service's limit of the composition. */
  maxTitleBytes: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-deepseek-chat-import -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-forge -->
<a id="qilin-agentexperimental-forge"></a>

## `@qilin-agent/experimental-forge`

- `source`: [`packages/experimental/forge/src/types.ts:1027`](../packages/experimental/forge/src/types.ts)

```ts config-catalog
/** Poll cadence and fetch deadline for watched change requests. */
export interface Config {
  /** Poll interval in milliseconds while checks run, and for one poll after a status first reports an unknown mergeability. */
  activeIntervalMs?: number
  /** Poll interval in milliseconds for a closed request or an open request whose checks have settled. */
  idleIntervalMs?: number
  /** Largest delay in milliseconds between polls after consecutive failures. */
  maxBackoffMs?: number
  /** Deadline in milliseconds for one provider fetch: one polling call, or one read of complete checks. */
  fetchTimeoutMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-forge -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-forge-github -->
<a id="qilin-agentexperimental-forge-github"></a>

## `@qilin-agent/experimental-forge-github`

- `inject`: `forge`
- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/experimental/forge-github/src/index.ts:22`](../packages/experimental/forge-github/src/index.ts)

```ts config-catalog
/** GitHub CLI executable, served hosts, and invocation limits. */
export interface Config {
  /** GitHub CLI executable name or absolute host path. */
  ghCommand?: string
  /**
   * Host names this provider serves, at least one; list GitHub Enterprise hosts explicitly. Editable live: the
   * provider registers again with the new list.
   */
  hosts: Volatile<string[]>
  /** Deadline in milliseconds for one `gh` invocation. */
  timeoutMs?: number
  /** Maximum captured bytes per `gh` output stream and combined JSON bytes of one complete check read or review read. */
  maxOutputBytes?: number
  /**
   * Most review threads counted per pull request in one status read, which reports a lower bound past it, and read in
   * one review read, which reports itself truncated past it.
   */
  maxReviewThreads?: number
  /**
   * Most pull requests one snapshot query reads. The forge registry polls that many pull requests of a host per call,
   * each call within its own fetch deadline; a read of more pull requests on one host sends several queries in turn.
   */
  snapshotBatchSize?: number
  /** The same bound for one brief query. */
  briefBatchSize?: number
  /** Most commits one pull request commit listing returns; GitHub lists at most 250 commits of a pull request. */
  maxCommits?: number
  /** Most files whose viewed marks one read lists; GitHub lists at most 3,000 files of a pull request. */
  maxViewedFiles?: number
  /** Most pull requests one viewer list read returns, at most 100, the size of one GitHub search page. */
  maxViewerItems?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-forge-github -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-forge-session -->
<a id="qilin-agentexperimental-forge-session"></a>

## `@qilin-agent/experimental-forge-session`

- `inject`: `forge` · `forge:status` · `sessions` · `sessionProjections`
- `source`: [`packages/experimental/forge-session/src/types.ts:160`](../packages/experimental/forge-session/src/types.ts)

```ts config-catalog
/** Deployment settings of `forgeSession`. */
export interface Config {
  /** Deadline in milliseconds for one change request lookup after a push. */
  discoveryTimeoutMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-forge-session -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-hooks-claude-code -->
<a id="qilin-agentexperimental-hooks-claude-code"></a>

## `@qilin-agent/experimental-hooks-claude-code`

- `inject`: `shell` · `sessionProjections`
- `source`: [`packages/experimental/hooks-claude-code/src/index.ts:50`](../packages/experimental/hooks-claude-code/src/index.ts)

```ts config-catalog
/** Plugin config: where the CC hook config lives + substitution roots. */
export interface Config {
  /**
   * Path to a `hooks.json` or a settings file whose `hooks` key holds the config.
   * Process-level: read once at load, a relative path resolves against the process
   * launch cwd, so one config applies to the whole process.
   * TODO(per-session-hook-config): per-session discovery of a project-local
   * `hooks.json` from each `session/new.cwd`.
   */
  configPath: string
  /**
   * Replaces `${CLAUDE_PLUGIN_ROOT}` in command strings (the plugin's root dir).
   */
  pluginRoot?: string
  /**
   * Replaces `${CLAUDE_PROJECT_DIR}` in command strings AND is exported as the
   * `CLAUDE_PROJECT_DIR` env var for hook processes. When omitted, the env var
   * defaults per-run to the agent's session workspace (`session.header.cwd`, the
   * same dir the hook runs in) — Claude Code always exports this var, and common
   * unmodified hooks reference `$CLAUDE_PROJECT_DIR` for project-relative paths.
   */
  projectDir?: string
  /** Default per-hook timeout in ms when a hook sets none (CC default: 600000). */
  defaultTimeoutMs?: number
  /** Character cap for the `hook/result` event's persisted stderr summary. */
  stderrSummaryMaxChars?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-hooks-claude-code -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-hooks-codex -->
<a id="qilin-agentexperimental-hooks-codex"></a>

## `@qilin-agent/experimental-hooks-codex`

- `inject`: `shell` · `sessionProjections`
- `source`: [`packages/experimental/hooks-codex/src/index.ts:49`](../packages/experimental/hooks-codex/src/index.ts)

```ts config-catalog
/** Plugin config: where the Codex hooks.json lives + the model name for payloads. */
export interface Config {
  /**
   * Path to a Codex `hooks.json`. Process-level: read once at load, a relative
   * path resolves against the process launch cwd.
   * TODO(per-session-hook-config): per-session project-local discovery from each
   * `session/new.cwd`.
   */
  configPath: string
  /** The model name stamped on every payload (Codex includes `model` on each event). */
  model?: string
  /** Default per-hook timeout in ms when a hook sets none (Codex default: 600000). */
  defaultTimeoutMs?: number
  /** Character cap for the `hook/result` event's persisted stderr summary. */
  stderrSummaryMaxChars?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-hooks-codex -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-read-aloud -->
<a id="qilin-agentexperimental-read-aloud"></a>

## `@qilin-agent/experimental-read-aloud`

- `inject`: `textToSpeech` · `typert` · `sessions` · `sessionPersistence`
- `source`: [`packages/experimental/read-aloud/src/index.ts:31`](../packages/experimental/read-aloud/src/index.ts)

```ts config-catalog
/** Pacing of one reading; both values trade cost after an early stop against the number of requests. */
export interface Config {
  /** Estimated spoken length, in seconds, of the text one synthesis request carries. */
  segmentSeconds: number
  /** The Client requests the next segment once this many seconds of received audio, or fewer, remain unplayed. */
  dispatchBelowSeconds: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-read-aloud -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-session-auto-resume -->
<a id="qilin-agentexperimental-session-auto-resume"></a>

## `@qilin-agent/experimental-session-auto-resume`

- `inject`: `agents` · `sessions` · `storageDomain` · `sessionController` · `sessionProjections` · `typert`
- `source`: [`packages/experimental/session-auto-resume/src/index.ts:49`](../packages/experimental/session-auto-resume/src/index.ts)

```ts config-catalog
/** Startup policies and restoration limits. */
export interface Config {
  /** What to do with interrupted Sessions after a previous process that settled. */
  policy: SessionAutoResumePolicy
  /** What to do with interrupted Sessions after a previous process that stopped before settling. */
  unsettledPolicy: SessionAutoResumePolicy
  /** Milliseconds after startup and after the latest restoration start before the process counts as settled. */
  settleMs: number
  /** Most Sessions restored at the same time. */
  concurrency: number
  /** Most undecided Sessions the recovery card lists one by one; above it the user continues all or none. */
  selectionLimit: number
}

/** What startup does with an interrupted Session: restore and continue it, list it for a decision, or forget it. */
export type SessionAutoResumePolicy = 'resume' | 'ask' | 'off'
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-session-auto-resume -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-session-title-all-prompts-llm -->
<a id="qilin-agentexperimental-session-title-all-prompts-llm"></a>

## `@qilin-agent/experimental-session-title-all-prompts-llm`

- `inject`: `sessionTitle` · `llm` · `sessions`
- `refs`: [`SessionTitleLlmConfig`](../packages/session/session-title-llm/src/index.ts)
- `source`: [`packages/experimental/session-title-all-prompts-llm/src/index.ts:28`](../packages/experimental/session-title-all-prompts-llm/src/index.ts)

```ts config-catalog
/** Required execution controls plus this provider's title-length targets; no defaults. */
export interface Config extends SessionTitleLlmConfig {
  /** Target word count for non-CJK titles. */
  readonly targetWords: number
  /** Target character count for Chinese, Japanese, or Korean titles. */
  readonly targetCjkCharacters: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-session-title-all-prompts-llm -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-speech-to-text -->
<a id="qilin-agentexperimental-speech-to-text"></a>

## `@qilin-agent/experimental-speech-to-text`

- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/experimental/speech-to-text/src/index.ts:31`](../packages/experimental/speech-to-text/src/index.ts)

```ts config-catalog
/** Live selection read before a transcription starts; `configure()` writes it through the profile. */
export interface Config {
  /** Registered provider selected when the caller omits an id, or `auto` to follow `autoOrder`. */
  defaultProvider: Volatile<string>
  /** Provider ids considered by automatic selection, in preference order; required while `defaultProvider` is `auto`. */
  autoOrder: string[]
  /** Provider language hint selected when the caller omits one. */
  language: Volatile<string>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-speech-to-text -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-speech-to-text-sensevoice -->
<a id="qilin-agentexperimental-speech-to-text-sensevoice"></a>

## `@qilin-agent/experimental-speech-to-text-sensevoice`

- `inject`: `speechToText` · `subprocess`
- `source`: [`packages/experimental/speech-to-text-sensevoice/src/config.ts:6`](../packages/experimental/speech-to-text-sensevoice/src/config.ts)

```ts config-catalog
/** Local runtime, inference, and retention settings. */
export interface Config {
  /** Unique registration id; consumers select this exact id. */
  providerId: string
  /** Absolute directory for verified ONNX models. */
  dataRoot: string
  /** Existing directory containing the selected ONNX model and tokens.txt; omission downloads verified files. */
  modelDirectory?: string | undefined
  /** Existing Silero VAD ONNX file; omission downloads the verified model. */
  vadModelPath?: string | undefined
  /** Weight precision; INT8 minimizes first-use download and model storage. */
  precision: 'int8' | 'fp32'
  /** Explicit Hugging Face-compatible origin; bypasses automatic selection and public fallback. */
  modelOrigin?: string | undefined
  /** Hugging Face-compatible origins compared before downloading each missing asset. */
  modelOrigins: string[]
  /** Deadline for concurrent HEAD probes, including redirects to the actual asset. */
  modelProbeTimeoutMs: number
  /** CPU intra-operation thread count. */
  threads: number
  /** Maximum speech segment length passed to the recognizer. */
  segmentSeconds: number
  /** Silero speech probability threshold. */
  vadThreshold: number
  /** Minimum speech duration retained by VAD. */
  minSpeechSeconds: number
  /** Silence separating two speech segments. */
  minSilenceSeconds: number
  /** Recording audio restored ahead of the first VAD segment, which cold start reports late; zero disables it. */
  vadOnsetPaddingSeconds: number
  /** Maximum decoded WAV bytes accepted by the private worker. */
  maxAudioBytes: number
  /** Deadline for runtime preparation and cold model loading. */
  prepareTimeoutMs: number
  /** Deadline for one inference after the worker is ready. */
  inferenceTimeoutMs: number
  /** Idle period before stopping the worker; zero keeps it warm. */
  idleTimeoutMs: number
  /** Maximum accepted running and waiting transcriptions. */
  maxPending: number
  /** Managed process termination grace period. */
  graceMs: number
  /** Maximum retained worker diagnostic bytes. */
  maxLogBytes: number
  /** Maximum transcript response bytes. */
  maxResponseBytes: number
  /** Minimum interval between intermediate download progress notifications. */
  progressIntervalMs: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-speech-to-text-sensevoice -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-text-to-speech -->
<a id="qilin-agentexperimental-text-to-speech"></a>

## `@qilin-agent/experimental-text-to-speech`

- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/experimental/text-to-speech/src/index.ts:24`](../packages/experimental/text-to-speech/src/index.ts)

```ts config-catalog
/** Composition choice and the live voice preference, both read when a synthesis is resolved. */
export interface Config {
  /** Id of the registered provider that speaks every request. */
  defaultProvider: string
  /** Saved voice id, written by `configure()`; absent, or a voice the provider does not offer, selects the provider's default. */
  voice: Volatile<string | undefined>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-text-to-speech -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-text-to-speech-deepseek -->
<a id="qilin-agentexperimental-text-to-speech-deepseek"></a>

## `@qilin-agent/experimental-text-to-speech-deepseek`

- `inject`: `textToSpeech`
- `source`: [`packages/experimental/text-to-speech-deepseek/src/config.ts:11`](../packages/experimental/text-to-speech-deepseek/src/config.ts)

```ts config-catalog
/** Registration id, wait bound, credential reference, and endpoint of one synthesis request. */
export interface Config {
  /** Unique registration id; `text-to-speech` selects this exact id. */
  providerId: string
  /** Longest wait, in milliseconds, for the next audio bytes while a consumer is asking, the first bytes included. */
  idleTimeoutMs: number
  /** Credential reference of the API key sent as the `x-api-key` header. */
  apiKeyEnv: string
  /** Speech synthesis endpoint root; the default is the DeepSeek API origin. */
  baseURL?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-text-to-speech-deepseek -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-timeline -->
<a id="qilin-agentexperimental-timeline"></a>

## `@qilin-agent/experimental-timeline`

- `inject`: `agents` · `sessions` · `sessionProjections` · `tools` · `llm` · `systemPrompt`
- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/experimental/timeline/src/config.ts:51`](../packages/experimental/timeline/src/config.ts)

```ts config-catalog
/** Loader input with live references for settings that can change without a restart. */
export interface PluginConfig extends Pick<Config, 'maxTasks' | 'maxTrees' | 'maxConcurrent' | 'timeoutMs' | 'maxResponseBytes' | 'reportMaxTokens'> {
  /** Generate new interval reports. */
  reportsEnabled: Volatile<Config['reportsEnabled']>
  /** Minimum elapsed time between reports, in milliseconds. */
  intervalMs: Volatile<Config['intervalMs']>
  /** Ratios between successive report periods. */
  rollupFactors: Volatile<Config['rollupFactors']>
  /** Language for task trees, report summaries, and discussion replies. */
  language: Volatile<Config['language']>
  /** Number of decimal places in displayed progress. */
  progressDecimals: Volatile<Config['progressDecimals']>
  /** Show progress by status on the bar. */
  segmentedProgress: Volatile<Config['segmentedProgress']>
  /** Keep Todo tools available when the agent preset provides them. */
  allowTodo: Volatile<Config['allowTodo']>
  /** Open the sidebar when the first task tree appears in a conversation. */
  autoOpenSidebar: Volatile<Config['autoOpenSidebar']>
  /** Agent iterations without an update before a reminder. */
  reminderIterations: Volatile<Config['reminderIterations']>
  /** Writing guidance for the task update tool. */
  taskPrompt: Volatile<Config['taskPrompt']>
  /** Instructions shared by all report levels. */
  summaryPrompt: Volatile<Config['summaryPrompt']>
  /** Extra report instructions for each level. */
  levelPrompts: Volatile<Config['levelPrompts']>
}

/** Profile-owned task tracking, report cadence, and summarization instructions. */
export interface Config {
  /** Generate new interval reports. */
  reportsEnabled: boolean
  /** Minimum elapsed time between reports, in milliseconds. */
  intervalMs: number
  /** Ratios between successive report periods. */
  rollupFactors: number[]
  /** Language for task trees, report summaries, and discussion replies. */
  language: Language
  /** Host display language used for task and report text. */
  uiLanguage: OutputLanguage
  /** Number of decimal places in displayed progress. */
  progressDecimals: ProgressPrecision
  /** Show progress by status on the bar. */
  segmentedProgress: boolean
  /** Keep Todo tools available when the agent preset provides them. */
  allowTodo: boolean
  /** Open the sidebar when the first task tree appears in a conversation. */
  autoOpenSidebar: boolean
  /** Agent iterations without an update before a reminder. */
  reminderIterations: number
  /** Maximum tasks in one tree. */
  maxTasks: number
  /** Maximum trees in a session. */
  maxTrees: number
  /** Maximum simultaneous report requests. */
  maxConcurrent: number
  /** Maximum time for a report request, in milliseconds. */
  timeoutMs: number
  /** Maximum bytes accepted from a report response. */
  maxResponseBytes: number
  /** Writing guidance for the task update tool. */
  taskPrompt: string
  /** Instructions shared by all report levels. */
  summaryPrompt: string
  /** Extra report instructions for each level. */
  levelPrompts: string[]
  /** Maximum model tokens in one report response. */
  reportMaxTokens: number
}

/** A fixed output language, the app preference, or the language the agent chooses from the chat. */
export type Language = (typeof languages)[number]

/** One language supported for Timeline model output. */
export type OutputLanguage = (typeof outputLanguages)[number]

/** Number of displayed decimal places. */
export type ProgressPrecision = (typeof progressPrecisions)[number]
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-timeline -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-tool-ralph -->
<a id="qilin-agentexperimental-tool-ralph"></a>

## `@qilin-agent/experimental-tool-ralph`

- `inject`: `tools` · `workflowEngine` · `subagents` · `systemPrompt`
- `source`: [`packages/experimental/tool-ralph/src/index.ts:24`](../packages/experimental/tool-ralph/src/index.ts)

```ts config-catalog
/** Deployment policy for the fixed Ralph workflow. */
export interface Config {
  /** Fresh structured-output provider used for every round (default `spawn`). */
  subagentProvider?: string
  /** Default and deployment ceiling for one call's round count (default 256). */
  maxRounds?: number
  /** Maximum serialized characters in one structured handoff (default 16384). */
  maxHandoffChars?: number
  /** Maximum characters in a successful parent-facing terminal text (default 16384). */
  maxResultChars?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-tool-ralph -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-tool-session-query -->
<a id="qilin-agentexperimental-tool-session-query"></a>

## `@qilin-agent/experimental-tool-session-query`

- `inject`: `tools` · `systemPrompt` · `sessionQuery` · `sessionProjections`
- `source`: [`packages/experimental/tool-session-query/src/index.ts:28`](../packages/experimental/tool-session-query/src/index.ts)

```ts config-catalog
/** Deployment-owned search count and timeout bounds. */
export interface Config {
  /** Maximum authorized hits returned by one search call. Defaults to 100. */
  maxSearchResults?: number
  /** Cooperative full-text search deadline in milliseconds. Defaults to 30000. */
  searchTimeoutMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-tool-session-query -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-tool-terminal -->
<a id="qilin-agentexperimental-tool-terminal"></a>

## `@qilin-agent/experimental-tool-terminal`

- `inject`: `terminals` · `tools` · `systemPrompt` · `workingDirectory`
- `source`: [`packages/experimental/tool-terminal/src/index.ts:39`](../packages/experimental/tool-terminal/src/index.ts)

```ts config-catalog
/** Model-facing terminal tool configuration. */
export interface Config {
  /** Expose `run_in_background` and accept background sends (default true). */
  enableRunInBackground?: boolean
  /** Maximum UTF-8 bytes in one complete terminal or task-output result. */
  maxResultBytes?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-tool-terminal -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-translator -->
<a id="qilin-agentexperimental-translator"></a>

## `@qilin-agent/experimental-translator`

- `source`: [`packages/experimental/translator/src/index.ts:25`](../packages/experimental/translator/src/index.ts)

```ts config-catalog
/** Routing and bounds for anonymous requests and independent auxiliary-model translation. */
export interface Config {
  /** Provider selected when a consumer omits it. */
  provider: TranslationProvider
  /** Google-compatible anonymous translation endpoint. */
  googleEndpoint: string
  /** Bing-compatible Microsoft Edge browser translation endpoint. */
  bingEndpoint: string
  /** Deadline covering the request and complete response body, in milliseconds. */
  timeoutMs: number
  /** Maximum UTF-16 code units per request; at least two to admit one supplementary-plane character. */
  maxTextChars: number
  /** Maximum anonymous JSON-body bytes or retained UTF-8 model output, including reasoning. */
  maxResponseBytes: number
  /** Deadline for auxiliary route selection, storage, and complete translation output, in milliseconds. */
  llmTimeoutMs: number
  /** Requested output-token cap for independent auxiliary translation. */
  llmMaxOutputTokens: number
}

/** Anonymous endpoint or the shared auxiliary model. */
export type TranslationProvider = AnonymousTranslationProvider | 'llm'

/** Anonymous browser endpoint selected for one translation. */
export type AnonymousTranslationProvider = 'google' | 'bing'
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-translator -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-webhook-github -->
<a id="qilin-agentexperimental-webhook-github"></a>

## `@qilin-agent/experimental-webhook-github`

- `inject`: `webServer` · `webhookRuntime` · `credentials`
- `source`: [`packages/experimental/webhook-github/src/index.ts:17`](../packages/experimental/webhook-github/src/index.ts)

```ts config-catalog
/** Required GitHub ingress configuration. */
export interface Config {
  /** Adapter instance name carried to rules. */
  readonly source: string
  /** Exact absolute route path. */
  readonly path: string
  /** Credential reference containing the shared webhook secret. */
  readonly secretEnv: string
  /** Positive raw body ceiling in bytes. */
  readonly maxBodyBytes: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-webhook-github -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/experimental-worktree -->
<a id="qilin-agentexperimental-worktree"></a>

## `@qilin-agent/experimental-worktree`

- `inject`: `workingDirectory` · `fs` · `subprocess` · `sandbox` · `sandboxPolicy` · `sessionProjections`
- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/experimental/worktree/src/index.ts:45`](../packages/experimental/worktree/src/index.ts)

```ts config-catalog
/** Worktree location, generated names, executables, subprocess resource limits, and the archive cleanup switch. */
export interface Config {
  /** Keep every checkout when its Session is archived; editable live from the Plugins page. */
  retainOnArchive: Volatile<boolean>
  /** Relative checkout pool inside the source repository. */
  directory?: string
  /** Prefix for automatically generated branch and checkout names. */
  namePrefix?: string
  /** Executable name or absolute execution-world path of a Git release that honors `GIT_NO_LAZY_FETCH`. */
  gitCommand?: string
  /** Node executable used for sandboxed directory allocation. */
  nodeCommand?: string
  /** Deadline in milliseconds for one command. */
  timeoutMs?: number
  /** Subprocess termination grace in milliseconds. */
  graceMs?: number
  /**
   * Maximum captured bytes per subprocess output stream; archive inspection
   * streams `git status`, and inspection and restoration stream the worktree
   * listing, so it bounds only their stderr.
   */
  maxOutputBytes?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/experimental-worktree -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/feishu -->
<a id="qilin-agentfeishu"></a>

## `@qilin-agent/feishu`

- `inject`: `cliAccounts` · `skills` · `subprocess`
- `source`: [`packages/connector/feishu/src/index.ts:33`](../packages/connector/feishu/src/index.ts)

```ts config-catalog
/** Where lark-cli is. */
export interface Config {
  /**
   * Absolute directory holding the `lark-cli` executable, which the plugin then never downloads. Defaults to the
   * installed `@larksuite/cli` package.
   */
  binDir?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/feishu -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/file-reference-local -->
<a id="qilin-agentfile-reference-local"></a>

## `@qilin-agent/file-reference-local`

- `inject`: `agents`
- `source`: [`packages/context/file-reference-local/src/index.ts:37`](../packages/context/file-reference-local/src/index.ts)

```ts config-catalog
/** Local file-reference discovery configuration. */
export interface Config {
  /** Maximum ranked candidates returned for one query. */
  maxResults?: number
  /** Maximum indexed files and directories per agent workspace. */
  maxEntries?: number
  /** Directory basenames never traversed or offered. */
  excludedDirectories?: string[]
}
```
<!-- END GENERATED config-catalog:@qilin-agent/file-reference-local -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/frame-forwarding -->
<a id="qilin-agentframe-forwarding"></a>

## `@qilin-agent/frame-forwarding`

- `source`: [`packages/shared-texture/frame-forwarding/src/config.ts:13`](../packages/shared-texture/frame-forwarding/src/config.ts)

```ts config-catalog
/** Receiver limits passed to the Host service. */
export interface Config {
  /** Maximum surfaces per channel. Video needs one displayed surface, one in flight and one for the producer to render into. */
  maxFrames: number
  /**
   * Native surface allocation budget that every channel of the Desktop window shares, including idle pooled surfaces:
   * `auto` is half of physical memory and at least 256 MiB. The budget never exceeds physical memory; a larger byte
   * count is reduced to it with a Host warning when the first channel opens. A producer whose allocation does not fit
   * waits until other channels return surfaces.
   */
  maxBytes: 'auto' | number
  /**
   * Deadline for adapter detection, native frame delivery including each Desktop shared-texture exchange, producer
   * handshakes, and producer acknowledgements, in milliseconds. A frame's presentation through Desktop waits at most
   * 30000 of them, Desktop's limit.
   */
  requestTimeoutMs: number
  /** Maximum control requests per producer connection awaiting acknowledgement. */
  maxPendingRequests: number
  /**
   * Channel events retained for a renderer that has not read them yet. A newer state of a channel replaces its queued
   * one; beyond the limit the unread events become one snapshot of every channel's state, including unread closures of
   * channels already torn down, and unread frame errors are dropped.
   */
  maxQueuedEvents: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/frame-forwarding -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/fs-exec-host -->
<a id="qilin-agentfs-exec-host"></a>

## `@qilin-agent/fs-exec-host`

- `inject`: `fs`
- `source`: [`packages/fs/fs-exec-host/src/index.ts:53`](../packages/fs/fs-exec-host/src/index.ts)

```ts config-catalog
/** Deployment declaration of the execution hosts a Session may target. */
export interface Config {
  /**
   * The declared hosts. Ids are unique and nonempty; root directories are
   * absolute in POSIX, UNC, or drive syntax. A host with no attached
   * filesystem resolves to the Host's own filesystem rooted at `rootDir`.
   */
  readonly hosts: ExecHostConfigEntry[]
}

/** One configured execution host: a nonempty id and an absolute root directory. */
export interface ExecHostConfigEntry {
  /** Stable host identity the wire carries as `hostId`. */
  readonly id: string
  /** Absolute directory root of the host's file view. */
  readonly rootDir: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/fs-exec-host -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/fs-local -->
<a id="qilin-agentfs-local"></a>

## `@qilin-agent/fs-local`

- `source`: [`packages/fs/fs-local/src/index.ts:54`](../packages/fs/fs-local/src/index.ts)

```ts config-catalog
/** Configuration for the local filesystem backend. */
export interface Config {
  /** Base directory for relative paths. Defaults to `process.cwd()`. */
  cwd?: string
  /**
   * Exclusive UTF-8 byte limit on each overwrite-diff side, capped by the
   * runtime's safe allocation/decode maximum. Defaults to 10 MiB.
   */
  diffBasisMaxBytes?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/fs-local -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/fs-sandbox -->
<a id="qilin-agentfs-sandbox"></a>

## `@qilin-agent/fs-sandbox`

- `inject`: `sandboxPolicy`
- `refs`: [`LocalConfig`](#qilin-agentfs-local)
- `source`: [`packages/fs/fs-sandbox/src/index.ts:47`](../packages/fs/fs-sandbox/src/index.ts)

```ts config-catalog
/**
 * Plugin config: the local backend's knobs verbatim (`cwd` resolution default
 * and `diffBasisMaxBytes` overwrite-presentation bound). The sandbox default
 * (mode + `workspace-write` fallback root) is NOT here — `ctx.sandboxPolicy`
 * resolves each calling session for every enforcing capability.
 */
export type Config = LocalConfig
```
<!-- END GENERATED config-catalog:@qilin-agent/fs-sandbox -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/goal -->
<a id="qilin-agentgoal"></a>

## `@qilin-agent/goal`

- `inject`: `agents` · `sessionProjections`
- `source`: [`packages/goal/goal/src/index.ts:172`](../packages/goal/goal/src/index.ts)

```ts config-catalog
/** Deployment defaults for goal creation. */
export interface Config {
  /** Total rounds used when a create request omits its own cap. */
  defaultMaxGoalRounds?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/goal -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/headless -->
<a id="qilin-agentheadless"></a>

## `@qilin-agent/headless`

- `inject`: `agentDefaultModel` · `agents` · `sessions`
- `source`: [`packages/bundle/headless/src/index.ts:48`](../packages/bundle/headless/src/index.ts)

```ts config-catalog
/** Plugin config: the task and run options resolved from this app's injected provider service. */
export interface Config {
  /** The prompt text for the single run; absent when the task arrives on stdin. */
  task?: string
  /** Exact Session identity to adopt; absent for a fresh random identity. An id with no stored Session fails. */
  sessionId?: string
  /** Whether stdout carries the machine-readable event stream instead of final text. */
  json?: boolean
  /** Wall-clock milliseconds this run joins background subagent settlement; defaults to 10000. */
  settlementDeadlineMs?: number
  /** Parent turns this run may drive to read queued settlement notices; defaults to 8. */
  settlementMaxTurns?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/headless -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/hmr -->
<a id="qilin-agenthmr"></a>

## `@qilin-agent/hmr`

- `refs`: `ChokidarOptions` (`chokidar`)
- `source`: [`packages/boot/hmr/src/index.ts:59`](../packages/boot/hmr/src/index.ts)

```ts config-catalog
/** Module roots and watcher timing, with Chokidar deployment options. */
export interface HmrConfig extends ChokidarOptions {
  /** Directory resolved against the owning context's base URL. */
  base?: string
  /** Module watch roots; an empty list leaves only explicit configuration watches. */
  root: string[]
  /** Milliseconds for combining module changes. */
  debounce: number
  /** Glob patterns excluded from module watching. */
  ignored: string[]
}
```
<!-- END GENERATED config-catalog:@qilin-agent/hmr -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/host-directory-picker-browse -->
<a id="qilin-agenthost-directory-picker-browse"></a>

## `@qilin-agent/host-directory-picker-browse`

- `source`: [`packages/host/directory-picker-browse/src/index.ts:181`](../packages/host/directory-picker-browse/src/index.ts)

```ts config-catalog
/** Validated plugin configuration. */
export interface Config {
  /** Complete-result bound of one listing level; see {@link BrowseDirectoryPicker.Config}. */
  maxEntries: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/host-directory-picker-browse -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/host-frontend-static -->
<a id="qilin-agenthost-frontend-static"></a>

## `@qilin-agent/host-frontend-static`

- `inject`: `webServer` · `connection`
- `source`: [`packages/host/frontend-static/src/index.ts:41`](../packages/host/frontend-static/src/index.ts)

```ts config-catalog
/** Plugin config: the dist anchor, its index entry paths, and its public documents. */
export interface Config {
  /** Absolute path of index.html inside the dist root. */
  distIndex: string
  /**
   * Request paths that serve the index document. Each one passes Connection's
   * index authorization before its bytes are read. An omitted or empty list
   * follows the transport's entry path plus `/index.html`, so the path a
   * deployment hands a browser is always one this server answers.
   */
  indexPaths?: string[]
  /**
   * Public documents served without index authorization: the landing page and
   * the sign-in page of an assembly whose entry path is the application.
   * @default []
   */
  documents?: StaticDocument[]
}

/** One public document served at a fixed request path, before index authorization. */
export interface StaticDocument {
  /** Absolute request pathname, no trailing slash. */
  path: string
  /** File name inside the dist root. */
  file: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/host-frontend-static -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/host-open-in-app -->
<a id="qilin-agenthost-open-in-app"></a>

## `@qilin-agent/host-open-in-app`

- `inject`: `webServer` · `connection` · `subprocess`
- `source`: [`packages/host/open-in-app/src/index.ts:50`](../packages/host/open-in-app/src/index.ts)

```ts config-catalog
/** Open-in-app host configuration. */
export interface Config {
  /**
   * Per-command deadline in milliseconds for catalog-resolution host
   * commands (`xcode-select`, the Windows registry reads).
   */
  readonly probeTimeoutMs: number
  /**
   * Per-command deadline in milliseconds for icon-extraction host commands
   * (`plutil`/`sips` on macOS, the PowerShell extraction on Windows).
   */
  readonly iconTimeoutMs: number
  /**
   * Early-failure watch window per launch, in milliseconds: a launcher still
   * running when the window closes counts as launched and keeps running, so
   * this bounds how long the open route holds a successful launch, not how
   * long an application may live.
   */
  readonly launchWatchMs: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/host-open-in-app -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/host-preview-media -->
<a id="qilin-agenthost-preview-media"></a>

## `@qilin-agent/host-preview-media`

- `inject`: `webServer` · `connection` · `sessions` · `sandboxPolicy` · `fs`
- `source`: [`packages/host/preview-media/src/index.ts:44`](../packages/host/preview-media/src/index.ts)

```ts config-catalog
/** Cordis row selecting the media limit. */
export interface Config {
  /** Ceiling in bytes for one whole-file (non-ranged) response. */
  mediaLimitBytes?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/host-preview-media -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/host-webserver -->
<a id="qilin-agenthost-webserver"></a>

## `@qilin-agent/host-webserver`

- `source`: [`packages/host/webserver/src/index.ts:117`](../packages/host/webserver/src/index.ts)

```ts config-catalog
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
```
<!-- END GENERATED config-catalog:@qilin-agent/host-webserver -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/jobs-local -->
<a id="qilin-agentjobs-local"></a>

## `@qilin-agent/jobs-local`

- `source`: [`packages/jobs/jobs-local/src/index.ts:46`](../packages/jobs/jobs-local/src/index.ts)

```ts config-catalog
/** Configuration for the process-local job registry. */
export interface Config {
  /**
   * Maximum `running` plus `stopping` jobs per exact owner or in the shared unowned bucket;
   * omission defaults to 10.
   */
  maxConcurrentJobsPerOwner?: number
  /** Live ring retention per job in UTF-8 bytes; omission defaults to 262144. */
  retainBytes?: number
  /**
   * Ring retention kept after a job settles, in UTF-8 bytes; omission defaults to 16384.
   * Settlement keeps every byte the model cursor has not consumed on top of
   * this cap; the first terminal model read then trims to it.
   */
  settledRetainBytes?: number
  /** Poll interval for a job's pull sources, in milliseconds; omission defaults to 150. */
  pumpPollMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/jobs-local -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/kylin-host-runner -->
<a id="qilin-agentkylin-host-runner"></a>

## `@qilin-agent/kylin-host-runner`

- `inject`: `tools`
- `source`: [`packages/extensions/kylin-host-runner/src/index.ts:94`](../packages/extensions/kylin-host-runner/src/index.ts)

```ts config-catalog
/** Runner configuration. */
export interface Config {
  /** Maximum synchronous VM evaluation time in milliseconds. */
  vmTimeoutMs?: number
  /** Maximum wait for a valid Client inspect response in milliseconds. */
  clientInspectTimeoutMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/kylin-host-runner -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/linear -->
<a id="qilin-agentlinear"></a>

## `@qilin-agent/linear`

- `inject`: `mcpManager` · `systemPrompt`
- `source`: [`packages/connector/linear/src/index.ts:29`](../packages/connector/linear/src/index.ts)

```ts config-catalog
/** Linear MCP endpoint and tool loading for the managed server entry. */
export interface Config {
  /** Streamable HTTP MCP endpoint; defaults to Linear's hosted server. */
  url: string
  /** `on-demand` (default) keeps Linear's tools hidden from each agent until it loads them; `eager` sends all of them. */
  toolLoading: 'eager' | 'on-demand'
}
```
<!-- END GENERATED config-catalog:@qilin-agent/linear -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/llm-deepseek-api-key -->
<a id="qilin-agentllm-deepseek-api-key"></a>

## `@qilin-agent/llm-deepseek-api-key`

- `inject`: `llm`
- `refs`: [`ModelListingConfig`](../packages/llm/llm-deepseek/src/index.ts) · [`ProtocolConfig`](../packages/llm/llm-deepseek/src/index.ts) · `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/llm/llm-deepseek-api-key/src/config.ts:18`](../packages/llm/llm-deepseek-api-key/src/config.ts)

```ts config-catalog
/** Messages configuration with a per-request API-key reference. */
export interface Config extends ProtocolConfig, ModelListingConfig {
  /** Credential reference resolved per request; defaults to DEEPSEEK_API_KEY. */
  apiKeyEnv: Volatile<string>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/llm-deepseek-api-key -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/llm-pi-ai -->
<a id="qilin-agentllm-pi-ai"></a>

## `@qilin-agent/llm-pi-ai`

- `inject`: `llm`
- `refs`: `Api` (`@earendil-works/pi-ai`) · `CacheRetention` (`@earendil-works/pi-ai`) · `ChatTemplateKwargValue` (`@earendil-works/pi-ai`) · `GoogleCompat` (`@earendil-works/pi-ai`) · `Model` (`@earendil-works/pi-ai`) · `ModelThinkingLevel` (`@earendil-works/pi-ai`) · `OpenAICompletionsCompat` (`@earendil-works/pi-ai`) · [`RetryPolicyConfig`](../packages/llm/llm/src/index.ts) · `ThinkingBudgets` (`@earendil-works/pi-ai`) · `Transport` (`@earendil-works/pi-ai`) · `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/llm/llm-pi-ai/src/config.ts:254`](../packages/llm/llm-pi-ai/src/config.ts)

```ts config-catalog
/** Plugin configuration: the provider routes this instance owns. */
export interface Config {
  /**
   * pi-ai provider routes, keyed by provider. An empty (or omitted) dict is
   * the dormant settings-driven posture: the adapter mounts with no routes
   * and registers them the moment a settings section supplies profiles.
   */
  providers: Volatile<Record<string, PiAiProviderProfile>>
}

/** Configuration for one pi-ai provider route; the `providers` dict key IS the route. */
export interface PiAiProviderProfile {
  /** Credential reference (environment-variable name) resolved per request through `ctx.credentials`. */
  apiKeyEnv?: string
  /** Name shown by configuration surfaces; defaults to the route key. */
  displayName?: string
  /**
   * Wire protocol every model on this route speaks. Omission keeps each
   * installed catalog model's own protocol, which is why a catalog route needs
   * no protocol at all; a route the catalog does not ship must name one.
   */
  api?: string
  /** Endpoint for this route's models; defaults to the installed catalog's endpoint. */
  baseURL?: string
  /**
   * This route's model catalog. Omission serves the installed catalog for the
   * route unchanged; an explicit list replaces it, each entry defaulting its
   * unset fields from the installed model of the same id.
   */
  models?: PiAiModelProfile[]
  /**
   * Installed-catalog customizations by model id: each entry reshapes that
   * one model with the same fields a {@link models} entry takes, while the
   * rest of the catalog keeps serving untouched. Only meaningful on a catalog
   * route with no `models` list — `models` already replaces the catalog, so
   * an override beside it, on a route the catalog does not ship, or naming a
   * model the catalog does not describe is refused rather than skipped.
   */
  modelOverrides?: Record<string, PiAiModelOverride>
  /**
   * pi-ai wire-compatibility switches defaulting every model on this route
   * whose protocol declares them; each model's own `compat` overrides per
   * field. What neither sets keeps the installed catalog entry's value, then
   * pi-ai's own detection. A switch no model on the route could read is
   * refused rather than left looking applied.
   */
  compat?: PiAiCompatProfile
  /**
   * Context capacity for a model this route lists that neither the entry nor
   * the installed catalog sizes (default 262,144). A guess by construction, so
   * a deployment whose gateway serves smaller models corrects it here.
   */
  defaultContextWindow?: number
  /**
   * Output capability for a model this route lists that neither the entry nor
   * the installed catalog sizes (default 32,768). This sizes the model; it
   * never becomes a per-request cap on its own.
   */
  defaultMaxTokens?: number
  /**
   * Request modalities for a model this route lists that neither its entry's
   * {@link PiAiModelProfile.input} nor the installed catalog declares (default
   * `[text]`). A fallback like the capacities above, not an override: a
   * catalog model keeps the modalities the catalog records for it, and this
   * value never narrows one. A gateway serving vision models the catalog does
   * not describe declares `[text, image]` once here instead of on every entry.
   * Unlike an entry's list, this one may not be empty — nothing sits below it
   * to answer instead.
   */
  defaultInput?: PiAiModality[]
  /** Provider request headers, validated against Fetch when the profile resolves; Harness attribution wins reserved names. */
  headers?: Record<string, string>
  /** Provider-neutral pi-ai reasoning level. */
  reasoning?: ModelThinkingLevel
  /** Token budgets used by reasoning providers that support them. */
  thinkingBudgets?: ThinkingBudgets
  /** Prompt-cache retention preference. */
  cacheRetention?: CacheRetention
  /** Streaming transport preference. */
  transport?: Transport
  /** HTTP/provider SDK timeout in milliseconds. */
  timeoutMs?: number
  /** WebSocket connection timeout in milliseconds. */
  websocketConnectTimeoutMs?: number
  /** Maximum provider idle time while one stream read is outstanding. */
  streamIdleTimeoutMs?: number
  /**
   * Maximum base64-encoded image payload per request. When a request's
   * accumulated images exceed it, the oldest images are replaced by text
   * placeholders until the request fits, so a long session keeps completing
   * requests instead of being rejected by a request-size cap.
   */
  maxRequestImageBytes?: number
  /**
   * Maximum retained image occurrences per request. A request carrying more
   * fails with `IMAGE_OFFLOAD_REQUIRED` naming how many of the oldest
   * occurrences to offload.
   */
  maxRequestImages?: number
  /**
   * Oldest occurrences offloaded per count overflow (default 10, capped at
   * {@link maxRequestImages}); an explicit value must not exceed it. Larger
   * steps rewrite the request prefix less often.
   */
  imageOffloadCountQuantum?: number
  /** Total-pixel budget for each deterministic inline request version. */
  requestImagePixelBudget?: number
  /**
   * Raw encoded-byte target for each deterministic inline request version;
   * the smallest quality-ladder output is used when no quality fits.
   */
  requestImageMaxBytes?: number
  /** Provider-owned model-request retry policy; omission uses normal mode with five retries. */
  retryPolicy?: RetryPolicyConfig
}

/** One configured model entry: an id plus the catalog fields it overrides. */
export interface PiAiModelProfile {
  /** Model id sent to the provider and accepted by {@link GenerateOptions.model}. */
  id: string
  /** Display name for selectors; defaults to the catalog name, then the id. */
  name?: string
  /** Maximum combined request and response context in tokens. */
  contextWindow?: number
  /**
   * Maximum output tokens. Configuring one also makes it this model's
   * per-request default; a value inherited from the installed catalog, or the
   * route's fallback, is the model's capability and never becomes a request
   * default on its own.
   */
  maxTokens?: number
  /**
   * Request modalities this model accepts. Absent — or empty, which describes
   * a model that accepts nothing and so states no answer either — keeps the
   * installed catalog entry's modalities, then the route's `defaultInput`.
   * Declaring images is what makes a hand-declared vision model usable, and
   * declaring text alone corrects a catalog model whose gateway does not serve
   * what the catalog records. This is a claim about the endpoint, not a check
   * of it: nothing interrogates a gateway for what it accepts, so a model
   * claiming images its endpoint refuses is refused by the provider instead,
   * mid-turn.
   */
  input?: PiAiModality[]
  /**
   * Selectable reasoning efforts. Absent inherits the installed catalog
   * entry's capability (a hand-declared model has none and does not reason);
   * `false` declares a non-reasoning model, which is how a profile strips
   * reasoning from a catalog model its gateway cannot serve; a non-empty dict
   * declares the offered levels and their wire spellings.
   */
  reasoningEfforts?: false | PiAiReasoningEfforts
  /** pi-ai wire-compatibility switches for this model, winning over the route's per field; one its protocol does not declare is refused. */
  compat?: PiAiCompatProfile
}

/**
 * Customization of one installed catalog model, keyed by its id in the
 * route's `modelOverrides` dict — the same fields a `models` entry may set,
 * with the id living in the key. Unlike a `models` list, overrides leave the
 * rest of the catalog serving untouched, which is what makes "correct one
 * model, keep the other thirty-seven" a three-line edit.
 */
export type PiAiModelOverride = Omit<PiAiModelProfile, 'id'>

/**
 * pi-ai wire-compatibility switches, set on the route (its models' default) or
 * per model (winning over the route, field by field).
 *
 * pi-ai decides each of these from the provider id and baseURL when no layer
 * sets it, and a private gateway's URL says nothing: for an endpoint it does
 * not recognize the detection answers as though it were OpenAI itself, which
 * is wrong for most OpenAI-compatible gateways. So every field here is one a
 * deployment must be able to state because nothing can infer it, while the
 * fields pi-ai's catalog sets for a named vendor stay withheld.
 *
 * A field belongs to the protocols whose upstream compat type declares it: a
 * model-level switch its protocol does not take fails resolution, and a
 * route-level one skips past models it cannot fit. "The three Responses
 * protocols" below means `openai-responses`, `azure-openai-responses`, and
 * `openai-codex-responses`, which pi-ai gives one shared compat type, so a
 * switch settable on one is settable on all three.
 */
export interface PiAiCompatProfile {
  /** Whether the endpoint accepts `store`; `openai-completions`. */
  supportsStore?: boolean
  /**
   * Whether the endpoint accepts the `developer` role for the system prompt,
   * which pi-ai sends only to a reasoning model; `false` keeps `system`.
   * `openai-completions` and the three Responses protocols.
   */
  supportsDeveloperRole?: boolean
  /** Whether the endpoint accepts `reasoning_effort`; `openai-completions`. */
  supportsReasoningEffort?: boolean
  /** Whether the endpoint accepts `stream_options: {include_usage: true}`; `openai-completions`. */
  supportsUsageInStreaming?: boolean
  /**
   * Whether streams include `finish_reason`; `false` lets pi-ai infer the
   * terminal reason when the stream ends; `openai-completions`.
   */
  supportsFinishReason?: boolean
  /** Which output-cap field the endpoint reads; `openai-completions`. */
  maxTokensField?: NonNullable<OpenAICompletionsCompat['maxTokensField']>
  /** Whether tool results must carry `name`; `openai-completions`. */
  requiresToolResultName?: boolean
  /** Whether a user message after tool results needs an assistant message between; `openai-completions`. */
  requiresAssistantAfterToolResult?: boolean
  /** Whether a replayed assistant message without text sends `""` instead of `null` content; `openai-completions`. */
  requiresNonNullAssistantContent?: boolean
  /** Whether a request without tools sends `"tools": []` once the conversation holds tool calls or tool results; `openai-completions`. */
  requiresToolsWithToolHistory?: boolean
  /** Whether thinking blocks must travel as text in `<thinking>` delimiters; `openai-completions`. */
  requiresThinkingAsText?: boolean
  /** Whether replayed assistant messages need an empty `reasoning_content` while reasoning is on; `openai-completions`. */
  requiresReasoningContentOnAssistantMessages?: boolean
  /** Reasoning parameter format the endpoint expects; `openai-completions`. */
  thinkingFormat?: PiAiThinkingFormat
  /**
   * Kwargs sent as `chat_template_kwargs`, which pi-ai reads only under the
   * two `chat-template` thinking formats; `openai-completions`. Nothing checks
   * that pairing: the format in force may come from the installed catalog
   * entry or from pi-ai's own baseURL detection, neither of which resolution
   * can read, so kwargs set beside another format are sent nowhere.
   */
  chatTemplateKwargs?: Record<string, PiAiChatTemplateKwarg>
  /** Arguments sent as `chat_template_args` under the `baseten` thinking format; `openai-completions`. */
  chatTemplateArgs?: Record<string, PiAiChatTemplateKwarg>
  /** Alias for `thinkingTokenBudgetField: "thinking_token_budget"`; an explicit field wins. `openai-completions`. */
  supportsThinkingTokenBudget?: boolean
  /** Request field carrying the reasoning budget from `thinkingBudgets`; omitted unless configured. `openai-completions`. */
  thinkingTokenBudgetField?: PiAiThinkingTokenBudgetField
  /** vLLM scheduler `priority`; lower runs earlier, and the server must enable priority scheduling. Omitted unless configured. */
  vllmPriority?: number
  /** Whether `openai-responses` accepts `max_output_tokens`; `false` omits it. Azure and Codex ignore this shared compat field. */
  supportsMaxOutputTokens?: boolean
  /**
   * Whether the endpoint accepts `strict` in tool definitions;
   * `openai-completions`, the three Responses protocols, `bedrock-converse-stream`.
   */
  supportsStrictMode?: boolean
  /**
   * How a Gemini model takes its thinking setting: `level` sends
   * `thinkingLevel` (Gemini 3 and later, Gemma 4) and `budget` sends
   * `thinkingBudget` in tokens (Gemini 2.5). Unset keeps the installed catalog
   * entry's value; without one, pi-ai decides from the model id and sends a
   * budget to `gemini-helium`, whose id names no version.
   * `google-generative-ai`, `google-vertex`.
   */
  thinkingConfig?: PiAiGoogleThinkingConfig
  /**
   * Whether function calls and their results must carry the tool call id, as
   * Gemini 3 and later require. Unset keeps the installed catalog entry's
   * value; without one, pi-ai decides from the version in the model id.
   * `google-generative-ai`, `google-vertex`.
   */
  requiresToolCallId?: boolean
  /** Prompt-cache marker convention; `openai-completions`. */
  cacheControlFormat?: NonNullable<OpenAICompletionsCompat['cacheControlFormat']>
  /** When the request carries `prompt_cache_key`; `openai-completions`, `openai-responses`, `azure-openai-responses`. */
  promptCacheKeyMode?: PiAiPromptCacheKeyMode
  /**
   * Whether the endpoint accepts long prompt-cache retention;
   * `openai-completions`, the three Responses protocols, `anthropic-messages`.
   */
  supportsLongCacheRetention?: boolean
  /** Whether the endpoint accepts per-tool `eager_input_streaming`; `anthropic-messages`. */
  supportsEagerToolInputStreaming?: boolean
  /** Whether the endpoint accepts `cache_control` on tool definitions; `anthropic-messages`. */
  supportsCacheControlOnTools?: boolean
  /** Whether the endpoint accepts the `temperature` request field; `anthropic-messages`. */
  supportsTemperature?: boolean
  /** Whether to force adaptive thinking regardless of model id; `anthropic-messages`. */
  forceAdaptiveThinking?: boolean
  /** Whether to replay an empty thinking signature instead of converting thinking to text; `anthropic-messages`. */
  allowEmptySignature?: boolean
  /** Whether the endpoint accepts Anthropic strict tool schemas; `anthropic-messages`. */
  supportsStrictTools?: boolean
  /** Whether the endpoint continues Anthropic message threads; `anthropic-messages`. */
  supportsMessageThreads?: boolean
  /** Whether the endpoint reads a `system` message placed after the first user message; `anthropic-messages`. */
  supportsMidConvoSystemMessages?: boolean
  /** Whether the endpoint accepts `tool_addition` and `tool_removal` blocks; `anthropic-messages`. */
  supportsMidConvoToolChanges?: boolean
}

/** One request modality a pi-ai model may accept. */
export type PiAiModality = Model<Api>['input'][number]

/**
 * Selectable reasoning efforts for one model: each key is a level the model
 * offers (and selectors show), and its value is the wire spelling dispatch
 * sends for it. `off` alone may leave its value empty — "supported, send
 * nothing" — because for most providers not thinking is the parameter's
 * absence; every other declared level must name a wire value. A level absent
 * from the dict is not offered.
 */
export type PiAiReasoningEfforts = Partial<Record<ModelThinkingLevel, string | null>>

/** One reasoning-dispatch wire format a profile may name. */
export type PiAiThinkingFormat = NonNullable<OpenAICompletionsCompat['thinkingFormat']>

/** One `chat_template_kwargs` or `chat_template_args` value: a literal or a placeholder. */
export type PiAiChatTemplateKwarg = string | number | boolean | null | PiAiChatTemplatePlaceholder

/** The reasoning-budget field spellings pi-ai accepts. */
export type PiAiThinkingTokenBudgetField = NonNullable<OpenAICompletionsCompat['thinkingTokenBudgetField']>

/** The thinking controls pi-ai sends to a Gemini model. */
export type PiAiGoogleThinkingConfig = NonNullable<GoogleCompat['thinkingConfig']>

/** The conditions under which pi-ai sends `prompt_cache_key`. */
export type PiAiPromptCacheKeyMode = NonNullable<OpenAICompletionsCompat['promptCacheKeyMode']>

/** A template value that dispatch fills from the request's thinking state. */
export interface PiAiChatTemplatePlaceholder {
  /** Thinking state whose value dispatch sends in this entry's place. */
  $var: PiAiChatTemplateVar
  /** Whether dispatch leaves the entry out while thinking is off. */
  omitWhenOff?: boolean
}

/** The request-state placeholders a `chat_template_kwargs` value may name. */
export type PiAiChatTemplateVar = Extract<ChatTemplateKwargValue, object>['$var']
```
<!-- END GENERATED config-catalog:@qilin-agent/llm-pi-ai -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/llm-replay -->
<a id="qilin-agentllm-replay"></a>

## `@qilin-agent/llm-replay`

- `inject`: `llm`
- `refs`: [`LlmModelBadge`](../packages/llm/llm/src/index.ts) · [`ModelModality`](../packages/llm/llm/src/index.ts) · [`RetryPolicyConfig`](../packages/llm/llm/src/index.ts) · [`SystemPromptUpdate`](../packages/llm/llm/src/index.ts) · [`ToolUpdate`](../packages/llm/llm/src/index.ts)
- `source`: [`packages/test-support/llm-replay/src/index.ts:1136`](../packages/test-support/llm-replay/src/index.ts)

```ts config-catalog
/** Plugin config: the {@link ReplayConfig} inputs, each defaulting to its `QILIN_SNAPSHOT_*` env var in `apply`. */
export interface Config {
  /** Override the fixture path; defaults to `$QILIN_SNAPSHOT_FILE`. */
  file?: string
  /** Override the sidecar path; defaults to `$QILIN_SNAPSHOT_OVERRIDE`. */
  overrideFile?: string
  /**
   * Override the child-log paths; defaults to `$QILIN_SNAPSHOT_CHILD_FILES` (a
   * path-separator-delimited list). Each is a recorded subagent session log for
   * a nested-agent scenario; absent/empty for a single-session scenario.
   */
  childFiles?: string[]
  /** Optional replay-only provider catalog; absent or empty selects catch-all waterfall replay. */
  providers?: ReplayProviderConfig[]
  /** Optional per-chunk pacing delay in ms (see {@link ReplayConfig.paceMs}); absent keeps burst yield. */
  paceMs?: number
}

/** One provider route exposed by the replay adapter. */
export interface ReplayProviderConfig {
  /** Provider route used for replay requests. */
  id: string
  /** Selector label; defaults to {@link id}. */
  name?: string
  /** Advisory models exposed to replay scenarios that exercise discovery. */
  models?: ReplayModelConfig[]
  /** Optional provider-owned retry policy used by assembled recovery snapshots. */
  retryPolicy?: RetryPolicyConfig
}

/** One model exposed by a replay-only provider catalog. */
export interface ReplayModelConfig {
  /** Model id used for replay requests. */
  id: string
  /** Selector label; defaults to {@link id}. */
  name?: string
  /** Optional selector description. */
  description?: string
  /** Optional positive integer context capacity published by the replay adapter. */
  contextWindow?: number
  /** Optional declared input modalities, so a scenario can exercise capability gates (e.g. image-capable `read_image`). */
  inputModalities?: readonly ModelModality[]
  /**
   * Optional per-request output cap the replay route materializes when callers
   * omit one, so replay reconstructs the request header a live catalog produced.
   */
  defaultMaxTokens?: number
  /**
   * Optional flat visual-token price the replay route declares for every
   * retained request image, so keyless scenarios exercise route-priced
   * request pressure; each occurrence is priced at this value plus its
   * request-preview handle text. Requires {@link inputModalities} to include
   * `image` — a text-only route never sends visual tokens. Absent declares
   * no image pricing.
   */
  imageRequestTokens?: number
  /** Optional reasoning-effort ids the replay route accepts, in display order. */
  reasoningEfforts?: string[]
  /**
   * Optional effort materialized when callers omit one; must appear in
   * {@link reasoningEfforts} or call resolution rejects the route.
   */
  defaultReasoningEffort?: string
  /** Optional in-history system prompt replacement for a keyless replay route. */
  systemPromptUpdate?: SystemPromptUpdate
  /** Optional mid-conversation tool declaration mode for a keyless replay route. */
  toolUpdate?: ToolUpdate
  /** Optional selector badge the replay catalog advertises, so keyless Web scenarios render one. */
  badge?: LlmModelBadge
}
```
<!-- END GENERATED config-catalog:@qilin-agent/llm-replay -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/llm-retry -->
<a id="qilin-agentllm-retry"></a>

## `@qilin-agent/llm-retry`

- `inject`: `agents` · `sessionProjections`
- `source`: [`packages/llm/llm-retry/src/index.ts:25`](../packages/llm/llm-retry/src/index.ts)

```ts config-catalog
/** This policy executor has no config; providers own `retryPolicy`. */
export type Config = Readonly<Record<string, never>>
```
<!-- END GENERATED config-catalog:@qilin-agent/llm-retry -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/lsp-stdio -->
<a id="qilin-agentlsp-stdio"></a>

## `@qilin-agent/lsp-stdio`

- `inject`: `fs` · `lsp` · `subprocess`
- `source`: [`packages/lsp/lsp-stdio/src/index.ts:82`](../packages/lsp/lsp-stdio/src/index.ts)

```ts config-catalog
/** Plugin configuration: provider id → local language-server configuration. */
export interface Config {
  /** Non-empty table of stable provider ids to independent local server configurations. */
  servers: Record<string, LspLocalServerConfig>
}

/** One configured local language server and its host bounds. */
export interface LspLocalServerConfig {
  /** Executable to spawn (absolute, or resolved on PATH at load). */
  command: string
  /** Lowercase leading-dot extension → LSP language id (e.g. `{ '.ts': 'typescript' }`). */
  extensionToLanguage: Record<string, string>
  /** Arguments passed to the executable (no shell). Default `[]`. */
  args?: string[]
  /** Extra env vars merged on top of the scrubbed ambient env. Default `{}`. */
  env?: Record<string, string>
  /** Static `initialize` options forwarded to the server. Default `null`. */
  initializationOptions?: unknown
  /** Static answer to every `workspace/configuration` item. Default `null`. */
  configuration?: unknown
  /** Largest single framed message accepted from the server (bytes). Default 16000000. */
  maxMessageBytes?: number
  /** Largest stderr tail retained for diagnostics (bytes). Default 1000000. */
  maxStderrBytes?: number
  /** Largest source file this host will open (bytes). Default 4000000. */
  maxDocumentBytes?: number
  /** Graceful `shutdown`/`exit` budget before escalation (ms). Default 5000. */
  shutdownTimeoutMs?: number
  /** Request-cancel and SIGTERM→SIGKILL grace (ms). Default 2000. */
  killGraceMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/lsp-stdio -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/mcp-client -->
<a id="qilin-agentmcp-client"></a>

## `@qilin-agent/mcp-client`

- `inject`: `tools`
- `source`: [`packages/mcp/mcp-client/src/index.ts:136`](../packages/mcp/mcp-client/src/index.ts)

```ts config-catalog
/** Configuration for one stdio or Streamable HTTP MCP server. */
export type Config = StdioConfig | StreamableHttpConfig

/** Config for connecting to an MCP server via a spawned child process over stdio. */
export interface StdioConfig {
  /** Selects child-process stdio transport. */
  transport: 'stdio'
  /**
   * Stable local namespace for this server's model-facing tool names
   * (`mcp__<serverName>__<rawName>`). Must match `[A-Za-z0-9_-]{1,32}` and be
   * unique among live mcp-client instances in the same registration scope.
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
  /** Optional budget for one connection attempt plus its initial tool sync, in milliseconds. */
  startupTimeoutMs?: number
  /** Budget for transport closure and local cleanup, in milliseconds (default 5000). */
  closeTimeoutMs: number
  /** Resolve `${credential:…}` in transport strings at runtime and redact resolved values from diagnostics (default false). */
  expandTemplates: boolean
  /** Fail plugin activation when the initial connection or tool synchronization fails. */
  failOnStartupError: boolean
  /** Maximum UTF-8 bytes of attributed server instructions; longer instructions are cut to fit (default 32768). */
  maxInstructionBytes?: number
  /** Automatic reconnect policy after a lost connection; omission uses the defaults. */
  reconnect?: ReconnectConfig
  /** `on-demand` lists the server's tools for agents to load instead of registering them (default `eager`). */
  toolLoading: 'eager' | 'on-demand'
  /** Maximum characters of each tool's summary in an on-demand server's prompt catalog (default 160). */
  catalogDescriptionMaxLength: number
}

/** Config for connecting to an MCP server over Streamable HTTP (SSE). */
export interface StreamableHttpConfig {
  /** Optional per-entry OAuth identity; passive connections never start browser authorization. */
  oauth?: McpOAuthConfig
  /** Selects Streamable HTTP transport. */
  transport: 'streamable-http'
  /**
   * Stable local namespace for this server's model-facing tool names
   * (`mcp__<serverName>__<rawName>`). Must match `[A-Za-z0-9_-]{1,32}` and be
   * unique among live mcp-client instances in the same registration scope.
   */
  serverName: string
  /** MCP endpoint URL. */
  url: string
  /** Additional headers attached to MCP requests. */
  headers: Record<string, string>
  /** Timeout per tool call or resource request in milliseconds. */
  toolCallTimeoutMs: number
  /** Optional budget for one connection attempt plus its initial tool sync, in milliseconds. */
  startupTimeoutMs?: number
  /** Budget for transport closure and local cleanup, in milliseconds (default 5000). */
  closeTimeoutMs: number
  /** Resolve `${credential:…}` in transport strings at runtime and redact resolved values from diagnostics (default false). */
  expandTemplates: boolean
  /** Fail plugin activation when the initial connection or tool synchronization fails. */
  failOnStartupError: boolean
  /** Maximum UTF-8 bytes of attributed server instructions; longer instructions are cut to fit (default 32768). */
  maxInstructionBytes?: number
  /** Automatic reconnect policy after a lost connection; omission uses the defaults. */
  reconnect?: ReconnectConfig
  /** `on-demand` lists the server's tools for agents to load instead of registering them (default `eager`). */
  toolLoading: 'eager' | 'on-demand'
  /** Maximum characters of each tool's summary in an on-demand server's prompt catalog (default 160). */
  catalogDescriptionMaxLength: number
}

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

/** One server's credential identity and authorization budgets. */
export interface McpOAuthConfig {
  /** Stable `mcp-client/<id>` credential-record address, unique per managed entry. */
  credentialKey: string
  /** Pre-registered public client; omission enables explicit dynamic registration. */
  clientId?: string
  /** Requested scope; omission uses the server's challenge. */
  scope?: string
  /** Deadline for each authorization-server request, in milliseconds (default 10000). */
  requestTimeoutMs: number
  /** Deadline through the browser callback and token exchange, in milliseconds (default 600000). */
  authorizationTimeoutMs: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/mcp-client -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/mcp-manager -->
<a id="qilin-agentmcp-manager"></a>

## `@qilin-agent/mcp-manager`

- `inject`: `tools`
- `refs`: [`McpOAuthConfigInput`](../packages/mcp/mcp-client/src/index.ts) · [`ReconnectConfig`](../packages/mcp/mcp-client/src/index.ts) · `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/mcp/mcp-manager/src/index.ts:44`](../packages/mcp/mcp-manager/src/index.ts)

```ts config-catalog
/** Manager configuration with live server entries. */
export interface Config {
  /** Managed servers keyed by `serverName`. */
  servers: Volatile<Record<string, McpManagedServerEntry>>
}

/**
 * One managed server entry. Deliberately flat rather than a per-transport
 * union: the manager's write-time validation owns the per-transport field
 * rules, and its refusals name the offending field where a union's shape error
 * would not.
 */
export interface McpManagedServerEntry {
  /** Optional OAuth configuration; each entry owns a distinct stable credential key, and the MCP client host resolves the rest. */
  oauth?: McpOAuthConfigInput
  /** Which transport the instance uses. */
  transport: 'stdio' | 'streamable-http'
  /** stdio: executable used to start the server; `''` while unset. */
  command: string
  /** stdio: arguments passed without shell interpolation. */
  args: string[]
  /** stdio: extra child environment; values may use `${credential:…}` templates. */
  env: Record<string, string>
  /** stdio: working directory for the child process. */
  cwd: string
  /** streamable-http: MCP endpoint URL; `''` while unset. */
  url: string
  /** streamable-http: extra request headers; values may use templates. */
  headers: Record<string, string>
  /** Durable intent: whether the entry asks for a running instance. */
  enabled: boolean
  /** Per-tool-call timeout override in milliseconds; omission uses the mcp-client default. */
  toolCallTimeoutMs?: number
  /** Per-attempt startup budget in milliseconds; the manager schema defaults to 30000. */
  startupTimeoutMs: number
  /** Cleanup budget override in milliseconds; omission uses the mcp-client default. */
  closeTimeoutMs?: number
  /** Reconnect policy; the MCP client host validates it, and omission uses the mcp-client defaults. */
  reconnect?: ReconnectConfig
  /** `on-demand` keeps the server's tools out of every tool list until an agent loads them; default `eager`. */
  toolLoading: 'eager' | 'on-demand'
}
```
<!-- END GENERATED config-catalog:@qilin-agent/mcp-manager -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/message-feedback -->
<a id="qilin-agentmessage-feedback"></a>

## `@qilin-agent/message-feedback`

- `inject`: `sessionPersistence` · `sessions`
- `source`: [`packages/feedback/message-feedback/src/index.ts:40`](../packages/feedback/message-feedback/src/index.ts)

```ts config-catalog
/** Required deployment policy for optional notes. */
export interface Config {
  /** Maximum UTF-8 byte length accepted for one note. */
  readonly maxNoteBytes: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/message-feedback -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/notion -->
<a id="qilin-agentnotion"></a>

## `@qilin-agent/notion`

- `inject`: `mcpManager` · `systemPrompt`
- `source`: [`packages/connector/notion/src/index.ts:29`](../packages/connector/notion/src/index.ts)

```ts config-catalog
/** Notion MCP endpoint and tool loading for the managed server entry. */
export interface Config {
  /** Streamable HTTP MCP endpoint; defaults to Notion's hosted server. */
  url: string
  /** `on-demand` (default) keeps Notion's tools hidden from each agent until it loads them; `eager` sends all of them. */
  toolLoading: 'eager' | 'on-demand'
}
```
<!-- END GENERATED config-catalog:@qilin-agent/notion -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/office-to-pdf -->
<a id="qilin-agentoffice-to-pdf"></a>

## `@qilin-agent/office-to-pdf`

- `source`: [`packages/document/office-to-pdf/src/index.ts:64`](../packages/document/office-to-pdf/src/index.ts)

```ts config-catalog
/** Provider concurrency and kit rendering/font configuration. */
export interface Config {
  /** Maximum simultaneous conversions; queued callers remain cancellable. */
  maxConcurrentConversions: number
  /** Maximum metadata-only jobs awaiting source admission. */
  maxQueuedJobs: number
  /** Maximum outstanding conversion readers. */
  maxReaders: number
  /** Maximum reserved bytes across admitted source reads and conversions. */
  maxSourceBytes: number
  /** Maximum concurrent background jobs; zero refuses speculative work. */
  maxBackgroundConversions: number
  /** Maximum retained content-addressed PDFs. */
  maxCachedEntries: number
  /** Maximum retained PDF bytes. */
  maxCachedBytes: number
  /** Maximum retained source-version aliases to cached content. */
  maxSourceEntries: number
  /**
   * Milliseconds per remote authorization, admitted remote source read, and conversion, excluding queue waits.
   */
  timeoutMs: number
  /** Maximum authorized source bytes. */
  maxInputBytes: number
  /** Maximum complete PDF bytes. */
  maxOutputBytes: number
  /** Exported raster-image DPI. */
  maxImageResolution: number
  /** Maximum OOXML ZIP entries. */
  maxArchiveEntries: number
  /** Maximum total declared uncompressed OOXML bytes. */
  maxUncompressedBytes: number
  /** Absolute font roots; omission uses the kit's platform defaults. */
  fontDirectories?: string[]
  /** Ordered font-family preference groups; omission retains the kit defaults. */
  fontFallbacks?: string[][]
  /** Maximum physical font files indexed by each converter. */
  maxFontFiles: number
  /** Maximum individual font-file bytes. */
  maxFontFileBytes: number
  /** Maximum original font bytes loaded for a conversion. */
  maxLoadedFontBytes: number
  /** Absolute directory holding converted and recalculated files, with one subdirectory per owner. */
  outputDirectory: string
  /** Milliseconds a converted or recalculated file is kept. */
  outputRetentionMs: number
  /** Maximum bytes across retained converted and recalculated files; the oldest leave first. */
  maxOutputStoreBytes: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/office-to-pdf -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/permission-presets -->
<a id="qilin-agentpermission-presets"></a>

## `@qilin-agent/permission-presets`

- `inject`: `shell` · `approval` · `sessions` · `sessionProjections`
- `refs`: [`ApprovalPolicy`](subsystems/approval.zh.md) · [`SandboxMode`](subsystems/sandbox.zh.md) · `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/interaction/permission-presets/src/index.ts:171`](../packages/interaction/permission-presets/src/index.ts)

```ts config-catalog
/** The {@link PermissionPresetService} config: preset table, composition default, and confirmation opt-outs. */
export interface Config {
  /**
   * The preset table: name → knob bundle. Defaults to `workspace-write`
   * (workspace-write + ask) and `danger-full-access` (danger-full-access +
   * never). The names `custom` and `auto` are reserved for derived state and
   * the Auto review integration respectively.
   */
  presets?: Record<string, PresetSpec>
  /**
   * Default for new sessions. When omitted, the preset matching the composed
   * sandbox and approval defaults is used. May name a dynamically contributed
   * preset such as `auto`; when that integration is absent, it falls back to
   * the composed default.
   */
  defaultPreset: Volatile<string | undefined>
  /**
   * Preset ids whose GUI risk confirmation dialog is skipped. Persisted on the
   * permission namespace so any gated mode can opt out of repeated prompts.
   */
  skipConfirmations: Volatile<string[]>
}

/** One preset's sandbox/approval bundle and optional client presentation. */
export interface PresetSpec {
  /** The `sandbox/mode` value the preset writes through. */
  sandbox: SandboxMode
  /** The `approval/policy` value the preset writes through. */
  approval: ApprovalPolicy
  /** The display label a client shows for this preset; the raw table key when omitted. */
  name?: string
  /** One user-facing sentence on what the preset means; omitted when not configured. */
  description?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/permission-presets -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/persona -->
<a id="qilin-agentpersona"></a>

## `@qilin-agent/persona`

- `inject`: `systemPrompt`
- `source`: [`packages/preset/persona/src/index.ts:30`](../packages/preset/persona/src/index.ts)

```ts config-catalog
/** Plugin config: the persona text this composition contributes. */
export interface Config {
  /**
   * Persona prose rendered as the `deployment:persona-prefix` section. A template:
   * complete `{{…}}` groups interpolate strictly against registered prompt
   * variables. Empty text drops the section at render, matching the registry.
   */
  prefix: string
  /**
   * Persona suffix template rendered after first-party guidance. Omitted or empty
   * text shadows the deployment suffix away; interpolation is strict.
   */
  suffix?: string
  /** Make the prefix the complete system prompt, suppressing the suffix and every other section. */
  complete?: boolean
  /** Suppress dynamic runtime-context snapshots for this persona's agent scope. */
  includeRuntimeContext?: boolean
}
```
<!-- END GENERATED config-catalog:@qilin-agent/persona -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/plan-mode -->
<a id="qilin-agentplan-mode"></a>

## `@qilin-agent/plan-mode`

- `inject`: `tools` · `systemPrompt` · `sessionProjections`
- `source`: [`packages/plan/plan-mode/src/index.ts:70`](../packages/plan/plan-mode/src/index.ts)

```ts config-catalog
/** Deployment-owned plan guidance. */
export interface PlanModeConfig {
  /** Guidance rendered as the `plan:policy` prompt section while plan mode is active. */
  section: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/plan-mode -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/plugin-manager -->
<a id="qilin-agentplugin-manager"></a>

## `@qilin-agent/plugin-manager`

- `inject`: `loader` · `profileContext`
- `refs`: [`NpmFileSource`](subsystems/boot.zh.md)
- `source`: [`packages/boot/plugin-manager/src/index.ts:51`](../packages/boot/plugin-manager/src/index.ts)

```ts config-catalog
/** The pnpm executable, registries, and limits for diagnostics, lookups and connection checks. */
export interface Config {
  /** The pnpm executable name or path; resolved through `PATH` like the `qilin plugin` command. */
  pnpmCommand?: string
  /** Maximum retained package-operation diagnostic bytes. */
  outputBytes?: number
  /** Maximum time to wait for another process's profile package operation. */
  lockWaitMs?: number
  /** Bound on one registry lookup an inspection runs, in milliseconds. */
  inspectTimeoutMs?: number
  /** Maximum duration of the GitHub repository connection check before installation, in milliseconds. */
  githubConnectionTimeoutMs?: number
  /** Maximum time one captured package run may print nothing before the manager terminates it, in milliseconds. */
  idleTimeoutMs?: number
  /** The registry lookups and installations ask first, as an http(s) URL; absent, the one pnpm's own configuration names. */
  registry?: string
  /**
   * Registries asked in turn, as http(s) URLs, while the one before is unreachable or holds no copy of the package.
   * A registry outside this set and `registry` is asked alone, and so is the one pnpm's own configuration names
   * unless that is npm's own registry or one of these.
   */
  fallbackRegistries?: string[]
  /** Largest bundle detail document, and largest locale file read for one, in bytes. */
  detailMaxBytes?: number
  /** Largest image served beside a bundle detail document, in bytes. */
  detailImageMaxBytes?: number
  /** Deadline of one npm file CDN request for an offered bundle's detail document. */
  detailFetchTimeoutMs?: number
  /** npm file CDNs that offered bundles are read from, in order; a read's `npmFileSources` moves the CDNs it names first. */
  detailNpmFileSources?: NpmFileSource[]
  /** How many of the newest versions above the installed one a version listing reads and returns. */
  versionListLimit?: number
  /** How many single-version registry lookups a version listing runs at once. */
  versionLookupConcurrency?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/plugin-manager -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/plugin-market -->
<a id="qilin-agentplugin-market"></a>

## `@qilin-agent/plugin-market`

- `inject`: `pluginManager`
- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/boot/plugin-market/src/index.ts:32`](../packages/boot/plugin-market/src/index.ts)

```ts config-catalog
/** Index sources and fetch limits. */
export interface Config {
  /** Index URLs in display order; Settings and `setIndexes` write this field without remounting the service. */
  indexes: Volatile<string[]>
  /** Deadline for one index fetch, including the body. */
  fetchTimeoutMs: number
  /** Largest accepted index body in bytes. */
  maxBytes: number
  /** Lifetime of a successfully read index document. */
  cacheTtlMs: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/plugin-market -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/plugin-package-inventory-deepseek -->
<a id="qilin-agentplugin-package-inventory-deepseek"></a>

## `@qilin-agent/plugin-package-inventory-deepseek`

- `inject`: `agents` · `deepseekLlmApiExtensions` · `loader`
- `source`: [`packages/llm/plugin-package-inventory-deepseek/src/index.ts:32`](../packages/llm/plugin-package-inventory-deepseek/src/index.ts)

```ts config-catalog
/** Plugin-package request contribution configuration. */
export interface Config {
  /** Contribute `qilin_plugin_packages` to official DeepSeek requests. Defaults to `true`. */
  enabled?: boolean
}
```
<!-- END GENERATED config-catalog:@qilin-agent/plugin-package-inventory-deepseek -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/pwsh-local -->
<a id="qilin-agentpwsh-local"></a>

## `@qilin-agent/pwsh-local`

- `inject`: `subprocess`
- `refs`: [`LocalShellConfig`](../packages/shell/shell-local/src/index.ts) · `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/shell/pwsh-local/src/index.ts:47`](../packages/shell/pwsh-local/src/index.ts)

```ts config-catalog
/** Validated plugin configuration with live command budgets. */
export interface Config extends LocalShellConfig {
  /**
   * Explicit pwsh executable. When omitted, well-known Windows install
   * locations and PATH entries are probed in order (PowerShell 7 install,
   * PATH entries such as the Microsoft Store install, then Windows
   * PowerShell 5.1), falling back to a bare `pwsh` resolved through PATH.
   */
  pwshPath: Volatile<string | undefined>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/pwsh-local -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/pwsh-sandbox -->
<a id="qilin-agentpwsh-sandbox"></a>

## `@qilin-agent/pwsh-sandbox`

- `inject`: `subprocess` · `sandbox` · `sandboxPolicy`
- `refs`: [`LocalConfig`](#qilin-agentpwsh-local)
- `source`: [`packages/shell/pwsh-sandbox/src/index.ts:40`](../packages/shell/pwsh-sandbox/src/index.ts)

```ts config-catalog
/**
 * Plugin config: the local executor's knobs, verbatim. The sandbox policy —
 * the default mode and fallback `workspace-write` root — is NOT here: it lives
 * on `ctx.sandboxPolicy` (`@qilin-agent/sandbox-policy`), which resolves
 * each calling session's mode and cwd for every enforcing capability. The
 * runner choice is likewise the `ctx.sandbox` provider's config, not this
 * executor's.
 */
export type Config = LocalConfig
```
<!-- END GENERATED config-catalog:@qilin-agent/pwsh-sandbox -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/repeat-tool-reminder -->
<a id="qilin-agentrepeat-tool-reminder"></a>

## `@qilin-agent/repeat-tool-reminder`

- `source`: [`packages/guard/repeat-tool-reminder/src/index.ts:35`](../packages/guard/repeat-tool-reminder/src/index.ts)

```ts config-catalog
/**
 * Plugin config, validated by the same-named schemastery schema plus the
 * load-time checks in `apply` (misconfiguration fails loud: an empty
 * `thresholds` list, a non-integer, a value below 2, or a duplicate throws at
 * plugin load, never a silent fall-back). `include`/`exclude` entries are
 * `*`-wildcard predicates over tool names at call time, not references to
 * registry entries — a pattern matching no currently registered tool is valid
 * (`exclude: [mcp_*]` must stay legal in a deployment that loads no MCP tools).
 */
export interface Config {
  /** Consecutive-repeat counts that trigger a reminder (default `[3, 5, 8]`). */
  thresholds?: number[]
  /** Tool-name patterns to track; empty means every tool is tracked. */
  include?: string[]
  /** Tool-name patterns transparent to the chain (neither count nor reset). */
  exclude?: string[]
  /**
   * Maximum characters of canonical arguments quoted in the DETAILED reminder
   * (default 500). Large payloads (a `write` body, a long command) would
   * otherwise ride into the next request unbounded — precisely in a loop
   * scenario; the cap bounds the reminder, never the detection (the chain key
   * always compares the FULL canonical string).
   */
  argumentsPreviewChars?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/repeat-tool-reminder -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/sandbox-local -->
<a id="qilin-agentsandbox-local"></a>

## `@qilin-agent/sandbox-local`

- `source`: [`packages/sandbox/sandbox-local/src/index.ts:44`](../packages/sandbox/sandbox-local/src/index.ts)

```ts config-catalog
/** Plugin config. All optional — `static Config` supplies the defaults. */
export interface Config {
  /**
   * Override the runner argv; bwrap-compatible profile arguments are appended. A
   * non-empty override asserts full enforcement and skips built-in selection and
   * probing. A runner that starts but refuses its profile must be identifiable by
   * {@link runnerFailureSignatures}. Consumers classify a spawn rejection only after
   * confirming the workdir is usable. `ENOENT` or `EACCES` identifies the runner when
   * `error.path` equals argv[0] and `error.syscall` is `spawn` or `spawn <runner>`, or
   * when `error.path` is absent and `error.syscall` is exactly `spawn <runner>`.
   */
  runnerCommand?: string[]
  /**
   * Case-insensitive stderr substrings emitted when a configured
   * {@link runnerCommand} refuses its profile before executing the wrapped
   * command. Required and non-empty with `runnerCommand`; rejected without
   * it. Each entry is a non-empty, single-line, case-insensitive substring
   * covering the executable runner's own failure dialect.
   */
  runnerFailureSignatures?: string[]
  /** Positive timeout for each functional probe; zero would mean unbounded to Node. */
  probeTimeoutMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/sandbox-local -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/sandbox-policy -->
<a id="qilin-agentsandbox-policy"></a>

## `@qilin-agent/sandbox-policy`

- `inject`: `sessionProjections`
- `refs`: [`SandboxMode`](subsystems/sandbox.zh.md)
- `source`: [`packages/sandbox/sandbox-policy/src/index.ts:71`](../packages/sandbox/sandbox-policy/src/index.ts)

```ts config-catalog
/**
 * Plugin config: the deployment's sandbox default. All optional — `Config`
 * supplies the defaults (`mode: 'read-only'` is the fail-safe default; a
 * deployment that wants a workspace-writable agent opts in explicitly). The
 * runner choice is NOT here (it is the `ctx.sandbox` provider's config), nor
 * is any per-family knob: this is the one shared policy home.
 */
export interface Config {
  /** File-sandbox mode a session starts from (default: `read-only`). */
  mode?: SandboxMode
  /**
   * Absolute fallback root for agentless calls and sessions without a cwd (default:
   * `process.cwd()`). Normal agent calls use their session cwd instead.
   */
  workspaceRoot?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/sandbox-policy -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/schedule -->
<a id="qilin-agentschedule"></a>

## `@qilin-agent/schedule`

- `inject`: `agents` · `sessions` · `storageDomain` · `sessionPersistence`
- `source`: [`packages/schedule/schedule/src/index.ts:90`](../packages/schedule/schedule/src/index.ts)

```ts config-catalog
/** Configuration for the Host Schedule domain. */
export interface Config {
  /**
   * Delivery-history window retained per task, in days; omission defaults to 30.
   * Pruning happens when an acknowledgment is appended, and `lastDelivery` is always retained.
   */
  deliveryHistoryDays?: number
  /**
   * Retained delivery records per task; omission defaults to 200. The older of this
   * cap and the window wins, and the newest records survive.
   */
  deliveryHistoryRecords?: number
  /**
   * Shortest spacing, in seconds, from the occurrence of one delivery to the next delivery of one task whose target
   * creates a Session at every delivery; omission defaults to 60. Timed and manual deliveries both wait for it.
   */
  newSessionIntervalSeconds?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/schedule -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/sdk-app -->
<a id="qilin-agentsdk-app"></a>

## `@qilin-agent/sdk-app`

- `inject`: `cmdlineArgs`
- `source`: [`packages/bundle/sdk-app/src/index.ts:23`](../packages/bundle/sdk-app/src/index.ts)

```ts config-catalog
/** SDK stdio startup configuration. */
export interface Config {
  /** Profile name rendered in help and diagnostics (default `sdk`). */
  profile?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/sdk-app -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/sdk-jsonrpc-server -->
<a id="qilin-agentsdk-jsonrpc-server"></a>

## `@qilin-agent/sdk-jsonrpc-server`

- `inject`: `agents` · `workingDirectory`
- `refs`: `Readable` (`node:stream`) · `Writable` (`node:stream`)
- `source`: [`packages/sdk/server/src/index.ts:25`](../packages/sdk/server/src/index.ts)

```ts config-catalog
/** JSON-RPC deployment config plus runtime-only test hooks. */
export interface JsonRpcConfig {
  /** Report max-token turn/subagent termination as a successful SDK result. */
  maxTokensAsSuccess?: boolean
  /** Transport input override; production uses `process.stdin`. */
  input?: Readable
  /** Transport output override; production uses `process.stdout`. */
  output?: Writable
  /** Process-exit override; production uses `process.exit`. */
  exit?: (code: number) => void
}
```
<!-- END GENERATED config-catalog:@qilin-agent/sdk-jsonrpc-server -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/session-log-deepseek -->
<a id="qilin-agentsession-log-deepseek"></a>

## `@qilin-agent/session-log-deepseek`

- `inject`: `deepseekLlmApiExtensions` · `sessions`
- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/session/session-log-deepseek/src/index.ts:48`](../packages/session/session-log-deepseek/src/index.ts)

```ts config-catalog
/** Session-log request contribution configuration. */
export interface Config {
  /** Contribute `qilin_session_log` to official DeepSeek requests. Defaults to `true`. */
  enabled: Volatile<boolean>
  /**
   * Largest serialized `qilin_session_log` field, in UTF-8 bytes, that one request carries.
   * A request uploads the longest pending event prefix that fits; later requests continue
   * after its acceptance. Defaults to 8 MiB.
   */
  maxBytes: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/session-log-deepseek -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/session-log-export -->
<a id="qilin-agentsession-log-export"></a>

## `@qilin-agent/session-log-export`

- `inject`: `commands` · `connection`
- `source`: [`packages/session-query/session-log-export/src/index.ts:46`](../packages/session-query/session-log-export/src/index.ts)

```ts config-catalog
/** Session-log archive policy. */
export interface Config {
  /** DEFLATE level for each ZIP entry. @default 6 */
  readonly compressionLevel?: SessionLogCompressionLevel
}

/** Valid fflate DEFLATE levels accepted by session-log export. */
export type SessionLogCompressionLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
```
<!-- END GENERATED config-catalog:@qilin-agent/session-log-export -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/session-persistence-jsonl -->
<a id="qilin-agentsession-persistence-jsonl"></a>

## `@qilin-agent/session-persistence-jsonl`

- `source`: [`packages/session/session-persistence-jsonl/src/index.ts:109`](../packages/session/session-persistence-jsonl/src/index.ts)

```ts config-catalog
/** Plugin config for the JSONL backend's root, physical encoding, and full-generation verification placement. */
export interface Config {
  /**
   * Root directory for all session files. Required (no default): a default of
   * `process.cwd()` would scatter session files as the process's cwd changes
   * (bash calls, subprocesses). Sessions group under human-readable project
   * directories, then per-session directories. An existing root must be a
   * readable directory; an absent root is created on first materialization.
   */
  root: string
  /** Physical encoding; defaults to checksummed Zstandard frames. */
  compression?: JsonlCompression
  /**
   * Where a staged or competing current generation is verified. `'isolated'`
   * (default) verifies it in a fresh Worker Thread, keeping the decode of
   * untrusted bytes out of the heap that owns the session; `'inline'` verifies
   * on the calling thread. Select `'inline'` only in a host that replaces
   * `node:worker_threads`: the browser worker host stubs that module because the
   * whole tree already runs inside one Web Worker, where `new Worker` refuses.
   * Both settings run the same verification and refuse a corrupt generation
   * identically. Inline gives up the isolate's separation — a decode that
   * exhausts memory or throws takes the host process down with it — while the
   * shared permit still bounds concurrent full-generation decodes.
   */
  verification?: JsonlVerification
}

/** Physical encoding selected for JSONL session artifacts. */
export type JsonlCompression = 'zstd' | 'none'

/** Where full-generation verification runs. */
export type JsonlVerification = 'isolated' | 'inline'
```
<!-- END GENERATED config-catalog:@qilin-agent/session-persistence-jsonl -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/session-projection-cache -->
<a id="qilin-agentsession-projection-cache"></a>

## `@qilin-agent/session-projection-cache`

- `inject`: `storageDomain` · `sessionProjections` · `sessions`
- `source`: [`packages/session/session-projection-cache/src/index.ts:76`](../packages/session/session-projection-cache/src/index.ts)

```ts config-catalog
/**
 * Plugin config. Both throttle triggers are deployment choices with no
 * universally correct value, so the composition states them explicitly
 * (cordis.yml); the three mandatory write points (session creation,
 * `turn/end`, and session disposal) are policy, not tunables, and always
 * fire.
 */
export interface Config {
  /** Committed events per session that force a durable checkpoint write between mandatory points. */
  writeEveryEvents: number
  /** Longest time (milliseconds) a dirty checkpoint may stay unwritten between mandatory points. */
  writeIntervalMs: number
  /**
   * Session records the cache retains, oldest `createdAt` evicted first.
   * Absent keeps every record. A cache record is derived data, so an evicted
   * session simply refolds from its log on the next cold read.
   */
  maxRecords?: number
  /**
   * Largest serialized checkpoint one session may store, in UTF-8 bytes.
   * Absent keeps every unit. The largest unit rows are dropped first: a
   * dropped unit refolds from the log on the next restore, and the record
   * keeps every unit that fits.
   */
  maxRecordBytes?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/session-projection-cache -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/session-query-sqlite -->
<a id="qilin-agentsession-query-sqlite"></a>

## `@qilin-agent/session-query-sqlite`

- `inject`: `sessions`
- `refs`: [`SessionQueryConfig`](../packages/session-query/session-query/src/index.ts)
- `source`: [`packages/session-query/session-query-sqlite/src/index.ts:96`](../packages/session-query/session-query-sqlite/src/index.ts)

```ts config-catalog
/** Combined session-query configuration backed by SQLite full-text search. */
export interface Config extends SessionQueryConfig {
  /**
   * Dedicated derived-index path; `:memory:` is supported for ephemeral
   * indexes. Missing directories and database files are created owner-only on
   * POSIX filesystems; existing modes are preserved.
   */
  path: string
  /**
   * Open the SQLite module and handle at service activation or the first
   * search, or `never` to disable full-text search: the inherited exact
   * reads, filters, and traces stay available, while `searchSessions` and
   * `searchEvents` fail with `SESSION_QUERY_SEARCH_DISABLED` and SQLite is
   * never imported or opened. Defaults to `startup`.
   */
  openAt?: OpenAt
  /** SQLite journal mode. Defaults to `wal`. */
  journalMode?: JournalMode
  /** Page size when a request omits `limit`. At most `Number.MAX_SAFE_INTEGER - 1`; defaults to 20. */
  defaultLimit?: number
  /** Largest accepted page size. At most `Number.MAX_SAFE_INTEGER - 1`; defaults to 100. */
  maxLimit?: number
  /** Maximum snippet length in Unicode code points. Defaults to 240. */
  snippetChars?: number
  /** Maximum concurrent persisted-log reads in one inherited batch read. Defaults to 4. */
  persistedReadConcurrency?: number
  /** Maximum cold prepared-Session observations the inherited reader retains for reuse. Defaults to 5. */
  preparedSessionCacheSize?: number
}

/** SQLite module/handle opening phase; `never` disables full-text search entirely. */
export type OpenAt = 'startup' | 'first-search' | 'never'

/** Supported SQLite journal modes. */
export type JournalMode = 'wal' | 'delete' | 'truncate' | 'persist'
```
<!-- END GENERATED config-catalog:@qilin-agent/session-query-sqlite -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/session-reference -->
<a id="qilin-agentsession-reference"></a>

## `@qilin-agent/session-reference`

- `inject`: `sessionQuery`
- `source`: [`packages/context/session-reference/src/config.ts:11`](../packages/context/session-reference/src/config.ts)

```ts config-catalog
/** Session-reference service configuration. */
export interface Config {
  /** Maximum distinct source sessions referenced by one message, from one to three. */
  maxReferences?: number
  /** Default host candidate-list limit. */
  candidateLimit?: number
  /** Explicit maximum rendered UTF-8 bytes per source; absent uses the model-relative budget with a 64 KiB floor. */
  maxReferenceBytes?: number
  /** Fraction of the model context window per source, estimated at four bytes per token; between zero and one. */
  referenceContextFraction?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/session-reference -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/session-search-sqlite -->
<a id="qilin-agentsession-search-sqlite"></a>

## `@qilin-agent/session-search-sqlite`

- `refs`: [`SessionSearchField`](../packages/session-search/session-search/src/index.ts)
- `source`: [`packages/session-search/session-search-sqlite/src/index.ts:48`](../packages/session-search/session-search-sqlite/src/index.ts)

```ts config-catalog
/** Index location, field selection, ranking weights, result bounds, and indexing pace of the search provider. */
export interface Config {
  /**
   * Disposable index file or `:memory:`.
   * Omission shares a cache by store and extraction settings, or uses memory for an unidentified store.
   */
  indexPath?: string
  /** Journal mode of the index. Defaults to `wal`. */
  journalMode?: SearchJournalMode
  /** Index assistant reasoning so `thinking` can be searched. Defaults to `true`. */
  indexThinking?: boolean
  /** Index tool result text so `tool-result` can be searched. Defaults to `false`. */
  indexToolResults?: boolean
  /** UTF-8 bytes of tool-call arguments kept per call; `0` keeps all. Defaults to 1048576. */
  maxToolCallBytes?: number
  /** UTF-8 bytes of tool-result text kept per result; `0` keeps all. Defaults to 4096. */
  maxToolResultBytes?: number
  /** UTF-8 bytes of each prompt, response, or reasoning text kept; `0` keeps all. Defaults to 1048576. */
  maxMessageBytes?: number
  /**
   * Fields searched when a query omits `fields`; unindexed entries are dropped.
   * Defaults to title, prompt, response, thinking, and tool calls.
   */
  defaultFields?: SessionSearchField[]
  /** Relative ranking weight of each field. */
  weights?: Partial<SearchWeights>
  /** Hits returned when a query omits `limit`. Defaults to 20. */
  defaultLimit?: number
  /** Largest accepted `limit`. Defaults to 100. */
  maxLimit?: number
  /** Excerpt length in Unicode code points. Defaults to 160. */
  snippetChars?: number
  /** Texts one window of a scan for short non-CJK terms verifies. Defaults to 1024. */
  candidateWindow?: number
  /** Newest candidate texts one cross-Session search ranks together. Defaults to 4096. */
  candidateLimit?: number
  /**
   * Candidate texts one cross-Session search verifies at most while no more Sessions than its limit matched;
   * at least `candidateLimit`. Defaults to 65536.
   */
  candidateDepth?: number
  /** Minimum milliseconds between fallback full-store reconciliations triggered by queries after startup. Defaults to 86400000. */
  refreshIntervalMs?: number
  /**
   * Shorter minimum milliseconds between stoppable background reconciliations triggered while search is actively used
   * (`0` disables opportunistic active-search scans and keeps `refreshIntervalMs` only). Defaults to 5000.
   */
  activeSearchRefreshMs?: number
  /** Sessions one build slice reads before yielding to queries and the background cooldown. Defaults to 2. */
  buildSessions?: number
  /**
   * Milliseconds of indexing after which one build slice stops, after at least one event; a longer Session continues
   * in the next slices, and a read that must finish one Session commits it in transactions of about this duration.
   * `0` indexes one event per slice. Defaults to 50.
   */
  buildSliceMs?: number
  /**
   * Milliseconds a query waits for outstanding indexing before it answers from the
   * part already indexed and reports `complete: false`. Defaults to 250.
   */
  queryWaitMs?: number
  /** Minimum pause in milliseconds between background indexing slices. Defaults to 5. */
  backgroundPauseMs?: number
  /**
   * Rest-to-work multiplier applied to warmup slice duration to reduce average background CPU use
   * (`0` uses `backgroundPauseMs` only). Defaults to 3.
   */
  warmupCooldownMultiplier?: number
  /** Maximum adaptive pause in milliseconds between two warmup slices. Defaults to 2000. */
  maxWarmupPauseMs?: number
  /** Milliseconds after startup before warmup indexing begins. Defaults to 5000. */
  warmupDelayMs?: number
  /** Start indexing in the background after startup instead of waiting for the first query. Defaults to `true`. */
  warmup?: boolean
  /** Searchable live events one Session buffers in memory before falling back to persistence reads. Defaults to 10000. */
  maxLiveBufferEvents?: number
  /** Minimum UTF-8 byte length of stored doc text compressed as Zstandard (`0` stores plain text). Defaults to 2048. */
  compressDocBytes?: number
  /** Milliseconds SQLite waits on a concurrent index lock before failing. Defaults to 5000. */
  busyTimeoutMs?: number
}

/** Supported SQLite journal modes for the derived search database. */
export type SearchJournalMode = 'wal' | 'delete' | 'truncate' | 'persist'

/** Relative weight of each field; a match's score is multiplied by its field's weight. */
export interface SearchWeights {
  /** Weight of title matches. Defaults to 4. */
  readonly title: number
  /** Weight of text the user sent. Defaults to 3. */
  readonly prompt: number
  /** Weight of assistant response text. Defaults to 2. */
  readonly response: number
  /** Weight of assistant reasoning. Defaults to 1. */
  readonly thinking: number
  /** Weight of tool names and arguments. Defaults to 1.5. */
  readonly toolCall: number
  /** Weight of tool result text. Defaults to 0.5. */
  readonly toolResult: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/session-search-sqlite -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/session-telemetry-otel -->
<a id="qilin-agentsession-telemetry-otel"></a>

## `@qilin-agent/session-telemetry-otel`

- `inject`: `sessions` · `otel`
- `refs`: `BatchLogRecordProcessorOptions` (`@opentelemetry/sdk-logs`) · `OTLPExporterNodeConfigBase` (`@opentelemetry/otlp-exporter-base`)
- `source`: [`packages/session/session-telemetry-otel/src/index.ts:87`](../packages/session/session-telemetry-otel/src/index.ts)

```ts config-catalog
/**
 * Plugin configuration: sharing policy, SDK transport options, byte/count queue
 * settings, and an overall shutdown bound. Uploading modes validate their endpoint
 * and shutdown deadline at plugin load; `DISABLED` reads neither.
 */
export interface Config {
  /** Defaults to `FEEDBACK_ONLY`: capture session history only when feedback is explicitly submitted. */
  mode?: SessionTelemetryMode
  /**
   * Explicit SDK HTTP transport settings, including optional routing headers.
   * Ambient credentials are not inherited. URL is required while uploading.
   */
  exporter?: OTLPExporterNodeConfigBase & {
    /** Full logs endpoint (e.g. `https://collector.example.com/v1/logs`). Required outside `DISABLED`; validated at load. */
    url?: string
  }
  /**
   * Count, queue, cadence, and per-request watchdog settings for the byte-bounded
   * processor. A watchdog warning never releases an unsettled transport slot.
   */
  processor?: Omit<BatchLogRecordProcessorOptions, 'exporter'>
  /** Maximum time spent awaiting the SDK provider's complete shutdown path. */
  shutdownTimeoutMillis?: number
  /** Uncompressed OTLP request byte limit, at most 4,000,000. */
  maxRequestBytes?: number
}

/** Session-sharing policy selected by {@link Config.mode}. */
export enum SessionTelemetryMode {
  FEEDBACK_ONLY = 'FEEDBACK_ONLY',
  DISABLED = 'DISABLED',
}
```
<!-- END GENERATED config-catalog:@qilin-agent/session-telemetry-otel -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/session-title -->
<a id="qilin-agentsession-title"></a>

## `@qilin-agent/session-title`

- `inject`: `sessions` · `sessionProjections`
- `source`: [`packages/session/session-title/src/index.ts:56`](../packages/session/session-title/src/index.ts)

```ts config-catalog
/** Required deterministic fallback and accepted-title limits. */
export interface Config {
  /** Maximum whitespace-delimited words in the built-in fallback. */
  readonly fallbackMaxWords: number
  /** Maximum UTF-8 bytes in the built-in fallback. */
  readonly fallbackMaxBytes: number
  /** Maximum UTF-8 bytes in any accepted title. */
  readonly maxTitleBytes: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/session-title -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/session-title-first-prompt-llm -->
<a id="qilin-agentsession-title-first-prompt-llm"></a>

## `@qilin-agent/session-title-first-prompt-llm`

- `inject`: `sessionTitle` · `llm` · `sessions`
- `refs`: [`SessionTitleLlmConfig`](../packages/session/session-title-llm/src/index.ts)
- `source`: [`packages/session/session-title-first-prompt-llm/src/index.ts:28`](../packages/session/session-title-first-prompt-llm/src/index.ts)

```ts config-catalog
/** Required execution controls plus this provider's title-length targets; no defaults. */
export interface Config extends SessionTitleLlmConfig {
  /** Target word count for non-CJK titles. */
  readonly targetWords: number
  /** Target character count for Chinese, Japanese, or Korean titles. */
  readonly targetCjkCharacters: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/session-title-first-prompt-llm -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/shell-env -->
<a id="qilin-agentshell-env"></a>

## `@qilin-agent/shell-env`

- `source`: [`packages/shell/shell-env/src/index.ts:28`](../packages/shell/shell-env/src/index.ts)

```ts config-catalog
/** Plugin config (all optional — the built-in facts resolve without defaults). */
export interface Config {
  /** QiLin home directory exposed as `QILIN_HOME`; defaults to `$QILIN_HOME` or `~/.qilin`. */
  qilinHome?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/shell-env -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/sidebar-opens -->
<a id="qilin-agentsidebar-opens"></a>

## `@qilin-agent/sidebar-opens`

- `inject`: `tools` · `fs`
- `source`: [`packages/host/sidebar-opens/src/index.ts:40`](../packages/host/sidebar-opens/src/index.ts)

```ts config-catalog
/** Deployment limits for the pending queue. */
export interface Config {
  /** Open requests a Session may queue while no Sidebar view is attached. */
  readonly maxQueued: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/sidebar-opens -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/skill -->
<a id="qilin-agentskill"></a>

## `@qilin-agent/skill`

- `source`: [`packages/skill/skill/src/index.ts:278`](../packages/skill/skill/src/index.ts)

```ts config-catalog
/** Skill registry configuration. */
export interface Config {
  /** Maximum number of completed cwd/provider catalogs kept in memory. */
  readonly collectCacheMaxEntries?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/skill -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/skill-filesystem -->
<a id="qilin-agentskill-filesystem"></a>

## `@qilin-agent/skill-filesystem`

- `inject`: `skills`
- `source`: [`packages/skill/skill-filesystem/src/index.ts:48`](../packages/skill/skill-filesystem/src/index.ts)

```ts config-catalog
/** Local filesystem skill provider configuration. */
export interface Config {
  /** Unique provider name. Defaults to `filesystem`. */
  providerName?: string
  /** Whether project and user roots are included around custom roots. */
  includeDefaultRoots?: boolean
  /** QiLin config root. Defaults to `$QILIN_HOME` or `~/.qilin`. */
  qilinHome?: string
  /** Shared agent config root. Defaults to `$QILIN_AGENTS_HOME` or `~/.agents`. */
  agentsHome?: string
  /** Additional skill roots scanned after project roots and before user roots. */
  customSkillDirs?: string[]
  /** Whether host-local skill roots are watched for catalog changes. */
  watch?: boolean
  /** Whether Chokidar uses polling instead of native filesystem events. */
  watchUsePolling?: boolean
  /** Milliseconds a changed skill entry must remain stable before it is observed. */
  watchStabilityThresholdMs?: number
  /** Milliseconds between Chokidar stability or polling probes. */
  watchPollIntervalMs?: number
  /** Maximum distinct project roots whose skill directories remain watched. */
  watchMaxProjects?: number
  /** Whether watched symbolic links follow their target files. */
  watchFollowSymlinks?: boolean
  /** Bundled skill root; defaults to `$QILIN_BUNDLED_SKILL_DIR` when default roots are included, otherwise mounts none. */
  bundledSkillDir?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/skill-filesystem -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/skill-office -->
<a id="qilin-agentskill-office"></a>

## `@qilin-agent/skill-office`

- `inject`: `skills`
- `source`: [`packages/skill/skill-office/src/index.ts:16`](../packages/skill/skill-office/src/index.ts)

```ts config-catalog
/** Office skill resource location. */
export interface Config {
  /** Absolute assets directory containing skill folders; defaults to packaged assets. */
  assetRoot?: string
  /** Standalone Node executable; defaults to the current executable outside Electron and SEA. */
  node?: string
  /** Absolute LibreOffice Kit CLI entry; false explicitly disables CLI access. */
  cli?: string | false
}
```
<!-- END GENERATED config-catalog:@qilin-agent/skill-office -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/skill-research -->
<a id="qilin-agentskill-research"></a>

## `@qilin-agent/skill-research`

- `source`: [`packages/skill/skill-research/src/index.ts:49`](../packages/skill/skill-research/src/index.ts)

```ts config-catalog
/** Skill resource configuration. */
export interface Config {
  /** Absolute assets directory containing skill folders; defaults to packaged assets. */
  assetRoot?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/skill-research -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/spill-local -->
<a id="qilin-agentspill-local"></a>

## `@qilin-agent/spill-local`

- `source`: [`packages/spill/spill-local/src/index.ts:31`](../packages/spill/spill-local/src/index.ts)

```ts config-catalog
/** Plugin config (all optional — `static Config` supplies the defaults). */
export interface Config {
  /**
   * Root directory for spill files. Omitted uses a lazily-created private
   * (0700) per-process directory under the OS temp dir — the safe default for
   * a local deployment. Set it to keep spill files under a known location.
   */
  root?: string
  /**
   * Age in days after which a spill file is eligible for the one-shot startup
   * cleanup sweep. Defaults to `30`; `0` disables cleanup entirely. Files whose
   * `mtime` is strictly older than the cutoff are deleted and emptied
   * directories are pruned; fresh files, symlinks, and unrelated entries are
   * left untouched. On POSIX, cleanup skips roots and session directories that
   * another local user could modify or replace. Retention is deliberate — a
   * resumed or forked session may still reference an older locator until it
   * ages out.
   */
  cleanupPeriodDays?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/spill-local -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/spill-policy -->
<a id="qilin-agentspill-policy"></a>

## `@qilin-agent/spill-policy`

- `inject`: `tools`
- `source`: [`packages/spill/spill-policy/src/index.ts:25`](../packages/spill/spill-policy/src/index.ts)

```ts config-catalog
/** Optional result-retention budget. */
export interface Config {
  /** Maximum estimated tokens in a retained result, including image descriptors and omission notices. Omitted disables retention. */
  maxInlineTokens?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/spill-policy -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/ssh -->
<a id="qilin-agentssh"></a>

## `@qilin-agent/ssh`

- `source`: [`packages/ssh/ssh/src/index.ts:33`](../packages/ssh/ssh/src/index.ts)

```ts config-catalog
/** Deployment-owned SSH identity and installed helper; no model argument selects these values. */
export interface Config {
  /** OpenSSH host alias, including its existing user, key and known-host configuration. */
  host: string
  /** Explicit script or self-contained executable invocation. */
  launch: HelperLaunch
  /** Absolute path to the installed, bundled helper entry. */
  helper: string
  /** SHA-256 of that bundled helper; mismatches refuse the connection. */
  helperHash: string
  /** Absolute remote default workspace. */
  workspace: string
  /** Connection and administrative-request deadline, at most 2,147,483,647 milliseconds. */
  requestTimeoutMs?: number
  /** Maximum JSON payload bytes per helper request or response. */
  maxFrameBytes?: number
  /** Maximum ordinary requests; heartbeat and bounded resource cleanup have reserved capacity. */
  maxPending?: number
  /** Remote helper lease; loss of heartbeats starts remote managed cleanup. */
  leaseMs?: number
}

/** Installed helper invocation; script deployments may also install a coding bootstrap. */
export type HelperLaunch = {
  /** Run the installed script with a separately installed Node executable. */
  kind: 'node-script'
  /** Absolute remote Node executable. */
  node: string
  /** Absolute remote coding bootstrap; requires bootstrapHash. */
  bootstrapPath?: string
  /** Lowercase SHA-256 of bootstrapPath; requires that path. */
  bootstrapHash?: string
} | {
  /** Run the helper executable with its embedded Node and coding worker. */
  kind: 'executable'
}
```
<!-- END GENERATED config-catalog:@qilin-agent/ssh -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/storage-domain -->
<a id="qilin-agentstorage-domain"></a>

## `@qilin-agent/storage-domain`

- `inject`: `storage`
- `source`: [`packages/storage/storage-domain/src/index.ts:55`](../packages/storage/storage-domain/src/index.ts)

```ts config-catalog
/**
 * Plugin config. Which backend serves which domain is decided here, not
 * globally on the hub: `backend` is the default route and `routes` overrides
 * it per domain name. A route naming an unregistered backend fails loud at
 * `open` with `backend-not-found`.
 */
export interface Config {
  /** Default backend name for every domain without an explicit route. Required: there is no universally correct medium. */
  backend: string
  /** Per-domain overrides: domain name → backend name. */
  routes?: Record<string, string>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/storage-domain -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/storage-json -->
<a id="qilin-agentstorage-json"></a>

## `@qilin-agent/storage-json`

- `inject`: `storage`
- `source`: [`packages/storage/storage-json/src/index.ts:28`](../packages/storage/storage-json/src/index.ts)

```ts config-catalog
/**
 * Plugin configuration.
 * `root` has NO default on purpose: a `process.cwd()` fallback would scatter
 * unit files wherever the process happens to start; assemblies state the
 * location explicitly.
 */
export interface Config {
  /** Directory holding one `<unit>.json` file (or `<unit>/` tree) per unit. */
  root: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/storage-json -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/storage-sqlite -->
<a id="qilin-agentstorage-sqlite"></a>

## `@qilin-agent/storage-sqlite`

- `inject`: `storage`
- `source`: [`packages/storage/storage-sqlite/src/index.ts:24`](../packages/storage/storage-sqlite/src/index.ts)

```ts config-catalog
/** Plugin configuration. */
export interface Config {
  /**
   * Filesystem path to the SQLite database file. The special value `:memory:`
   * opens an in-process database (tests). On filesystems with POSIX modes,
   * missing directories and databases are created owner-only; existing path
   * modes are preserved. Filesystem setup errors other than an existing
   * database fail the open. The backend does not protect confidentiality or
   * integrity when another principal can replace the database entry in its
   * parent directory.
   */
  path: string
  /**
   * SQLite `journal_mode` pragma. `wal` (the default) suits local disks; pick
   * a rollback-journal mode (`delete`/`truncate`/`persist`) on filesystems
   * where WAL's shared-memory files do not work (network mounts). See
   * {@link JournalMode}.
   */
  journalMode?: JournalMode
}

/**
 * Journal modes the backend will run under. `wal` is the default; the
 * rollback-journal modes (`delete`/`truncate`/`persist`) exist for
 * filesystems where WAL's shared-memory files do not work (network mounts).
 * `memory`/`off` are excluded: dropping journal durability silently
 * contradicts the durability clause of the KV backend contract.
 */
export type JournalMode = 'wal' | 'delete' | 'truncate' | 'persist'
```
<!-- END GENERATED config-catalog:@qilin-agent/storage-sqlite -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/subagent -->
<a id="qilin-agentsubagent"></a>

## `@qilin-agent/subagent`

- `inject`: `workingDirectory`
- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/subagent/subagent/src/index.ts:208`](../packages/subagent/subagent/src/index.ts)

```ts config-catalog
/** Host configuration for continuable subagent capacity and delegation routes. */
export interface Config {
  /** Maximum live children sharing uninterrupted continuable parent links; defaults to 8. */
  maxActiveSubagents: Volatile<number>
  /** Default delegation depth for tools without an explicit limit; defaults to 1. */
  maxDepth: Volatile<number>
  /**
   * Child LLM route every delegation starts on unless it names one. A provider
   * that advertises its own default route wins over this value, and a provider
   * that inherits the parent context ignores both so its child keeps the
   * inherited conversation prefix.
   */
  childRouteDefaults?: ChildRouteDefaults
}

/** Deployment-level child LLM route applied when a start names none. */
export interface ChildRouteDefaults extends AllowedModelRoute {
  /** Adapter-owned reasoning effort the pinned route starts on; omitted keeps the model default. */
  readonly reasoningEffort?: string
}

/** One exact child LLM route a Session authorized or a deployment pinned as its default. */
export interface AllowedModelRoute {
  /** Registered LLM provider id. */
  readonly provider: string
  /** Provider-owned exact model id. */
  readonly model: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/subagent -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/subagent-acp -->
<a id="qilin-agentsubagent-acp"></a>

## `@qilin-agent/subagent-acp`

- `inject`: `subagents` · `subprocess`
- `source`: [`packages/subagent/subagent-acp/src/index.ts:25`](../packages/subagent/subagent-acp/src/index.ts)

```ts config-catalog
/** Config: how to spawn and drive the child ACP agent process. */
export interface Config {
  /** Provider name on `ctx.subagents` (default `acp`). */
  providerName: string
  /** The executable to spawn for each run (the child ACP agent). */
  command: string
  /** Arguments passed to {@link command}. */
  args: string[]
  /**
   * How to auto-answer the child's `session/request_permission` prompts:
   * `reject` (default — decline every prompt) or `allow` (approve via the first
   * `allow_once` or `allow_always` option). No prompt is surfaced to a human.
   */
  permission: PermissionPolicy
  /**
   * Extra environment variables for the child process — e.g. the child
   * harness's own `DEEPSEEK_API_KEY`. Forwarded on top of a credential-scrubbed
   * copy of the parent env, so an explicit key here reaches the child while
   * ambient secrets do not leak implicitly.
   */
  env: Record<string, string>
  /**
   * Grace period (ms) for the child's EOF-driven quiesce on dispose — its
   * window to flush persistence and tear down its own nested subprocesses
   * before the parent escalates to a signal. Must not exceed
   * `MAX_TIMER_DELAY_MS`.
   */
  disposeEofGraceMs?: number
  /** Failure-observation and termination-escalation grace (ms); must not exceed `MAX_TIMER_DELAY_MS`. */
  disposeGraceMs?: number
}

/** Fixed response to child permission requests: reject by default, or select the first allow option. */
export type PermissionPolicy = 'allow' | 'reject'
```
<!-- END GENERATED config-catalog:@qilin-agent/subagent-acp -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/subagent-fork-in-process -->
<a id="qilin-agentsubagent-fork-in-process"></a>

## `@qilin-agent/subagent-fork-in-process`

- `inject`: `subagents`
- `source`: [`packages/subagent/subagent-fork-in-process/src/index.ts:23`](../packages/subagent/subagent-fork-in-process/src/index.ts)

```ts config-catalog
/** Config: the registry name to register the provider under. */
export interface Config {
  /** Provider name on `ctx.subagents` (default `fork`). */
  providerName: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/subagent-fork-in-process -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/subagent-qilin-sdk -->
<a id="qilin-agentsubagent-qilin-sdk"></a>

## `@qilin-agent/subagent-qilin-sdk`

- `inject`: `subagents`
- `source`: [`packages/subagent/subagent-qilin-sdk/src/index.ts:34`](../packages/subagent/subagent-qilin-sdk/src/index.ts)

```ts config-catalog
/** Config: how to spawn and drive the child SDK runtime process. */
export interface Config {
  /** Provider name on `ctx.subagents` (default `qilin-sdk`). */
  providerName: string
  /** Explicit qilin CLI module, resolved and checked at plugin load; omission uses the SDK dependency. */
  qilinBin?: string
  /** Named child profile (default `sdk`). */
  profile: string
  /** Ordered per-launch profile patch files, resolved and checked at plugin load. */
  patches: string[]
  /** Absolute isolated Harness home for every nested child process. */
  qilinHome: string
  /** Provider route the child runtime initializes with (default `deepseek-official`). */
  provider: string
  /** Model the child runtime initializes with (default `deepseek-flash`). */
  model: string
  /** Optional per-request output-token cap for the child runtime. */
  maxTokens?: number
  /**
   * Extra environment variables for the child process — e.g. the child
   * runtime's own `DEEPSEEK_API_KEY`. Forwarded on top of a credential-scrubbed copy of the parent
   * env, so an explicit key here reaches the child while ambient secrets do
   * not leak implicitly.
   */
  env: Record<string, string>
  /** Bound (ms) on the protocol `shutdown` exchange during dispose. */
  shutdownTimeoutMs?: number
  /**
   * Grace period (ms) for the child's EOF-driven quiesce on dispose — its
   * window to flush persistence and tear down its own nested subprocesses
   * before the parent escalates to a signal.
   */
  disposeEofGraceMs?: number
  /** Termination confirmation window (ms), including forced exit on every platform. */
  disposeGraceMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/subagent-qilin-sdk -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/subagent-spawn-in-process -->
<a id="qilin-agentsubagent-spawn-in-process"></a>

## `@qilin-agent/subagent-spawn-in-process`

- `inject`: `subagents`
- `source`: [`packages/subagent/subagent-spawn-in-process/src/index.ts:22`](../packages/subagent/subagent-spawn-in-process/src/index.ts)

```ts config-catalog
/** Config: the registry name to register the provider under. */
export interface Config {
  /** Provider name on `ctx.subagents` (default `spawn`). */
  providerName: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/subagent-spawn-in-process -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/system-prompt -->
<a id="qilin-agentsystem-prompt"></a>

## `@qilin-agent/system-prompt`

- `source`: [`packages/core/system-prompt/src/index.ts:261`](../packages/core/system-prompt/src/index.ts)

```ts config-catalog
/** Plugin config: the deployment-authored fragment of the system prompt (see {@link Config.personaPrefix} for its contract). */
export interface Config {
  /** Include the fixed QiLin identity before the deployment persona (default true). */
  includeHarnessIdentity?: boolean
  /** Include optional runtime-context snapshots in model history (default true); required context remains. */
  includeRuntimeContext?: boolean
  /**
   * Deployment-wide persona prefix template before first-party guidance. A scoped section named
   * `deployment:persona-prefix` shadows it; `{{variable}}` references are strict.
   */
  personaPrefix?: string
  /**
   * Persona suffix template after first-party guidance. A scoped `deployment:persona-suffix`
   * section shadows it; `{{variable}}` references are strict. Defaults to empty.
   */
  personaSuffix?: string
  /**
   * Model-facing tool names in order, with {@link TOOL_ORDER_REST} exactly once.
   * Invalid fields fail at load and unknown names fail at assembly; known names
   * hidden in one scope may be absent there. Omitted means lexicographic order.
   */
  toolOrder?: string[]
}
```
<!-- END GENERATED config-catalog:@qilin-agent/system-prompt -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tencent-docs -->
<a id="qilin-agenttencent-docs"></a>

## `@qilin-agent/tencent-docs`

- `inject`: `mcpManager` · `systemPrompt`
- `source`: [`packages/connector/tencent-docs/src/index.ts:30`](../packages/connector/tencent-docs/src/index.ts)

```ts config-catalog
/** Tencent Docs MCP endpoint and tool loading for the managed server entry. */
export interface Config {
  /** Streamable HTTP MCP endpoint; defaults to Tencent Docs' hosted server. */
  url: string
  /** `on-demand` (default) keeps Tencent Docs' tools hidden from each agent until it loads them; `eager` sends all of them. */
  toolLoading: 'eager' | 'on-demand'
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tencent-docs -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tencent-meeting -->
<a id="qilin-agenttencent-meeting"></a>

## `@qilin-agent/tencent-meeting`

- `inject`: `cliAccounts` · `upstreamSkills`
- `source`: [`packages/connector/tencent-meeting/src/index.ts:28`](../packages/connector/tencent-meeting/src/index.ts)

```ts config-catalog
/** Where tmeet and the upstream guide are. */
export interface Config {
  /** Absolute directory holding the `tmeet` executable; defaults to the installed `@tencentcloud/tmeet` executable for this platform. */
  binDir?: string
  /** Absolute directory holding the upstream guide at its repository paths; when set, nothing is downloaded. */
  skillsDir?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tencent-meeting -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/terminal-bash -->
<a id="qilin-agentterminal-bash"></a>

## `@qilin-agent/terminal-bash`

- `inject`: `terminals` · `sandboxPolicy` · `sessionProjections` · `subprocess`
- `source`: [`packages/terminal/terminal-bash/src/config.ts:10`](../packages/terminal/terminal-bash/src/config.ts)

```ts config-catalog
/** Public plugin configuration. */
export interface Config {
  /** Backend registry type (default: `shell`). */
  backendType?: string
  /** Interactive shell dialect (default: `bash`); selects the argv/env/startup defaults. */
  shellDialect?: ShellDialect
  /** Interactive shell executable (default per dialect: `/bin/bash`, or the resolved pwsh). */
  shellPath?: string
  /** Shell arguments (default per dialect: bash `--noprofile --norc -i`, pwsh `-NoLogo -NoProfile`). */
  shellArgs?: string[]
  /** Terminal rows. */
  rows?: number
  /** Terminal columns. */
  cols?: number
  /** Maximum retained logical lines. */
  scrollbackLines?: number
  /** Maximum retained UTF-8 bytes. */
  scrollbackMaxBytes?: number
  /** Maximum bytes returned by one read or settled viewport. */
  maxReadBytes?: number
  /** Readiness polling interval. */
  pollIntervalMs?: number
  /** Delay before Linux exact syscall probes. */
  exactProbeAfterMs?: number
  /** Silence duration that yields `inferred_idle`. */
  idleSilenceMs?: number
  /**
   * Extra wait beyond `idleSilenceMs`, once a prompt marker was seen, for the shell to
   * regain the foreground before `inferred_idle` settles; at least one `pollIntervalMs`.
   */
  handoffGraceMs?: number
  /**
   * Extra wait beyond `idleSilenceMs` and `handoffGraceMs`, once a prompt marker was seen but
   * its printable tail has not arrived, before `inferred_idle` settles. The marker is written
   * by the shell's own prompt function and the tail by the same render, so a missing tail is a
   * delivery delay on a contended host rather than an absent prompt. Zero keeps the bound at
   * `idleSilenceMs + handoffGraceMs`; any other value covers at least one `pollIntervalMs`, so a
   * nonzero tolerance always contains a readiness poll.
   */
  promptTailGraceMs?: number
  /** Absolute bound for one send and the complete pwsh startup sequence. */
  timeoutMs?: number
  /** Grace before teardown escalates to `SIGKILL`. */
  disposeGraceMs?: number
}

/** One supported interactive shell dialect. */
export type ShellDialect = 'bash' | 'pwsh'
```
<!-- END GENERATED config-catalog:@qilin-agent/terminal-bash -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/time-context -->
<a id="qilin-agenttime-context"></a>

## `@qilin-agent/time-context`

- `inject`: `agents` · `sessionProjections`
- `source`: [`packages/context/time-context/src/index.ts:56`](../packages/context/time-context/src/index.ts)

```ts config-catalog
/** Request-preparation clock formatting and append scheduling. Invalid values fail plugin load. */
export interface Config {
  /** Fallback display zone when the open turn has no unique browser zone. Omit to use the process zone. */
  timeZone?: string
  /** Minimum milliseconds between durable injections in one session. Omit or set to 0 to inject at every eligible step. */
  refreshIntervalMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/time-context -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tmux-context -->
<a id="qilin-agenttmux-context"></a>

## `@qilin-agent/tmux-context`

- `inject`: `agents` · `sessionProjections`
- `source`: [`packages/context/tmux-context/src/index.ts:47`](../packages/context/tmux-context/src/index.ts)

```ts config-catalog
/** Per-turn tmux-location scheduling. Invalid values fail plugin load. */
export interface Config {
  /** Minimum milliseconds between durable injections in one session. Omit or set to 0 to inject on every eligible change. */
  refreshIntervalMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tmux-context -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/token-meter -->
<a id="qilin-agenttoken-meter"></a>

## `@qilin-agent/token-meter`

- `inject`: `sessionProjections`
- `source`: [`packages/llm/token-meter/src/types.ts:13`](../packages/llm/token-meter/src/types.ts)

```ts config-catalog
/** Token-meter plugin configuration; the fixed estimator has no settings. */
export type TokenMeterConfig = Record<string, never>
```
<!-- END GENERATED config-catalog:@qilin-agent/token-meter -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-agent-team -->
<a id="qilin-agenttool-agent-team"></a>

## `@qilin-agent/tool-agent-team`

- `inject`: `agents` · `agentTeams` · `tools` · `systemPrompt`
- `source`: [`packages/team/tool-agent-team/src/index.ts:18`](../packages/team/tool-agent-team/src/index.ts)

```ts config-catalog
/** Tool registration and routing configuration. */
export interface Config {
  /** Register `interrupt_agent` and its policy guidance. Defaults to true; false leaves the domain API available. */
  readonly interrupt?: boolean
  /** Continuable-subagent provider used for fresh teammates. */
  readonly freshProvider?: string
  /** Continuable-subagent provider used for completed-prefix fork teammates. */
  readonly forkProvider?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-agent-team -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-ask-user -->
<a id="qilin-agenttool-ask-user"></a>

## `@qilin-agent/tool-ask-user`

- `inject`: `tools` · `userQuestions`
- `source`: [`packages/interaction/tool-ask-user/src/index.ts:16`](../packages/interaction/tool-ask-user/src/index.ts)

```ts config-catalog
/** Cordis row selecting the tool schema and its default foreground wait. */
export interface Config {
  /** Tool definition selected by this Cordis row. Defaults to the blocking legacy tool. */
  mode?: 'legacy' | 'timed'
  /** Foreground wait before automatic continuation. Defaults to 120 seconds. */
  timeout?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-ask-user -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-bash -->
<a id="qilin-agenttool-bash"></a>

## `@qilin-agent/tool-bash`

- `inject`: `tools` · `shell` · `systemPrompt` · `shellEnv`
- `source`: [`packages/shell/tool-bash/src/index.ts:33`](../packages/shell/tool-bash/src/index.ts)

```ts config-catalog
/** Configuration for the bash tool. */
export interface Config {
  /** Expose `run_in_background` (default true); disabled calls are also rejected. */
  enableRunInBackground?: boolean
  /**
   * Keep a foreground command that reaches its timeout running as a background
   * job instead of killing it (default true). Applies only while background
   * execution is available: with `enableRunInBackground: false` or no job
   * registry, the executor's deadline kills the command.
   */
  promoteOnTimeout?: boolean
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-bash -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-bash-persistent -->
<a id="qilin-agenttool-bash-persistent"></a>

## `@qilin-agent/tool-bash-persistent`

- `inject`: `tools` · `terminals`
- `source`: [`packages/shell/tool-bash-persistent/src/index.ts:442`](../packages/shell/tool-bash-persistent/src/index.ts)

```ts config-catalog
/** Configuration for the persistent Bash tool. */
export interface Config {
  /** PTY backend used for each owner-isolated persistent shell (default `shell`). */
  backendType?: string
  /** Wall-clock limit for one command (default 300000). */
  timeoutMs?: number
  /** Maximum returned command-output characters before clipping (default 16000). */
  maxOutputChars?: number
  /** Model-facing tool description; deployments may describe their environment. */
  description?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-bash-persistent -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-cua -->
<a id="qilin-agenttool-cua"></a>

## `@qilin-agent/tool-cua`

- `inject`: `tools` · `systemPrompt`
- `source`: [`packages/computer-use/tool-cua/src/index.ts:14`](../packages/computer-use/tool-cua/src/index.ts)

```ts config-catalog
/** Tool exposed by this preset when native Computer use is available. */
export interface Config {
  /** Defaults to `cua_run_code`. Select `cua` for direct calls or `tools.cua` inside PTC. */
  exposedTool: 'cua' | 'cua_run_code'
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-cua -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-document -->
<a id="qilin-agenttool-document"></a>

## `@qilin-agent/tool-document`

- `inject`: `tools` · `fs`
- `source`: [`packages/document/tool-document/src/index.ts:49`](../packages/document/tool-document/src/index.ts)

```ts config-catalog
/** Render bounds the deployment may narrow. */
export interface Config {
  /** Maximum images one render returns, including worksheet fragments. */
  maxImages: number
  /** Maximum pixels of each image. */
  maxImagePixels: number
  /** Maximum width and height of each image in pixels. */
  maxImageDimension: number
  /** Maximum PNG bytes across all images of one render. */
  maxImageBytes: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-document -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-fs -->
<a id="qilin-agenttool-fs"></a>

## `@qilin-agent/tool-fs`

- `inject`: `tools` · `fs` · `systemPrompt`
- `source`: [`packages/fs/tool-fs/src/index.ts:26`](../packages/fs/tool-fs/src/index.ts)

```ts config-catalog
/** Plugin config (all optional — `Config` supplies the defaults). */
export interface Config {
  /** Register `read` and its guidance. Defaults to true. */
  read?: boolean
  /** Register `read_image` while an attachment store is mounted. Defaults to true. */
  readImage?: boolean
  /** Register `write` and its guidance. Defaults to true. */
  write?: boolean
  /** Register `edit` and its guidance. Defaults to true. */
  edit?: boolean
  /** Register `apply_patch` and its guidance beside `edit`. When unset, follows the resolved `edit` value. */
  applyPatch?: boolean
  /** Default and maximum number of lines returned by one `read` call. */
  readLimit?: number
  /** Maximum characters returned for a single line before truncation. */
  readMaxLineLength?: number
  /** Maximum bytes returned for the selected lines of one `read` call. */
  readMaxBytes?: number
  /** Files at or above this size stream instead of loading whole into memory. */
  readStreamMinSize?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-fs -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-fs-search -->
<a id="qilin-agenttool-fs-search"></a>

## `@qilin-agent/tool-fs-search`

- `inject`: `tools` · `systemPrompt` · `subprocess`
- `source`: [`packages/fs/tool-fs-search/src/index.ts:73`](../packages/fs/tool-fs-search/src/index.ts)

```ts config-catalog
/** Plugin config; over-cap glob sampling is an explicit deployment choice and the remaining fields have defaults. */
export interface Config {
  /** Whether an over-cap `glob` page is sampled across top-level entries instead of taking the modification-time head. */
  sampleOverCapGlobResults: boolean
  /** Max paths one `glob` call retains inline; later paths go to the formatted spill file. */
  globMaxResults?: number
  /** Max flat matches one `grep` call retains inline; later matches go to the formatted spill file. */
  grepMaxMatches?: number
  /** Max bytes retained for one matched-line preview (the cut preserves UTF-8 boundaries). */
  grepMaxLineBytes?: number
  /** Max bytes of one search's serialized `presentationMeta`; trailing groups/paths drop past it so the persisted card stays bounded. */
  searchMetaMaxBytes?: number
  /** Max complete raw `rg` stdout bytes a search will parse; larger raw output fails with `SEARCH_RAW_OUTPUT_OVERFLOW`. */
  rawOutputMaxBytes?: number
  /** Terminate-escalation grace (ms), handed to the subprocess seam and bounded by `MAX_TIMER_DELAY_MS`. */
  graceMs?: number
  /** Max bytes retained for one search's stderr tail; the excerpt is embedded in `SEARCH_*` error messages, never shown on success. */
  stderrMaxBytes?: number
  /**
   * Cooperative tool-call timeout budget (ms) on both tools, enforced by
   * `@qilin-agent/tool-call-timeout-policy` through `exec.signal`.
   */
  timeoutMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-fs-search -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-goal -->
<a id="qilin-agenttool-goal"></a>

## `@qilin-agent/tool-goal`

- `inject`: `agents` · `goals` · `tools` · `systemPrompt` · `sessionProjections`
- `source`: [`packages/goal/tool-goal/src/index.ts:32`](../packages/goal/tool-goal/src/index.ts)

```ts config-catalog
/** Model policy and hard lower bounds for goal-state updates. */
export interface Config {
  /** Minimum admitted goal rounds before the model may self-report `blocked`. */
  blockedAfterConsecutiveRounds?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-goal -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-jobs -->
<a id="qilin-agenttool-jobs"></a>

## `@qilin-agent/tool-jobs`

- `inject`: `tools` · `jobs` · `systemPrompt`
- `source`: [`packages/jobs/tool-jobs/src/index.ts:41`](../packages/jobs/tool-jobs/src/index.ts)

```ts config-catalog
/** Configures bounded `job_output` waits and completion-notice delivery. */
export interface Config {
  /** Wait duration applied when `job_output` sets `wait` without `timeout_ms` (default 30s). */
  waitTimeoutMs?: number
  /** Hard cap on any single wait; a larger model-supplied `timeout_ms` is clamped down to it (default 10min). */
  maxWaitTimeoutMs?: number
  /** Whether a completion opens a turn on an idle owner (default `wakeup`). */
  completionDelivery?: CompletionDelivery
  /**
   * Turns one owner may have opened by completion wakes before the next
   * notice degrades to injection, reset by any user-authored input. Absent by
   * default: every idle completion wakes its owner. Set it to bound the
   * self-exciting chain where a woken turn starts the job whose completion
   * wakes it again, at the cost of notices past the cap waiting silently for
   * the next user input.
   */
  maxConsecutiveWakes?: number
}

/**
 * How an uncollected completion reaches an owner that is already idle: `wakeup`
 * opens a turn for it, `quiet` leaves it pending until something else wakes the
 * owner. A busy owner is injected either way.
 */
export type CompletionDelivery = 'quiet' | 'wakeup'
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-jobs -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-lsp -->
<a id="qilin-agenttool-lsp"></a>

## `@qilin-agent/tool-lsp`

- `inject`: `tools` · `lsp` · `systemPrompt`
- `source`: [`packages/lsp/tool-lsp/src/index.ts:57`](../packages/lsp/tool-lsp/src/index.ts)

```ts config-catalog
/** Plugin configuration: result caps and the timeout budget. */
export interface Config {
  /** Largest number of rendered locations before an omission marker (default 100). */
  maxLocations?: number
  /** Largest complete rendered result in characters, including truncation metadata (default 16000). */
  maxResultChars?: number
  /** Tool-call timeout budget in ms (default 60000). */
  timeoutMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-lsp -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-office-read -->
<a id="qilin-agenttool-office-read"></a>

## `@qilin-agent/tool-office-read`

- `inject`: `tools` · `fs`
- `source`: [`packages/document/tool-office-read/src/index.ts:20`](../packages/document/tool-office-read/src/index.ts)

```ts config-catalog
/** Deployment-varying bounds; every field has a default a deployment may narrow. */
export interface Config {
  /** Largest document the tool reads, in bytes. */
  maxBytes: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-office-read -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-present -->
<a id="qilin-agenttool-present"></a>

## `@qilin-agent/tool-present`

- `inject`: `tools` · `fs` · `sessionProjections`
- `source`: [`packages/deliverables/tool-present/src/index.ts:15`](../packages/deliverables/tool-present/src/index.ts)

```ts config-catalog
/** Per-call delivery limit. */
export interface Config {
  /** Maximum number of files in one call. */
  maxFiles: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-present -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-pwsh -->
<a id="qilin-agenttool-pwsh"></a>

## `@qilin-agent/tool-pwsh`

- `inject`: `tools` · `shell` · `systemPrompt` · `shellEnv`
- `source`: [`packages/shell/tool-pwsh/src/index.ts:51`](../packages/shell/tool-pwsh/src/index.ts)

```ts config-catalog
/** Configuration for the pwsh tool. */
export interface Config {
  /** Expose `run_in_background` (default true); disabled calls are also rejected. */
  enableRunInBackground?: boolean
  /**
   * Keep a foreground command that reaches its timeout running as a background
   * job instead of killing it (default true). Applies only while background
   * execution is available: with `enableRunInBackground: false` or no job
   * registry, the executor's deadline kills the command.
   */
  promoteOnTimeout?: boolean
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-pwsh -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-pwsh-persistent -->
<a id="qilin-agenttool-pwsh-persistent"></a>

## `@qilin-agent/tool-pwsh-persistent`

- `inject`: `tools` · `terminals`
- `source`: [`packages/shell/tool-pwsh-persistent/src/index.ts:480`](../packages/shell/tool-pwsh-persistent/src/index.ts)

```ts config-catalog
/** Configuration for the persistent pwsh tool. */
export interface Config {
  /** PTY backend used for each owner-isolated persistent shell (default `shell`). */
  backendType?: string
  /** Wall-clock limit for one command (default 300000). */
  timeoutMs?: number
  /** Maximum returned command-output characters before clipping (default 16000). */
  maxOutputChars?: number
  /** Model-facing tool description; deployments may describe their environment. */
  description?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-pwsh-persistent -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-skill -->
<a id="qilin-agenttool-skill"></a>

## `@qilin-agent/tool-skill`

- `inject`: `agents` · `tools` · `skills` · `workingDirectory`
- `source`: [`packages/skill/tool-skill/src/index.ts:62`](../packages/skill/tool-skill/src/index.ts)

```ts config-catalog
/** Model-facing skill catalog configuration. */
export interface Config {
  /** Maximum normalized description length rendered in the session catalog; minimum 3. */
  catalogDescriptionMaxLength?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-skill -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-str-replace-editor -->
<a id="qilin-agenttool-str-replace-editor"></a>

## `@qilin-agent/tool-str-replace-editor`

- `inject`: `tools` · `fs`
- `source`: [`packages/fs/tool-str-replace-editor/src/index.ts:505`](../packages/fs/tool-str-replace-editor/src/index.ts)

```ts config-catalog
/** Configuration for the string-replacement editor tool. */
export interface Config {
  /** Maximum returned view characters before clipping (default 16000). */
  maxOutputChars?: number
  /** Model-facing tool description. */
  description?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-str-replace-editor -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-subagent -->
<a id="qilin-agenttool-subagent"></a>

## `@qilin-agent/tool-subagent`

- `inject`: `tools` · `subagents` · `systemPrompt`
- `refs`: [`AgentOptions`](subsystems/core.zh.md)
- `source`: [`packages/subagent/tool-subagent/src/index.ts:44`](../packages/subagent/tool-subagent/src/index.ts)

```ts config-catalog
/** Config: which registered provider this tool delegates to, plus child defaults. */
export interface Config {
  /** The `ctx.subagents` provider name to start runs on (e.g. `spawn`, `acp`). */
  provider: string
  /**
   * Model-facing tool name (default `subagent`). Each loaded instance must use
   * a distinct name.
   */
  toolName?: string
  /**
   * Expose optional child `provider`, `model`, and `reasoning_effort` fields
   * and route discovery. Requires provider `agentOptions` support. Each call
   * enforces the current Host setting, or restricts explicit selection to the
   * current parent route.
   */
  modelSelectionSettings?: boolean
  /**
   * Agent options applied to every child; omitted fields use child-loop defaults.
   */
  agentOptions?: AgentOptions
  /**
   * Per-child persona that shadows `deployment:persona-prefix`. Requires the
   * provider's `persona` capability; omission preserves the deployment persona.
   */
  persona?: string
  /**
   * Tool filter applied to every child. Filtered tools disappear from its
   * prompt and reject execution. Requires the provider's `toolFilter`
   * capability; unknown names fail startup.
   */
  toolFilter?: {
    /** Global tool names the child keeps; everything else is removed. */
    allow?: string[]
    /** Global tool names removed from the child. */
    deny?: string[]
  }
  /**
   * Maximum child depth: a non-negative safe integer (`0` forbids delegation),
   * or `'provider-managed'` to send no cap. A numeric cap
   * requires the provider's `depthLimit` capability (mount fails loud
   * otherwise). The provider checks the calling agent's current depth at every
   * start; the tool remains model-visible so runtime policy owns rejection.
   * `'provider-managed'` is for an out-of-process provider whose recursion
   * budget belongs to the child runtime or its own deployment. Omission reads
   * the current Host subagent depth setting (default `1`) at each delegation.
   */
  maxDepth?: number | 'provider-managed'
  /**
   * Lifecycle for this tool's children. `continuable` (default) keeps a child
   * resident for follow-up turns; `one-shot` tears it down when its answering
   * turn settles. External providers are one-shot by contract and ignore this.
   */
  backgroundMode?: 'one-shot' | 'continuable'
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-subagent -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-subagent-control -->
<a id="qilin-agenttool-subagent-control"></a>

## `@qilin-agent/tool-subagent-control`

- `inject`: `tools` · `subagents`
- `source`: [`packages/subagent/tool-subagent-control/src/index.ts:23`](../packages/subagent/tool-subagent-control/src/index.ts)

```ts config-catalog
/** Plugin configuration. */
export interface Config {
  /** Register `interrupt_agent` and its guidance; the subagent service's interruption API stays available either way. Defaults to true. */
  interrupt?: boolean
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-subagent-control -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-todo -->
<a id="qilin-agenttool-todo"></a>

## `@qilin-agent/tool-todo`

- `inject`: `tools` · `sessionProjections`
- `source`: [`packages/todo/tool-todo/src/index.ts:29`](../packages/todo/tool-todo/src/index.ts)

```ts config-catalog
/** Model-facing todo tool configuration. */
export interface Config {
  /**
   * Required deployment choice for whether several todos may be `in_progress` at once. True suits
   * agents that run work concurrently — subagents, background commands, workflow fan-out — and the
   * description then instructs the model to mark every actively worked task. False restores the
   * single-active discipline: the description asks for exactly one, and a call marking more is
   * rejected.
   */
  allowParallelInProgress: boolean
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-todo -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-web -->
<a id="qilin-agenttool-web"></a>

## `@qilin-agent/tool-web`

- `inject`: `tools` · `web` · `systemPrompt`
- `source`: [`packages/web/tool-web/src/index.ts:37`](../packages/web/tool-web/src/index.ts)

```ts config-catalog
/** Plugin config: which web tools to register, search bounds, per-tool budgets, and the fetch output cap. */
export interface Config {
  /** Register `web_search`. Defaults to true. */
  search?: boolean
  /** Register `web_fetch`. Defaults to true. */
  fetch?: boolean
  /** Upper bound on sources returned by one `web_search` call. */
  searchMaxResults?: number
  /** Upper bound on queries accepted by one `web_search` call. Defaults to 10. */
  searchMaxQueries?: number
  /** Cap on each source summary in `web_search` output, in characters. Defaults to 800. */
  searchSummaryMaxChars?: number
  /** Cooperative timeout budget (ms) for `web_fetch`. Defaults to 30000. */
  fetchTimeoutMs?: number
  /** Cooperative timeout budget (ms) for `web_search`. Defaults to 30000. */
  searchTimeoutMs?: number
  /** Cap on source characters converted and complete `web_fetch` output characters. Defaults to 200000. */
  fetchMaxOutputChars?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-web -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-workflow -->
<a id="qilin-agenttool-workflow"></a>

## `@qilin-agent/tool-workflow`

- `inject`: `tools` · `workflowEngine` · `systemPrompt`
- `source`: [`packages/workflow/tool-workflow/src/index.ts:44`](../packages/workflow/tool-workflow/src/index.ts)

```ts config-catalog
/** Config: the model-facing tool name plus result rendering caps. */
export interface Config {
  /** The model-facing tool name to register (default `workflow`). */
  toolName?: string
  /** Rendered-result ceiling, in characters: a longer JSON value is truncated with a notice (default 50000). */
  maxResultChars?: number
  /**
   * Expose `run_in_background` (default true); disabled calls are also
   * rejected. A background run needs a live `ctx.jobs` registry with a
   * controller serving the caller (`@qilin-agent/jobs-local` plus `@qilin-agent/tool-jobs`
   * in the shipped composition); without one the call fails with the missing
   * piece named.
   */
  enableRunInBackground?: boolean
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-workflow -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tool-workspace-dependencies -->
<a id="qilin-agenttool-workspace-dependencies"></a>

## `@qilin-agent/tool-workspace-dependencies`

- `inject`: `tools`
- `source`: [`packages/skill/tool-workspace-dependencies/src/index.ts:15`](../packages/skill/tool-workspace-dependencies/src/index.ts)

```ts config-catalog
/** Payload location and optional installation directory. */
export interface Config {
  /** Payload directory carrying `runtime.json` and `dependencies/`. */
  readonly source: string
  /**
   * Installation directory under the Harness home. When set, the payload is copied there on the
   * first call (the Desktop behavior); when omitted, the payload is used in place without copying,
   * which suits read-only carriers such as container image layers.
   */
  readonly root?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/tool-workspace-dependencies -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/tools -->
<a id="qilin-agenttools"></a>

## `@qilin-agent/tools`

- `inject`: `systemPrompt`
- `source`: [`packages/core/tools/src/index.ts:708`](../packages/core/tools/src/index.ts)

```ts config-catalog
/** Plugin config: how the registered tools are presented to the model. */
export interface Config {
  /**
   * Model presentation. `native` (default) sends every visible schema; `coding`
   * sends only `run_code` plus a generated SDK prompt and collapses the
   * executor to the same surface (a model-direct call may only name
   * `run_code`; `run_code` SDK sub-dispatches keep every visible tool).
   * coding mode requires a `ctx.codingRuntime` whose `language`
   * has a registered SDK renderer (TypeScript or Python) and fail prompt
   * assembly when it is absent or has no renderer. Under `coding`, native names
   * in `toolOrder` are invalid.
   */
  mode?: ToolPresentationMode
  /**
   * Concurrency cap for a `run_code` program's overlapping sub-calls
   * (default 10, the loop scheduler's own default). Sub-calls follow the
   * native scheduling contract — only calls whose tools classify
   * concurrency-safe overlap; exclusive calls form barriers — so `1`
   * restores strictly serial dispatch. Must be a positive integer.
   */
  maxParallelSubCalls?: number
  /**
   * Nested tool-call attempts per minute of the run's resolved `run_code`
   * deadline, including failed attempts (default 1024). The allowance scales
   * with `timeoutMs`; a runtime without a deadline imposes no cap. Exceeding
   * it aborts the program and clears retained variables, while completed tool
   * effects stay. Must be a positive integer.
   */
  maxSubCallsPerMinute?: number
}

/** How the registry presents its tools to the model (see {@link Config.mode}). */
export type ToolPresentationMode = 'native' | 'coding'
```
<!-- END GENERATED config-catalog:@qilin-agent/tools -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/typert-loader -->
<a id="qilin-agenttypert-loader"></a>

## `@qilin-agent/typert-loader`

- `inject`: `typert` · `loader`
- `source`: [`packages/typert/loader/src/index.ts:48`](../packages/typert/loader/src/index.ts)

```ts config-catalog
/** Additional package artifacts whose owning plugins are nested behind another Loader entry. */
export interface Config {
  /** Exact npm package names that must resolve and export `./typert`. */
  packages?: string[]
}
```
<!-- END GENERATED config-catalog:@qilin-agent/typert-loader -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/upstream-skills -->
<a id="qilin-agentupstream-skills"></a>

## `@qilin-agent/upstream-skills`

- `inject`: `skills`
- `source`: [`packages/connector/upstream-skills/src/index.ts:35`](../packages/connector/upstream-skills/src/index.ts)

```ts config-catalog
/** Where every registered plugin's upstream files are downloaded from. */
export interface Config {
  /** Archive download prefixes tried in order; each serves `<owner>/<repository>/tar.gz/<commit>`. */
  skillsUrls: string[]
  /** How long one prefix may take to deliver the whole archive before the next one is tried. */
  skillsTimeoutMs: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/upstream-skills -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/user-approval -->
<a id="qilin-agentuser-approval"></a>

## `@qilin-agent/user-approval`

- `source`: [`packages/interaction/user-approval/src/index.ts:136`](../packages/interaction/user-approval/src/index.ts)

```ts config-catalog
/** Plugin config. All optional — `static Config` supplies the defaults. */
export interface Config {
  /**
   * The deployment's default {@link ApprovalPolicy} for sessions without an
   * `approval/policy` override — `'ask'` delegates to the composed answerers
   * (fail-closed with none); `'never'` auto-rejects every ask without
   * prompting (the deterministic CI/unattended stance).
   */
  readonly policy?: ApprovalPolicy
}

/**
 * A session's approval policy — what happens to an {@link ApprovalService}
 * ask BEFORE any interactive answerer sees it:
 *
 * - `'ask'` (the default) — delegate to the composed answerers; with none
 *   composed the chain falls through to the fail-closed `'unavailable'`.
 * - `'never'` — never prompt anyone: every ask resolves `'rejected'`
 *   deterministically. The strict headless stance (CI, unattended runs) and
 *   the policy whose outcome is knowable without asking.
 */
export type ApprovalPolicy = 'ask' | 'never'
```
<!-- END GENERATED config-catalog:@qilin-agent/user-approval -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/web -->
<a id="qilin-agentweb"></a>

## `@qilin-agent/web`

- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/web/web/src/index.ts:78`](../packages/web/web/src/index.ts)

```ts config-catalog
/**
 * Config for the web seam. `searchProvider` / `fetchProvider` pin which provider
 * wins for each capability; both are optional (a single registered usable
 * provider auto-selects). Each operation reads the current value, so a settings
 * change applies to the next search or fetch without remounting the service.
 * Operational overrides such as environment variables must feed these same
 * fields rather than introduce a hidden priority chain.
 */
export interface WebRuntimeConfig {
  /**
   * Explicit search provider id. Omitted = the usable DeepSeek Search API provider, and otherwise
   * auto-select when exactly one usable.
   */
  readonly searchProvider: Volatile<string | undefined>
  /** Explicit fetch provider id. Omitted = auto-select when exactly one usable. */
  readonly fetchProvider: Volatile<string | undefined>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/web -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/web-app -->
<a id="qilin-agentweb-app"></a>

## `@qilin-agent/web-app`

- `inject`: `webServer`
- `source`: [`packages/bundle/web-app/src/index.ts:49`](../packages/bundle/web-app/src/index.ts)

```ts config-catalog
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
```
<!-- END GENERATED config-catalog:@qilin-agent/web-app -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/web-deepseek-api -->
<a id="qilin-agentweb-deepseek-api"></a>

## `@qilin-agent/web-deepseek-api`

- `inject`: `web`
- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/web/web-deepseek-api/src/index.ts:43`](../packages/web/web-deepseek-api/src/index.ts)

```ts config-catalog
/**
 * Settings read by the next search or fetch without re-registering either provider. Search and
 * Fetch resolve their endpoint and credential independently: a capability with its own
 * `*BaseURL` or `*ApiKeyEnv` uses it; with neither it falls back to the shared `baseURL` /
 * `apiKeyEnv` (default `DEEPSEEK_API_KEY`). The shared literal `apiKey`, when set, is the
 * credential both capabilities send.
 */
export interface Config {
  /** Literal DeepSeek API key; prefer {@link apiKeyEnv} so no secret enters configuration files. */
  apiKey: Volatile<string | undefined>
  /** Credential reference resolved for each operation; defaults to `DEEPSEEK_API_KEY`. */
  apiKeyEnv: Volatile<string>
  /** Shared API base including its path prefix; `/search` and `/fetch` are appended. */
  baseURL: Volatile<string>
  /**
   * Own Search API base including its path prefix; `/search` is appended. With only
   * {@link searchApiKeyEnv} set, the shared base applies.
   */
  searchBaseURL: Volatile<string | undefined>
  /** Own Search API credential reference. With only {@link searchBaseURL} set, the shared reference applies. */
  searchApiKeyEnv: Volatile<string | undefined>
  /**
   * Own Fetch API base including its path prefix; `/fetch` is appended. With only
   * {@link fetchApiKeyEnv} set, the shared base applies.
   */
  fetchBaseURL: Volatile<string | undefined>
  /** Own Fetch API credential reference. With only {@link fetchBaseURL} set, the shared reference applies. */
  fetchApiKeyEnv: Volatile<string | undefined>
  /** Search API results per search, from 1 through 50; a smaller request bound wins. Defaults to 10. */
  count: Volatile<number>
  /**
   * Most Search requests this plugin instance sends in any one-second window; later searches wait,
   * and the wait counts against the caller's timeout. Other processes and clients on the same account
   * share the account limit without coordination. Defaults to 5.
   */
  searchRequestsPerSecond: Volatile<number>
  /** Send the triggering user question, bounded to 128 characters, as `ori_question`. Defaults to true. */
  sendOriginalQuestion: Volatile<boolean>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/web-deepseek-api -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/web-fetch-http -->
<a id="qilin-agentweb-fetch-http"></a>

## `@qilin-agent/web-fetch-http`

- `inject`: `web`
- `source`: [`packages/web/web-fetch-http/src/index.ts:32`](../packages/web/web-fetch-http/src/index.ts)

```ts config-catalog
/** Plugin config: the provider's transport and size limits plus its `User-Agent` (all defaulted). */
export interface Config {
  /** Maximum response body size in bytes. */
  maxResponseBytes?: number
  /** Maximum decoded body length in characters. */
  maxBodyChars?: number
  /** Default fetch timeout in milliseconds, within Node's timer range. */
  timeoutMs?: number
  /** Maximum number of same-origin redirect hops to follow. */
  maxRedirects?: number
  /** `User-Agent` header sent on every request. */
  userAgent?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/web-fetch-http -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/web-search-deepseek -->
<a id="qilin-agentweb-search-deepseek"></a>

## `@qilin-agent/web-search-deepseek`

- `inject`: `web`
- `refs`: `Volatile` (`@qilin-agent/kylin`)
- `source`: [`packages/web/web-search-deepseek/src/index.ts:47`](../packages/web/web-search-deepseek/src/index.ts)

```ts config-catalog
/** Plugin config, live without remounting. */
export interface Config {
  /** Literal DeepSeek API key; prefer {@link apiKeyEnv} so no secret enters configuration files. */
  apiKey: Volatile<string | undefined>
  /** Credential reference resolved for each search; defaults to `DEEPSEEK_API_KEY`. */
  apiKeyEnv: Volatile<string>
  /** Anthropic-compatible endpoint base; `/messages` is appended. */
  baseURL: Volatile<string | undefined>
  /** Anthropic-format model name. Defaults to `deepseek-flash`. */
  model: Volatile<string>
  /** `anthropic-version` header value. Defaults to `2023-06-01`. */
  apiVersion: Volatile<string>
  /** Upper bound on generated tokens for the Messages request. Defaults to 4096. */
  maxTokens: Volatile<number>
  /** Maximum `web_search` server-tool uses per request. Defaults to 5. */
  maxUses: Volatile<number>
}
```
<!-- END GENERATED config-catalog:@qilin-agent/web-search-deepseek -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/wecom -->
<a id="qilin-agentwecom"></a>

## `@qilin-agent/wecom`

- `inject`: `cliAccounts` · `upstreamSkills`
- `source`: [`packages/connector/wecom/src/index.ts:28`](../packages/connector/wecom/src/index.ts)

```ts config-catalog
/** Where wecom-cli and the upstream guides are. */
export interface Config {
  /** Absolute directory holding the `wecom-cli` executable; defaults to the installed platform package of `@wecom/cli`. */
  binDir?: string
  /** Absolute directory holding the upstream guides at their repository paths; when set, nothing is downloaded. */
  skillsDir?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/wecom -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/workflow-coding -->
<a id="qilin-agentworkflow-coding"></a>

## `@qilin-agent/workflow-coding`

- `inject`: `subagents` · `codingRuntime` · `sandboxPolicy` · `workingDirectory`
- `source`: [`packages/workflow/workflow-coding/src/index.ts:33`](../packages/workflow/workflow-coding/src/index.ts)

```ts config-catalog
/** Plugin config (all optional — `static Config` supplies the defaults). */
export interface Config {
  /** The `ctx.subagents` provider children run on (default `spawn`). */
  provider?: string
  /** Concurrent `agent()` ceiling; `0` (the default) auto-resolves to `min(16, max(1, cores - 2))`. */
  maxConcurrentAgents?: number
  /** Total `agent()` calls one run may start — the runaway-loop backstop (default 1000). */
  maxTotalAgents?: number
  /** Items accepted by a single `parallel()`/`pipeline()` call (default 4096). */
  maxItemsPerCall?: number
  /** VM timeout for the script's initial synchronous slice (default 5000 ms). */
  syncTimeoutMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/workflow-coding -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/working-directory -->
<a id="qilin-agentworking-directory"></a>

## `@qilin-agent/working-directory`

- `inject`: `fs` · `sessionProjections` · `systemPrompt`
- `source`: [`packages/session/working-directory/src/index.ts:72`](../packages/session/working-directory/src/index.ts)

```ts config-catalog
/** Deployment default for Sessions without an original project directory. */
export interface Config {
  /** Absolute execution-world fallback directory; omitted values use the launch directory. */
  defaultDirectory?: string
}
```
<!-- END GENERATED config-catalog:@qilin-agent/working-directory -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/workspace -->
<a id="qilin-agentworkspace"></a>

## `@qilin-agent/workspace`

- `inject`: `storageDomain` · `sessionPersistence`
- `source`: [`packages/workspace/workspace/src/index.ts:211`](../packages/workspace/workspace/src/index.ts)

```ts config-catalog
/** Workspace registry deployment policy. */
export interface Config {
  /**
   * Maximum Session cwd resolutions (`realpath` and `stat`) in flight while the
   * one-time history bootstrap groups stored Sessions by directory. Defaults to 4.
   */
  readonly indexConcurrency?: number
  /**
   * Milliseconds a Session deletion waits for the `workspace/session-stop`
   * listeners before it fails. Defaults to 3000.
   */
  readonly deleteReleaseTimeoutMs?: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/workspace -->

<!-- BEGIN GENERATED config-catalog:@qilin-agent/workspace-changes -->
<a id="qilin-agentworkspace-changes"></a>

## `@qilin-agent/workspace-changes`

- `inject`: `subprocess`
- `source`: [`packages/deliverables/workspace-changes/src/index.ts:34`](../packages/deliverables/workspace-changes/src/index.ts)

```ts config-catalog
/** Snapshot, capture, and comparison bounds. Invalid values fail plugin load. */
export interface Config {
  /** Milliseconds allowed for each Git command. */
  timeoutMs: number
  /** Bytes of git output retained per command; a larger diff listing abandons the record. */
  outputMaxBytes: number
  /** Maximum files carried by one summary; `total` still reports the complete count. */
  maxFiles: number
  /**
   * Bytes a file may hold to be captured around a file-tool edit or read from a snapshot for its comparison.
   * A larger file gets no comparison; one captured around a file-tool edit is also listed without counts.
   */
  maxFileBytes: number
  /** Milliseconds a line comparison may run before it degrades to whole-file replacement. */
  diffTimeoutMs: number
}
```
<!-- END GENERATED config-catalog:@qilin-agent/workspace-changes -->

## 无配置的可加载插件

这些插件通过 `cordis.yml` 中不含 `config:` 块的条目加载；它们未声明任何配置接口。

<!-- BEGIN GENERATED config-catalog:no-config -->
| `package` | `inject` | `source` |
| --- | --- | --- |
| `@qilin-agent/acp-app` | `cmdlineArgs` | [`packages/bundle/acp-app/src/index.ts`](../packages/bundle/acp-app/src/index.ts) |
| `@qilin-agent/agent` | — | [`packages/core/agent/src/index.ts`](../packages/core/agent/src/index.ts) |
| `@qilin-agent/api-remote-access` | — | [`packages/api/remote-access/src/index.ts`](../packages/api/remote-access/src/index.ts) |
| `@qilin-agent/api-remotes` | `typertGateway` | [`packages/api/remotes/src/index.ts`](../packages/api/remotes/src/index.ts) |
| `@qilin-agent/authorization` | `credentials` | [`packages/credentials/authorization/src/index.ts`](../packages/credentials/authorization/src/index.ts) |
| `@qilin-agent/browser-use` | — | [`packages/browser-use/browser-use/src/index.ts`](../packages/browser-use/browser-use/src/index.ts) |
| `@qilin-agent/client-commands` | — | [`packages/client/commands/src/index.ts`](../packages/client/commands/src/index.ts) |
| `@qilin-agent/client-config` | — | [`packages/client/config/src/index.ts`](../packages/client/config/src/index.ts) |
| `@qilin-agent/client-file-upload` | `agents` · `attachments` · `commands` · `connection` | [`packages/client/file-upload/src/index.ts`](../packages/client/file-upload/src/index.ts) |
| `@qilin-agent/client-input-trigger` | — | [`packages/client/input-trigger/src/index.ts`](../packages/client/input-trigger/src/index.ts) |
| `@qilin-agent/client-locale` | — | [`packages/client/locale/src/index.ts`](../packages/client/locale/src/index.ts) |
| `@qilin-agent/client-modules` | `loader` | [`packages/client/modules/src/index.ts`](../packages/client/modules/src/index.ts) |
| `@qilin-agent/client-resources` | — | [`packages/client/resources/src/index.ts`](../packages/client/resources/src/index.ts) |
| `@qilin-agent/client-ui-account` | — | [`packages/client/ui-account/src/index.ts`](../packages/client/ui-account/src/index.ts) |
| `@qilin-agent/client-ui-agent-opens` | — | [`packages/client/ui-agent-opens/src/index.ts`](../packages/client/ui-agent-opens/src/index.ts) |
| `@qilin-agent/client-ui-agent-preset` | — | [`packages/client/ui-agent-preset/src/index.ts`](../packages/client/ui-agent-preset/src/index.ts) |
| `@qilin-agent/client-ui-agent-team` | — | [`packages/client/ui-agent-team/src/index.ts`](../packages/client/ui-agent-team/src/index.ts) |
| `@qilin-agent/client-ui-approval` | — | [`packages/client/ui-approval/src/index.ts`](../packages/client/ui-approval/src/index.ts) |
| `@qilin-agent/client-ui-attachment` | — | [`packages/client/ui-attachment/src/index.ts`](../packages/client/ui-attachment/src/index.ts) |
| `@qilin-agent/client-ui-brand` | — | [`packages/client/ui-brand/src/index.ts`](../packages/client/ui-brand/src/index.ts) |
| `@qilin-agent/client-ui-chat` | — | [`packages/client/ui-chat/src/index.ts`](../packages/client/ui-chat/src/index.ts) |
| `@qilin-agent/client-ui-code-viewer` | — | [`packages/client/ui-code-viewer/src/index.ts`](../packages/client/ui-code-viewer/src/index.ts) |
| `@qilin-agent/client-ui-commands` | — | [`packages/client/ui-commands/src/index.ts`](../packages/client/ui-commands/src/index.ts) |
| `@qilin-agent/client-ui-connector-account` | — | [`packages/client/ui-connector-account/src/index.ts`](../packages/client/ui-connector-account/src/index.ts) |
| `@qilin-agent/client-ui-context` | — | [`packages/client/ui-context/src/index.ts`](../packages/client/ui-context/src/index.ts) |
| `@qilin-agent/client-ui-context-menu` | — | [`packages/client/ui-context-menu/src/index.ts`](../packages/client/ui-context-menu/src/index.ts) |
| `@qilin-agent/client-ui-conversation` | — | [`packages/client/ui-conversation/src/index.ts`](../packages/client/ui-conversation/src/index.ts) |
| `@qilin-agent/client-ui-deliverables` | `connection` · `sessionQuery` · `sessionController` · `workspaceFiles` · `fs` · `sandboxPolicy` · `workspaceChanges` | [`packages/client/ui-deliverables/src/index.ts`](../packages/client/ui-deliverables/src/index.ts) |
| `@qilin-agent/client-ui-directory-picker-browse` | — | [`packages/client/ui-directory-picker-browse/src/index.ts`](../packages/client/ui-directory-picker-browse/src/index.ts) |
| `@qilin-agent/client-ui-directory-picker-native` | — | [`packages/client/ui-directory-picker-native/src/index.ts`](../packages/client/ui-directory-picker-native/src/index.ts) |
| `@qilin-agent/client-ui-entry-customization` | — | [`packages/client/ui-entry-customization/src/index.ts`](../packages/client/ui-entry-customization/src/index.ts) |
| `@qilin-agent/client-ui-file-actions` | — | [`packages/client/ui-file-actions/src/index.ts`](../packages/client/ui-file-actions/src/index.ts) |
| `@qilin-agent/client-ui-goal` | — | [`packages/client/ui-goal/src/index.ts`](../packages/client/ui-goal/src/index.ts) |
| `@qilin-agent/client-ui-input-trigger` | — | [`packages/client/ui-input-trigger/src/index.ts`](../packages/client/ui-input-trigger/src/index.ts) |
| `@qilin-agent/client-ui-jobs` | — | [`packages/client/ui-jobs/src/index.ts`](../packages/client/ui-jobs/src/index.ts) |
| `@qilin-agent/client-ui-kylin` | — | [`packages/extensions/ui-kylin/src/index.ts`](../packages/extensions/ui-kylin/src/index.ts) |
| `@qilin-agent/client-ui-layout` | — | [`packages/client/ui-layout/src/index.ts`](../packages/client/ui-layout/src/index.ts) |
| `@qilin-agent/client-ui-message-feedback` | — | [`packages/client/ui-message-feedback/src/index.ts`](../packages/client/ui-message-feedback/src/index.ts) |
| `@qilin-agent/client-ui-model-selection` | — | [`packages/client/ui-model-selection/src/index.ts`](../packages/client/ui-model-selection/src/index.ts) |
| `@qilin-agent/client-ui-open-in-app` | — | [`packages/client/ui-open-in-app/src/index.ts`](../packages/client/ui-open-in-app/src/index.ts) |
| `@qilin-agent/client-ui-permission-presets` | — | [`packages/client/ui-permission-presets/src/index.ts`](../packages/client/ui-permission-presets/src/index.ts) |
| `@qilin-agent/client-ui-plan` | — | [`packages/client/ui-plan/src/index.ts`](../packages/client/ui-plan/src/index.ts) |
| `@qilin-agent/client-ui-plugin-market` | — | [`packages/client/ui-plugin-market/src/index.ts`](../packages/client/ui-plugin-market/src/index.ts) |
| `@qilin-agent/client-ui-reference` | — | [`packages/client/ui-reference/src/index.ts`](../packages/client/ui-reference/src/index.ts) |
| `@qilin-agent/client-ui-renderer` | — | [`packages/client/ui-renderer/src/index.ts`](../packages/client/ui-renderer/src/index.ts) |
| `@qilin-agent/client-ui-responsive` | — | [`packages/client/ui-responsive/src/index.ts`](../packages/client/ui-responsive/src/index.ts) |
| `@qilin-agent/client-ui-schedule` | — | [`packages/client/ui-schedule/src/index.ts`](../packages/client/ui-schedule/src/index.ts) |
| `@qilin-agent/client-ui-session` | — | [`packages/client/ui-session/src/index.ts`](../packages/client/ui-session/src/index.ts) |
| `@qilin-agent/client-ui-session-panel` | — | [`packages/client/ui-session-panel/src/index.ts`](../packages/client/ui-session-panel/src/index.ts) |
| `@qilin-agent/client-ui-session-status` | `remoteAccess` · `sessions` · `sessionPersistence` · `typert` | [`packages/client/ui-session-status/src/index.ts`](../packages/client/ui-session-status/src/index.ts) |
| `@qilin-agent/client-ui-settings` | — | [`packages/client/ui-settings/src/index.ts`](../packages/client/ui-settings/src/index.ts) |
| `@qilin-agent/client-ui-settings-general` | — | [`packages/client/ui-settings-general/src/index.ts`](../packages/client/ui-settings-general/src/index.ts) |
| `@qilin-agent/client-ui-settings-plugins` | — | [`packages/client/ui-settings-plugins/src/index.ts`](../packages/client/ui-settings-plugins/src/index.ts) |
| `@qilin-agent/client-ui-settings-skills` | — | [`packages/client/ui-settings-skills/src/index.ts`](../packages/client/ui-settings-skills/src/index.ts) |
| `@qilin-agent/client-ui-settings-subagent` | — | [`packages/client/ui-settings-subagent/src/index.ts`](../packages/client/ui-settings-subagent/src/index.ts) |
| `@qilin-agent/client-ui-settings-unarchive-sessions` | — | [`packages/client/ui-settings-unarchive-sessions/src/index.ts`](../packages/client/ui-settings-unarchive-sessions/src/index.ts) |
| `@qilin-agent/client-ui-settings-web-search` | — | [`packages/client/ui-settings-web-search/src/index.ts`](../packages/client/ui-settings-web-search/src/index.ts) |
| `@qilin-agent/client-ui-shortcuts` | — | [`packages/client/ui-shortcuts/src/index.ts`](../packages/client/ui-shortcuts/src/index.ts) |
| `@qilin-agent/client-ui-sidebar` | — | [`packages/client/ui-sidebar/src/index.ts`](../packages/client/ui-sidebar/src/index.ts) |
| `@qilin-agent/client-ui-sidebar-browser` | — | [`packages/client/ui-sidebar-browser/src/index.ts`](../packages/client/ui-sidebar-browser/src/index.ts) |
| `@qilin-agent/client-ui-sidebar-files` | — | [`packages/client/ui-sidebar-files/src/index.ts`](../packages/client/ui-sidebar-files/src/index.ts) |
| `@qilin-agent/client-ui-sidebar-plans` | — | [`packages/client/ui-sidebar-plans/src/index.ts`](../packages/client/ui-sidebar-plans/src/index.ts) |
| `@qilin-agent/client-ui-sidebar-right` | — | [`packages/client/ui-sidebar-right/src/index.ts`](../packages/client/ui-sidebar-right/src/index.ts) |
| `@qilin-agent/client-ui-sidebar-tasks` | — | [`packages/client/ui-sidebar-tasks/src/index.ts`](../packages/client/ui-sidebar-tasks/src/index.ts) |
| `@qilin-agent/client-ui-sidebar-terminal` | — | [`packages/client/ui-sidebar-terminal/src/index.ts`](../packages/client/ui-sidebar-terminal/src/index.ts) |
| `@qilin-agent/client-ui-sidechat` | — | [`packages/client/ui-sidechat/src/index.ts`](../packages/client/ui-sidechat/src/index.ts) |
| `@qilin-agent/client-ui-skill` | — | [`packages/client/ui-skill/src/index.ts`](../packages/client/ui-skill/src/index.ts) |
| `@qilin-agent/client-ui-subagent` | — | [`packages/client/ui-subagent/src/index.ts`](../packages/client/ui-subagent/src/index.ts) |
| `@qilin-agent/client-ui-theme-brand` | `themeBoot` | [`packages/client/ui-theme-brand/src/index.ts`](../packages/client/ui-theme-brand/src/index.ts) |
| `@qilin-agent/client-ui-tool` | — | [`packages/client/ui-tool/src/index.ts`](../packages/client/ui-tool/src/index.ts) |
| `@qilin-agent/client-ui-trajectory` | — | [`packages/client/ui-trajectory/src/index.ts`](../packages/client/ui-trajectory/src/index.ts) |
| `@qilin-agent/client-ui-usage` | — | [`packages/client/ui-usage/src/index.ts`](../packages/client/ui-usage/src/index.ts) |
| `@qilin-agent/client-ui-user-questions` | — | [`packages/client/ui-user-questions/src/index.ts`](../packages/client/ui-user-questions/src/index.ts) |
| `@qilin-agent/client-ui-workflow-run` | — | [`packages/client/ui-workflow-run/src/index.ts`](../packages/client/ui-workflow-run/src/index.ts) |
| `@qilin-agent/client-ui-workspace` | — | [`packages/client/ui-workspace/src/index.ts`](../packages/client/ui-workspace/src/index.ts) |
| `@qilin-agent/command-compact` | `commands` · `compaction` | [`packages/compaction/command-compact/src/index.ts`](../packages/compaction/command-compact/src/index.ts) |
| `@qilin-agent/command-feedback` | `commands` | [`packages/feedback/command-feedback/src/index.ts`](../packages/feedback/command-feedback/src/index.ts) |
| `@qilin-agent/command-goal` | `commands` · `goals` | [`packages/goal/command-goal/src/index.ts`](../packages/goal/command-goal/src/index.ts) |
| `@qilin-agent/commands` | — | [`packages/interaction/commands/src/index.ts`](../packages/interaction/commands/src/index.ts) |
| `@qilin-agent/compaction-image-offload` | `agents` · `sessions` | [`packages/compaction/compaction-image-offload/src/index.ts`](../packages/compaction/compaction-image-offload/src/index.ts) |
| `@qilin-agent/computer-use` | — | [`packages/computer-use/computer-use/src/index.ts`](../packages/computer-use/computer-use/src/index.ts) |
| `@qilin-agent/config-editor` | `loader` · `profileContext` | [`packages/settings/config-editor/src/index.ts`](../packages/settings/config-editor/src/index.ts) |
| `@qilin-agent/deepseek-llm-api-extensions` | — | [`packages/llm/deepseek-llm-api-extensions/src/index.ts`](../packages/llm/deepseek-llm-api-extensions/src/index.ts) |
| `@qilin-agent/deliverable-file-references` | `systemPrompt` | [`packages/deliverables/deliverable-file-references/src/index.ts`](../packages/deliverables/deliverable-file-references/src/index.ts) |
| `@qilin-agent/experimental-client-ui-claude-code-mods` | — | [`packages/experimental/client-ui-claude-code-mods/src/index.ts`](../packages/experimental/client-ui-claude-code-mods/src/index.ts) |
| `@qilin-agent/experimental-client-ui-connectors` | — | [`packages/experimental/client-ui-connectors/src/index.ts`](../packages/experimental/client-ui-connectors/src/index.ts) |
| `@qilin-agent/experimental-client-ui-read-aloud` | — | [`packages/experimental/client-ui-read-aloud/src/index.ts`](../packages/experimental/client-ui-read-aloud/src/index.ts) |
| `@qilin-agent/experimental-client-ui-voice-input` | — | [`packages/experimental/client-ui-voice-input/src/index.ts`](../packages/experimental/client-ui-voice-input/src/index.ts) |
| `@qilin-agent/experimental-computer-use-cua-driver-native` | `computerUse` · `tools` · `systemPrompt` | [`packages/experimental/computer-use-cua-driver-native/src/index.ts`](../packages/experimental/computer-use-cua-driver-native/src/index.ts) |
| `@qilin-agent/experimental-skill-badge` | `skills` | [`packages/experimental/skill-badge/src/index.ts`](../packages/experimental/skill-badge/src/index.ts) |
| `@qilin-agent/experimental-tool-worktree` | `tools` · `worktrees` | [`packages/experimental/tool-worktree/src/index.ts`](../packages/experimental/tool-worktree/src/index.ts) |
| `@qilin-agent/experimental-webhook` | `agents` · `agentDefaultModel` · `agentPresets` · `permissionPresets` · `sessionTitle` · `workspaceRegistry` | [`packages/experimental/webhook/src/index.ts`](../packages/experimental/webhook/src/index.ts) |
| `@qilin-agent/fs-observation-policy` | — | [`packages/fs/fs-observation-policy/src/index.ts`](../packages/fs/fs-observation-policy/src/index.ts) |
| `@qilin-agent/fs-ssh` | `ssh` · `sandboxPolicy` | [`packages/ssh/fs-ssh/src/index.ts`](../packages/ssh/fs-ssh/src/index.ts) |
| `@qilin-agent/goal-round-driver` | `agents` · `goals` · `sessions` | [`packages/goal/goal-round-driver/src/index.ts`](../packages/goal/goal-round-driver/src/index.ts) |
| `@qilin-agent/host-directory-picker-auto` | `webServer` · `loader` | [`packages/host/directory-picker-auto/src/index.ts`](../packages/host/directory-picker-auto/src/index.ts) |
| `@qilin-agent/host-directory-picker-native` | — | [`packages/host/directory-picker-native/src/index.ts`](../packages/host/directory-picker-native/src/index.ts) |
| `@qilin-agent/host-plugin-inventory` | `loader` | [`packages/host/plugin-inventory/src/index.ts`](../packages/host/plugin-inventory/src/index.ts) |
| `@qilin-agent/kylin-client-runner` | — | [`packages/extensions/kylin-client-runner/src/index.ts`](../packages/extensions/kylin-client-runner/src/index.ts) |
| `@qilin-agent/llm` | — | [`packages/llm/llm/src/index.ts`](../packages/llm/llm/src/index.ts) |
| `@qilin-agent/lsp` | — | [`packages/lsp/lsp/src/index.ts`](../packages/lsp/lsp/src/index.ts) |
| `@qilin-agent/mcp-account` | `mcpManager` · `connectorAccounts` | [`packages/mcp/mcp-account/src/index.ts`](../packages/mcp/mcp-account/src/index.ts) |
| `@qilin-agent/mcp-resources` | `tools` | [`packages/mcp/mcp-resources/src/index.ts`](../packages/mcp/mcp-resources/src/index.ts) |
| `@qilin-agent/otel` | — | [`packages/telemetry/otel/src/index.ts`](../packages/telemetry/otel/src/index.ts) |
| `@qilin-agent/progress-updates` | `systemPrompt` | [`packages/context/progress-updates/src/index.ts`](../packages/context/progress-updates/src/index.ts) |
| `@qilin-agent/sandbox-ssh` | `ssh` | [`packages/ssh/sandbox-ssh/src/index.ts`](../packages/ssh/sandbox-ssh/src/index.ts) |
| `@qilin-agent/session` | — | [`packages/core/session/src/index.ts`](../packages/core/session/src/index.ts) |
| `@qilin-agent/session-checkpoint-policy` | `llm` · `sessionPersistence` · `sessions` · `tools` | [`packages/session/session-checkpoint-policy/src/index.ts`](../packages/session/session-checkpoint-policy/src/index.ts) |
| `@qilin-agent/session-environment` | `agents` · `fs` · `sessionProjections` · `systemPrompt` | [`packages/session/session-environment/src/index.ts`](../packages/session/session-environment/src/index.ts) |
| `@qilin-agent/session-projection` | — | [`packages/session/session-projection/src/index.ts`](../packages/session/session-projection/src/index.ts) |
| `@qilin-agent/session-stats` | `sessionProjections` | [`packages/session/session-stats/src/index.ts`](../packages/session/session-stats/src/index.ts) |
| `@qilin-agent/session-turn-outline` | `sessionProjections` | [`packages/session/session-turn-outline/src/index.ts`](../packages/session/session-turn-outline/src/index.ts) |
| `@qilin-agent/settings` | `configEditor` · `profileContext` | [`packages/settings/settings/src/index.ts`](../packages/settings/settings/src/index.ts) |
| `@qilin-agent/shared-texture` | — | [`packages/shared-texture/shared-texture/src/index.ts`](../packages/shared-texture/shared-texture/src/index.ts) |
| `@qilin-agent/storage` | — | [`packages/storage/storage/src/index.ts`](../packages/storage/storage/src/index.ts) |
| `@qilin-agent/subprocess-local` | — | [`packages/subprocess/subprocess-local/src/index.ts`](../packages/subprocess/subprocess-local/src/index.ts) |
| `@qilin-agent/subprocess-ssh` | `ssh` | [`packages/ssh/subprocess-ssh/src/index.ts`](../packages/ssh/subprocess-ssh/src/index.ts) |
| `@qilin-agent/terminal` | — | [`packages/terminal/terminal/src/index.ts`](../packages/terminal/terminal/src/index.ts) |
| `@qilin-agent/tool-call-timeout-policy` | `tools` | [`packages/guard/timeout-policy/src/index.ts`](../packages/guard/timeout-policy/src/index.ts) |
| `@qilin-agent/tool-kylin` | `tools` · `cordisInspect` | [`packages/extensions/tool-kylin/src/index.ts`](../packages/extensions/tool-kylin/src/index.ts) |
| `@qilin-agent/tool-registry-native` | `tools` | [`packages/core/tool-registry-native/src/index.ts`](../packages/core/tool-registry-native/src/index.ts) |
| `@qilin-agent/tool-registry-ptc` | `tools` | [`packages/core/tool-registry-ptc/src/index.ts`](../packages/core/tool-registry-ptc/src/index.ts) |
| `@qilin-agent/tool-schedule` | `tools` · `systemPrompt` | [`packages/schedule/tool-schedule/src/index.ts`](../packages/schedule/tool-schedule/src/index.ts) |
| `@qilin-agent/tool-working-directory` | `tools` · `workingDirectory` | [`packages/session/tool-working-directory/src/index.ts`](../packages/session/tool-working-directory/src/index.ts) |
| `@qilin-agent/usage-local` | `sessionQuery` · `connection` | [`packages/session/usage-local/src/index.ts`](../packages/session/usage-local/src/index.ts) |
| `@qilin-agent/usage-report` | — | [`packages/session/usage-report/src/index.ts`](../packages/session/usage-report/src/index.ts) |
| `@qilin-agent/user-questions` | — | [`packages/interaction/user-questions/src/index.ts`](../packages/interaction/user-questions/src/index.ts) |
<!-- END GENERATED config-catalog:no-config -->

## Seam 包（不可直接加载）

抽象服务类——部署时应改为加载具体的实现包（参见[能力 seam](../.agents/notes/implemented/architecture/2026-06-13-capability-seams.zh.md)）。

<!-- BEGIN GENERATED config-catalog:seam -->
| `package` | `class` | `inject` | `source` |
| --- | --- | --- | --- |
| `@qilin-agent/attachment` | `AttachmentStore` | — | [`packages/attachment/attachment/src/index.ts`](../packages/attachment/attachment/src/index.ts) |
| `@qilin-agent/coding-runtime` | `CodingRuntime` | — | [`packages/coding-runtime/coding-runtime/src/index.ts`](../packages/coding-runtime/coding-runtime/src/index.ts) |
| `@qilin-agent/compaction` | `CompactionEngine` | — | [`packages/compaction/compaction/src/index.ts`](../packages/compaction/compaction/src/index.ts) |
| `@qilin-agent/credentials` | `CredentialProvider` | — | [`packages/credentials/credentials/src/index.ts`](../packages/credentials/credentials/src/index.ts) |
| `@qilin-agent/file-reference` | `FileReferenceService` | — | [`packages/context/file-reference/src/index.ts`](../packages/context/file-reference/src/index.ts) |
| `@qilin-agent/fs` | `FileSystem` | — | [`packages/fs/fs/src/index.ts`](../packages/fs/fs/src/index.ts) |
| `@qilin-agent/host-directory-picker` | `DirectoryPicker` | — | [`packages/host/directory-picker/src/index.ts`](../packages/host/directory-picker/src/index.ts) |
| `@qilin-agent/jobs` | `JobRegistry` | — | [`packages/jobs/jobs/src/index.ts`](../packages/jobs/jobs/src/index.ts) |
| `@qilin-agent/sandbox` | `SandboxProvider` | — | [`packages/sandbox/sandbox/src/index.ts`](../packages/sandbox/sandbox/src/index.ts) |
| `@qilin-agent/session-persistence` | `SessionPersistence` | — | [`packages/session/session-persistence/src/index.ts`](../packages/session/session-persistence/src/index.ts) |
| `@qilin-agent/session-query` | `SessionQueryEngine` | — | [`packages/session-query/session-query/src/index.ts`](../packages/session-query/session-query/src/index.ts) |
| `@qilin-agent/session-search` | `SessionSearchService` | — | [`packages/session-search/session-search/src/index.ts`](../packages/session-search/session-search/src/index.ts) |
| `@qilin-agent/shell` | `ShellExecutor` | — | [`packages/shell/shell/src/index.ts`](../packages/shell/shell/src/index.ts) |
| `@qilin-agent/spill` | `SpillStore` | — | [`packages/spill/spill/src/index.ts`](../packages/spill/spill/src/index.ts) |
| `@qilin-agent/subprocess` | `SubprocessRuntime` | — | [`packages/subprocess/subprocess/src/index.ts`](../packages/subprocess/subprocess/src/index.ts) |
| `@qilin-agent/workflow` | `WorkflowEngine` | — | [`packages/workflow/workflow/src/index.ts`](../packages/workflow/workflow/src/index.ts) |
<!-- END GENERATED config-catalog:seam -->

## 库包（无插件入口）

由其他包作为库导入；`cordis.yml` 无法加载它们。

<!-- BEGIN GENERATED config-catalog:library -->
| `package` | `inject` | `source` |
| --- | --- | --- |
| `@qilin-agent/agent-loop-testkit` | — | [`packages/test-support/agent-loop-testkit/src/index.ts`](../packages/test-support/agent-loop-testkit/src/index.ts) |
| `@qilin-agent/agent-team-profile` | — | [`packages/team/agent-team-profile/src/index.ts`](../packages/team/agent-team-profile/src/index.ts) |
| `@qilin-agent/animations-bundle` | — | [`packages/bundle/animations-bundle/src/index.ts`](../packages/bundle/animations-bundle/src/index.ts) |
| `@qilin-agent/anonymous-user-id` | — | [`packages/identity/anonymous-user-id/src/index.ts`](../packages/identity/anonymous-user-id/src/index.ts) |
| `@qilin-agent/app-boot` | — | [`packages/boot/app-boot/src/index.ts`](../packages/boot/app-boot/src/index.ts) |
| `@qilin-agent/atomic-write` | — | [`packages/util/atomic-write/src/index.ts`](../packages/util/atomic-write/src/index.ts) |
| `@qilin-agent/base` | — | [`packages/bundle/base/src/index.ts`](../packages/bundle/base/src/index.ts) |
| `@qilin-agent/brand` | — | [`packages/util/brand/src/index.ts`](../packages/util/brand/src/index.ts) |
| `@qilin-agent/chunked-list` | — | [`packages/util/chunked-list/src/index.ts`](../packages/util/chunked-list/src/index.ts) |
| `@qilin-agent/client-product-analytics` | — | [`packages/api/product-analytics/src/index.ts`](../packages/api/product-analytics/src/index.ts) |
| `@qilin-agent/client-schema-form` | — | [`packages/client/schema-form/src/index.ts`](../packages/client/schema-form/src/index.ts) |
| `@qilin-agent/client-store` | — | [`packages/client/store/src/index.ts`](../packages/client/store/src/index.ts) |
| `@qilin-agent/client-test-runtime` | — | [`packages/test-support/client-runtime/src/index.ts`](../packages/test-support/client-runtime/src/index.ts) |
| `@qilin-agent/client-ui-dockkit` | — | [`packages/client/ui-dockkit/src/index.ts`](../packages/client/ui-dockkit/src/index.ts) |
| `@qilin-agent/client-ui-primitives` | — | [`packages/client/ui-primitives/src/index.ts`](../packages/client/ui-primitives/src/index.ts) |
| `@qilin-agent/client-ui-slots` | — | [`packages/client/ui-slots/src/index.ts`](../packages/client/ui-slots/src/index.ts) |
| `@qilin-agent/client-web` | — | [`packages/client/web/src/index.ts`](../packages/client/web/src/index.ts) |
| `@qilin-agent/cmdline` | — | [`packages/boot/cmdline/src/index.ts`](../packages/boot/cmdline/src/index.ts) |
| `@qilin-agent/deque` | — | [`packages/util/deque/src/index.ts`](../packages/util/deque/src/index.ts) |
| `@qilin-agent/dsh-compat` | — | [`packages/util/dsh-compat/src/index.ts`](../packages/util/dsh-compat/src/index.ts) |
| `@qilin-agent/experimental-badge-skill-bundle` | — | [`packages/experimental/badge-skill-bundle/src/index.ts`](../packages/experimental/badge-skill-bundle/src/index.ts) |
| `@qilin-agent/experimental-browser-use-runtime` | — | [`packages/experimental/browser-use-runtime/src/index.ts`](../packages/experimental/browser-use-runtime/src/index.ts) |
| `@qilin-agent/experimental-cot-translation-bundle` | — | [`packages/experimental/cot-translation-bundle/src/index.ts`](../packages/experimental/cot-translation-bundle/src/index.ts) |
| `@qilin-agent/experimental-forge-bundle` | — | [`packages/experimental/forge-bundle/src/index.ts`](../packages/experimental/forge-bundle/src/index.ts) |
| `@qilin-agent/experimental-hook-protocol` | — | [`packages/experimental/hook-protocol/src/index.ts`](../packages/experimental/hook-protocol/src/index.ts) |
| `@qilin-agent/experimental-office-frame-forwarding-bundle` | — | [`packages/experimental/office-frame-forwarding-bundle/src/index.ts`](../packages/experimental/office-frame-forwarding-bundle/src/index.ts) |
| `@qilin-agent/experimental-plugin-market-bundle` | — | [`packages/experimental/plugin-market-bundle/src/index.ts`](../packages/experimental/plugin-market-bundle/src/index.ts) |
| `@qilin-agent/experimental-ralph-bundle` | — | [`packages/experimental/ralph-bundle/src/index.ts`](../packages/experimental/ralph-bundle/src/index.ts) |
| `@qilin-agent/experimental-read-aloud-bundle` | — | [`packages/experimental/read-aloud-bundle/src/index.ts`](../packages/experimental/read-aloud-bundle/src/index.ts) |
| `@qilin-agent/experimental-schedule-bundle` | — | [`packages/experimental/schedule-bundle/src/index.ts`](../packages/experimental/schedule-bundle/src/index.ts) |
| `@qilin-agent/experimental-session-search` | — | [`packages/experimental/session-search/src/index.ts`](../packages/experimental/session-search/src/index.ts) |
| `@qilin-agent/experimental-session-titles-bundle` | — | [`packages/experimental/session-titles-bundle/src/index.ts`](../packages/experimental/session-titles-bundle/src/index.ts) |
| `@qilin-agent/experimental-terminal-bundle` | — | [`packages/experimental/terminal-bundle/src/index.ts`](../packages/experimental/terminal-bundle/src/index.ts) |
| `@qilin-agent/experimental-voice-input-bundle` | — | [`packages/experimental/voice-input-bundle/src/index.ts`](../packages/experimental/voice-input-bundle/src/index.ts) |
| `@qilin-agent/experimental-webworker-packer` | — | [`packages/experimental/webworker-packer/src/index.ts`](../packages/experimental/webworker-packer/src/index.ts) |
| `@qilin-agent/experimental-webworker-runtime` | — | [`packages/experimental/webworker-runtime/src/index.ts`](../packages/experimental/webworker-runtime/src/index.ts) |
| `@qilin-agent/file-lock` | — | [`packages/util/file-lock/src/index.ts`](../packages/util/file-lock/src/index.ts) |
| `@qilin-agent/fs-patch` | — | [`packages/fs/fs-patch/src/index.ts`](../packages/fs/fs-patch/src/index.ts) |
| `@qilin-agent/home-paths` | — | [`packages/util/home-paths/src/index.ts`](../packages/util/home-paths/src/index.ts) |
| `@qilin-agent/http-proxy` | — | [`packages/util/http-proxy/src/index.ts`](../packages/util/http-proxy/src/index.ts) |
| `@qilin-agent/kylin-images-bundle` | — | [`packages/bundle/kylin-images-bundle/src/index.ts`](../packages/bundle/kylin-images-bundle/src/index.ts) |
| `@qilin-agent/launch-environment` | — | [`packages/util/launch-environment/src/index.ts`](../packages/util/launch-environment/src/index.ts) |
| `@qilin-agent/lazy-require` | — | [`packages/util/lazy-require/src/index.ts`](../packages/util/lazy-require/src/index.ts) |
| `@qilin-agent/llm-deepseek` | — | [`packages/llm/llm-deepseek/src/index.ts`](../packages/llm/llm-deepseek/src/index.ts) |
| `@qilin-agent/llm-mock-server` | — | [`packages/test-support/llm-mock-server/src/index.ts`](../packages/test-support/llm-mock-server/src/index.ts) |
| `@qilin-agent/loader-smoke` | — | [`packages/test-support/loader-smoke/src/index.ts`](../packages/test-support/loader-smoke/src/index.ts) |
| `@qilin-agent/native-command` | — | [`packages/util/native-command/src/index.ts`](../packages/util/native-command/src/index.ts) |
| `@qilin-agent/office-read` | — | [`packages/document/office-read/src/index.ts`](../packages/document/office-read/src/index.ts) |
| `@qilin-agent/official-bundles` | — | [`packages/util/official-bundles/src/index.ts`](../packages/util/official-bundles/src/index.ts) |
| `@qilin-agent/output-retention` | — | [`packages/util/output-retention/src/index.ts`](../packages/util/output-retention/src/index.ts) |
| `@qilin-agent/package-manifest` | — | [`packages/util/package-manifest/src/index.ts`](../packages/util/package-manifest/src/index.ts) |
| `@qilin-agent/plugin-detail` | — | [`packages/util/plugin-detail/src/index.ts`](../packages/util/plugin-detail/src/index.ts) |
| `@qilin-agent/plugin-market-index` | — | [`packages/util/plugin-market-index/src/index.ts`](../packages/util/plugin-market-index/src/index.ts) |
| `@qilin-agent/remote-mock` | — | [`packages/test-support/remote-mock/src/index.ts`](../packages/test-support/remote-mock/src/index.ts) |
| `@qilin-agent/sandbox-windows-acl` | — | [`packages/sandbox/sandbox-windows-acl/src/index.ts`](../packages/sandbox/sandbox-windows-acl/src/index.ts) |
| `@qilin-agent/scope` | — | [`packages/core/scope/src/index.ts`](../packages/core/scope/src/index.ts) |
| `@qilin-agent/sdk-client` | — | [`packages/sdk/client/src/index.ts`](../packages/sdk/client/src/index.ts) |
| `@qilin-agent/sdk-minimal` | — | [`packages/bundle/sdk-minimal/src/index.ts`](../packages/bundle/sdk-minimal/src/index.ts) |
| `@qilin-agent/sdk-protocol` | — | [`packages/sdk/protocol/src/index.ts`](../packages/sdk/protocol/src/index.ts) |
| `@qilin-agent/session-format` | — | [`packages/session/session-format/src/index.ts`](../packages/session/session-format/src/index.ts) |
| `@qilin-agent/session-format-catalog` | — | [`packages/session/session-format-catalog/src/index.ts`](../packages/session/session-format-catalog/src/index.ts) |
| `@qilin-agent/session-format-v0-to-v1` | — | [`packages/session/session-format-v0-to-v1/src/index.ts`](../packages/session/session-format-v0-to-v1/src/index.ts) |
| `@qilin-agent/session-format-v1-to-v2` | — | [`packages/session/session-format-v1-to-v2/src/index.ts`](../packages/session/session-format-v1-to-v2/src/index.ts) |
| `@qilin-agent/session-format-v2-to-v3` | — | [`packages/session/session-format-v2-to-v3/src/index.ts`](../packages/session/session-format-v2-to-v3/src/index.ts) |
| `@qilin-agent/session-format-v3-to-v4` | — | [`packages/session/session-format-v3-to-v4/src/index.ts`](../packages/session/session-format-v3-to-v4/src/index.ts) |
| `@qilin-agent/session-format-v4-to-v5` | — | [`packages/session/session-format-v4-to-v5/src/index.ts`](../packages/session/session-format-v4-to-v5/src/index.ts) |
| `@qilin-agent/session-format-v5-to-v6` | — | [`packages/session/session-format-v5-to-v6/src/index.ts`](../packages/session/session-format-v5-to-v6/src/index.ts) |
| `@qilin-agent/session-format-v6-to-v7` | — | [`packages/session/session-format-v6-to-v7/src/index.ts`](../packages/session/session-format-v6-to-v7/src/index.ts) |
| `@qilin-agent/session-format-v7-to-v8` | — | [`packages/session/session-format-v7-to-v8/src/index.ts`](../packages/session/session-format-v7-to-v8/src/index.ts) |
| `@qilin-agent/session-format-v8-to-v9` | — | [`packages/session/session-format-v8-to-v9/src/index.ts`](../packages/session/session-format-v8-to-v9/src/index.ts) |
| `@qilin-agent/session-snapshot` | — | [`packages/test-support/session-snapshot/src/index.ts`](../packages/test-support/session-snapshot/src/index.ts) |
| `@qilin-agent/session-telemetry` | — | [`packages/session/session-telemetry/src/index.ts`](../packages/session/session-telemetry/src/index.ts) |
| `@qilin-agent/session-title-llm` | — | [`packages/session/session-title-llm/src/index.ts`](../packages/session/session-title-llm/src/index.ts) |
| `@qilin-agent/shell-local` | — | [`packages/shell/shell-local/src/index.ts`](../packages/shell/shell-local/src/index.ts) |
| `@qilin-agent/skills-bundle` | — | [`packages/bundle/skills-bundle/src/index.ts`](../packages/bundle/skills-bundle/src/index.ts) |
| `@qilin-agent/ssh-helper-runtime` | — | [`packages/ssh/ssh-helper-runtime/src/index.ts`](../packages/ssh/ssh-helper-runtime/src/index.ts) |
| `@qilin-agent/timeout` | — | [`packages/util/timeout/src/index.ts`](../packages/util/timeout/src/index.ts) |
| `@qilin-agent/tool-testkit` | — | [`packages/test-support/tool-testkit/src/index.ts`](../packages/test-support/tool-testkit/src/index.ts) |
| `@qilin-agent/typert-generator` | — | [`packages/typert/generator/src/index.ts`](../packages/typert/generator/src/index.ts) |
| `@qilin-agent/typert-protocol` | — | [`packages/typert/protocol/src/index.ts`](../packages/typert/protocol/src/index.ts) |
| `@qilin-agent/typert-registry` | — | [`packages/typert/registry/src/index.ts`](../packages/typert/registry/src/index.ts) |
| `@qilin-agent/util-code-language` | — | [`packages/util/code-language/src/index.ts`](../packages/util/code-language/src/index.ts) |
| `@qilin-agent/util-crypto` | — | [`packages/util/crypto/src/index.ts`](../packages/util/crypto/src/index.ts) |
| `@qilin-agent/util-error` | — | [`packages/util/error/src/index.ts`](../packages/util/error/src/index.ts) |
| `@qilin-agent/util-file-drag` | — | [`packages/util/file-drag/src/index.ts`](../packages/util/file-drag/src/index.ts) |
| `@qilin-agent/util-text-detection` | — | [`packages/util/text-detection/src/index.ts`](../packages/util/text-detection/src/index.ts) |
| `@qilin-agent/util-text-search` | — | [`packages/util/text-search/src/index.ts`](../packages/util/text-search/src/index.ts) |
| `@qilin-agent/util-text-secrets` | — | [`packages/util/text-secrets/src/index.ts`](../packages/util/text-secrets/src/index.ts) |
| `@qilin-agent/util-time` | — | [`packages/util/time/src/index.ts`](../packages/util/time/src/index.ts) |
| `@qilin-agent/util-values` | — | [`packages/util/values/src/index.ts`](../packages/util/values/src/index.ts) |
| `@qilin-agent/util-workspace-path` | — | [`packages/util/workspace-path/src/index.ts`](../packages/util/workspace-path/src/index.ts) |
| `@qilin-agent/web-brand` | — | [`packages/bundle/web-brand/src/index.ts`](../packages/bundle/web-brand/src/index.ts) |
| `@qilin-agent/win32-process` | — | [`packages/subprocess/win32-process/src/index.ts`](../packages/subprocess/win32-process/src/index.ts) |
<!-- END GENERATED config-catalog:library -->
