---
kind: upgrade-guide
description: "SessionSnapshot 用核对后的 inbox（InboxDisplay）取代 pendingSubmissions，PendingSubmissionPlacement 去掉 'transcript'，ChatFlowOwnerProps 新增必填的 admittingInputs，SessionProjectionMap 在 inbox 旁新增 admitting。"
---

# 把步骤准入与 inbox 队列投影拆分并统一客户端的 `SessionSnapshot.inbox`

[English](guide.md) | 中文

## 变更

步骤准入现已与待处理队列投影分离，并核对为一份客户端 `SessionSnapshot.inbox` 展示状态：

- `@qilin-agent/agent/types`：新增 `AdmittingState`、`AdmittingWireState`、`InboxSettlement`，以及 `SessionProjectionMap` 上的 `admitting` 条目。`InboxState` 与 `InboxWireState` 保持纯粹的 `{ 'next-turn', 'next-step' }` 队列。
- `@qilin-agent/api-session-controller/client`：`PendingSubmissionPlacement` 从 `'transcript' | 'queued' | 'steering'` 改为 `'queued' | 'steering'`；`SessionSnapshot` 用 `readonly inbox: InboxDisplay`（`queue`、`admitting`、`steering`、`latestLocalChat`、`steeringId`、`hasUnsettled`，空常量 `EMPTY_INBOX_DISPLAY`）取代 `pendingSubmissions`，由 `Session` 从本地提交、Host 的 `inbox` 与 `admitting` 投影以及持久的 `user/message` 历史核对得到。
- `@qilin-agent/client-ui-chat/client`：`ChatFlowOwnerProps` 新增必填的 `readonly admittingInputs` 数组，渲染在 `RunningStatus` 和空开场轮次控件之前。

受影响范围：构造 `SessionSnapshot` 夹具、读取 `SessionSnapshot.pendingSubmissions`、按 `PendingSubmission.placement === 'transcript'` 分支，或实现自定义 `conversation.chat.flow` slot 渲染器的代码。

## 迁移

1. 在快照夹具中用 `inbox: EMPTY_INBOX_DISPLAY` 替换 `SessionSnapshot.pendingSubmissions`，删除检查 `submission.placement === 'transcript'` 的分支，直接读取 `session.inbox`（`queue`、`admitting`、`steering`、`hasUnsettled`），而不是把 `pendingSubmissions` 与 `useProjection('inbox')` 手工核对。
2. 更新自定义 `conversation.chat.flow` slot 渲染器，把 `props.admittingInputs` 渲染在运行状态与空开场轮次控件之前，并把 `props.pendingInputs` 保留在运行状态之后（省略 `props.admittingInputs` 仍能通过 `pnpm run typecheck`，因此要在第 3 步手工验证）。
3. 运行 `pnpm run typecheck`。在空闲且队列为空时发送一条 `queue` 提示词，确认同一个 Chat 气泡在准入与持久 `user/message` 交接期间保持存在，且不会闪现 QueueDock。在 Stop 后保留队列的情况下重复：新提示词在较早提示词运行期间保持可在 QueueDock 中编辑。
