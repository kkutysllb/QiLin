---
description: "QiLin 将每个辅助请求的模型移到共享 auxiliary-model 服务与逐任务偏好行上。"
kind: "upgrade-guide"
---

# 配置辅助请求模型

[English](guide.md) | 中文

## 变更

会话标题、时间线报告、翻译与自动审查会在会话之外发送模型请求。QiLin 现在通过共享的 `@qilin-agent/auxiliary-model` 服务解析这些路由：每个任务声明一个槽位，独立的 `auxiliary-model-<task>` 偏好行固定该任务的提供方、模型与推理力度。行内未指名路由时遵循任务声明的策略——会话标题、时间线报告与翻译以共享辅助模型支持的最低力度运行，自动审查跟随主模型。共享的 `auxiliary-model` 行选择共享模型（`Automatic` 依次尝试 DeepSeek API-key 候选 `deepseek-official` / `deepseek-flash`，再回退会话模型）、共享推理力度与候选顺序。凭据仍由 QiLin 现有的模型提供方设置与凭据存储管理。

辅助请求可能把会话内容发给与会话不同的提供方，费用记在该提供方。要让任务留在当前会话的提供方，请在任务行选择 `primary`。既有的[会话日志上传设置](../../../../packages/session/session-log-deepseek/README.zh.md)仍然适用。

## 迁移

1. 标题插件：移除 `session-title-first-prompt-llm`（及 all-prompts 变体）上的 `provider` 与 `model` 对；继续保留会以 `SESSION_TITLE_INVALID_CONFIG` 拒绝配置。改为在 `auxiliary-model-session-title` 行上设置 `model`。
2. 时间线：从 `experimental-timeline` 配置中移除 `reportReasoningEffort`；配置会拒绝该字段并指向槽位行。在 `auxiliary-model-timeline-report` 行上设置 `model` 与 `reasoningEffort`。
3. 自动审查：此前没有配置；任务现在默认跟随主模型，除非 `auxiliary-model-auto-review` 行另有指定。
4. 翻译：把 `translator` 与 `cot-translation` 条目 `provider` 字段中的 `deepseek-official` 替换为 `llm`；`bing` 与 `google` 保持不变。把 `translator` 字段 `deepseekTimeoutMs` 与 `deepseekMaxOutputTokens` 更名为 `llmTimeoutMs` 与 `llmMaxOutputTokens`；非默认的已废弃上限会阻止翻译器激活。`auxiliary-model-translation` 行固定模型翻译路由；未设置时模型翻译以共享辅助模型支持的最低力度运行。复用已付费翻译要求相同的提供方、模型、输出上限与显式力度。
5. 每个补丁条目会整体替换目标行配置。重启 profile 后，验证一次标题请求与一次时间线报告所用的提供方符合预期。
