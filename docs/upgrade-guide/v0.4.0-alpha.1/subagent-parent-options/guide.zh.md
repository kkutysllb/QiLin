---
kind: upgrade-guide
description: "subagent 包不再导出 parentAgentOptionsForDelegation；请从会话请求头读取父 Agent 路由，并使用导出的子 Agent 配置辅助函数。"
---

# 替换 `parentAgentOptionsForDelegation`

[English](guide.md) | 中文

## 变更

`@qilin-agent/subagent` 不再导出 `parentAgentOptionsForDelegation`。需要读取父 Agent 模型路由或准备本地子 Agent 配置的插件，可以使用会话请求头和包内导出的辅助函数。

## 迁移

1. 移除 `parentAgentOptionsForDelegation` 的导入。通过 `parent.session.requestHeader()?.config` 获取当前提供方、模型和可选的推理强度；父 Agent 发出第一次请求之前该值为 `undefined`，此时路由由 `parent.options` 上的创建选项持有。通过 `parent.options.maxTokens` 读取输出上限。
2. 准备本地子 Agent 配置时，使用同一包的 `resolveChildAgentOptions(parent, requested, childDepth)`。将 `resolveChildDepth(parent, maxDepth)` 的返回值作为委派深度传入。
3. 对插件运行类型检查。在父 Agent 发出下一次请求前切换模型，验证未指定覆盖值的新子 Agent 会继承该模型和父 Agent 的输出上限。
