---
kind: upgrade-guide
description: "Cordis 废弃可空的 fiber.uid 与 assertActive()，把新注册限制在活动 fiber 上，并把 runtime.fibers 改为 Set。"
---

# Cordis fiber 身份与活动状态

[English](guide.md) | 中文

## 变更

使用 `@qilin-agent/kylin` 的插件不应再把 `fiber.uid` 同时用于身份判断和 dispose 判断。只读的 `fiber.id` 在 dispose 之后仍保持数字不变。已废弃的 `fiber.uid` getter 仍保留以作兼容：dispose 开始后返回 `null`，否则返回 `fiber.id`。`fiber.assertLive()` 取代 `fiber.assertActive()`，检查生命周期状态而不是 dispose 标志；已废弃的 `fiber.assertActive()` 保留为 `fiber.assertLive()` 的别名。在 `LOADING` 与 `ACTIVE` 之外注册作用、监听器或子插件会抛出 `FiberError('NOT_LIVE')`，即使该 fiber 尚未 dispose 也是如此；对已永久 dispose 的 fiber 调用 `restart()` 与 `update()` 会抛出 `FiberError('DISPOSED')`。`runtime.fibers` 现在是 `Set<Fiber>`，不再是 `DisposableList<Fiber>`。

## 迁移

1. 身份判断使用 `fiber.id`，旧的 `fiber.uid === null` 判断改用 `fiber.isDisposed`。需要等待清理完成时，await `fiber.dispose()`。
2. 注册工作前检查 `fiber.isLive`，或调用 `fiber.assertLive()` 在失败时抛出异常。不要用 `!fiber.isDisposed` 代替：pending fiber 不是活动 fiber，而正在加载的 fiber 在 dispose 开始后仍可能处于活动状态。服务可用性（仅 `ACTIVE`）检查 `fiber.isReady`。
3. 把 `runtime.fibers.length` 替换为 `runtime.fibers.size`，把按下标访问改为迭代。既有的 `for...of` 循环仍然有效。
4. 如果此前用 `fiber.uid !== null` 保护 `ctx.schedule.submit()`，改用 `!fiber.isDisposed`，而不是 `fiber.isLive`。提交不注册作用，调用方为重启而卸载期间仍允许提交。
5. 对插件做类型检查，然后重启并 dispose 它。确认同一个 fiber 保持其 ID，且 `UNLOADING` 期间到达的回调不会注册新工作。
