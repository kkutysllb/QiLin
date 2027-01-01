---
kind: upgrade-guide
description: "Workspace Client 服务新增 deleteSession，Workspace 快照新增 deletingSessionIds 与 capabilities，Workspace baseline 新增 capabilities；QiLin 移除旧的 session/delete-* 错误码与 archivedSessionIds 字段。"
---

# Workspace Client 实现需要支持会话删除

[English](guide.md) | 中文

## 变更

`@qilin-agent/api-workspace-controller` 在 Client 接口和 Workspace 状态中加入永久删除会话：
- `IWorkspaces` 声明 `deleteSession(sessionId)`，返回此次删除移除的所有会话；宿主拒绝或删除失败时以 `WorkspaceSessionDeleteError` 拒绝（从 Client 入口导出，并携带宿主的 `rpcError`）。
- `WorkspaceSnapshot` 与 `WorkspaceBaseline` 声明必填字段 `capabilities`，即 `WorkspaceCapabilities` 对象，其中 `sessionDelete` 表示宿主能否删除会话；首个 baseline 到达前 Client 将 `sessionDelete` 视为 `false`。
- `WorkspaceSnapshot` 还声明必填字段 `deletingSessionIds`，即本 Client 已删除或正在删除的会话，分组界面会隐藏它们。删除请求发出前会话进入该集合；请求失败会移除它；成功删除或 `session/not-found` 结果会让它留在集合中，且 baseline 不会清除它。

受影响的是实现 `IWorkspaces`，或构造 `WorkspaceSnapshot` 或 `WorkspaceBaseline` 值（包括测试替身与 fixture（测试前置数据））的第三方包：补上这些成员之前 TypeScript 会拒绝它们。只读取 `list`、只调用已有操作的客户端不受影响。

QiLin 在同一次变更中迁移自身的删除约定。宿主的 `deleteSession` 结果现在只携带 `deletedSessionIds`；旧的 `archivedSessionIds` 字段已移除。宿主把拒绝报告为 `session/not-found`（未知会话）、`gateway/bad-request`（subagent 根会话）、`session/delete-unsupported`、`workspace/session-delete-busy`（成员被另一写入方占用或其释放超时），以及 `workspace/session-delete-failed`（部分失败，携带 `remainingSessionIds`）。旧错误码 `session/delete-origin`、`session/delete-busy`、`session/delete-timeout` 与 `session/delete-failed` 已从 `RemoteErrorDetailsMap` 中移除。更新 `@qilin-agent/client-ui-workspace`、`@qilin-agent/client-ui-settings-unarchive-sessions` 与第三方客户端中的处理分支以匹配新错误码；这两个客户端包现在共用新的删除约定与确认流程。永久删除也会移除该会话的 subagent 与侧边对话后代；schedule、webhook、worktree 与投影缓存的所有者通过 `workspace/session-deleted` 完成清理。

## 迁移

1. 在每个实现 `IWorkspaces` 的类或对象中添加 `deleteSession(sessionId)`。不涉及删除的替身可以返回 `[sessionId]` 或直接拒绝。
2. 在每个 `WorkspaceSnapshot` 值中添加 `deletingSessionIds: []` 与 `capabilities: { sessionDelete: false }`；在每个 `WorkspaceBaseline` 值中添加 `capabilities: { sessionDelete: false }`。fixture 代表能删除会话的宿主时用 `true`。
3. 把匹配已移除的 `session/delete-origin`、`session/delete-busy`、`session/delete-timeout` 与 `session/delete-failed` 的代码改为匹配新错误码，并从 `deletedSessionIds` 而非 `archivedSessionIds` 读取被移除的 Session id。
4. 运行 TypeScript 构建。每个实现和值都声明新成员后即可编译通过。
