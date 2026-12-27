---
kind: upgrade-guide
description: "Remote 连接上的会话内容搜索只有流式 session/searchStream 端点，带 archived、expanded、seen 与 continuation 选项。"
---

# 会话内容搜索改为 `session/searchStream` 流式端点

[English](guide.md) | 中文

## 变更

Remote 连接上的会话内容搜索只在流式端点 `session/searchStream` 上运行，通过 `ctx.remote.session.searchStream(request, signal)` 调用。QiLin 的 Session 控制器没有一元 `session/search` 端点。流按索引排序发送 `matches` 批次，最后是一个携带 `hasMore`、`available` 与 `complete` 的 `done` 帧（`complete` 为 false 时还带覆盖 `progress` 状态）。

请求接受 `archived`（`exclude`、`include` 或 `only`；默认 `exclude`）、请求扩展窗口的 `expanded`（上限为控制器的 `searchExpandedLimit`，默认 `100`）、要排除的 `seen` 会话 id，以及从先前帧继续的 `continuation`。侧边栏内容搜索通过客户端的 `sessions.searchStream` 消费同一端点。

## 迁移

1. 把脚本或手工调用的一元搜索替换为迭代 `ctx.remote.session.searchStream({ query, archived: 'include' }, signal)`。从每个 `matches` 帧收集 `items`，从最后的 `done` 帧读取 `hasMore`、`available` 与 `complete`。省略 `archived` 则不含已归档会话。
2. 只在需要超过首页结果时传 `expanded: true`；后续窗口使用 `seen` 与 `continuation`。
3. 运行一次搜索确认迁移：流以 `done` 帧结束，侧边栏显示流式高亮匹配。
