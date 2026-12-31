# Agent Note: Cordis fiber 生命周期 API 与 CordisError 兼容别名

Status: implemented

[English](2026-12-31-cordis-fiber-lifecycle-and-cordis-error-alias.md) | 中文

## Problem

内置的 Cordis 框架把插件挂载改为 `ctx.use()`，用 `FiberError` 与 `NOT_LIVE`/`DISPOSED` 错误码取代 `CordisError`/`INACTIVE_EFFECT`，公开 `fiber.id`/`isLive`/`isReady`/`isDisposed`，让 bail 与 serial 分发遇到 `false` 即终止，同步中止保留的信号引用，并把 `runtime.fibers` 改为 `Set`。读取 `fiber.state`、依赖 `uid` 或把 `false` 当作「继续」的生产代码会在新生命周期下静默失效，而兼容窗口内的 DSH 时代插件仍会导入 `CordisError` 以及已废弃的 `ctx.plugin`/`uid`/`assertActive` 名称。

## Decision

QiLin 同步上游 `dsh-v0.4.1-alpha.1` 的 vendor 树（Cordis 4.3.1-alpha.1 线路），重新套用 V2/V17/V28/V29 本地修改，并新增 V30：在 `vendor/cordis/src/fiber.ts` 导出指向 `FiberError` 的已废弃 `CordisError` 值别名，保留一个兼容窗口。该别名在首次放弃旧版 rc.1 插件兼容的发布之后移除，与 V29 的 `timer` 服务别名期限相同；移除条件与本地修改日志由 [vendor/README.md](../../../../vendor/README.md) 拥有。生产源码与测试使用 `ctx.use()`、`FiberError`、`fiber.id` 以及 `isLive`/`isReady`/`isDisposed` getter；`@qilin-agent/cosmokit` 的 `isBailed()` 替换为 `isNullable`。bail 与 serial 监听器返回 `undefined` 或 `null` 表示继续，只有返回 `false` 才终止。中止监听器只做清理而不改变 fiber 状态；`fiber.signal` 在 fiber 进入 `UNLOADING` 时同步中止。

`scripts/verify-fiber-state.ts` 把该生命周期规则变成机器门：生产代码只能在 `scripts/fiber-state.baseline.json` 记录的六个白名单文件中、且仅在记录的语法指纹处读取 `FiberState` 枚举或 `Fiber#state`，其余所有判断都使用活动状态 getter。该门运行在 `hygiene` 与文档门禁通道中。

## Alternatives considered

**继续用本地辅助检查读取 `fiber.state`。** Cordis 可能新增生命周期状态；getter 保持正确而枚举比较会过时，白名单现在把原始状态读取限制在展示、诊断与重试路径。

**把 `CordisError` 保留为完整子类。** 独立类会破坏 `FiberError.is()` 的跨副本品牌检查并分裂错误身份；已废弃的值别名既保留既有导入，又不产生第二个类型。

**在本地继续把 `false` 当作「继续」。** 这会偏离上游分发语义，并让第三方 bail 监听器的行为与引擎不一致。

## Consequences

所有生产与测试调用点均已迁移，因此从 bail 监听器返回 `false` 的第三方插件现在会终止分发，导入 `isBailed` 的插件必须改用 `isNullable`。V30 别名让旧的 `CordisError` 使用方在兼容窗口关闭前继续工作；该发布之后重新同步 vendor 文件并移除别名。新门会拒绝白名单之外任何新的 `FiberState` 或 `fiber.state` 读取，并在白名单文件丢失其记录读取时失败。
