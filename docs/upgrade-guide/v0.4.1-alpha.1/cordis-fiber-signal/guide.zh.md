---
kind: upgrade-guide
description: "在 fiber 活动时取得的 Cordis fiber 信号会在 fiber 开始卸载时同步中止，且中止监听器不得改变 fiber 的状态。"
---

# Cordis fiber 信号时序

[English](guide.md) | 中文

## 变更

使用 `@qilin-agent/kylin` 的插件会观察到 `fiber.signal` 的行为变化。fiber 活动时取得的信号现在会在 fiber 进入 `UNLOADING` 时同步中止，发生在 `internal/status` 通知之前，而不是状态转换后一个微任务才中止。状态转换后重新读取 `fiber.signal` 本来就返回已中止的信号，因此只有保留下来的信号引用会受影响。仍处于 `LOADING` 的 fiber 在重启或 dispose 开始后保持 `LOADING`，其信号直到加载完成、fiber 进入 `UNLOADING` 时才中止。中止监听器现在运行在状态转换内部，不得改变 fiber 的状态，例如调用 `fiber.restart()` 或 `fiber.dispose()`。

## 迁移

1. 中止监听器只做不改变 fiber 状态的清理；把任何 `fiber.restart()` 或 `fiber.dispose()` 调用从监听器移到拥有该 fiber 生命周期的代码路径。
2. 移除在活动 fiber 开始卸载后先等待微任务或 `abort` 事件、再读取保留的 `signal.aborted` 的绕过写法。
3. 对一个活动插件保留 `const signal = fiber.signal`，然后重启或 dispose 它，确认调用刚开始后 `signal.aborted` 即为 `true`，而下一次执行收到一个未中止的新信号。加载期间的重启或 dispose 仍然只在加载完成后才中止信号。
