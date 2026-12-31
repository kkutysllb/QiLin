# Agent Note: Computer use 通过预设的 tool-cua 行挂载

Status: implemented

[English](2026-12-31-tool-cua-preset-mounting.md) | 中文

## Problem

原生 Computer use 提供方此前只要 Host 提供方处于活动状态，就会向每个 Agent 贡献其工具、操作说明与可选 skill。预设无法选择退出、无法选择暴露形态、也无法保存自己的选择，而 `cua-mcp` 还携带了独立的 `agentPreset` 选择器。QiLin 保留 `coding` 与 `standard` 预设，需要让 Computer use 成为按预设显式选择、并随预设修订变化的能力。

## Decision

`@qilin-agent/tool-cua` 是按预设挂载的插件；它在预设 `agent.cordis.yml` 中的行在该预设作用域内订阅 Host 可选的 `cuaTools` 服务。其 `config.exposedTool` 默认为 `cua_run_code`；在 `run_code` 中使用 `tools.cua` 的预设设为 `cua`；配置了 `agentPreset: false` 的提供方仍只提供 raw 调用。随附的 `coding` 与 `standard` 预设都以 `exposedTool: cua_run_code` 挂载该行。Computer use 服务改为 `cuaTools.mount(scope, exposedTool)`，`cua-mcp` 去掉其 `agentPreset` 配置，没有预设的 Agent 保留其既有工具。在 Host 上启用原生 Computer use 仍是独立的 profile 开关；卸载提供方会从每个预设撤回其贡献，而各预设已保存的选择保持不变。

## Alternatives considered

**保留 Host 级的全局工具贡献。** 每个 Agent 无论其预设是否需要都会得到该工具，已保存的预设清单也无法表达该选择；预设作用域挂载让每个预设拥有自己的工具列表与修订。

**把 `cua-mcp` 的 `agentPreset` 字段保留为选择器。** 这与预设自己的行列表重复，并把提供方侧的过滤混入预设组合；把选择移到预设的 `tool-cua` 行后只有一个所有者。

**除非禁用否则在每个预设中自动挂载该工具。** 自动挂载会让自定义预设与已保存插件清单措手不及，并会在没有明确预设修订的情况下让工具变为模型可见。

## Consequences

自定义预设与已保存的内置插件清单替换版本需要 `tool-cua` 行才能暴露 `cua_run_code` 或 `cua`；没有该行的预设不暴露 CUA 工具，而没有预设的 Agent 保留既有工具。由于只有活动的 Host 提供方会提供该工具，模型可见工具列表随平台变化；预设修订把变更与既有 Agent 隔离。包 README 与配置目录记录该行，测试覆盖预设作用域挂载、仅 raw 的提供方以及提供方卸载时的撤回。
