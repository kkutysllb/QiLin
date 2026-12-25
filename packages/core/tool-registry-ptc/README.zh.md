---
description: "把 agent preset 的工具呈现为生成式 coding SDK 的直接注册表行。"
kind: "package-reference"
---

# @qilin-agent/tool-registry-ptc

[English](README.md) | 中文

## 概述

本包是 agent preset 直接声明在插件列表里的 coding 工具注册表行。它在自己的作用域内等待宿主的 coding runtime，然后把共享注册表呈现为生成的 coding SDK（`run_code` 加 `tools:sdk` 段），因此 coding preset 不需要选择器行，也没有 `config.mode`。

## 目录

- [使用本包](#use-this-package)
- [模型体验](#model-experience)
- [已知限制与暂缓工作](#known-limitations-and-deferred-work)
- [维护者备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在 agent preset 的插件列表里直接声明本行——不要从另一个插件内部挂载：

```yaml
- id: tool-registry-ptc
  name: '@qilin-agent/tool-registry-ptc'
```

本行不接受配置。它注入 `tools`，等待 `codingRuntime`，然后为挂载作用域调用 `ctx.tools.presentAs('coding')`。在未组合 coding runtime 的部署里声明本行的 preset 会在挂载时失败，并记录在 preset 的激活审计里。想要 native 默认呈现的 preset 不声明任何注册表行；惰性的 [`@qilin-agent/tool-registry-native`](../tool-registry-native/README.zh.md) 行仍供显式点名的组合使用。

<a id="model-experience"></a>
## 模型体验

间接地，通过 `ctx.tools.presentAs('coding')`：本行使共享工具注册表向覆盖的 agent 呈现 `run_code` 与生成的 `tools:sdk` SDK 段；该呈现及其文本由 [tools 包](../tools/README.zh.md) 拥有。

#### KV Cache 效应

间接且呈替换形：本行自身不追加任何内容。一个作用域在 native 与 coding 呈现之间切换会替换请求之间模型可见的工具面，使这些请求共享的前缀失效。保持单一呈现的会话保留其前缀。

## 已知限制与暂缓工作

<a id="known-limitations-and-deferred-work"></a>

<a id="known-limitations-and-deferred-work"></a>

- **每个作用域一种呈现** — 本行与同一作用域上的其他呈现声明互斥；冲突的 `presentAs` 按注册表自身规则显式失败。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作背景——点击展开</summary>

本行照搬已弃用选择器的 coding 分支，但去掉 `config.mode` 联合类型：包名现在承载选择，`mode` 因此消失。等待保留在 `apply` 内（而不是放进 `inject`），这样未组合 coding runtime 的 native 部署仍能挂载惰性的 native 行。

</details>
