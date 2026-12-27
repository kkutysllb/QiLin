---
kind: upgrade-guide
description: "QiLin 保留 ctx.agentLoop.create() 与 ctx.agents.create() 两条路径；本轮无需迁移。"
---

# QiLin 中的 Agent 创建

[English](guide.md) | 中文

## 变更

QiLin 保留两条创建路径。`ctx.agentLoop.create(id, options, meta)` 仍创建或恢复 Agent 并直接返回 `Agent`，它同时仍是注册表的默认工厂（`ctx.agents.setFactory(this)`）。`ctx.agents.create(options)` 返回由调用上下文持有的 `AgentHandle`；通过 `handle.agent` 访问 Agent。

QiLin 没有移除 `ctx.agentLoop.create()`，因此上游迁移到 `ctx.agents.create()` 的步骤对本版本不适用。调用 `ctx.agentLoop.create()` 的插件代码与 agent-loop testkit 保持原样可用。

## 迁移

本版本无需迁移。只需 handle 与注册表持有的新代码建议用 `ctx.agents.create({ sessionId, agentOptions, meta })`；无论哪种方式都保持挂载 `agentLoop`，因为它注册默认工厂。未来移除 `AgentLoop.create` 直接创建面的版本会附带自己的指南。
