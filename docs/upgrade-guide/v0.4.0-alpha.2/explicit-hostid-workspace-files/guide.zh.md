---
kind: upgrade-guide
description: "Workspace Files 在全部 RPC 中改用 WorkspaceLocation（{ path, hostId? }），WorkspaceFileScope 以 roots 暴露授权绑定，新增按宿主路由的文件媒体入口，Office 转换要求绝对路径。"
---

# 向 Workspace Files 传递显式 WorkspaceLocation 坐标

[English](guide.md) | 中文

## 变更

`workspaceFiles` 远程命名空间（`@qilin-agent/api-workspace-files`）、`WorkspaceFileScope` 与 `FileAddress` 调整了传输与宿主签名，使执行主机选择显式化。

1. 全部 `workspaceFiles` RPC（`read`、`readBytes`、`readAll`、`readRelated`、`stat`、`write`、`delete`、`move`、`createDirectory`、`list`、`searchNames` 与 `changes`）现接收 `(sessionId, location: WorkspaceLocation, ...)`，其中 `location` 为 `{ path, hostId? }`。`hostId` 可选：省略时定位本地文件系统。`path` 可为绝对路径，或相对于匹配宿主的第一个授权根；目录操作把目标约束在匹配宿主的根之内，`move` 要求两个位置位于同一宿主。空串或含 NUL 的 `hostId` 以 `gateway/bad-request` 拒绝；未绑定的宿主报 `workspace-file/host-not-authorized`，不可达宿主或未加载 exec-host 注册表报 `workspace-file/host-unavailable`，执行宿主上的变更流报 `workspace-file/watch-unsupported`。
2. `WorkspaceFileScope` 暴露 `roots`，即 `{ host, rootDir }` 绑定列表，通过单一 `workspaceFileScope` 查找统一授权主机选择与目录包含范围。绑定在每次 Session 查找时解析一次：会话未绑定执行宿主时，来源包括 Session 的 cwd 与 Session 所跟随环境的目录；一旦会话通过存活的文件宿主绑定到某个执行宿主，该执行宿主的根就是唯一授权根，同名的本地路径不再授权。
3. `sessionFileAddress` 与 `fileAddressFor` 接受可选 `hostId`，在 `qilin-resource://file/session/<sessionId>/<path>` 中编码为 `?host=<hostId>`。`fileMediaUrl(base, path, target?)` 接受 `FileMediaTarget { sessionId, hostId? }`，在 `hostId` 设置时向媒体 URL 添加 `sessionId` 与 `host`；`GET /api/file` 接受 `sessionId`、`host` 与 `v` 查询参数。未带 `sessionId` 或 `host` 时，该路由读取本地 `ctx.fs`；带任一参数时要求 `sessionId` 非空，并通过授权宿主上的 `workspaceFiles.scopeOf`、`stat` 与 `readFileBytes` 读取，支持重定向到当前版本、对未授权宿主返回 403、在文件变化后重读、对超大文件返回 413、对不可用宿主返回 503，以及取消时返回 499。
4. `officeToPdf.render(workspaceFileScope, location, priority, signal)` 为宿主与客户端调用方都改用 `location: WorkspaceLocation`，并要求传入绝对路径，相对路径以 `gateway/bad-request` 拒绝。远程 Office 读取通过 `workspaceFiles.readFileBytes` 进行，并带有独立的读取超时。
5. `FileHostsController` 支撑 `fileHosts` 远程命名空间：`list(sessionId)` 先返回本地文件系统，再返回各已配置执行宿主及其根目录；`bind({ sessionId, hostId? })` 绑定或解绑 Session 的执行宿主。绑定是存活期状态；Host 重启后不保留记录。

## 迁移

1. 更新所有 `workspaceFiles` 调用方，改为传入 `(sessionId, { path, hostId? }, ...)`，路径写法不变。调用 `officeToPdf.render` 时传入绝对路径。
2. 更新 `WorkspaceFileScope` 的宿主使用方，改为读取 `scope.roots`；直接调用 `ctx.workspaceFiles` 方法（`scopeOf`、`stat`、`readBytes`、`readFileBytes`）时传入 `{ path, hostId? }`。
3. 为远程执行主机构造 `FileAddress` 与 `ContextMenuTargetMap['file' | 'directory' | 'image']` 目标时携带 `hostId`。使用 `fileMediaUrl(base, path, { sessionId, hostId })` 构造媒体链接；本地链接保持使用 `fileMediaUrl(base, path)`。验证远程文件预览会隐藏本机打开动作，并从目标主机加载图片。
4. 从 Session 的 `fileHosts` 绑定或显式打开的文件目标读取当前宿主；列表行与已打开 Session 摘要没有 `workingDirectoryHost` 投影。
5. 在宿主上调用 `officeToPdf.render(workspaceFileScope, { path, hostId? }, priority, signal)`，在客户端调用 `ctx.remote.officeToPdf.render(sessionId, { path, hostId? }, priority, signal)`。传入绝对路径，文件位于远程执行主机时包含 `hostId`。

## 限制

- QiLin 不在 Session 摘要或列表行上提供 `workingDirectoryHost` 投影。客户端只有在打开某个宿主上的文件或读取 Session 的 `fileHosts` 绑定时才知道宿主；宿主未知时不要臆造宿主或隐藏本地文件图片。仅对已知 `hostId` 的目标使用宿主感知的媒体 URL。
- QiLin 保留自己的 `client-ui-sidebar-files` 编辑工作台与文本文件变更（`write`、`delete`、`move`、`createDirectory`）；不新增 `writeBytes` RPC 或预览内编辑。远程文件负载仍通过 base64 字符串窗口传输，QiLin 没有二进制 Blob RPC；大型远程读取使用 `workspaceFiles.readFileBytes` 分块与各 RPC 的字节上限。
- QiLin 的 workspace-files 路径上没有 `officeKit.render` 或 `officePreview.open` 入口。Office 预览转换通过 `officeToPdf.render` 进行；实验性的 Desktop Office 预览是独立的只读界面。
- 不带 `hostId` 的 `fileMediaUrl` 保持本地 URL，且不携带 `sessionId`；需要按宿主路由的媒体 URL 时，传入带 `hostId` 的 `FileMediaTarget`。
