---
kind: upgrade-guide
description: "QiLin keeps ctx.agentLoop.create() alongside ctx.agents.create(); no migration is required this round."
---

# Creating Agents in QiLin

English | [中文](guide.zh.md)

## Change

QiLin keeps both creation paths. `ctx.agentLoop.create(id, options, meta)` still creates or resumes an Agent and returns the `Agent` directly, and it also remains the registry's default factory (`ctx.agents.setFactory(this)`). `ctx.agents.create(options)` returns an `AgentHandle` owned by the calling context; access the Agent through `handle.agent`.

QiLin has not removed `ctx.agentLoop.create()`, so the upstream migration to `ctx.agents.create()` does not apply to this release. Plugin code and the agent-loop testkit that call `ctx.agentLoop.create()` keep working unchanged.

## Migration

Nothing to migrate in this release. Prefer `ctx.agents.create({ sessionId, agentOptions, meta })` for new code that only needs the handle and registry ownership, and keep `agentLoop` mounted either way, since it registers the default factory. A future release that removes the direct `AgentLoop.create` surface will carry its own guide.
