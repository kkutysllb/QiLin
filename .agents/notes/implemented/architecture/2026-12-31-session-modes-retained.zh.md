# Agent Note: QiLin 保留现有会话模式

Status: implemented

[English](2026-12-31-session-modes-retained.md) | 中文

## Problem

上游 dsh-v0.4.1-alpha.1 让会话默认使用程序化工具调用，把 Standard 变为默认关闭的 Legacy 层级，隐藏 Minimal，移除内置 Creator 预设，并新增 `availability` 字段以及 Chat 与模式设置界面。QiLin 的产品分支依赖现有的 `coding` 与 `standard` 预设、其默认值以及现有选择器，采纳上游会话模式模型会改变每个 QiLin 分支的行为。

## Decision

QiLin 不采纳上游的会话模式默认化。内置预设仍为 `coding`（程序化工具调用呈现加运行时编写，对应上游的 `ptc`）与 `standard`（原生工具 schema）；`coding` 保持新会话的默认值，两个预设在选择器中保持可见。预设不新增 `availability` 字段，QiLin 不新增 Chat 模式预设、不设 Legacy 层级、不隐藏 Minimal、不提供模式设置页，也不移除 Creator 预设。已保存的用户默认值、新建会话 chip 以及 KCoder/KStock/KToon/KSrw/lingshu 分支保持既有行为。上游会话模式可用性笔记中的 Chat 导入检测投影（`hasDeepSeekChatHistory`）也不新增：没有任何 Chat 预设或模式选择界面读取会话历史的导入标记。

QiLin 仅采纳本版本中与预设相关的两项改动：`ctx.agentPresets.select(agent, id)` 取代 `recompose`，按 Agent 串行化变更、检查 Session 锁、记录 `agent-preset/selected`，并以 `agent-preset/locked` 拒绝；两个内置预设在 `exposedTool: cua_run_code` 下挂载 `@qilin-agent/tool-cua`，使原生 Computer use 按预设选择性启用。Computer use 挂载的决定记录在 [tool-cua 预设挂载笔记](../feature/2026-12-31-tool-cua-preset-mounting.zh.md)中，产品差异在升级指南中保持记录。

## Alternatives considered

**采纳上游的会话模式默认化。** 它会改变默认预设、把 `standard` 藏到 Legacy 下，并破坏产品分支的已保存默认值与选择器，而对 QiLin 用户没有收益。

**只采纳 `availability` 字段与 Chat 模式。** 部分采纳会引入没有当前 QiLin 消费方的界面与预设语义，并且仍需长期裁剪上游差异。

**保留 `agentPresets.recompose`。** 它在切换绑定时不检查 Session 锁也不记录选择，使活动 Agent 可能在一轮中途不一致地切换。

## Consequences

每次对齐都需要有意识地人工裁剪上游预设相关改动，并作为产品差异记录在升级指南与本笔记中。既有的[按会话预设决定](2026-08-03-per-session-agent-presets.zh.md)与[预设之后的宿主平面归属](2026-08-10-host-plane-ownership-after-presets.zh.md)笔记继续拥有预设组合的权威。测试钉住默认 `coding` 预设、可见的 `standard` 预设，以及上游模式默认化字段的缺失。
