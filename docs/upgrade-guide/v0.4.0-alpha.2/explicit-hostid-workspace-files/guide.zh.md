# 显式 hostId 的工作区文件操作

[English](guide.md) | 中文

工作区文件操作现在以 `WorkspaceLocation` 命名目标：线上可携带显式 `hostId` 把操作路由到一个已授权的执行宿主，缺省保持本地文件系统。Session 的授权 `(host, rootDir)` 绑定在每次 Session 查询时解析一次——header cwd 根、所跟随环境的其余目录、以及客户端为 Session 绑定的执行宿主——每个文件、目录、搜索与变更操作都会对其宿主做校验。目录操作把目标约束在匹配宿主的根之内，操作既不能跨根也不能跨宿主。

## 变化

- **Wire**：`read`、`readBytes`、`readAll`、`readRelated`、`stat`、`write`、`delete`、`move`、`createDirectory`、`list`、`searchNames`、`changes` 改收 `{ path, hostId? }` 位置而不是裸路径。`hostId` 可选：缺省保持本地文件系统与既有调用方行为。
- **错误**：文件错误词汇新增三个码——`workspace-file/host-not-authorized`（所寻址宿主不匹配 Session 的任何绑定；details 携带 `host`）、`workspace-file/host-unavailable`（宿主不可达，或未加载 exec-host 注册表）、`workspace-file/watch-unsupported`（远程执行宿主不提供变更流）。空串或含 NUL 的 `hostId` 以 `gateway/bad-request` 拒绝。
- **地址**：`qilin-resource://file/session/<sessionId>/<path>` 可携带 `?host=<hostId>` 查询；文件菜单、预览与下载保持其打开时的宿主。
- **宿主**：新增 `fileHosts` Remote 命名空间，列出 Session 可定位的宿主（本地在前，其后为各已配置执行宿主），并可绑定或解绑 Session 的选择。绑定是存活期状态；没有持久记录承载它们，Host 重启后需客户端重新绑定。
- **预览转换仅限本地**：office 预览拒绝寻址到远程宿主的文件，而不是在 Host 上转换。

## 你需要做什么

直接调用工作区文件端点的客户端把路径参数改为一字段位置（`{ path }`），只在定位执行宿主时传 `hostId`。已经经由 workspace-files Client provider、文件树或文件编辑器的客户端，除加载再生成的 Client 外无需改动。要服务远程文件，请组合 exec-host 注册表（`@qilin-agent/fs-exec-host`）与各宿主的文件系统视图，并让文件树的宿主选择器绑定 Session。
