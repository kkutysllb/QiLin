---
kind: upgrade-guide
description: "智能体团队协作开关还会为新根 Session 设置默认 Team 模式，并经设置服务持久化。"
---

# 新 Session 的 Team 模式

[English](guide.md) | 中文

## 变更

会话级智能体团队协作开关原先只改变当前会话树。现在它还会把选择写入设置字段 `agent-team.defaultEnabled`，每个没有保存选择的新启动根会话因此跟随最近一次切换，重启后仍然生效。开关先保存会话，再保存默认值；默认值无法保存时，会话仍保留自己的选择，告警会说明新会话默认值未确认。

在 `@qilin-agent/agent-team` 中，`defaultEnabled` 是实时的 volatile 设置字段。`TeamService.Config(raw)` 把它解析为一个引用，每个新根会话在创建时读取其当前值；`ctx.plugin(TeamService, config)` 与 `new TeamService(ctx, config)` 仍通过导出的 `TeamServiceConfig` 联合类型接受普通 `defaultEnabled?: boolean`。已有任意 `team/mode` 记录的根会话不会重复应用默认值，恢复会话也从不应用默认值。

## 迁移

1. 如需只在一个 Session 使用 Team 模式，请先在该 Session 开启，再到新建的根 Session 中关闭开关。
2. 再新建一个根 Session，确认其 Team 模式已关闭，最初的 Session 仍然开启。
3. 表示原始输入类型时，把 `ConstructorParameters<typeof TeamService>[1]` 替换为导出的 `TeamServiceConfig` 联合类型；只构造普通值的地方继续使用 `Config`。
4. 对于 `const resolved = TeamService.Config(raw)`，让 TypeScript 推断类型，或使用 `ReturnType<typeof TeamService.Config>`；用 `resolved.defaultEnabled.get()` 读取当前布尔值。
