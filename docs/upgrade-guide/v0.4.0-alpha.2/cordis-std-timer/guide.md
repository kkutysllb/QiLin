---
kind: upgrade-guide
description: "The timer service key is now `std:timer`; plugins that inject `timer` still resolve through a transitional alias, and `ctx.std.timer` is the typed read."
---

# Timer service moves to `std:timer`

English | [中文](guide.zh.md)

## Change

QiLin moves its vendored Cordis services into the `std` namespace. The vendored Timer service (`@qilin-agent/kylin-plugin-timer`, from `vendor/timer/`) now registers `std:timer`: `ctx.std.timer` (or `ctx.get('std:timer')`) reads it, and the `Context` interface declares `std:timer`, not `timer`. The timer helpers `ctx.timeout()`, `ctx.interval()`, `ctx.throttle()`, and `ctx.debounce()`, plus the deprecated `ctx.setTimeout()` / `ctx.setInterval()` aliases, stay mixed into `ctx` but require the calling plugin to inject `std:timer`.

QiLin keeps the legacy `timer` service key as a finite transitional alias (V29): Cordis normalizes `timer` to `std:timer`, so a plugin that declares `inject: ['timer']` still activates and `ctx.timer` still resolves at runtime. New code must use `std:timer`, and the alias exists only for this transition.

The extension-host sandbox and dynamic-plugin guard enforce the injection: timer helpers resolve only when the plugin declares `std:timer`, and Node timers are denied with a message that names `inject: ['std:timer']`.

## Migration

1. Replace `timer` with `std:timer` in every `inject` array, `ctx.inject()` list, and `ctx.get()` / `ctx.provide()` / `ctx.isolate()` / `ctx.intercept()` call.
   ```diff
   - export const inject = ['timer']
   + export const inject = ['std:timer']
   ```
2. Replace direct service reads `ctx.timer` with `ctx.std.timer` (or `ctx.get('std:timer')`). The mixed-in helper methods keep their names; declare `inject: ['std:timer']` in the consuming plugin before calling them.
3. If a configuration or test fixture names the timer service directly, update the service key the same way; a Loader row `id` can stay `timer`.
4. Confirm that plugin source declares `inject: ['std:timer']`, then load the plugin and verify its timeout and interval helpers work; the type check now also rejects a `ctx.timer` property read.
