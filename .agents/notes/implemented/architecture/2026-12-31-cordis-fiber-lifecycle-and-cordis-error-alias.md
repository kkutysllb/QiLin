# Agent Note: Cordis fiber lifecycle API and the CordisError compatibility alias

Status: implemented

English | [中文](2026-12-31-cordis-fiber-lifecycle-and-cordis-error-alias.zh.md)

## Problem

The vendored Cordis framework moves plugin mounting to `ctx.use()`, replaces `CordisError`/`INACTIVE_EFFECT` with `FiberError` and the `NOT_LIVE`/`DISPOSED` codes, exposes `fiber.id`/`isLive`/`isReady`/`isDisposed`, makes bail and serial dispatch stop on `false`, aborts a retained signal synchronously, and turns `runtime.fibers` into a `Set`. The alpha.2 vendor line (Cordis 4.3.1-alpha.3) adds thenable fibers with `settle()`/`snapshot` and failure values, names component types `Component`/`ComponentRegistry`, replaces the instance `ctx.registry`/`ctx.reflect` hosts with symbol hosts, and changes `ctx.get()` visibility. Production code that reads `fiber.state`, relies on `uid`, treats `false` as "continue", or awaits a bare `ctx.use()` result as the fiber breaks silently on the new lifecycle, while installed third-party plugins in the compatibility window still import `CordisError`, `Plugin`, and the deprecated `ctx.plugin`/`uid`/`assertActive`/`ctx.reflect`/`ctx.registry` names.

## Decision

QiLin vendors the upstream `dsh-v0.4.1-alpha.2` vendor tree (Cordis 4.3.1-alpha.3 lineage), re-applies its V2/V17/V28/V29 local modifications, and adds V30: a deprecated `CordisError` value alias exported from `vendor/cordis/src/fiber.ts` that points at `FiberError` for one compatibility window. The compatibility window also keeps the deprecated `ctx.reflect`/`ctx.registry` aliases that upstream P23 documents and the V29 `timer` service alias; all three retire after the first release that drops legacy rc.1 plugin compatibility, and [vendor/README.md](../../../../vendor/README.md) owns the removal conditions and the local-modification log. Production source uses `Component`/`ComponentRegistry`, `ctx[Context.services]`/`ctx[Context.components]`, `await fiber` or `fiber.settle()`/`snapshot`, `ctx.get(name)` without a second strict argument, `FiberError`, `fiber.id`, and the `isLive`/`isReady`/`isDisposed` getters; `@qilin-agent/cosmokit`'s `isBailed()` is replaced by `isNullable`. Bail and serial listeners return `undefined` or `null` to continue and `false` only to stop. Abort listeners clean up without changing fiber state, and `fiber.signal` aborts synchronously when the fiber enters `UNLOADING`.

`scripts/verify-fiber-state.ts` makes the lifecycle rule mechanical: production code may read the `FiberState` enum or `Fiber#state` only in the files allowlisted in `scripts/fiber-state.baseline.json`, each at its recorded syntax fingerprint, while every other decision uses the liveness getters and settle/snapshot results. `verify-service-keys` accepts symbol-host receivers together with `ctx.get`/`ctx.inject` surfaces, and both gates run in `hygiene` and the doc gate lane.

## Alternatives considered

**Keep reading `fiber.state` behind local helper checks.** Cordis can add lifecycle states; getters stay correct while enum comparisons rot, and the allowlist now confines raw state reads to display, diagnosis, and retry paths.

**Keep `CordisError` as a full subclass.** A separate class would break `FiberError.is()` cross-copy branding and split error identity; a deprecated value alias preserves existing imports without creating a second type.

**Continue treating `false` as "continue" locally.** That would diverge from upstream dispatch semantics and make third-party bail listeners behave differently from the engine.

**Retain the alpha.1 component and host names as first-party APIs.** Keeping `Plugin`/`ctx.registry`/`ctx.reflect` in first-party source would freeze the deprecated surface the compatibility window is meant to retire; the aliases exist only for third-party callers while first-party code migrates to `Component` and the symbol hosts.

## Consequences

All first-party call sites are migrated, so third-party plugins that return `false` from a bail listener now stop the dispatch, plugins that import `isBailed` must switch to `isNullable`, and plugins using `Plugin`/`ctx.registry`/`ctx.reflect` should move to `Component`/`ComponentRegistry` and the symbol hosts. The V29/V30 and P23 aliases keep old consumers working until the compatibility window closes; after that release the vendor tree is re-synced without them. The fiber-state gate rejects any new `FiberState` or `fiber.state` read outside the allowlist and fails when an allowlisted file loses its recorded read.
