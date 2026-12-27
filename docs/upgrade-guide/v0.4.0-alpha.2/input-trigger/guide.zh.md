---
kind: upgrade-guide
description: "自定义 Web 组合需要在候选菜单之外挂载输入触发服务。"
---

# 输入触发服务和菜单

[English](guide.md) | 中文

## 变更

`@qilin-agent/client-ui-input-trigger` 显示候选菜单，不再提供 `inputTriggers`。引擎——触发器检测、候选来源与逐会话 pick 路由——移入新的 `@qilin-agent/client-input-trigger`，标准 Web 组合已挂载它。

旧包的 `/client` 入口继续为第三方插件转发触发器类型；该兼容别名已弃用，将在 v0.4 升级窗口结束后移除。运行时值（`InputTriggerService`、`InputTriggerController`）只能从新包获取。

## 迁移

1. 如果自定义组合直接挂载菜单，请同时挂载 `@qilin-agent/client-input-trigger`。
2. 从 `@qilin-agent/client-input-trigger/client` 导入 `InputTriggerService`、`InputTriggerController` 及触发器类型的运行时值。
3. 仅类型的导入在别名移除前可继续使用旧的 `@qilin-agent/client-ui-input-trigger/client` 说明符。
4. 启用命令后，在输入框中键入 `/`，确认出现候选项。
