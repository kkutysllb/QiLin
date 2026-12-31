---
kind: upgrade-guide
description: "调用 agentPresets.recompose 的 Host 插件必须改用 agentPresets.select。"
---

# 使用 `agentPresets.select` 切换运行中 Agent 的 preset

[English](guide.md) | 中文

## 变更

Host 服务不再公开 `ctx.agentPresets.recompose(agent.ctx, id)`。该方法在切换绑定时既不检查 Session 是否允许切换，也不记录这次选择。`select` 按 Agent 串行化变更，检查 Session 锁，把每次变更记录为 `agent-preset/selected`，并在 Session 无法切换时以 `agent-preset/locked` 拒绝。返回值为解析后的 preset ID 字符串。

## 迁移

1. 把 `await ctx.agentPresets.recompose(agent.ctx, id)` 替换为 `await ctx.agentPresets.select(agent, id)`。返回值为解析后的 preset ID 字符串。移除单独追加的 `agent-preset/selected`。Agent 设置阶段继续使用 `mount(agentCtx, id)`。
2. 当轮次正在运行，或已有轮次在已记录的 preset 下开始时，处理 `agent-preset/locked`。
3. 把空白 Session 切换到另一个 preset。确认 `ctx.agentPresets.composedPreset(agent.ctx)` 与返回的 ID 一致，且 Session 日志中新增了一条 `agent-preset/selected` 事件。
