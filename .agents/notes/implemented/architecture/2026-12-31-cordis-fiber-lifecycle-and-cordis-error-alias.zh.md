# Agent Note: Cordis fiber 生命周期 API 与 CordisError 兼容别名

Status: implemented

[English](2026-12-31-cordis-fiber-lifecycle-and-cordis-error-alias.md) | 中文

## Problem

内置的 Cordis 框架把插件挂载改为 `ctx.use()`，用 `FiberError` 与 `NOT_LIVE`/`DISPOSED` 错误码取代 `CordisError`/`INACTIVE_EFFECT`，公开 `fiber.id`/`isLive`/`isReady`/`isDisposed`，让 bail 与 serial 分发遇到 `false` 即终止，同步中止保留的信号引用，并把 `runtime.fibers` 改为 `Set`。alpha.2 的 vendor 线路（Cordis 4.3.1-alpha.3）新增带 `settle()`/`snapshot` 与失败值的 thenable fiber，把组件类型命名为 `Component`/`ComponentRegistry`，用符号宿主取代实例上的 `ctx.registry`/`ctx.reflect`，并调整 `ctx.get()` 的可见性。读取 `fiber.state`、依赖 `uid`、把 `false` 当作「继续」或把裸 `ctx.use()` 的 await 结果当作 fiber 的生产代码会在新生命周期下静默失效，而兼容窗口内的已安装第三方插件仍会导入 `CordisError`、`Plugin` 以及已废弃的 `ctx.plugin`/`uid`/`assertActive`/`ctx.reflect`/`ctx.registry` 名称。

## Decision

QiLin 同步上游 `dsh-v0.4.1-alpha.2` 的 vendor 树（Cordis 4.3.1-alpha.3 线路），重新套用 V2/V17/V28/V29 本地修改，并新增 V30：在 `vendor/cordis/src/fiber.ts` 导出指向 `FiberError` 的已废弃 `CordisError` 值别名，保留一个兼容窗口。兼容窗口同时保留上游 P23 记录的已废弃 `ctx.reflect`/`ctx.registry` 别名与 V29 的 `timer` 服务别名；三者都在首次放弃旧版 rc.1 插件兼容的发布之后移除，移除条件与本地修改日志由 [vendor/README.md](../../../../vendor/README.md) 拥有。生产源码使用 `Component`/`ComponentRegistry`、`ctx[Context.services]`/`ctx[Context.components]`、`await fiber` 或 `fiber.settle()`/`snapshot`、不带第二 strict 参数的 `ctx.get(name)`、`FiberError`、`fiber.id` 以及 `isLive`/`isReady`/`isDisposed` getter；`@qilin-agent/cosmokit` 的 `isBailed()` 替换为 `isNullable`。bail 与 serial 监听器返回 `undefined` 或 `null` 表示继续，只有返回 `false` 才终止。中止监听器只做清理而不改变 fiber 状态；`fiber.signal` 在 fiber 进入 `UNLOADING` 时同步中止。

`scripts/verify-fiber-state.ts` 把该生命周期规则变成机器门：生产代码只能在 `scripts/fiber-state.baseline.json` 记录的白名单文件中、且仅在记录的语法指纹处读取 `FiberState` 枚举或 `Fiber#state`，其余所有判断都使用活动状态 getter 与 settle/snapshot 结果。`verify-service-keys` 同时接受符号宿主接收者以及 `ctx.get`/`ctx.inject` 面，两道门都运行在 `hygiene` 与文档门禁通道中。

## Alternatives considered

**继续用本地辅助检查读取 `fiber.state`。** Cordis 可能新增生命周期状态；getter 保持正确而枚举比较会过时，白名单现在把原始状态读取限制在展示、诊断与重试路径。

**把 `CordisError` 保留为完整子类。** 独立类会破坏 `FiberError.is()` 的跨副本品牌检查并分裂错误身份；已废弃的值别名既保留既有导入，又不产生第二个类型。

**在本地继续把 `false` 当作「继续」。** 这会偏离上游分发语义，并让第三方 bail 监听器的行为与引擎不一致。

**把 alpha.1 的组件与宿主名称保留为第一方 API。** 在第一方源码保留 `Plugin`/`ctx.registry`/`ctx.reflect` 会固化兼容窗口本要退役的已废弃表面；别名只服务第三方调用方，第一方代码迁移到 `Component` 与符号宿主。

## Consequences

所有第一方调用点均已迁移，因此从 bail 监听器返回 `false` 的第三方插件现在会终止分发，导入 `isBailed` 的插件必须改用 `isNullable`，使用 `Plugin`/`ctx.registry`/`ctx.reflect` 的插件应迁移到 `Component`/`ComponentRegistry` 与符号宿主。V29/V30 与 P23 别名让旧使用方在兼容窗口关闭前继续工作；该发布之后重新同步 vendor 树并移除它们。fiber 状态门会拒绝白名单之外任何新的 `FiberState` 或 `fiber.state` 读取，并在白名单文件丢失其记录读取时失败。
