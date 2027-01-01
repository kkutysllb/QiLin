---
description: "Host 与 Client 工作区控制：修改工作区导航并跟随其完整投影。"
kind: "package-reference"
---
# Workspace Controller

[English](README.md) | 中文

## 概述

`@qilin-agent/api-workspace-controller` 拥有 Host 的 `ctx.workspaceController` 服务和生成的 Client `ctx.remote.workspace` namespace。它的 Remote 方法负责创建、重命名、移除和重排 Workspace，归档、取消归档并永久删除 Session（`deleteSession` 会连同其 subagent 与 side 后代一起删除），在分组视图上置顶或取消置顶 Session，用 `setPinned` 置顶或取消置顶最多五个 Workspace，以及跟随 Workspace 投影。当 Client 必须修改或跟随 Workspace 导航时，请通过 API 网关使用它。本包同时拥有 `ctx.directoryPickerController` 与生成的 `ctx.remote.directoryPicker` namespace，因为它承载的选目录 seam 是抽象的，自身从不作为 Loader entry。

## 目录

- [使用本包](#use-this-package)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

Client 收到的每条 Workspace 行——`follow` 的基线、每个增量以及每次变更回执——都带 `kind`：Workspace 目录位于 Git 工作树内时为 `repository`，否则为 `directory`。Host 从该路径向文件系统根逐级查找第一个 `.git` 条目（普通仓库是目录，链接 worktree 与子模块是文件），因此在仓库内部打开的 Workspace 也会算作仓库；这次查找不启动 Git 进程，按路径缓存一条答案，在没有文件系统服务的 Host 上回落到 `directory`。分类在携带它的基线或变更回执发出之前完成，分类期间提交的变更按提交顺序发布。

Host 控制器会串行执行正确性取决于当前注册表状态的变更，并为预期失败抛出带有稳定 `workspace/*`、`session/*` 或 `directory-picker/*` 错误码的 `RemoteError`。`deleteSession` 会把拒绝报告为 `session/not-found`、针对子代理 Session 的 `gateway/bad-request`（侧聊会话可删除）、Session 存储无法删除时的 `session/delete-unsupported`、成员释放未及时完成或其他进程持有成员时的 `workspace/session-delete-busy`，以及携带仍存在成员的 `workspace/session-delete-failed`；它解析为已删除的 Session id。baseline 携带 `capabilities.sessionDelete`；流中不报告删除进度。它的 `follow()` 流会同步订阅持久 Workspace 变更，先发出一份完整 baseline，再按顺序发出 `upsert`、`remove`、`order`、`archived`、`pinned`、`environment` 与 `environmentRemoved` 增量。重连会以替换 baseline 开始新一代，因此消费方不依赖收到断线期间的每个增量。

Client 入口提供 `ClientWorkspaceModel` 和 `createWorkspaceStateStream()`。该模型拥有 Workspace 行、registry 顺序、已保存环境、已归档 Session id、一元变更回显，以及流与一元调用的竞态处理。较新的 Host 行按 `updatedAt` 获胜；已提交的流顺序优先于较旧的一元响应；已经移除的 Workspace id 不会被延迟数据复活。快照还会携带 Host 的 `capabilities`（在收到第一份 baseline 前全部报告为不支持）以及由该 Client 自行维护的 `deletingSessionIds`。`deleteSession(sessionId)` 会在发出请求前把该 Session 加入 `deletingSessionIds`，在删除失败时移除它；已完成的删除，或被 Host 报告为已不存在的 Session，会把所有被删除的 id 一直保留在那里，因为 Session id 永不复用。它解析为已删除的 id，并抛出携带 Host `rpcError` 的 `WorkspaceSessionDeleteError`。Host 拒绝的命令会抛出携带 Host `rpcError` 的 `WorkspaceCommandError`，界面可以按其中的错误码说明拒绝原因。`setPinned` 回显携带 `pinned` 与 `pinnedAt` 的更新行；`workspace/pin-limit` 的详情包含五个工作区的上限。该包公开与框架无关的快照和订阅，把导航策略与 React 钩子留给 UI owner。

`create` 登记一个已存在的目录；该目录已属于某个 Workspace 时直接返回它。插件配置 `installationDirectory` 设为完全限定的 Windows 路径后（只有安装版 Windows 应用会设置它，指向应用更新会整体替换的目录），请求的目录尚不是 Workspace 且就是该目录或位于其下时，请求以 `workspace/installation-directory` 失败且不写入；带 `acceptInstallationDirectory: true` 的同一请求会创建该 Workspace。比较在任何 Host 上都按 Windows 路径规则进行，且不读取文件：忽略字母大小写，名称以该目录名开头的同级目录不算在内，也不解析文件系统链接。`updateEnvironment` 对文件夹列表遵循同一规则：列表新加入位于安装目录或其下的目录时，请求以 `workspace/installation-directory` 失败且不写入，直到请求带上 `acceptInstallationDirectory`；环境已持有的目录无需确认。配置了该目录后，`checkResources` 还会返回 `insideInstallationDirectory`，即被检查目录中位于安装目录内的那些；Client 端的 `workspaces.insideInstallationDirectory(path)` 针对单个文件夹提出这个问题。`workspaces.create(input)` 接受 `WorkspaceCreateRequest`，失败时抛出携带 Host `rpcError` 的 `WorkspaceCreateError`；`workspaces.updateEnvironment` 的可选第三参数为 `{ acceptInstallationDirectory }`。

-----

<a id="model-experience"></a>
## 模型体验

无，因为 Workspace 组织属于浏览器和 Host 的控制状态，并且不注册提示词、工具或会话事件。

#### KV Cache 影响

无直接影响；Workspace 变更不会改变模型请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- `follow()` 在重连后替换完整投影，不提供持久 cursor 或增量追赶协议。
- 进程内删除标记只会在 Client 模型生命周期内阻止延迟数据复活已移除的 Workspace。


<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
