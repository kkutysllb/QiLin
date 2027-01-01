---
kind: upgrade-guide
description: "Cordis constructs only class components, calls function plugins as effects, and removes the isConstructor export."
---

# Cordis class components and function effects

English | [中文](guide.zh.md)

## Change

`Fiber` in `@qilin-agent/kylin` now constructs only class components and records only their instance. Ordinary functions, including `{ apply: function ... }` callbacks, are called with `(ctx, config)` instead of with `new`; a returned cleanup function is collected as an effect, and a return value that is neither nullish nor a valid effect fails the fiber with `TypeError('Invalid effect')`. Previously, constructible function callbacks were constructed and their return values were ignored. The `isConstructor` export is not part of `@qilin-agent/kylin`. Plugins that relied on `new`, `this`, or `new.target` in a function plugin, or on an ignored return value, are affected. Awaiting a class plugin still resolves to its instance; awaiting a function plugin still resolves to `undefined`.

## Migration

1. When deciding whether to call a component with `Reflect.construct(callback, [ctx, config])`, use `Object.getOwnPropertyDescriptor(callback, 'prototype')?.writable === false` instead of an `isConstructor` import.
2. Audit constructible function plugins and their `{ apply }` forms. Move any setup that relied on `this` or `new.target` into explicit parameters or local state, or convert the component to a class. Return only `undefined`, `null`, or a valid effect from a function plugin; a returned cleanup function now runs when the fiber unloads.
3. Type-check the plugin and load each affected component. Confirm that class components still resolve to their instance, function plugins do not observe construction, and their returned cleanup functions run on disposal.
