---
kind: upgrade-guide
description: "QiLin 保留现有会话模式：coding 与 standard 预设、默认值与选择器均不变。"
---

# QiLin 保留现有会话模式

[English](guide.md) | 中文

## 变更

QiLin 不采纳上游的会话模式默认化，也不移除内置的 Creator 预设。QiLin 的内置预设仍是 `coding`（程序化工具调用呈现加运行时编写）与 `standard`（原生工具 schema）；`coding` 是新会话的默认值，两个预设在选择器中均保持可见。QiLin 不引入 `availability` 预设字段、不新增 Chat 模式预设、不分 Legacy 层级，也不提供会话模式设置页。已保存的用户默认值与新建会话 chip 保持既有行为。

QiLin 采纳了本版本中与预设相关的两项改动：`ctx.agentPresets.select` 取代 `recompose`（见[预设选择指南](../agent-preset-select/guide.zh.md)），两个内置预设都以 `exposedTool: cua_run_code` 挂载 `@qilin-agent/tool-cua`（见[Computer use 预设指南](../cua-preset-tools/guide.zh.md)）。无头模式对新任务与续跑任务本就默认 `run_code`，并提供 `apps/cli/config/examples/native.patch.yml` 以取得单个工具结果。

## 迁移

1. 无需迁移会话模式。会话与计划任务保留其记录的预设 ID，选择器继续列出 `coding` 与 `standard`。
2. 如果自定义预设或已保存的插件清单需要原生 Computer use，按[Computer use 预设指南](../cua-preset-tools/guide.zh.md)添加 `tool-cua` 行。没有该行的预设不会收到 CUA 工具。
3. 如果自定义插件调用 `agentPresets.recompose`，按[预设选择指南](../agent-preset-select/guide.zh.md)改用 `agentPresets.select`。
4. 检查读取 `tool_result.error.code` 的无头自动化：程序化默认值仍为 `run_code`，Auto 错误码列在[自动审查指南](../auto-review-response-review/guide.zh.md)中。
