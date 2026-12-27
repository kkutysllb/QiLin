---
kind: upgrade-guide
description: "The Agent Teams switch also sets the default Team mode for new root Sessions and persists it through Settings."
---

# Team mode for new Sessions

English | [中文](guide.zh.md)

## Change

The conversation-level Agent Teams switch used to change only the current Session tree. It now also saves the choice as the `agent-team.defaultEnabled` Settings field, so each new startup root Session without a saved selection follows the last switch, including after a restart. The switch first saves the Session, then the default; when the default cannot be saved, the Session keeps its selection and a warning names the unconfirmed default.

In `@qilin-agent/agent-team`, `defaultEnabled` is a live volatile Settings field. `TeamService.Config(raw)` resolves it to a reference whose current value each new root reads at creation; both `ctx.plugin(TeamService, config)` and `new TeamService(ctx, config)` still accept the plain `defaultEnabled?: boolean` through the exported `TeamServiceConfig` union. A root with any `team/mode` record never re-applies the default, and resuming never applies it.

## Migration

1. To use Team mode in just one Session, enable it there, then open a new root Session and turn the switch off.
2. Open another root Session and check that Team mode is off there and still on in the original Session.
3. For raw input, replace `ConstructorParameters<typeof TeamService>[1]` with the exported `TeamServiceConfig` union, or keep plain `Config` where only plain values are constructed.
4. For `const resolved = TeamService.Config(raw)`, let TypeScript infer the type or use `ReturnType<typeof TeamService.Config>`; read the current boolean with `resolved.defaultEnabled.get()`.
