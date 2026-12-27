---
kind: upgrade-guide
description: "QiLin 保留 coding-runtime 的三种执行模式及其配置；上游 scoped-repl 收敛对本版本不适用。"
---

# Node coding-runtime 模式收敛在 QiLin 延期

[English](guide.md) | 中文

## 变更

QiLin 保留 `@qilin-agent/coding-runtime-node` 的三种执行模式：`executionMode: 'per-call'`（默认，全新 async 函数体）、`'persistent-in-memory'`（每个 owner 一个 REPL）与 `'vm-script'`。`scriptPersistence` 仍是 vm-script 选项，`replScoped` 仍是 persistent-in-memory 选项；`@qilin-agent/coding-runtime-node/configuration` 仍导出解析器，`CuaAccess.ptcConfiguration()` 仍返回 `{ persistent, writable }`，`enablePersistentPtc()` 仍更新配置状态。

QiLin 尚未采用上游收敛到单一严格 `scoped-repl` 求值器的做法，因此上游迁移步骤——删除 `executionMode`、`scriptPersistence`、`replScoped` 与 configuration 模块——对本版本不适用。QiLin 没有移除任何接口，本轮无需改写。校验已强制执行的兼容约束保持不变：`scriptPersistence` 需要 `vm-script`，`replScoped` 需要 `persistent-in-memory`，`per-call` 不支持 `disableNodeApi`。

## 迁移

本版本无需迁移。保留现有 `standaloneRunCode.runtime` 条目、对 `@qilin-agent/coding-runtime-node/configuration` 的导入，以及使用顶层 `return` 的 `per-call` 程序体。未来采用 scoped-repl 收敛的版本会附带自己的指南。
