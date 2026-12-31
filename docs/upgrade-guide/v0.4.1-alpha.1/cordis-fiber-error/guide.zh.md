---
kind: upgrade-guide
description: "Cordis 把 CordisError 改名为 FiberError，把 INACTIVE_EFFECT 拆为 NOT_LIVE 与 DISPOSED，并保留一个兼容窗口的已废弃 CordisError 别名。"
---

# Cordis 生命周期错误使用 FiberError

[English](guide.md) | 中文

## 变更

导出的 `CordisError` 类现在是 `FiberError`。它保留稳定的 `code` 与可选消息覆盖，新增跨副本的 `FiberError.is(error)` 品牌检查，并用 `FiberError.messages` 提供默认消息。`INACTIVE_EFFECT` 错误码拆为两种：需要活动 fiber 的操作（注册作用、监听器或任务，以及 `assertLive()`）抛出 `NOT_LIVE`；需要 fiber 尚未永久 dispose 的操作（`restart()`、`update()` 与 `ctx.schedule.submit()`）抛出 `DISPOSED`。QiLin 没有 `fiber.settle()` API，也不会发出上游的 `PENDING` 错误码。

QiLin 还在一个兼容窗口内把已废弃的 `CordisError` 导出为 `FiberError` 的值别名，使构造、捕获或品牌检查 `CordisError` 的既有 DSH 时代插件能继续针对新的 `NOT_LIVE` 与 `DISPOSED` 错误码工作。该别名会在首次放弃旧版 rc.1 插件兼容的发布之后移除（与旧版 `timer` 服务别名期限相同）。

## 迁移

1. 把导入与检查的 `CordisError` 替换为 `FiberError`。对可能跨不同 Cordis 副本的错误，使用 `FiberError.is(error)` 而不是 `instanceof`。新代码不要依赖 `CordisError` 别名。
2. 替换对 `INACTIVE_EFFECT` 的处理。回调与卸载或待启动竞争时捕获 `NOT_LIVE`；`restart()`、`update()` 或 `ctx.schedule.submit()` 指向已永久 dispose 的 fiber 时捕获 `DISPOSED`。此前忽略任意生命周期错误的代码应同时匹配这两个错误码。
3. 对插件做类型检查并走一遍其 dispose 路径。非活动的 fiber 在注册新作用时抛出 `NOT_LIVE`；`fiber.isDisposed` 为 true 时 `restart()` 抛出 `DISPOSED`。确认默认消息现在是 `fiber is not live` 与 `fiber has been disposed`。
