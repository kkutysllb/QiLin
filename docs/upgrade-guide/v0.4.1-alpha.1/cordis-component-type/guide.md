---
kind: upgrade-guide
description: "Cordis renames the Plugin type and namespace to Component, and QiLin ships no Cordis IM core package."
---

# Cordis Component type

English | [中文](guide.zh.md)

## Change

`@qilin-agent/kylin` exports `Component` where it previously exported `Plugin`. The namespace members keep their names: `Component.Function`, `Component.Constructor`, `Component.Object`, `Component.Base`, `Component.Transform`, and `Component.Runtime` replace the `Plugin.*` types. `Plugin` is no longer exported. This type rename does not affect `ctx.use()` or the deprecated `ctx.plugin()` alias.

This affects TypeScript consumers that import the Cordis entrypoint type or annotate plugin values with `Plugin` or `Plugin.*`.

QiLin does not ship Cordis IM core, so there is no JSX `Component` re-export to migrate; plugins that used that re-export obtain the JSX `Component` type from their own JSX runtime package.

## Migration

1. Replace type imports from `@qilin-agent/kylin`: `import type { Plugin } from '@qilin-agent/kylin'` becomes `import type { Component } from '@qilin-agent/kylin'`.
2. Replace qualified types such as `Plugin.Object<Config>` and `Plugin.Runtime` with `Component.Object<Config>` and `Component.Runtime`.
3. Plugins that imported the JSX `Component` type from a Cordis IM core package import it from their JSX runtime package instead; QiLin does not provide a Cordis IM core peer.
4. Run your type check. No runtime or configuration change is required.
