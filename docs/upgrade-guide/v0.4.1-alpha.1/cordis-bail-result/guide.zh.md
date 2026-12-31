---
kind: upgrade-guide
description: "Cordis 的 bail 与 serial 分发现在遇到 false 监听器结果即终止，isBailed 导出已移除。"
---

# Cordis bail 分发遇到 false 即终止

[English](guide.md) | 中文

## 变更

`ctx.bail()` 与 `ctx.serial()` 在第一个既不是 `null` 也不是 `undefined` 的监听器结果处终止。返回 `false` 的监听器现在会提前终止分发：后续监听器不再运行，分发返回 `false`。此前 `false` 表示「继续」，只有其他非空值才触发终止。导出的 `isBailed()` 辅助函数已移除。监听 bail 或 serial 事件、或导入过 `isBailed` 的插件会受影响。

## 迁移

1. 在 bail 或 serial 事件监听器中，如果下一个监听器仍必须运行，返回 `null` 或 `undefined`，不要返回 `false`。有意终止分发的监听器可以继续返回 `false`。
2. 将在 `@qilin-agent/kylin` 中导入的 `isBailed` 替换为 `@qilin-agent/cosmokit` 的 `isNullable`，并在原条件处取反。
3. 对插件做类型检查，并分发每个受影响事件。确认返回 `null` 或 `undefined` 的监听器会到达下一个监听器，而 `false` 会终止调用链并成为返回值。
