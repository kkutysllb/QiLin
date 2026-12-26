---
kind: upgrade-guide
description: "QiLin 把每个辅助请求的模型配置在发起它的插件上：模型标题插件各自声明提供方和模型，时间线报告使用推理等级配置，翻译保留自己的 provider 字段。"
---

# 配置辅助请求的模型

[English](guide.md) | 中文

## 变更

会话标题、时间线报告和模型翻译都会在对话之外各发一次模型请求。QiLin 把这些模型分别留在发起请求的插件上，改其中一个不会影响其他。

模型标题插件（`@qilin-agent/session-title-llm`、`@qilin-agent/session-title-first-prompt-llm`）在自己的配置上声明可选的 `provider` 和 `model` 一对字段；不写这一对时，标题请求使用会话的模型路由。时间线报告在 `@qilin-agent/experimental-timeline` 的配置上设置 `reportReasoningEffort`（以及 `reportMaxTokens`）。翻译留在 `@qilin-agent/experimental-translator`，其 `provider` 接受 `google`、`bing` 或 `deepseek-official`。

标题、报告或翻译请求会把对话内容发给它指定的提供方，这个提供方可以不同于对话使用的提供方，并按该提供方计费。辅助模型与主模型来自不同提供商时，仍遵循现有的[会话日志上传设置](../../../../packages/session/session-log-deepseek/README.zh.md)。如需关闭额外的日志上传，请将 `session-log-deepseek` 条目的 `config.enabled` 设为 `false`；任务输入和模型选择保持不变。

## 迁移

1. 要把标题换到其他模型，在 `cordis.patch.yml` 的标题插件条目上成对设置 `provider` 和 `model`；这两个字段成对出现且可选。要继续跟随会话的模型，删除这两个字段。
2. 要更换时间线报告的推理等级，在 `timeline-experimental` 条目上设置 `reportReasoningEffort`；省略时使用所选模型的默认值。模型不支持的显式等级会在发送前失败。
3. 要更换翻译提供方，把 `translator` 条目的 `provider` 设为 `google`、`bing` 或 `deepseek-official`。`googleEndpoint` 和 `bingEndpoint` 字段用于自建翻译端点，其余情况保持不动。
4. 每个补丁条目会替换目标行的整个配置。重启 profile，然后核对一次标题请求、一次时间线报告和一次翻译使用的提供方是否符合预期。
