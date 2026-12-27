---
description: "面向 Web GUI 的工作区文件服务：通过组合文件系统进行有界文件读取、一次带守卫的文本写入与限定在工作区内的条目变更，并在 Session 工作区根内列举目录和观察已埋点的文件系统操作。"
kind: "package-reference"
---

# @qilin-agent/api-workspace-files

[English](README.md) | 中文

## 概述

使用本包可从 Web Client 预览 Session 文件系统允许读取的文件，并改变工作区条目：保存编辑后的文本文件、删除文件或整棵目录树、重命名条目、新建文件夹。它按页读取 UTF-8 文本、按窗口或完整文件读取字节、从基文件目录解析文件，并报告元数据。`write` 会拒绝与调用方读取版本不再一致的文件。读取可以指向工作区外路径；写入、条目变更、列举与已埋点的文件系统观察仍限定于工作区。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

把本包与 `qilin-fs`、`qilin-sandbox-policy`、Session store 和 Typert Gateway 一起挂载；bundle 把它紧随 Session Controller 之后挂载。每个方法都在线路上携带 Session 身份，Client 调用 `remote.workspaceFiles.read(sessionId, path, range, signal)`、`stat(sessionId, path, signal)`、`readBytes(sessionId, path, range, signal)`、`write(sessionId, path, text, { baseVersion? }, signal)`、`delete(sessionId, path, recursive, signal)`、`move(sessionId, from, to, signal)`、`createDirectory(sessionId, path, signal)`、`list(sessionId, path, signal)`、`searchNames(sessionId, { query, mode?, extraExcludedDirectories?, hidden? }, signal)` 或 `changes(sessionId, signal)`，从不自己指定根。Host 读取 live Session header，cold Session 则使用持久层 `stat`；它不会激活 Agent、读取事件正文或借用父 Session 的根。live 读取不要求挂载 Session persistence；未挂载时 cold Session 无法解析，Gateway 返回 `gateway/lookup-not-found`。

| 方法 | 返回 | 用途 |
|---|---|---|
| `stat(path)` | `WorkspaceFileStat { absolutePath, version, bytes? }` | 一个普通文件的身份、版本与大小，不含内容 |
| `read(path, { offset?, limit? })` | `WorkspaceFileText` = stat + `{ offset, text, lines, eof }` | UTF-8 文本文件的一个行窗口；`lines` 计行数，使单个空行与越过文件末尾的页可区分 |
| `readBytes(path, { offset?, length? })` | `WorkspaceFileBytes` = stat + `{ offset, data, eof }` | 任意普通文件的一个原始字节窗口，base64 编码 |
| `readAll(path)` | `WorkspaceFileBytes`，其中 `offset: 0`、`eof: true` | `maxFileBytes` 内的完整原始字节；超大文件失败，不截断 |
| `readRelated(path, relativePath)` | `WorkspaceFileBytes` | Host 从基文件目录解析出的文件的完整字节 |
| `write(path, text, { baseVersion? })` | `WorkspaceFileStat { absolutePath, version, bytes? }` | 在工作区内替换或新建一个完整的 UTF-8 文本文件；`baseVersion` 不再匹配时以 `workspace-file/stale` 失败且不写入 |
| `delete(path, recursive)` | 无 | 删除一个文件，或在 `recursive` 为 true 时连全部内容删除一个目录；未带该参数的非空目录以 `not-empty` 失败 |
| `move(from, to)` | 无 | 在工作区内重命名或移动一个条目；目标已存在时以 `exists` 失败，绝不替换 |
| `createDirectory(path)` | 无 | 新建一个父目录已存在的目录；条目已存在时以 `exists` 失败 |
| `list(path)` | `WorkspaceDirectoryListing { path, entries, truncated }` | 一个目录的直接子项；名字本身是符号链接的子项在解析目标类型之外携带 `symlink: true` |
| `searchNames(request)` | `WorkspaceFileNameSearch { matches, truncated }` | 工作区根之下 basename（`mode: 'name'`）或工作区路径（`mode: 'path'`）包含查询串的文件，不区分大小写 |
| `changes()` | `WorkspaceFileWatchFrame` 流 | 订阅就绪确认，随后为工作区根内的文件系统观察 |

### 寻址与路径

每个操作以 `WorkspaceLocation` 命名目标：线上可携带显式 `hostId` 把操作路由到一个已授权的执行宿主，缺省保持本地文件系统。Session 的授权 `(host, rootDir)` 绑定在每次 Session 查询时解析一次——header cwd 根、所跟随环境的其余目录、以及客户端为 Session 绑定的执行宿主——目录操作把目标约束在匹配宿主的根之内，操作既不能跨根也不能跨宿主。相对路径以匹配宿主的第一个授权根为基准解析。

`read`、`readBytes`、`readAll`、`readRelated`、`stat`、`write`、`delete`、`move` 和 `createDirectory` 接受绝对路径或相对于所选 Session 工作区根的路径。组合文件系统决定路径是否可读；本服务不额外要求文件读取限定于工作区。写入是例外：只有解析后位于工作区根内的目标会被写入。`readRelated` 从基文件所在目录解析相对文件系统路径，基文件或目标文件位于工作区外时同样适用。这些方法以文件系统执行环境中的绝对路径报告文件。`list` 仍限定于工作区，并以相对于该根的路径报告被列举目录。`changes` 同样只报告工作区根内已埋点的文件系统观察。

### 分页

`read` 返回一个行窗口，绝不返回整个文件。`range.offset` 是 1 起算的首行，缺省为 1；`range.limit` 是该页最多的行数，缺省为 `maxLines` 且不得超过它——更大的 limit，或不是正整数的 offset / limit，都是 `gateway/bad-request`。行以 `\n` 结束，末尾的 `\n` 是最后一行的终止符而不是再起一空行，所以两行文件就是两行。页的 `text` 以 `\n` 连接各行，最后一行之后不带终止符；`eof` 在该页含文件最后一行时为 true，offset 越过末尾则返回空页且 `eof` 为 true。每页还带上前置 stat 得到的文件 `version`，消费方据此分辨新页与旧页，以及 `bytes`——后端能报告时的整文件大小。服务只把文件读到该页之后的第一个字符为止，所以再大的文件每次请求也只占一页内存。

### 字节窗口

`read` 按行分页，绝不按字节；字节窗口走 `readBytes`。`range.offset` 是 0 起算的首字节，缺省为 0；`range.length` 是窗口最多的字节数，缺省为 `maxBytes` 且不得超过它——更长的窗口以 `too-large` 失败而不是被截短，不是整数或越界的 offset / length 则是 `gateway/bad-request`。窗口以 base64 的 `data` 返回，到文件末尾时短于 `length`，位于或越过末尾时为空；窗口含文件最后一个字节时 `eof` 为 true。不做任何解码，也不按二进制拒绝，因此图片或含 NUL 的文件在 `read` 以 `not-text` 失败之处仍可读出。与页一样附带同一 `version` 与 `bytes`。

### 文件读取与目录检查

每项需要既有条目的操作都先通过 `lstat` 拒绝不存在的路径、末端符号链接或错误的文件类型。文件读取随后通过组合文件系统解析和读取，不做额外的工作区包含检查。`list` 与 `write` 要求解析后的目标仍位于工作区内；写入把不存在的路径视为新建，并拒绝其他任何非普通文件。配置的分页、窗口、完整文件和目录列举上限仍然适用。文本页还拒绝无效 UTF-8 与 NUL 字节；字节读取不解码内容。空路径是 `gateway/bad-request`。

### 文本保存

`write` 保存一个完整的 UTF-8 文件：`{ absolutePath, version, bytes }` 描述这次保存产生的版本，路径不存在时新建文件。文本按原样写入、不经任何解码，因此非 ASCII 内容的字节数与字符数不同；超过配置的 `maxFileBytes` 的字节数会在写入任何内容之前以 `too-large` 失败。末端符号链接、目录或解析后位于工作区根之外的目标分别以 `not-regular-file` 或 `outside-workspace` 失败。`request.baseVersion` 是所保存内容读取时的 `version`；只做相等比较，不再匹配磁盘上的文件时以 `stale` 失败并保持文件不变。省略它则无条件写入。成功保存会发出 `fs/observed`，因此 `changes` 流与 Client `file` 提供方会报告新版本；该发射不携带 actor，因为保存不是 Agent 工具执行。

### 条目变更

`delete`、`move` 与 `createDirectory` 改变的是条目而非内容，因此不带版本防护：每一个都在调用时刻作用于其路径解析到的条目。三者共用写入路径的门禁——先探测路径自身的条目，再让解析跟随它；末端符号链接以 `not-regular-file` 被拒绝（删除绝不能穿过链接到达调用方未指定的文件）；解析后的目标必须留在工作区根内，否则调用以 `outside-workspace` 失败且不触碰任何内容。`move` 对两端都设门禁，因此工作区内的源不可能被重命名到工作区外。删除以 `{ directory: true }` 报告删掉的是一个目录；新建遇到缺失的父目录以 `not-found` 拒绝而不是代为创建，遇到已存在的条目以 `exists` 拒绝。成功的变更会发出 `fs/observed`：删除的目标为 absent，移动的源为 absent、目标为 present，新建则以新目录的版本发出 present。每次发射都不携带 actor，与保存完全一致。

### 变更流

`changes` 是 `stream` 模式的 Remote。一代流注册观察队列并解析 Session 工作区根之后，才产出 `{ kind: 'ready' }`。随后产出 `{ kind: 'change', change }`，其中 `change` 对存在的文件为 `{ absolutePath, version }`，对被观察到已消失的文件为 `{ absolutePath, absent: true }`。来源是按该根内目标过滤的 `fs/observed`；操作系统并未被监视。一代流首次拉取后的观察都会排队，包括解析根期间的观察。流在取消或插件释放时结束。

### 文件名搜索

`searchNames` 自工作区根广度优先遍历：浅层匹配排在深层之前，每条匹配以相对该根的路径回报。只有普通文件会匹配；目录只被遍历，不会作为结果。默认比较 basename，`mode: 'path'` 时比较文件的工作区相对路径，均不区分大小写。这是名称查找而非代码搜索：不读取任何 ignore 文件，配置中排除的目录既不匹配也不进入，依赖目录既不会挤占匹配也不会耗尽访问预算。请求可以用 `extraExcludedDirectories` 追加排除目录，也可以用 `hidden.dotfiles` 跳过点开头的条目、用 `hidden.nodeModules: false` 进入配置原本排除的依赖目录；省略的字段沿用该次遍历的配置默认值。根不包含的目录同样不会进入，指向工作区之外的符号链接目录既不会泄露外部名称，也无法让遍历成环。命中匹配上限或访问上限即停止并置 `truncated: true`；空白查询不触碰文件系统，直接返回空结果。

### 配置

| 字段 | 默认值 | 含义 |
|---|---|---|
| `maxBytes` | `2097152`（2 MiB） | 单页文本与单个字节窗口的字节上限（含）；更大的页或窗口失败 |
| `maxFileBytes` | `33554432`（32 MiB） | `readAll` 和 `readRelated` 的完整文件字节上限（含）；更大文件以 `too-large` 失败 |
| `maxLines` | `5000` | 页大小的缺省值与上限（行）；更大的 `limit` 被拒绝 |
| `maxEntries` | `2000` | 返回目录条目数上限；其余丢弃并报告截断 |
| `maxSearchMatches` | `100` | 文件名搜索返回匹配数上限；走到即停并报告截断 |
| `maxSearchVisited` | `100000` | 单次文件名搜索访问的目录条目数上限；超过即报告截断 |
| `searchExcludedDirectories` | [`.git`、`node_modules` 等](src/index.ts) | 文件名搜索既不匹配也不进入的目录名 |

生成的[配置目录](../../../docs/config-catalog.zh.md#qilin-agentapi-workspace-files)是每个可接受字段及其 JSDoc 的完备来源。

### 失败

每种失败都是一个带类型化 details 的 `RemoteError` 代码，声明于 [`src/types.ts`](src/types.ts)：`workspace-file/not-found`、`workspace-file/outside-workspace`（目录列举与写入）、`workspace-file/too-large`（带 `limit`，即适用的页、窗口、完整文件或写入上限）、`workspace-file/stale`（文件在调用方的 `baseVersion` 之后已变动；未写入任何内容）、`workspace-file/not-text`、`workspace-file/not-regular-file`（`kind` 为 `directory`、`symlink` 或 `other`）`workspace-file/not-directory`（`kind` 为 `file`、`symlink` 或 `other`）、`workspace-file/exists`（新建或移动落在已存在的条目上）以及 `workspace-file/not-empty`（未带 `recursive` 而目录仍有条目时删除）。调用方按代码分支，绝不按消息文本。

### Client 文件资源

浏览器导出向 `ctx.resources` 注册 `file` 提供方，要求 `resources`、`remote` 和 `remote.workspaceFiles` 在场。bundle 中单个 `workspace-files` 条目供应两面；Client 没有单独配置。组件通过 `useResource<'file'>(address)` 读取 `WorkspaceFileStat { absolutePath, version, bytes? }` 元数据，内容另经 Remote 读取。任何 UI（包括 Global）访问同一完整地址都共享观察。

`session/<sessionId>/<path>` 地址携带授权 Session，以及相对或绝对路径；前导斜杠保留，例如 `qilin-resource://file/session/s//etc/hosts`。Host 原样接收路径，负责解析与权限检查；Client 不需要 Session `cwd`。`absolute/<path>` 仍可解析，但没有授权 Session，以 `workspace-file/unknown-workspace` 失败，不借用当前或 Tab Session。不支持的地址以 `workspace-file/unsupported-address` 失败。语法由 [workspace-path](../../util/workspace-path/README.zh.md) 定义；Resource 泛型层只认地址和 `signal`。

提供方等到 Host 的 `ready` 帧后才发首次 `stat`，读取期间将变更排队，随后将跟随者绑定到 `stat.absolutePath`。排队与实时变更都按该 Host 返回路径匹配。新的写入版本更新元数据并保留最近的字节大小；重复版本被忽略。消失通知会重新 stat 文件。stat 失败后仍跟随地址，后续写入可使其恢复；首次成功绑定路径前，Session 内任何写入都可触发重试。帧是 `RemoteResult` 值，编程异常不被捕获。

每个 Session 的所有被跟随文件共用一条受监督的 `changes` 流。跟随者按反斜杠归一为斜杠的绝对路径匹配。载体掉线由 Gateway 监督器重连；Host 结束或终态失败的流会结束其跟随者，最后的元数据仍可读取，直到重新打开。最后一个跟随者离开时释放流，后继流等待该释放完成，插件拆除等待所有在途关闭。提供者声明 `ResourceProtocolMap.file`；文本预览声明其 Sidebar 行号导航参数。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内幕——点击展开</summary>

### 设计概念

经 `ctx.fs` 的读取使用后端的读取权限；沙箱后端限制的是变更——写入、编辑、删除、移动与新建目录——而不限制读取。Typert lookup 从 live Session header 或持久层的 header-only `stat` 导出 `WorkspaceFileScope`，所以 cold subagent Session 不需要激活 Agent 或读取事件正文。本服务增加普通文件检查与有界传输，工作区包含要求属于目录列举、变更观察、写入与条目变更。写入从调用方自己的 `baseVersion` 构造守卫，而不是取自 `fs/write-intent` slot：该 slot 依据 Agent 通过读取记录的每 Session 观察进行决策，其 actor 是 Remote 并不具备的工具执行，因此采用它会让每次覆盖已有文件的保存都以 `FS_NOT_OBSERVED` 被拒；把保存归到 Agent 名下则会记录没有任何 Agent 读过的内容。页从 `streamText` 切出，后者逐块解码并拒绝非 UTF-8：切页器对窗口之前的行只计数不保留，对窗口内的每个片段先按字节上限验收再缓冲，并在窗口之后的第一个字符处返回。流之前的一次 `stat` 给出页所报告的版本与大小。

完整文件读取将大小上限检查交给 `fs.readBytes`，并将返回的字节编码为 base64，供 Remote 响应使用。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | `WorkspaceFiles`：`workspaceFiles` 服务与 Remote 命名空间、`Config`、四道关、切页器、`read`、`readBytes`、`readAll`、`readRelated`、`stat`、`write`、`list` |
| [`src/changes.ts`](src/changes.ts) | `WorkspaceChangeFeed`：`fs/observed` 订阅与每个打开的 `changes` generation 各一条队列 |
| [`src/types.ts`](src/types.ts) | 线路类型与 `RemoteErrorDetailsMap` 错误码，以 `./types` 发布给 Client 包 |
| [`src/client/index.ts`](src/client/index.ts)、[`provider.ts`](src/client/provider.ts)、[`change-feed.ts`](src/client/change-feed.ts) | 浏览器插件、文件元数据与每 Session 变更流 |
| [`src/client/types.ts`](src/client/types.ts)、[`remote.ts`](src/client/remote.ts) | 资源值、参数、Client 错误码与生成的 Remote 类型 |

Typert 生成 `./typert` 与 `./remote` 暴露的 Host 与 Client Remote 产物。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [文件系统能力](../../fs/fs/README.zh.md)——本服务经由读取的 `ctx.fs` 约定，含 `fs/observed` 与 `readByteRange`。
- [沙箱策略](../../sandbox/sandbox-policy/README.zh.md)——Session 工作区根的来源。
- [Remote 装配](../../api/remotes/README.zh.md)——Client 包如何触达 `workspaceFiles` 命名空间。
- [Client 资源](../../client/resources/README.zh.md)——资源模型、`useResource`、pin 与提供者生命周期。
- [工作区路径辅助](../../util/workspace-path/README.zh.md)——`fileAddressFor` 与 `parseFileAddress`，两端共享的 `qilin-resource://file/…` 地址语法。
- [Sidebar 文本预览](../../client/ui-sidebar-documentpreview/README.zh.md)——经 `file` 提供者跟随文件并读取其页的 tab 类型。

-----

<a id="model-experience"></a>
## 模型体验

无，本包不注册任何工具、不贡献提示词章节、不追加任何会话事件。

#### KV Cache 影响

无；本包既不装配也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **仅覆盖已埋点操作**——`changes` 转发 `fs/observed` 的发射；子进程、shell 命令或用户编辑器改动的文件不产生任何帧。
- **仅目录受限**——尽管文件预览可以读取文件系统后端允许的任意路径，`list` 与 `changes` 仍限定在 Session 工作区内。
- **没有总行数**——页只报告 `eof`，不报告后面还有多少行；需要总数的消费方要翻到末尾或按 `bytes` 估算。
- **超长单行没有页**——超过 `maxBytes` 的单行在包含它的每个窗口都以 `too-large` 失败，因为页按行而非按字节切。
- **读取不具备事务性**——结果元数据来自内容读取之前的 stat；并发写入可能使报告版本与返回内容不一致。
- **保存有上限，不分片**——`write` 在一次请求中携带全部文本，超过 `maxFileBytes`（与整文件读取相同的上限）即拒绝；超过该上限的保存无法拆成多次调用。
- **被拒的保存不保留草稿**——`stale` 与 `too-large` 使请求失败；本服务不存储任何内容，是否重新读取并重试由调用方决定。
- **generation 队列无界**——一个 `changes` generation 会缓冲每一条被包含的观察直到消费方 pull；停滞的消费方会在流的生命期内持续增长 Host 内存。
- **`maxEntries` 限制的是答案，不是列举**——`list` 让 `ctx.fs.listDir` 列出全部子项后再截断数组，远超上限的目录仍让 Host 付出整个列举的代价（`fs-local` 上每个子项一次 stat）；要限制这份工作，需要文件系统 seam 的 `listDir` 支持上限。
- **失效流保留元数据**——Host 结束 `changes` 或流终态失败后，已打开的值保持最后已知状态，直到重新打开。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
