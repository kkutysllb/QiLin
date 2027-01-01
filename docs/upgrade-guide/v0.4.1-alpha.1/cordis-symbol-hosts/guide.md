---
kind: upgrade-guide
description: "Cordis moves the reflection and component registries to Context symbol keys; legacy ctx.reflect, ctx.registry, ctx.accessor and ctx.mixin stay as deprecated aliases for one compatibility window."
---

# Cordis service and component hosts move to symbol keys

English | [中文](guide.zh.md)

## Change

`@qilin-agent/kylin` moves the reflection service (`ReflectService`, now `ServiceRegistry`) to `ctx[Context.services]` and the plugin registry (`RegistryService`, now `ComponentRegistry`) to `ctx[Context.components]`. `Context` mixes only `get`, `set`, and `provide`. The old `ctx.reflect`, `ctx.registry`, `ctx.accessor(...)`, and `ctx.mixin(...)` remain as deprecated aliases that delegate to those symbol hosts. QiLin keeps these aliases for one compatibility window, through the first release that declares a breaking change and drops legacy plugin compatibility; that is the same deadline as the deprecated `timer` service alias and the `CordisError` alias. `ctx.events` is unchanged.

## Migration

1. Replace `ctx.reflect` with `ctx[Context.services]` and `ctx.registry` with `ctx[Context.components]`; carry the same replacement through aliases such as `this.ctx.reflect` and `root.registry`.
2. Replace `ctx.accessor(...)` with `ctx[Context.services].accessor(...)` and `ctx.mixin(...)` with `ctx[Context.services].mixin(...)`. `ctx.get`, `ctx.set`, and `ctx.provide` keep their signatures.
3. Keep `ctx.events` as-is; the event bus is not symbol-keyed.
4. Run your plugin's type check and confirm that it registers its services and plugins through the symbol hosts at runtime.
5. Avoid adding new uses of the deprecated aliases. Third-party plugins may keep using them during the compatibility window; QiLin first-party code uses the symbol hosts. The aliases are removed in a later breaking release.
