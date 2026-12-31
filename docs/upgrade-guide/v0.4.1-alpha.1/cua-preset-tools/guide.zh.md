---
kind: upgrade-guide
description: "自定义 Agent preset 与已保存的插件清单需要显式添加 tool-cua 行才能使用原生 Computer use。"
---

# 在 Agent preset 中启用 Computer use

[English](guide.md) | 中文

## 变更

原生提供方此前会为每个 Agent 添加一个工具与操作说明。现在，只有挂载了 `@qilin-agent/tool-cua` 的 preset 才会收到该工具、说明与可选的 `computer-use` skill。这会影响自定义 preset 与已保存的内置插件清单替换版本。QiLin 随附的 `coding` 与 `standard` 预设都以 `exposedTool: cua_run_code` 挂载该行；`coding` 与 `standard` 仍是两个内置预设，默认值与选择器保持不变。没有 preset 的 Agent 保留其既有工具。

## 迁移

1. 在 profile 的 `cordis.patch.yml` 或 preset 的 `agent.cordis.yml` 中，把下面这一行加入 preset 的行列表。要为该 preset 禁用 Computer use，省略该行，或在 `name` 旁设置 `disabled: true`。

   ```yaml
   - id: tool-cua
     name: '@qilin-agent/tool-cua'
     config:
       exposedTool: cua_run_code
   ```

2. 对在 `run_code` 中使用 `tools.cua` 的 preset，把 `exposedTool` 改为 `cua`。把任何自定义的 raw preset 选择从原生提供方的 `agentPreset` 字段移到这一行。配置了 `agentPreset: false` 的提供方仍然只提供 raw 调用。
3. 在 Host 上启用 Computer use，并在每个受影响的 preset 中启动新会话。检查模型的工具列表或 `run_code` 内的绑定。没有该行的 preset 不应拥有任何 CUA 工具。
