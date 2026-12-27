---
kind: upgrade-guide
description: "timer 服务键现在是 `std:timer`；注入 `timer` 的插件仍会通过过渡别名解析，`ctx.std.timer` 是类型化读取。"
---

# Timer 服务迁移到 `std:timer`

[English](guide.md) | 中文

## 变更

QiLin 将随仓库收录的 Cordis 服务移入 `std` 命名空间。收录的 Timer 服务（`@qilin-agent/kylin-plugin-timer`，位于 `vendor/timer/`）现在注册 `std:timer`：通过 `ctx.std.timer`（或 `ctx.get('std:timer')`）读取，且 `Context` 接口声明的是 `std:timer`，不是 `timer`。timer helper `ctx.timeout()`、`ctx.interval()`、`ctx.throttle()` 和 `ctx.debounce()`，以及已弃用的 `ctx.setTimeout()` / `ctx.setInterval()` 别名仍混入 `ctx`，但调用插件必须注入 `std:timer`。

QiLin 保留旧 `timer` 服务键作为有限过渡别名（V29）：Cordis 会把 `timer` 归一化为 `std:timer`，因此声明 `inject: ['timer']` 的插件仍会激活，`ctx.timer` 在运行时仍能解析。新代码必须使用 `std:timer`，别名只服务于这次过渡。

扩展宿主沙箱与动态插件守卫强制要求注入：timer helper 只在插件声明 `std:timer` 时解析，Node 定时器会被拒绝，并提示 `inject: ['std:timer']`。

## 迁移

1. 在所有 `inject` 数组、`ctx.inject()` 列表以及 `ctx.get()` / `ctx.provide()` / `ctx.isolate()` / `ctx.intercept()` 调用中，把 `timer` 改为 `std:timer`。
   ```diff
   - export const inject = ['timer']
   + export const inject = ['std:timer']
   ```
2. 把直接读取 `ctx.timer` 改为 `ctx.std.timer`（或 `ctx.get('std:timer')`）。混入的 helper 方法名称不变；消费插件调用前声明 `inject: ['std:timer']`。
3. 如果配置或测试夹具直接写 timer 服务名，按同样方式更新服务键；Loader 行的 `id` 可以继续使用 `timer`。
4. 确认插件源码声明 `inject: ['std:timer']`，再加载插件并验证 timeout 与 interval helper 正常工作；类型检查现在也会拒绝 `ctx.timer` 属性读取。
