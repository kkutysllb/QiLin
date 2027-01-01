# 工作区

[English](workspace.md) | 中文

工作区（workspace）是用户工作目录的持久记录：一个建立在规范路径之上的稳定 id、一个显示标题，以及归属于它的会话的有序账本。该子系统是单个包（package）（[qilin-workspace](../../packages/workspace/workspace)，`ctx.workspaceRegistry`）——一项宿主侧可选能力，不属于 agent loop（智能体循环）主干，并且对模型不可见（没有工具、没有提示词文本、没有会话事件）。它通过[存储领域数据形式](storage.zh.md)存储自己的记录，并对照 [`SessionHeader.cwd`](persistence.zh.md#sessionheader--metadata-beside-the-log) 校验会话成员资格，因此 `storageDomain` 与 `sessionPersistence` 是必需的启动依赖：持久化这一依赖不可用时，插件保持 pending，而不是把这种不可用误当作空历史。设计记录：[领域 KV 存储 Agent Note（agent 决策记录）](../../.agents/notes/proposed/architecture/2026-07-24-domain-kv-storage-and-workspace.zh.md)；引导与 GUI 顺序：[Workspace UI 产品流程 Agent Note](../../.agents/notes/archived/feature/2026-07-25-workspace-ui-product-flow.md)。

源码：[`packages/workspace/workspace/src/types.ts`](../../packages/workspace/workspace/src/types.ts)

## 标识

```ts type-equiv
/**
 * Identifies one workspace record. A generated uuid, never a directory: the
 * record names no directory of its own, and a reference anchor must stay stable.
 */
type WorkspaceId = Branded<'WorkspaceId'>
```

`WorkspaceId` 是[品牌化 id](core.zh.md#branded-ids)。目录标识与之分离且更轻：工作区的默认环境持有一个有序目录列表（至少一个；第一个是主目录），`realpathNormalize`（`fs.realpath`；尾部斜杠、`..` 与符号链接全部解析）是唯一的目录规范——环境资源以规范化形式存储，`create` 与 `resolveByPath` 用规范化路径的字符串相等查找从某目录开始的工作区。多个工作区可以从同一目录开始，会话成员关系不比较任何目录。

## 环境实体

每个工作区恰好拥有一个已保存环境，存于域的 `environments` 表，以 `EnvironmentId` 为键。消费方通过 `ctx.workspaceRegistry.environments`（`EnvironmentStore`）读取环境：`get`/`require` 读快照，`mainDirectory` 读新 Session 的起始目录，`setResources` 持久化地替换目录列表（已存储的目录不经文件系统检查保留其路径；任何新条目必须解析为一个存在的目录），`unavailable` 报告当前哪些资源无法解析。注册表与工作区一起创建环境，也随其一起删除。

## 工作区实体

消费方只看到 `Workspace` 接口；实现保持包内私有。

```ts type-equiv
/**
 * One workspace: a stable id, a display title, an ordered account of
 * Sessions, and the default environment new Sessions of the group start in. The
 * record names no directory: a Session belongs to the workspace that accounts
 * its id, whatever directory it works in. Consumers only see this interface;
 * the implementation stays private.
 */
interface Workspace {
  /** Stable record id (generated uuid). */
  readonly id: WorkspaceId

  /**
   * Identity of the default environment: the one this workspace owns and its
   * new Sessions follow. It always names a stored environment, which
   * `environments.require` reads; `environments.mainDirectory` gives the
   * directory a new Session of this workspace starts in.
   */
  readonly defaultEnvironmentId: EnvironmentId

  /**
   * Display title. Defaults to the final path segment of the directory the workspace was created for, or a
   * filesystem root's own spelling; duplicates are allowed.
   */
  readonly title: string

  /** ISO-8601 creation instant, stamped at create and never rewritten. */
  readonly createdAt: string

  /** ISO-8601 instant of the last durable mutation (create counts as one). */
  readonly updatedAt: string

  /** Whether this Workspace is pinned ahead of ordinary Workspaces, with at most five pinned at once. */
  readonly pinned: boolean

  /** ISO-8601 instant of the latest pin; absent while this Workspace is unpinned. */
  readonly pinnedAt: string | undefined

  /**
   * Accounted Sessions in manually owned order: a new Session is prepended at
   * attach, explicit reordering goes through `insertSessionBefore`, and
   * activity never reorders. The durable account is filtered synchronously:
   * an id whose Session header the registry has not indexed is never
   * returned, and a subsequent mutation prunes it. A Session's directory
   * decides nothing here.
   */
  readonly sessionIds: readonly SessionId[]

  /**
   * List the stored headers of the current members.
   * @returns a new array with one header per entry of {@link sessionIds}, in the same order.
   */
  getSessionHeaders(): readonly SessionHeader[]

  /**
   * Replace the display title durably.
   * @param title - New title; any string, duplicates across workspaces allowed.
   * @returns resolution after durability.
   */
  setTitle(title: string): Promise<void>

  /**
   * Pin or unpin this Workspace durably. Pinning stamps the pin order; at most
   * five Workspaces may be pinned at once. Repeated pin/unpin calls are no-ops
   * and never reorder or rewrite an already matching record.
   * @param pinned - Whether this Workspace should be pinned.
   * @returns resolution after durability.
   * @throws `WorkspacePinLimitError` when pinning would exceed five pinned Workspaces.
   */
  setPinned(pinned: boolean): Promise<void>

  /**
   * Prepend a session to this workspace's account. An already accounted id
   * resolves without writing, aside from the durable filtered-candidate prune
   * every accepted mutation performs. A new id must name a live or persisted
   * Session that no other workspace accounts; an unknown id and an id another
   * workspace accounts reject without writing. The Session's directory is not
   * compared with anything.
   * @param sessionId - The session to record.
   * @returns resolution after durability.
   */
  attachSession(sessionId: SessionId): Promise<void>

  /**
   * Move an accounted session within the manual order, DOM-insertBefore-like:
   * with an anchor the session lands before it, without one it appends to the
   * end. Only the moved id changes position. A session or anchor absent from
   * the account rejects without writing; a move to the current position
   * resolves without writing, aside from the durable filtered-candidate
   * prune every accepted mutation performs; decided on the domain write
   * chain.
   * @param sessionId - The accounted session to move.
   * @param beforeSessionId - Accounted anchor to insert before; omitted appends.
   * @returns resolution after durability.
   */
  insertSessionBefore(sessionId: SessionId, beforeSessionId?: SessionId): Promise<void>

  /**
   * Remove a session from this workspace's account. Idempotent: an id not on
   * the account resolves without writing, aside from the durable
   * filtered-candidate prune every accepted mutation performs; decided on
   * the domain write chain like attach. Never touches the session's own stored log.
   * @param sessionId - The session to remove.
   * @returns resolution after durability.
   */
  detachSession(sessionId: SessionId): Promise<void>
}
```

所有权就是记录内有序的 `sessionIds` 本身：attach 接受任何已存在的 Session，并以 `WorkspaceSessionOwnedError`（代码 `WORKSPACE_SESSION_OWNED`）拒绝已被另一工作区记账的 Session，因此一个 Session 至多被一个工作区记账，且 Session 的目录不参与判定。写入失败会拒绝（`insertSessionBefore` 的账本错误以 `WorkspaceMoveInvalidError` 拒绝，存储失败以普通错误拒绝）；每次被接受的变更都盖上 `updatedAt` 时间戳，并持久修剪注册表尚未索引其 Session 头的账本条目。

## 注册表：`ctx.workspaceRegistry`

`WorkspaceRegistry`（[签名](#ctxworkspaceregistry--workspaceregistry)）拥有注册与解析。`create(path, title?)` 要求完全限定路径并将其规范化，拒绝不存在的路径（原样传出原始 `ENOENT`）或非目录；当某注册的主目录正是该路径时返回其中的第一个，否则创建一条标题为 `title ?? defaultWorkspaceTitle(path)` 的记录和一个全新的单目录环境，并前插到持久的注册表顺序中。`Workspace.setPinned(pinned)` 保存工作区的置顶状态与 `pinnedAt`；最多同时置顶五个工作区（超出时抛出 `WorkspacePinLimitError`），重复调用是空操作。`get(id)` 与有序的 `list()` 是同步缓存读取；`resolveByPath(path)` 返回其中第一个，`findByMainDirectory(path)` 返回全部，`resolveBySession(sessionId)` 读取记账某会话的工作区——都不做持久化读取。`delete(id)` 同时移除注册记录**及其环境**、顺序条目和会话账本——目录、用户文件、实时会话和已持久化日志一概不动，因此这些会话变为 Ungrouped（[决策](../../.agents/notes/implemented/feature/2026-07-27-workspace-registration-deletion.zh.md)）；未知 id 返回 `false`。create 与 delete 会在其写入（环境 + 记录 + 顺序）可能分叉之前先持久写入一个待定变更标记；启动时恰好解决被标记的那次变更，并把任何存储版本 2 的目录记录重写为「工作区 + 环境」一对（forward-only：首次启动之后，旧构建会以 version-mismatch 拒绝已升级的单元），而没有标记的顺序/表不一致则作为损坏大声失败。

会话的 cwd 在创建时由创建者赋予，而不是由本注册表赋予——API 网关从所选工作区的默认环境（`environments.mainDirectory`；回退到显式或默认 cwd）解析新会话的 cwd，先创建会话使 cwd 落入其不可变的 [`SessionHeader`](persistence.zh.md#sessionheader--metadata-beside-the-log)，再调用 `attachSession`，后者不比较任何目录，只拒绝已被另一工作区记账的 Session。首次成功启动时，注册表仅凭已持久化的 header（`id`、`cwd`、`createdAt`——绝不读事件正文）引导历史：把规范 cwd 有效的会话按目录分组为工作区，最新的排在最前；「已初始化」标记最后写入，因此被中断的引导可以安全续跑。引导只发生这一次：没有 cwd 的历史遗留会话保持 Ungrouped，此后创建的会话只能通过 `attachSession` 加入工作区。

## 会话删除

`deleteSession(sessionId, options?)` 永久删除一个会话及其 subagent 与 side 后代，并返回已删除的 id 列表（根会话在前；若 `options.precondition` 拒绝则为空）。删除集从根出发，只沿着 `parentSession` 进入 `origin` 为 `subagent` 或 `side` 的子会话。删除在一条专属链上逐个执行；只有最终的注册表更新进入注册表写入队列，因此其他会话的归档与置顶调用不必等待删除。

1. **检查。** 根会话必须已知（`WorkspaceUnknownSessionError`），且不能是创建者仍存在的 subagent（`WorkspaceSessionDeleteOriginError`）；会话持久化必须报告 `capabilities().delete`（`WorkspaceSessionDeleteUnsupportedError`）。此步骤不写入任何状态。
2. **停止与预留。** 注册表对整个集合派发一次 `workspace/session-stop`（parallel），并在 `deleteReleaseTimeoutMs`（默认 3000）内等待持有者释放；超时以 `WorkspaceSessionReleaseTimeoutError` 失败且不改变注册表状态，监听器则在后台继续运行。随后注册表取得每个成员的删除预留；被其他进程持有的成员抛出 `SessionAlreadyOwnedError`，任何失败都会释放已取得的预留且不写入注册表状态。
3. **前置条件。** 在全部预留持有后，若仅存在于内存中的根会话已在释放期间结束，则以 `WorkspaceUnknownSessionError` 拒绝；随后运行可选的 `options.precondition`，其解析为 false 时不移除任何内容、释放预留、不派发 `workspace/session-deleted`，并解析为空 id 列表；其拒绝则拒绝整个调用。
4. **移除与注册表更新。** 每个预留下先删后代再删根地移除存储历史，因此子会话删除失败时根会话仍可作为重试入口。已不存在的成员从 header 索引、所属 Workspace 记账与归档/置顶集合中移除；仍存在的成员保留其注册表状态，调用以 `WorkspaceSessionDeleteFailedError` 拒绝，其 `remainingSessionIds` 列出幸存者。已移除成员的缓存投影通过 `ctx.get('sessionProjectionCache')?.forget()` 弃置。
5. **通告。** 注册表更新完成后，以已移除成员派发一次 `workspace/session-deleted`（parallel）且不等待；所有者移除这些成员的数据，注册表记录监听器失败。没有移除任何成员的删除不派发通告；重试移除幸存者时会补发通告。

删除不派发 `workspace/session-archived`，也不询问任何 `workspace/session-activity` 提供方：停止事件已经停止工作。被中断的删除不会恢复，也不会派发通告，因此其所有者清理不会运行；已移除会话的记账在读取时被过滤。删除失败时，已释放的 Agent 与已取消的工作不会恢复。被否决的备选方案见[永久删除会话 Agent Note](../../.agents/notes/implemented/feature/2026-12-03-permanent-session-deletion.zh.md)。

## 消费方

[`qilin-workspace-controller`](../../packages/api/workspace-controller) 经 `ctx.workspaceRegistry` 向 GUI 客户端提供工作区 CRUD 与环境资源编辑（follow 流的 `environment`/`environmentRemoved` 帧携带已保存环境），[`qilin-session-controller`](../../packages/api/session-controller) 执行上文「先建会话再 attach」的流程，[`qilin-session-environment`](../../packages/session/session-environment) 记录每个 Session 跟随的环境（在其首个 turn 写入 `environment/change`），并把所跟随环境的其余目录列进模型上下文。[qilin-agent-instructions](../../packages/context/agent-instructions) 尽管名字如此，却**不是**消费方：它在 agent 自己的 cwd 下发现 AGENTS.md 风格的指令文件，从不触碰 `ctx.workspaceRegistry`——两者共用的这个词指的是用户的工作目录，而非本注册表的实体。

工作区控制器接受可选的 `installationDirectory`，即应用更新时会整体替换的目录；只有已安装的 Windows 桌面 profile 会设置它。设置后，`workspace/create` 与 `workspace/updateEnvironment` 会拒绝该目录及其子目录中的文件夹，除非请求设置 `acceptInstallationDirectory: true`；失败错误码为 `workspace/installation-directory`，其 details 指出 `path`。`workspace/checkResources` 在 `insideInstallationDirectory` 中报告此类文件夹。客户端 `IWorkspaces` 公开 `insideInstallationDirectory(path)`，`ui-workspace` 将它注入「编辑工作区」对话框，使界面能在接受前询问用户。


<!-- BEGIN GENERATED kylin-surface (gen-kylin-catalog.ts) — do not edit between markers -->

<a id="kylin-surface"></a>

## Cordis API

Generated from source by `scripts/gen-kylin-catalog.ts` (verified fresh by `pnpm run verify-kylin-catalog` in doc-sync; regenerate with `pnpm run gen-kylin-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../kylin-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [kylin-api/inherited.md](../kylin-api/inherited.md).

<a id="ctxdirectorypicker--directorypicker-abstract-seam"></a>

### `ctx.directoryPicker` — `DirectoryPicker` (abstract seam)

Abstract directory-picking service. Subclass, implement `capability()`, and load the subclass as a plugin — it registers as `ctx.directoryPicker` (one implementation per context; loading a second throws, cordis' standard duplicate-service behavior). The capability object must be stable for the service lifetime: consumers may capture it across calls.

```ts cordis-catalog
/**
 * The backend's interaction capability.
 * @returns the discriminated capability consumers switch on.
 */
abstract capability(): DirectoryPickerCapability
```

Source: [`packages/host/directory-picker/src/index.ts`](../../packages/host/directory-picker/src/index.ts)

<a id="ctxdirectorypickercontroller--directorypickercontroller"></a>

### `ctx.directoryPickerController` — `DirectoryPickerController`

Host service backing the generated `ctx.remote.directoryPicker` namespace. The seam it exports is abstract and therefore never a Loader entry of its own, so this controller carries the wire verbs: one composed backend serves either the native chooser or the browse primitives, and a verb the composition cannot serve is refused rather than approximated.

```ts cordis-catalog
/**
 * Open the host's OS chooser for a Remote caller.
 * @param signal - caller lifetime; abort terminates the chooser.
 * @returns the chosen absolute path, or null when the operator cancels.
 */
@Remote('pick') async pick(signal: AbortSignal): Promise<string | null>

/**
 * List one directory level for a Remote caller's in-app browser.
 * @param path - absolute directory to list; absent lists the home directory.
 * @param signal - caller lifetime; abort stops the backend's scan instead of
 *   letting it outlive a disconnected caller.
 * @returns the level's listing with its ancestry.
 */
@Remote('list') async list(path: string | undefined, signal: AbortSignal): Promise<DirectoryListing>

/**
 * Create one child directory for a Remote caller's in-app browser.
 * @param path - absolute existing parent directory.
 * @param name - single non-blank path segment.
 * @returns the created directory's absolute path.
 */
@Remote('createDirectory') async createDirectory(path: string, name: string): Promise<string>
```

Source: [`packages/api/workspace-controller/src/directory-picker.ts`](../../packages/api/workspace-controller/src/directory-picker.ts)

<a id="ctxfilehostscontroller--filehostscontroller"></a>

### `ctx.fileHostsController` — `FileHostsController`

Host service backing the generated `ctx.remote.fileHosts` namespace. The exec-host registry is an optional composition: a host without one keeps the namespace pending rather than answering an unservable verb.

```ts cordis-catalog
/**
 * List the file hosts one Session may target: the local filesystem first,
 * then each configured execution host in declaration order, with the host the
 * Session currently targets.
 * @param sessionId - the Session whose authorized roots name the local choice.
 * @returns the choices and the current binding.
 */
@Remote('list') async list(sessionId: SessionId): Promise<FileHostsValue>

/**
 * Bind one Session to an execution host, or unbind it back to the local
 * filesystem. The binding is live-session state: it dies with the Session,
 * and a restarted Host keeps no record of it.
 * @param request - the Session and the host to target, or none to unbind.
 * @returns the choices and the binding after the change.
 */
@Remote('bind') async bind(request: FileHostBindRequest): Promise<FileHostsValue>
```

Types: [SessionId](core.zh.md)

Source: [`packages/api/workspace-controller/src/file-hosts.ts`](../../packages/api/workspace-controller/src/file-hosts.ts)

<a id="ctxsidebaropens--sidebaropens"></a>

### `ctx.sidebarOpens` — `SidebarOpens`

Per-Session open queues with their attached watchers.

One request has one destination: with a watcher attached it is pushed there and forgotten, and with none it waits in the Session's queue until a view attaches. The queue is bounded because a Session nobody is watching must not accumulate requests without end.

```ts cordis-catalog
/**
 * Deliver one request to the Session's view, or queue it for the next one.
 * @param sessionId - the Session whose Sidebar the request targets.
 * @param request - the resolved request.
 * @returns whether an attached view consumed it now.
 */
enqueue(sessionId: SessionId, request: SidebarOpenRequest): boolean

/**
 * Watch one Session's opens: what queued while nothing was attached, then
 * every request as it arrives.
 * @param sessionId - the Session whose Sidebar is watching.
 * @param signal - physical Remote stream cancellation.
 * @returns the queued requests followed by the live ones.
 */
@Remote({ mode: 'stream' }) async *watch(sessionId: SessionId, signal: AbortSignal): AsyncIterable<SidebarOpenRequest>

/**
 * Drop every queue, for a Host that is going away.
 */
dispose(): void
```

Types: [SessionId](core.zh.md)

Source: [`packages/host/sidebar-opens/src/index.ts`](../../packages/host/sidebar-opens/src/index.ts)

<a id="ctxterminalcontroller--terminalcontroller"></a>

### `ctx.terminalController` — `TerminalController`

Typed Remote control of transient Session-owned terminal processes.

```ts cordis-catalog
/**
 * Read the Session working directory and terminal limits without resolving a shell.
 * @param agent - Session owner supplied by the Gateway.
 * @param signal - request cancellation.
 * @returns the Session workspace directory and terminal limits.
 */
@Remote environment(agent: Agent, signal: AbortSignal): TerminalEnvironment

/**
 * Discover installed shells in the Session's execution environment.
 * @param agent - Session owner supplied by the Gateway.
 * @param signal - request cancellation.
 * @returns verified profiles, with the configured or system default first.
 */
@Remote shells(agent: Agent, signal: AbortSignal): Promise<TerminalShell[]>

/**
 * List retained terminals without resolving or activating an Agent.
 * @param sessionId - displayed Session identity, including offline history.
 * @returns terminals retained for this Host lifetime.
 */
@Remote list(sessionId: SessionId): WebTerminalInfo[]

/**
 * Allocate a user shell once for a caller-generated identity, without Agent sandbox or approval restrictions.
 * @param agent - Session owner supplied by the Gateway.
 * @param request - initial dimensions and idempotency identity.
 * @param signal - allocation cancellation; committed terminals survive disconnection.
 * @returns the existing or newly committed terminal.
 */
@Remote async create(agent: Agent, request: TerminalCreateRequest, signal: AbortSignal): Promise<WebTerminalInfo>

/**
 * Retain an existing terminal for a window without activating its Agent or taking input control.
 * @param sessionId - owning Session identity, including an inactive saved layout.
 * @param id - retained Host terminal identity.
 * @param signal - physical Remote stream cancellation.
 * @returns a hold acknowledgement followed by an open lifetime stream.
 */
@Remote({ mode: 'stream' }) retain(sessionId: SessionId, id: WebTerminalId, signal: AbortSignal): AsyncIterable<TerminalRetentionFrame>

/**
 * Attach to a terminal without binding its process lifetime to the transport.
 * @param agent - Session owner supplied by the Gateway.
 * @param id - terminal identity.
 * @param attachmentId - new exclusive input attachment.
 * @param signal - physical stream cancellation.
 * @returns screen recovery followed by output and metadata changes.
 */
@Remote({ mode: 'stream' }) follow(agent: Agent, id: WebTerminalId, attachmentId: TerminalAttachmentId, signal: AbortSignal): AsyncIterable<TerminalFrame>

/**
 * Deliver raw input, including Tab completion and control characters.
 * @param agent - Session owner supplied by the Gateway.
 * @param id - terminal identity.
 * @param attachmentId - current writable attachment.
 * @param data - input bytes represented as UTF-8 text.
 * @returns after provider input acceptance.
 */
@Remote async write(agent: Agent, id: WebTerminalId, attachmentId: TerminalAttachmentId, data: string): Promise<void>

/**
 * Update the dimensions of the PTY and recovery screen.
 * @param agent - Session owner supplied by the Gateway.
 * @param id - terminal identity.
 * @param attachmentId - current writable attachment.
 * @param cols - column count.
 * @param rows - row count.
 * @returns after the resize completes.
 */
@Remote async resize(agent: Agent, id: WebTerminalId, attachmentId: TerminalAttachmentId, cols: number, rows: number): Promise<void>

/**
 * Rename a terminal without changing its shell.
 * @param agent - Session owner supplied by the Gateway.
 * @param id - terminal identity.
 * @param title - nonempty display title, at most 120 characters.
 */
@Remote rename(agent: Agent, id: WebTerminalId, title: string): void

/**
 * Close an identity to future creation and kill its process range; repeated closes succeed.
 * @param agent - Session owner supplied by the Gateway.
 * @param id - terminal identity.
 * @returns after provider cleanup succeeds. A failure retains the terminal for retry.
 */
@Remote async close(agent: Agent, id: WebTerminalId): Promise<void>
```

Types: [Agent](core.zh.md) · [SessionId](core.zh.md)

Source: [`packages/api/terminal-controller/src/index.ts`](../../packages/api/terminal-controller/src/index.ts)

<a id="ctxworkspacecontroller--workspacecontroller"></a>

### `ctx.workspaceController` — `WorkspaceController`

Host service backing the generated `ctx.remote.workspace` namespace.

```ts cordis-catalog
/**
 * Create or idempotently resolve one Workspace over an existing directory. A directory inside the configured
 * installation directory that is not yet a Workspace is refused as `workspace/installation-directory` unless the
 * request accepts it.
 * @param request - directory path to register, and whether a location inside the installation directory is accepted.
 * @returns the Workspace and whether this call created it.
 */
@Remote('create') create(request: WorkspaceCreateRequest): Promise<WorkspaceCreateValue>

/**
 * Rename one Workspace to a non-blank title, which other Workspaces may also hold.
 * @param request - Workspace identity and proposed title.
 * @returns the updated Workspace projection.
 */
@Remote('rename') rename(request: WorkspaceRenameRequest): Promise<WorkspaceValue>

/**
 * Pin or unpin one Workspace. At most five Workspaces may be pinned; a sixth
 * pin is refused as `workspace/pin-limit` without changing state.
 * @param request - Workspace identity and desired pin state.
 * @returns the updated Workspace projection.
 */
@Remote('setPinned') setPinned(request: WorkspaceSetPinnedRequest): Promise<WorkspaceValue>

/**
 * Replace the resources of one saved environment with a complete list, the
 * main directory first. Each resource names its `kind`; a directory is the
 * only kind. An unknown environment is refused as
 * `workspace/environment-not-found`, and a list that is empty, repeats a
 * directory, or names a new entry that is not an existing directory as
 * `workspace/environment-resources-invalid`. A list that adds a directory
 * inside the configured installation directory is refused as
 * `workspace/installation-directory` unless the request accepts it.
 * @param request - environment identity, the complete new resource list, and whether an added directory inside
 * the installation directory is accepted.
 * @returns the stored environment after the change.
 */
@Remote('updateEnvironment') updateEnvironment(request: EnvironmentUpdateRequest): Promise<EnvironmentValue>

/**
 * Report which of the given resources are unavailable on this Host now: a
 * directory whose path does not resolve to an existing directory, by the
 * rule a write applies to a new entry. The list need not be stored, so a
 * caller can ask about the list a refused write named. The Host watches no
 * directory: the answer describes the moment of the call.
 * With an installation directory configured, the answer also names the
 * checked directories inside it, so a surface can ask the person before it
 * adds one.
 * @param request - resources to check.
 * @returns the unavailable ones and, with an installation directory, the ones inside it, each in the given order.
 */
@Remote('checkResources') checkResources(request: EnvironmentResourcesCheckRequest): Promise<EnvironmentResourcesCheckValue>

/**
 * Remove one Workspace registration while retaining files and Sessions.
 * @param request - Workspace identity to remove.
 * @returns deletion confirmation.
 */
@Remote('delete') delete(request: WorkspaceDeleteRequest): Promise<WorkspaceDeleteValue>

/**
 * Move one Workspace within the registry display order.
 * @param request - moved Workspace and optional anchor.
 * @returns the complete resulting Workspace order.
 */
@Remote('insertBefore') insertBefore(request: WorkspaceInsertBeforeRequest): Promise<WorkspaceOrderValue>

/**
 * Move one accounted Session within a Workspace.
 * @param request - Workspace, Session, and optional anchor identities.
 * @returns the updated Workspace projection.
 */
@Remote('insertSessionBefore') insertSessionBefore(request: WorkspaceInsertSessionBeforeRequest): Promise<WorkspaceValue>

/**
 * Hide one known Session from Workspace grouping surfaces.
 * @param request - Session identity to archive.
 * @returns the complete resulting archive set.
 */
@Remote('archiveSession') archiveSession(request: WorkspaceArchiveSessionRequest): Promise<WorkspaceArchiveValue>

/**
 * Restore one archived Session to Workspace grouping surfaces.
 * @param request - Session identity to unarchive.
 * @returns the complete resulting archive set.
 */
@Remote('unarchiveSession') unarchiveSession(request: WorkspaceUnarchiveSessionRequest): Promise<WorkspaceArchiveValue>

/**
 * Permanently delete one Session together with its subagents and side
 * conversations; ordinary forks stay. Refusals and failures use
 * `session/not-found`, `gateway/bad-request` (a subagent),
 * `session/delete-unsupported`, `workspace/session-delete-busy` (a member
 * is still held), and `workspace/session-delete-failed`.
 * @param request - Session identity to delete.
 * @returns the deleted Session ids, the requested Session first.
 */
@Remote('deleteSession') deleteSession(request: WorkspaceDeleteSessionRequest): Promise<WorkspaceDeleteSessionValue>

/**
 * Surface one known unarchived Session ahead of unpinned Sessions.
 * @param request - Session identity to pin.
 * @returns the complete resulting pin set, most recently pinned first.
 */
@Remote('pinSession') pinSession(request: WorkspacePinSessionRequest): Promise<WorkspacePinValue>

/**
 * Remove one Session's pin without changing its saved Session order.
 * @param request - Session identity to unpin.
 * @returns the complete resulting pin set, most recently pinned first.
 */
@Remote('unpinSession') unpinSession(request: WorkspaceUnpinSessionRequest): Promise<WorkspacePinValue>

/**
 * Stream a complete Workspace baseline followed by ordered increments.
 * @param signal - generation cancellation.
 * @returns baseline followed by ordered Workspace increments.
 */
@Remote({ mode: 'stream' }) follow(signal: AbortSignal): AsyncIterable<WorkspaceFollowFrame>
```

Source: [`packages/api/workspace-controller/src/index.ts`](../../packages/api/workspace-controller/src/index.ts)

<a id="ctxworkspacefiles--workspacefiles"></a>

### `ctx.workspaceFiles` — `WorkspaceFiles`

Host Remote file reads, writes, entry mutations, listings, and searches over local or execution-host filesystems. Every operation authorizes its `WorkspaceLocation` through the scope lookup, resolves the matched host's access, and reports host availability failures under one code.

```ts cordis-catalog
/**
 * Read one regular file's complete bytes on the host authorized for `location.hostId`, chunking
 * execution-host reads to the host connection's window and rejecting mid-read changes with
 * `workspace-file/changed`. Host services such as Office conversion use this instead of the
 * Remote methods, whose wire caps bound a single response.
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param location - target host and absolute file path.
 * @param maxBytes - inclusive byte cap; exceeding it rejects with `workspace-file/too-large`.
 * @param signal - cancels the active read and prevents subsequent range requests.
 * @returns the file's absolute path, version at the preceding stat, and complete bytes.
 */
async readFileBytes( workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, maxBytes: number, signal: AbortSignal, ): Promise<{ readonly absolutePath: string; readonly version: string; readonly data: Uint8Array }>

/**
 * Read one page of lines from a UTF-8 file readable by the authorized host's filesystem.
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
 * @param range - the line window; omitted fields take the page defaults.
 * @param signal - caller cancellation.
 * @returns the page, the file's version at the stat before it, and whether it reaches the last line.
 */
@Remote async read( workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, range: WorkspaceFileRange, signal: AbortSignal, ): Promise<WorkspaceFileText>

/**
 * Read one byte window of a regular file readable by the authorized host's filesystem: raw
 * bytes, no text decoding and no binary rejection.
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
 * @param range - the byte window; omitted fields take the window defaults.
 * @param signal - caller cancellation.
 * @returns the window in base64, the file's version and size at the stat before it, and whether it reaches the last byte.
 */
@Remote async readBytes( workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, range: WorkspaceByteRange, signal: AbortSignal, ): Promise<WorkspaceFileBytes>

/**
 * Read a complete regular file as bytes, subject to the configured full-file cap.
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
 * @param signal - caller cancellation.
 * @returns one complete base64 window with offset zero and eof true; oversized files fail with too-large.
 */
@Remote async readAll( workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, signal: AbortSignal, ): Promise<WorkspaceFileBytes>

/**
 * Read a complete file relative to another file's directory on the same host.
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param location - target host and base file path: absolute, or relative to the matched host's first authorized root.
 * @param relativePath - relative filesystem path, not a URL or absolute path.
 * @param signal - caller cancellation.
 * @returns the complete related file using the ordinary file-size and access checks.
 */
@Remote async readRelated( workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, relativePath: string, signal: AbortSignal, ): Promise<WorkspaceFileBytes>

/**
 * Report one regular file's identity, version, and size without its content.
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
 * @param signal - caller cancellation.
 * @returns the file's absolute path, current version, and byte size.
 */
@Remote async stat( workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, signal: AbortSignal, ): Promise<WorkspaceFileStat>

/**
 * Search file names below one authorized directory of the matched host for a
 * substring, comparing each basename or workspace path case-insensitively as
 * the request selects. The walk visits directories breadth-first, so a
 * shallow match precedes a deeper one, and every match is reported as a path
 * relative to the searched directory. Only regular files match: a directory
 * is walked, never offered.
 *
 * This is a name lookup, not a code search: no ignore file is consulted, and
 * the configured excluded directories are neither matched nor descended. The
 * walk never leaves the authorized roots of the matched host: a symbolic link
 * to a directory elsewhere neither reports names outside them nor loops the
 * walk.
 *
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param location - target host and the directory to search: absolute, or relative to the matched host's first authorized root.
 * @param request - the query, the matched text, and this walk's exclusions and hidden kinds.
 * @param signal - caller cancellation.
 * @returns the matching paths, cut to the configured match cap, and whether a cap stopped the walk.
 */
@Remote async searchNames( workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, request: WorkspaceFileNameSearchRequest, signal: AbortSignal, ): Promise<WorkspaceFileNameSearch>

/**
 * Save one complete UTF-8 text file inside the Session's authorized roots on
 * the matched host: replace an existing regular file or create one. The path
 * is refused before anything is written when its own entry is not a regular
 * file (a final symbolic link included) or when the resolved target lies
 * outside the matched roots. An execution host accepts the write through its
 * own filesystem; the local change feed observes only local writes.
 *
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
 * @param text - the complete new file content, written as UTF-8; more bytes than the configured `maxFileBytes` fails with too-large.
 * @param request - the freshness basis; an omitted `baseVersion` writes unconditionally.
 * @param signal - caller cancellation.
 * @returns the saved file's absolute path, its version after the write, and the saved byte size.
 */
@Remote async write( workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, text: string, request: WorkspaceFileWriteRequest, signal: AbortSignal, ): Promise<WorkspaceFileStat>

/**
 * List the direct children of one directory confined to the Session's
 * authorized roots on the matched host.
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param location - target host and directory path: absolute, or relative to the matched host's first authorized root.
 * @param signal - caller cancellation.
 * @returns the directory's children in the backend's stable name order, bounded by the entry cap, as
 *   paths relative to the most specific containing root.
 */
@Remote async list( workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, signal: AbortSignal, ): Promise<WorkspaceDirectoryListing>

/**
 * Stream every `fs/observed` observation of the Session's authorized local
 * roots. Only instrumented filesystem operations report here; the OS is not
 * watched, and an execution host contributes no observations.
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param location - the host whose authorized roots the feed filters by; `path` is unused, the feed is session-wide.
 * @param signal - generation cancellation.
 * @returns `ready` once the Host observation queue is active and the roots
 *   are resolved, then queued and live observations in emission order.
 */
@Remote({ mode: 'stream' }) async *changes( workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, signal: AbortSignal, ): AsyncIterable<WorkspaceFileWatchFrame>

/**
 * Delete one file or directory inside the Session's authorized roots on the
 * matched host. A final symbolic link is refused before resolution follows
 * it, so a delete never reaches through a link to a file the caller did not
 * name; a directory is either emptied by the caller or removed whole with
 * `recursive`. A local removal emits `fs/observed` with an absent
 * observation; an execution host reports through its own operations.
 *
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
 * @param recursive - remove a directory with all its contents; `false` refuses a non-empty directory with not-empty.
 * @param signal - caller cancellation.
 * @returns nothing; the caller observes the removal through `list`/`stat`.
 */
@Remote async delete( workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, recursive: boolean, signal: AbortSignal, ): Promise<void>

/**
 * Move or rename one entry inside the Session's authorized roots on the
 * matched host. Both ends are gated the same way: each path's own entry is
 * probed before resolution follows it, a final symbolic link on either end is
 * refused, and both resolved targets must stay inside the matched roots, so a
 * move can never land outside them. An existing destination is refused rather
 * than replaced. A local move emits `fs/observed` for both ends.
 *
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param from - the source on the matched host.
 * @param to - the destination on the same host; its parent directory must exist.
 * @param signal - caller cancellation.
 * @returns nothing; the caller observes the destination through `list`/`stat`.
 */
@Remote async move( workspaceFileScope: WorkspaceFileScope, from: WorkspaceLocation, to: WorkspaceLocation, signal: AbortSignal, ): Promise<void>

/**
 * Create one directory inside the Session's authorized roots on the matched
 * host. A final symbolic link is refused before resolution follows it, and
 * the resolved target must stay inside the matched roots. A local creation
 * emits `fs/observed` with a present observation.
 *
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
 * @param signal - caller cancellation.
 * @returns nothing; the caller observes the directory through `list`.
 */
@Remote async createDirectory( workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, signal: AbortSignal, ): Promise<void>

/**
 * Resolve the authorized scope other Host services use to stat files of one Session.
 * @param sessionId - Session identity.
 * @returns the authorized scope, or undefined when no live or stored Session has that identity.
 */
scopeOf(sessionId: SessionId): Promise<WorkspaceFileScope | undefined>
```

Types: [SessionId](core.zh.md)

Source: [`packages/api/workspace-files/src/index.ts`](../../packages/api/workspace-files/src/index.ts)

<a id="ctxworkspacegit--workspacegit"></a>

### `ctx.workspaceGit` — `WorkspaceGit`

Host Remote git operations for the Session workspace root.

```ts cordis-catalog
/**
 * Report whether the Session workspace root lies inside a Git work tree.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param signal - caller cancellation.
 * @returns the discovery answer; `false` on every failure, including a missing binary or timeout.
 */
@Remote async isRepo(workspaceFileScope: WorkspaceFileScope, signal: AbortSignal): Promise<boolean>

/**
 * Name the work tree's top-level directory.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param signal - caller cancellation.
 * @returns the absolute path `git rev-parse --show-toplevel` prints.
 * @throws {RemoteError} `workspace-git/not-a-repo` when discovery cannot place the root inside a work tree.
 */
@Remote async repoRoot(workspaceFileScope: WorkspaceFileScope, signal: AbortSignal): Promise<string>

/**
 * Read one porcelain status of the work tree, its current branch, and that
 * branch's position against its upstream. Untracked files are included;
 * ignored files are not.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param signal - caller cancellation.
 * @returns porcelain entries in order, the `HEAD` abbreviated ref (`undefined` when unborn), and `upstream` when one is configured.
 * @throws {RemoteError} `workspace-git/not-a-repo` outside a work tree.
 */
@Remote async status(workspaceFileScope: WorkspaceFileScope, signal: AbortSignal): Promise<GitStatus>

/**
 * Read one unified diff as text. `staged` selects the index-versus-`HEAD`
 * diff; otherwise the diff is worktree-versus-index.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param path - repo-relative pathspec limiting the diff; empty diffs the whole work tree.
 * @param staged - whether to diff the index against `HEAD` instead of the worktree against the index.
 * @param signal - caller cancellation.
 * @returns the complete diff text, bounded by the configured `maxDiffBytes`.
 * @throws {RemoteError} `workspace-git/too-large` when the diff exceeds `maxDiffBytes`; `bytes` is then a lower bound of the whole.
 * @throws {RemoteError} `workspace-git/command-failed` when git exits nonzero.
 */
@Remote async diff( workspaceFileScope: WorkspaceFileScope, path: string, staged: boolean, signal: AbortSignal, ): Promise<string>

/**
 * Read one page of the current branch's history, newest first.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param count - page size; an integer in `1..100`.
 * @param skip - commits to skip before the page; a non-negative integer.
 * @param signal - caller cancellation.
 * @returns the page's commits in `git log` order, at most `count` of them.
 * @throws {RemoteError} `gateway/bad-request` when `count` or `skip` is outside its bounds; nothing ran.
 * @throws {RemoteError} `workspace-git/not-a-repo` outside a work tree.
 * @throws {RemoteError} `workspace-git/command-failed` when git exits nonzero, including a repository whose `HEAD` has no commits yet.
 */
@Remote async log( workspaceFileScope: WorkspaceFileScope, count: number | undefined, skip: number | undefined, signal: AbortSignal, ): Promise<readonly GitLogEntry[]>

/**
 * Read the patch one commit introduced, against its first parent.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param revision - the commit to show; an accepted revision spelling (object name, ref name, or `HEAD~n`).
 * @param signal - caller cancellation.
 * @returns the complete patch text, bounded by the configured `maxDiffBytes`.
 * @throws {RemoteError} `gateway/bad-request` when `revision` is not an accepted spelling; nothing ran.
 * @throws {RemoteError} `workspace-git/not-a-repo` outside a work tree.
 * @throws {RemoteError} `workspace-git/too-large` when the patch exceeds `maxDiffBytes`; `bytes` is then a lower bound of the whole.
 * @throws {RemoteError} `workspace-git/command-failed` when git exits nonzero, including a revision the repository does not know.
 */
@Remote async commitDiff( workspaceFileScope: WorkspaceFileScope, revision: string | undefined, signal: AbortSignal, ): Promise<string>

/**
 * Stage changes into the index.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param path - repo-relative pathspec limiting the stage; empty stages the whole work tree.
 * @param signal - caller cancellation.
 * @throws {RemoteError} `workspace-git/command-failed` when git exits nonzero, including a pathspec git refuses.
 */
@Remote async stage(workspaceFileScope: WorkspaceFileScope, path: string, signal: AbortSignal): Promise<void>

/**
 * Unstage changes: reset index entries to their `HEAD` state.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param path - repo-relative pathspec limiting the unstage; empty unstages the whole index.
 * @param signal - caller cancellation.
 * @throws {RemoteError} `workspace-git/command-failed` when git exits nonzero.
 */
@Remote async unstage(workspaceFileScope: WorkspaceFileScope, path: string, signal: AbortSignal): Promise<void>

/**
 * Discard worktree changes of one path: restore it from the index. The
 * whole-repo discard does not exist here; a missing or empty path is
 * refused before anything runs.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param path - repo-relative pathspec; required, never `undefined`.
 * @param signal - caller cancellation.
 * @throws {RemoteError} `workspace-git/bad-path` when `path` is absent or empty.
 * @throws {RemoteError} `workspace-git/command-failed` when git exits nonzero.
 */
@Remote async discard(workspaceFileScope: WorkspaceFileScope, path: string, signal: AbortSignal): Promise<void>

/**
 * Commit the staged index with one message.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param message - commit message; trimmed, then required to be 1..2000 characters.
 * @param signal - caller cancellation.
 * @throws {RemoteError} `workspace-git/bad-message` when the trimmed message is empty or longer than 2000 characters.
 * @throws {RemoteError} `workspace-git/command-failed` when git exits nonzero, including an empty index.
 */
@Remote async commit(workspaceFileScope: WorkspaceFileScope, message: string, signal: AbortSignal): Promise<void>

/**
 * List local branches with the current marker, each branch's upstream, and
 * each branch's ahead/behind counts, from one `for-each-ref` invocation.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param signal - caller cancellation.
 * @returns branches in ref order, cut to the configured `maxListEntries` with `truncated` reporting the cut.
 * @throws {RemoteError} `workspace-git/not-a-repo` outside a work tree.
 * @throws {RemoteError} `workspace-git/command-failed` when git exits nonzero.
 */
@Remote async branches(workspaceFileScope: WorkspaceFileScope, signal: AbortSignal): Promise<GitBranches>

/**
 * Switch the work tree to an existing local branch.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param branch - branch to check out; must pass the accepted-name check.
 * @param signal - caller cancellation.
 * @throws {RemoteError} `workspace-git/bad-branch` when the name fails the accepted-name check.
 * @throws {RemoteError} `workspace-git/command-failed` when git exits nonzero, including a missing branch or dirty conflict.
 */
@Remote async checkout(workspaceFileScope: WorkspaceFileScope, branch: string, signal: AbortSignal): Promise<void>

/**
 * Create a local branch, optionally starting from a revision.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param name - branch to create; must pass the accepted-name check.
 * @param from - starting branch or revision; validated by the same check, empty starts from `HEAD`.
 * @param signal - caller cancellation.
 * @throws {RemoteError} `workspace-git/bad-branch` when either name fails the accepted-name check.
 * @throws {RemoteError} `workspace-git/command-failed` when git exits nonzero.
 */
@Remote async createBranch( workspaceFileScope: WorkspaceFileScope, name: string, from: string, signal: AbortSignal, ): Promise<void>

/**
 * Push the current branch. With `setUpstream`, the push targets `origin`
 * by that fixed name and names the branch there after itself.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param setUpstream - whether to pass `--set-upstream origin HEAD`.
 * @param signal - caller cancellation.
 * @throws {RemoteError} `workspace-git/command-failed` when git exits nonzero, including a missing remote and authentication failures.
 */
@Remote async push(workspaceFileScope: WorkspaceFileScope, setUpstream: boolean, signal: AbortSignal): Promise<void>

/**
 * Pull into the current branch from its upstream.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param signal - caller cancellation.
 * @throws {RemoteError} `workspace-git/command-failed` when git exits nonzero, including no configured upstream and merge conflicts.
 */
@Remote async pull(workspaceFileScope: WorkspaceFileScope, signal: AbortSignal): Promise<void>

/**
 * Report whether the configured gh binary answers at all.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param signal - caller cancellation.
 * @returns whether `gh --version` completed; `false` on every failure, including a missing binary or timeout.
 */
@Remote async ghAvailable(workspaceFileScope: WorkspaceFileScope, signal: AbortSignal): Promise<boolean>

/**
 * Report what `gh auth status` says about the GitHub login. This call never
 * throws: a missing binary, a timeout, and a missing login are all
 * `authenticated: false` with a readable message, so the rest of the panel
 * keeps working without gh installed or signed in.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param signal - caller cancellation.
 * @returns the login state; `account` when the output names one, and `message` for people.
 */
@Remote async ghAuthStatus(workspaceFileScope: WorkspaceFileScope, signal: AbortSignal): Promise<GhAuthStatus>

/**
 * List the repository's pull requests from the GitHub API through one
 * `gh pr list --json` call, capped by the configured `maxListEntries`.
 * Fields gh omits arrive as their zero values; output that is not a JSON
 * array yields no rows.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param state - which pull requests to list: `open`, `closed`, or `all`.
 * @param signal - caller cancellation.
 * @returns pull requests in gh order.
 * @throws {RemoteError} `gateway/bad-request` when `state` is not one of the three words.
 * @throws {RemoteError} `workspace-git/not-a-repo` outside a work tree.
 * @throws {RemoteError} `workspace-git/command-failed` when gh exits nonzero, including no GitHub remote and a missing login.
 */
@Remote async ghListPrs( workspaceFileScope: WorkspaceFileScope, state: 'open' | 'closed' | 'all', signal: AbortSignal, ): Promise<readonly GhPr[]>

/**
 * Open one pull request for the current branch. `title` and `body` are
 * trimmed and bounds-checked before gh runs; `base` must pass the
 * accepted-name check, and an empty `base` lets GitHub use the repository
 * default branch.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param title - pull-request title; 1..500 characters after trimming.
 * @param body - pull-request body; 1..4000 characters after trimming.
 * @param base - branch to merge into; empty selects the repository default branch.
 * @param signal - caller cancellation.
 * @returns the number parsed from the URL gh printed and that URL verbatim.
 * @throws {RemoteError} `workspace-git/bad-pr-title` when the title or body fails its bounds; nothing ran.
 * @throws {RemoteError} `workspace-git/bad-branch` when a non-empty `base` fails the accepted-name check; nothing ran.
 * @throws {RemoteError} `workspace-git/not-a-repo` outside a work tree.
 * @throws {RemoteError} `workspace-git/command-failed` when gh exits nonzero or prints no pull-request URL.
 */
@Remote async ghCreatePr( workspaceFileScope: WorkspaceFileScope, title: string, body: string, base: string, signal: AbortSignal, ): Promise<GhCreatedPr>

/**
 * Merge one pull request through `gh pr merge`. An empty `method` passes no
 * strategy flag and leaves the choice to gh's non-interactive rules and the
 * repository's allowed methods; every other value names its matching flag.
 * @param workspaceFileScope - header-derived workspace root for the Session identity on the wire.
 * @param number - pull request to merge; a positive integer.
 * @param method - `''`, `'merge'`, `'squash'`, or `'rebase'`.
 * @param signal - caller cancellation.
 * @throws {RemoteError} `gateway/bad-request` when `number` or `method` is outside its allowed values.
 * @throws {RemoteError} `workspace-git/not-a-repo` outside a work tree.
 * @throws {RemoteError} `workspace-git/command-failed` when gh exits nonzero, including an unmergeable pull request.
 */
@Remote async ghMergePr( workspaceFileScope: WorkspaceFileScope, number: number, method: '' | 'merge' | 'squash' | 'rebase', signal: AbortSignal, ): Promise<void>
```

Source: [`packages/api/workspace-git/src/index.ts`](../../packages/api/workspace-git/src/index.ts)

<a id="ctxworkspaceregistry--workspaceregistry"></a>

### `ctx.workspaceRegistry` — `WorkspaceRegistry`

Durable workspace registry. Startup waits for `sessionPersistence`, gives every version 2 record a default environment, indexes the stored Session headers, and completes the one-time history bootstrap before the service becomes active. The persistence dependency is mandatory so an unavailable peer can never be mistaken for an empty history and commit the initialized marker.

```ts cordis-catalog
/**
 * Create a workspace for an existing directory, or return the first one in
 * registry order whose default environment has that directory as its main
 * directory. The fully qualified path is canonicalized through
 * `fs.realpath`; a relative, nonexistent, or non-directory path rejects. A
 * returned existing workspace keeps its title. A new workspace gets a new
 * environment of its own whose only resource is the directory, and is
 * prepended to the durable registry order.
 * @param path - Existing directory new Sessions start in, in a fully qualified path spelling.
 * @param title - Display title used only when a new record is created.
 * @returns the existing or newly durable workspace.
 */
async create(path: string, title?: string): Promise<Workspace>

/**
 * Initialize the default Workspace only while both the registry and Session
 * history are empty. Repeated requests reuse its durable identity; deleting
 * that registration permanently disables automatic creation.
 * @param resolveDirectory - resolve the absolute directory and initial title;
 * called only for eligible creation, inside the registry mutation queue.
 * Missing directories are created recursively before registration.
 * After resolution, caller cancellation does not roll back creation or registration.
 * @returns the initialized Workspace, or undefined when automatic creation is ineligible.
 */
initializeDefault(resolveDirectory: () => Promise<{ path: string; title: string }>): Promise<Workspace | undefined>

/**
 * Look up a workspace by id.
 * @param id - Workspace id.
 * @returns the workspace, or `undefined` when unknown.
 */
get(id: WorkspaceId): Workspace | undefined

/**
 * Synchronous workspace projection in durable registry order. Every
 * entity's `sessionIds` getter is already filtered by the startup/live
 * header index; this method performs no persistence reads.
 * @returns a fresh ordered array of workspace entities.
 */
list(): Workspace[]

/**
 * Delete one workspace registration and its environment while retaining
 * every directory and every session log. A Session that followed the
 * environment keeps its own directory and the record in its log, and has
 * no other directory from then on. The durable order is updated before
 * the table deletion; a failed table write restores the prior order and
 * keeps the entity published. Unknown ids are an idempotent no-op for
 * domain callers.
 * @param id - Workspace registration to remove.
 * @returns `true` when a record was deleted, `false` when it was unknown.
 */
delete(id: WorkspaceId): Promise<boolean>

/**
 * Move one workspace within the durable display order, DOM-insertBefore-like.
 * With an anchor it lands before that workspace; without one it appends.
 * @param id - Workspace to move.
 * @param beforeId - Workspace anchor; omitted appends.
 * @returns the complete committed workspace order.
 */
insertBefore(id: WorkspaceId, beforeId?: WorkspaceId): Promise<readonly WorkspaceId[]>

/**
 * Archive one session durably. The session must exist (live or in session
 * persistence); its workspace accounting — or lack of one — is irrelevant.
 * Without `stopActivity` the session must also be inactive: the
 * `workspace/session-activity` waterfall is asked once, and any reported
 * activity rejects with {@link WorkspaceActiveSessionError} before anything
 * is written. With `stopActivity` the archive is written without an
 * activity check, and the `workspace/session-stop` providers are then asked
 * to stop the session's work: the durable archive set is what a provider's
 * `agent/pre-step` gate reads, so every wake the stops induce is already
 * blocked. Archiving drops the session's pin in the same durable write
 * (pinning and archival are mutually exclusive). An already archived id
 * resolves without writing, asking, or stopping.
 * @param sessionId - The session to archive.
 * @param options - Whether running work is stopped instead of refusing.
 * @returns resolution after durability and, with `stopActivity`, after every stop request was issued.
 */
archiveSession(sessionId: SessionId, options: ArchiveSessionOptions = {}): Promise<void>

/**
 * Unarchive one session durably by dropping it from the registry-global
 * archive set; the accounting slot was never touched, so the session
 * returns to its recorded position. Unarchiving runs no session-existence
 * check because removing an id cannot introduce an unknown one, so an
 * entry whose session is gone still resolves. An id that is not archived
 * resolves without writing.
 * @param sessionId - The session to unarchive.
 * @returns resolution after durability.
 */
unarchiveSession(sessionId: SessionId): Promise<void>

/**
 * Pin one session durably, prepending it to the registry-global pin set.
 * The session must exist (live or in session persistence) and must not be
 * archived. An already pinned id resolves without writing or reordering.
 * @param sessionId - The session to pin.
 * @returns resolution after durability.
 */
pinSession(sessionId: SessionId): Promise<void>

/**
 * Unpin one session durably by dropping it from the registry-global pin
 * set. Unpinning runs no session-existence check because removing an id
 * cannot introduce an unknown one, so an entry whose session is gone still
 * resolves. An id that is not pinned resolves without writing.
 * @param sessionId - The session to unpin.
 * @returns resolution after durability.
 */
unpinSession(sessionId: SessionId): Promise<void>

/**
 * Permanently delete one Session together with its subagent and
 * side-conversation descendants, removing their stored history and every
 * registry reference. Deletions run one at a time, outside the queue of
 * other registry writes.
 *
 * Before anything is written the root must exist and must not be a
 * subagent whose creator still exists and session persistence must support
 * deletion. The registry dispatches `workspace/session-stop` for the whole
 * set, waits up to `deleteReleaseTimeoutMs`, and then takes each member's
 * write lock; a stop that does not finish in time or a member still owned
 * by another process refuses the deletion before any state changes. With
 * every lock held it runs the optional precondition, which can end the
 * deletion without removing anything, then removes the stored history,
 * descendants first. It then checks which members are gone and removes
 * those from the header index, their Workspace accounts, and the archive
 * and pin sets; members that still exist keep their registry state.
 * `workspace/session-deleted` announces the gone members, which is a
 * subset of the set when some member survives. The registry writes no state while
 * the deletion runs, so admission is not blocked, and a crash mid-deletion
 * is not recovered. The deletion dispatches no `workspace/session-archived`
 * and asks no `workspace/session-activity` provider.
 * @param sessionId - The Session to delete.
 * @param options - An optional precondition checked once every write lock is held.
 * @returns the deleted Session ids, root first, or none when the precondition declined.
 * @throws {WorkspaceUnknownSessionError} when the root does not exist.
 * @throws {WorkspaceSessionDeleteOriginError} when the root is a subagent whose creator still exists.
 * @throws {WorkspaceSessionDeleteUnsupportedError} when session persistence cannot delete.
 * @throws {WorkspaceSessionReleaseTimeoutError} when releasing the live holders does not finish in time.
 * @throws {SessionAlreadyOwnedError} when another process holds a member's write lock.
 * @throws {WorkspaceSessionDeleteFailedError} when removing stored history or registry references fails.
 */
deleteSession(sessionId: SessionId, options: DeleteSessionOptions = {}): Promise<readonly SessionId[]>

/**
 * Find the workspace new Sessions in a directory belong to, without creating
 * or mutating anything. A missing path rejects during `realpath`.
 * @param path - Existing directory path in a fully qualified spelling.
 * @returns the first workspace in registry order whose default environment has the canonical path as its
 *   main directory, or `undefined` when none has.
 */
async resolveByPath(path: string): Promise<Workspace | undefined>

/**
 * Find every workspace that starts in a directory, without creating or mutating anything. Several
 * workspaces may start in one directory, so a caller that needs exactly one decides what several mean.
 * A missing path rejects during `realpath`.
 * @param path - Existing directory path in a fully qualified spelling.
 * @returns the workspaces, in registry order, whose default environment has the canonical path as its
 *   main directory; empty when none has.
 */
async findByMainDirectory(path: string): Promise<readonly Workspace[]>

/**
 * Find the workspace that accounts a Session, without persistence reads.
 * @param sessionId - Session id.
 * @returns the owning workspace, or `undefined` when no workspace accounts the id.
 */
resolveBySession(sessionId: SessionId): Workspace | undefined
```

Types: [SessionId](core.zh.md)

Source: [`packages/workspace/workspace/src/index.ts`](../../packages/workspace/workspace/src/index.ts)

<a id="workspace-events"></a>

### `workspace/*` events

<a id="workspacesession-activity--waterfall"></a>

#### `workspace/session-activity` — waterfall

Ask the composed providers what still runs for a session before it is archived. A listener prepends its own SessionActivity entries to the result of `next()`; the registry's innermost callback returns an empty list, so a composition without providers archives freely. Any non-empty result refuses the archive without a write.

```ts cordis-catalog
/**
 * Ask the composed providers what still runs for a session before it is
 * archived. A listener prepends its own {@link SessionActivity} entries to
 * the result of `next()`; the registry's innermost callback returns an
 * empty list, so a composition without providers archives freely. Any
 * non-empty result refuses the archive without a write.
 * @param request - the session about to be archived.
 * @param next - delegate to the remaining providers.
 * @mode waterfall
 */
'workspace/session-activity'( request: SessionActivityRequest, next: () => Promise<readonly SessionActivity[]>, ): Promise<readonly SessionActivity[]>
```

Source: [`packages/workspace/workspace/src/types.ts`](../../packages/workspace/workspace/src/types.ts)

<a id="workspacesession-archived--parallel"></a>

#### `workspace/session-archived` — parallel

Release what a provider holds for a Session that is durably archived. The archive set is durable when this dispatches; listeners release only what is safe to release (a worktree still carrying local changes stays), and a rejection is logged without undoing the archive.

```ts cordis-catalog
/**
 * Release what a provider holds for a Session that is durably archived.
 * The archive set is durable when this dispatches; listeners release only
 * what is safe to release (a worktree still carrying local changes stays),
 * and a rejection is logged without undoing the archive.
 * @param request - the archived session.
 * @mode parallel
 */
'workspace/session-archived'(request: SessionActivityRequest): Promise<void> | void
```

Source: [`packages/workspace/workspace/src/types.ts`](../../packages/workspace/workspace/src/types.ts)

<a id="workspacesession-deleted--parallel"></a>

#### `workspace/session-deleted` — parallel

Announce the members of a permanent deletion that are gone from session persistence and from the registry, so owners remove their data about them. Dispatched once per deletion with that subset; not dispatched when no member is gone, including a deletion refused before removal. A deletion interrupted by a process exit announces nothing. The registry does not await listeners; a rejection is logged.

```ts cordis-catalog
/**
 * Announce the members of a permanent deletion that are gone from session
 * persistence and from the registry, so owners remove their data about
 * them. Dispatched once per deletion with that subset; not dispatched when
 * no member is gone, including a deletion refused before removal. A
 * deletion interrupted by a process exit announces nothing. The registry
 * does not await listeners; a rejection is logged.
 * @param request - the deleted Sessions.
 * @mode parallel
 */
'workspace/session-deleted'(request: SessionDeletionRequest): Promise<void> | void
```

Source: [`packages/workspace/workspace/src/types.ts`](../../packages/workspace/workspace/src/types.ts)

<a id="workspacesession-stop--parallel"></a>

#### `workspace/session-stop` — parallel

Stop the work of Sessions and release their holders. Dispatched for the Session that an archive with `stopActivity` made durable, and for every member of a permanent deletion before any write lock is taken; a listener handles both the same way. Each provider stops its own families: cancelling a turn, disposing subagent descendants, killing owned jobs, or removing active schedules. A holder of an Agent for a Session disposes it, which closes the write handle, and an owner that needs a Session's log for later clean-up reads it now. An archive logs a rejection without undoing the archive and does not bound the wait; a deletion waits up to `deleteReleaseTimeoutMs`, logs a rejection, and fails when a holder is still open.

```ts cordis-catalog
/**
 * Stop the work of Sessions and release their holders. Dispatched for the
 * Session that an archive with `stopActivity` made durable, and for every
 * member of a permanent deletion before any write lock is taken; a
 * listener handles both the same way. Each provider stops its own
 * families: cancelling a turn, disposing subagent descendants, killing
 * owned jobs, or removing active schedules. A holder of an Agent for a
 * Session disposes it, which closes the write handle, and an owner that
 * needs a Session's log for later clean-up reads it now. An archive logs
 * a rejection without undoing the archive and does not bound the wait; a
 * deletion waits up to `deleteReleaseTimeoutMs`, logs a rejection, and
 * fails when a holder is still open.
 * @param request - the Sessions to stop.
 * @mode parallel
 */
'workspace/session-stop'(request: SessionStopRequest): Promise<void> | void
```

Source: [`packages/workspace/workspace/src/types.ts`](../../packages/workspace/workspace/src/types.ts)

<a id="workspacesession-unarchiving--parallel"></a>

#### `workspace/session-unarchiving` — parallel

Cancel or settle archive follow-up work before making a Session available again. A rejection retains the archived state.

```ts cordis-catalog
/**
 * Cancel or settle archive follow-up work before making a Session available again.
 * A rejection retains the archived state.
 * @param request - Session about to leave the archive set.
 * @mode parallel
 */
'workspace/session-unarchiving'(request: SessionActivityRequest): Promise<void> | void
```

Source: [`packages/workspace/workspace/src/types.ts`](../../packages/workspace/workspace/src/types.ts)
<!-- END GENERATED kylin-surface -->
