---
description: "配置共享辅助模型，以及标题、报告、翻译与审查请求各自独立的模型与推理力度覆盖。"
kind: "package-reference"
---

# @qilin-agent/auxiliary-model

[English](README.md) | 中文

## 概述

辅助任务——会话标题、时间线报告、翻译与自动审查——在会话之外发送模型请求。本服务通过 `AuxiliaryModel.bindSlot` 收集每个任务的声明，经 `auxiliary-model/changed` 公布活动任务，并从独立的 `auxiliary-model-<task>` 偏好行解析每个请求的提供方、模型与推理力度；该行缺失时回退到任务声明的策略（`primary` 或共享辅助模型）。

## 目录

- [使用本包](#use-this-package)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

基础包挂载共享的 `auxiliary-model` 行和每个内置任务一行 `auxiliary-model-<task>` 槽位行（`session-title`、`timeline-report`、`translation`、`auto-review`），即使所属插件被禁用也保留，保存的偏好因此能穿越插件更新。槽位行接受 `model`（`primary`、`auxiliary` 或提供方/模型对）与 `reasoningEffort`；省略的字段遵循任务声明的策略。共享行的 `Automatic` 依次尝试 `candidates`——默认 DeepSeek API-key 路由（`deepseek-official` / `deepseek-flash`）——再回退调用方的主模型。凭据仍由 QiLin 现有的模型提供方设置与凭据存储管理；本包不引入账号或遥测依赖。

槽位在每次操作开始时解析一次确切路由，不继承会话的采样控制；调用方用 `llm.prepareCall(route, signal, selection.configure)` 准备调用，不支持的显式推理力度会在分发前拒绝。`defaultEffort: 'lowest'` 的任务使用所选模型声明的最低力度；`inherit` 任务采用共享辅助力度。发现失败或缺少主模型抛出 `AuxiliaryModelError`（`AUXILIARY_MODEL_UNAVAILABLE`）；重复或冲突的声明抛出 `AUXILIARY_TASK_CONFLICT`。

<a id="model-experience"></a>
## 模型体验

### 辅助请求

#### 模型看到什么

只有调用方自己的提示与消息。辅助路由可以不同于会话提供方，费用记在该提供方；会话日志中的请求记录写明经 `llm.prepareCall` 准备的确切路由。

#### Token 影响

每个辅助请求都是调用方设上限的独立补全；共享模型的选择不改变会话的 token 记账。

#### KV Cache 影响

辅助请求与会话缓存不共享前缀。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与延期工作

- **可用性由提供方负责** — 选择路由不会校验凭据、配额或具体模型支持；请求准备与提供方负责这些检查。
- **回退需要调用方上下文** — 解析器无法从 Session 推断主模型；任务跟随主模型或回退到主模型时，调用方必须提供它。

<a id="dev-note"></a>
### 开发备注

QiLin 在调用准备之外解析模型元数据，因此 `AuxiliarySelection.configure` 在 `prepareCall` 内接收来自 `llm.resolveModelInfo` 的 `LlmResolvedModelInfo`，与上游的组合点一致而无需二次解析。
