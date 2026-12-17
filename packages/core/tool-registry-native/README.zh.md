---
description: "原生工具注册兼容行；QiLin 共享 ToolRuntime 已直接暴露按作用域的工具。"
kind: "package-reference"
---

# @qilin-agent/tool-registry-native

[English](README.md) | 中文

## 摘要

本包保留组合中挂载原生工具注册表时使用的行。在 QiLin 中，共享 ToolRuntime 直接提供按作用域的工具，因此本插件不单独提供根注册表，也不持有状态。

## 目录

- [使用本包](#use-this-package)
- [Model Experience](#model-experience)
- [已知限制与延后工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

当组合中需要原生工具注册行时挂载：

```yaml
- name: '@qilin-agent/tool-registry-native'
```

本行注入 `tools`，不执行其他操作。

## Model Experience

无；此兼容行不注册提示词、工具或模型可见输出。

#### KV Cache effect

无。

## 已知限制与延后工作

<a id="known-limitations-and-deferred-work"></a>

- **仅兼容用途** — 本包是兼容性空操作；QiLin 的 ToolRuntime 拥有工具注册与分发。

<a id="dev-note"></a>
### Dev Note

<details>
<summary>维护者工作上下文 —— 点击展开</summary>

无。

</details>
