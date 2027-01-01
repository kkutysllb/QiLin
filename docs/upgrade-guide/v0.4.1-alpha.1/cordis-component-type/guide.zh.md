---
kind: upgrade-guide
description: "Cordis 将 Plugin 类型与命名空间更名为 Component，QiLin 不附带 Cordis IM core 包。"
---

# Cordis Component 类型

[English](guide.md) | 中文

## 变更

`@qilin-agent/kylin` 将原先导出的 `Plugin` 更名为 `Component`。命名空间成员名称不变：`Component.Function`、`Component.Constructor`、`Component.Object`、`Component.Base`、`Component.Transform` 和 `Component.Runtime` 分别取代对应的 `Plugin.*` 类型。`Plugin` 不再导出。此次类型更名不影响 `ctx.use()` 和已弃用的 `ctx.plugin()` 别名。

受影响的是导入 Cordis 入口类型，或用 `Plugin` 或 `Plugin.*` 标注插件值的 TypeScript 使用方。

QiLin 不附带 Cordis IM core，因此没有需要迁移的 JSX `Component` 重新导出；此前使用该导出的插件应从自己的 JSX 运行时包获取 JSX `Component` 类型。

## 迁移

1. 将 `import type { Plugin } from '@qilin-agent/kylin'` 改为 `import type { Component } from '@qilin-agent/kylin'`。
2. 将 `Plugin.Object<Config>` 和 `Plugin.Runtime` 等限定类型改为 `Component.Object<Config>` 和 `Component.Runtime`。
3. 此前从 Cordis IM core 包导入 JSX `Component` 类型的插件，应改为从自己的 JSX 运行时包导入；QiLin 不提供 Cordis IM core peer。
4. 运行类型检查。无需修改运行时或配置。
