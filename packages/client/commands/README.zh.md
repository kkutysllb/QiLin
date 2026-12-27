---
description: "自定义 Web 组合如何提供 ui-commands 实现的客户端命令服务定义。"
kind: "package-reference"
---

# @qilin-agent/client-commands

[English](README.md) | 中文

## 概述

`ctx.commandUi` 的 Service Definition：客户端命令与宿主命令装饰的注册、装饰、关闭与逐会话 picker 解析。仅加载它不会发布服务；[ui-commands](../ui-commands/README.zh.md) 是随附的 provider。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

业务包不依赖本包：它们通过既有的 inject 声明消费已挂载的 `ctx.commandUi`。只有自定义命令 provider 从 `@qilin-agent/client-commands/client` 继承 [CommandUi](src/client/index.ts)，实现 `dismiss` 与 `popupFor`，并在 `qilin.client.external` 中声明定义包。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

[CommandUi](src/client/index.ts) 持有 contribution 与 decoration 两个注册表。每次注册都挂在调用插件的 fiber 上，因此调用方的释放会交还名称。重复名称在注册表变更前抛错。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [ui-commands](../ui-commands/README.zh.md)——随附的 provider 与输入框菜单。
- [input-trigger](../input-trigger/README.zh.md)——`/` source 注册进的触发流水线。

-----

<a id="model-experience"></a>
## 模型体验

无，因为注册与关闭只填充客户端命令菜单，不改变任何模型请求。

#### KV Cache 影响

无。本包不组装模型请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- 该定义不暴露查询面：消费者通过自己的 remote 读取命令可用性。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
