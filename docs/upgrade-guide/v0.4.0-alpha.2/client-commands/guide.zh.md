---
kind: upgrade-guide
description: "客户端命令服务定义移入独立包；provider 从 @qilin-agent/client-commands 继承它。"
---

# 客户端命令服务定义

[English](guide.md) | 中文

## 变更

`ctx.commandUi` 的 Service Definition 从 `@qilin-agent/client-ui-commands` 移入新的 `@qilin-agent/client-commands`。仅加载定义包不会发布服务；`ui-commands` 是随附的 provider。自定义命令 provider 现在从 `@qilin-agent/client-commands/client` 继承 `CommandUi`，实现 `dismiss` 与 `popupFor`，并在 `qilin.client.external` 中声明 `@qilin-agent/client-commands/client`。

业务包继续通过 `inject: ['commandUi']` 消费已挂载的服务；其对 `CommandContribution`、`CommandDecoration`、`SelectOption` 等契约类型的导入改由定义包解析。旧 `@qilin-agent/client-ui-commands/client` 入口继续转发这些类型名，作为已弃用的兼容别名，将在 v0.4 升级窗口结束后移除。它的 `PopupSelectController` 与弹窗视图保持不变。

## 迁移

1. 仅类型的消费方：把契约类型的导入指向 `@qilin-agent/client-commands/client`，或在别名移除前继续使用旧说明符。
2. 自定义 provider：把 `extends Service` 的 provider 替换为从定义包继承 `CommandUi`，并声明对应的 `qilin.client.external` 行。
3. 挂载顺序：自定义组合需先加载定义再加载 provider；标准组合已经如此。
4. 加载带已注册客户端命令的组合，确认其菜单行与关闭行为与之前一致。
