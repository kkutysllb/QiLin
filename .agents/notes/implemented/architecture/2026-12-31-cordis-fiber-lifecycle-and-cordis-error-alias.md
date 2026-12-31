# Agent Note: Cordis fiber lifecycle API and the CordisError compatibility alias

Status: implemented

English | [中文](2026-12-31-cordis-fiber-lifecycle-and-cordis-error-alias.zh.md)

## Problem

The vendored Cordis framework moves plugin mounting to `ctx.use()`, replaces `CordisError`/`INACTIVE_EFFECT` with `FiberError` and the `NOT_LIVE`/`DISPOSED` codes, exposes `fiber.id`/`isLive`/`isReady`/`isDisposed`, makes bail and serial dispatch stop on `false`, aborts a retained signal synchronously, and turns `runtime.fibers` into a `Set`. Production code that reads `fiber.state`, relies on `uid`, or treats `false` as "continue" breaks silently on the new lifecycle, while DSH-era plugins in the compatibility window still import `CordisError` and the deprecated `ctx.plugin`/`uid`/`assertActive` names.

## Decision

QiLin vendors the upstream `dsh-v0.4.1-alpha.1` vendor tree (Cordis 4.3.1-alpha.1 lineage), re-applies its V2/V17/V28/V29 local modifications, and adds V30: a deprecated `CordisError` value alias exported from `vendor/cordis/src/fiber.ts` that points at `FiberError` for one compatibility window. The alias is removed after the first release that drops legacy rc.1 plugin compatibility, the same deadline as the V29 `timer` service alias; [vendor/README.md](../../../../vendor/README.md) owns the removal condition and the local-modification log. Production source and tests use `ctx.use()`, `FiberError`, `fiber.id`, and the `isLive`/`isReady`/`isDisposed` getters, and `isBailed()` from `@qilin-agent/cosmokit` is replaced by `isNullable`. Bail and serial listeners return `undefined` or `null` to continue and `false` only to stop. Abort listeners clean up without changing fiber state, and `fiber.signal` aborts synchronously when the fiber enters `UNLOADING`.

`scripts/verify-fiber-state.ts` makes the lifecycle rule mechanical: production code may read the `FiberState` enum or `Fiber#state` only in the six allowlisted files recorded in `scripts/fiber-state.baseline.json`, each at its recorded syntax fingerprint, while every other decision uses the liveness getters. The gate runs in `hygiene` and the doc gate lane.

## Alternatives considered

**Keep reading `fiber.state` behind local helper checks.** Cordis can add lifecycle states; getters stay correct while enum comparisons rot, and the allowlist now confines raw state reads to display, diagnosis, and retry paths.

**Keep `CordisError` as a full subclass.** A separate class would break `FiberError.is()` cross-copy branding and split error identity; a deprecated value alias preserves existing imports without creating a second type.

**Continue treating `false` as "continue" locally.** That would diverge from upstream dispatch semantics and make third-party bail listeners behave differently from the engine.

## Consequences

All production and test call sites are migrated, so third-party plugins that return `false` from a bail listener now stop the dispatch and plugins that import `isBailed` must switch to `isNullable`. The V30 alias keeps old `CordisError` consumers working until the compatibility window closes; after that release the vendor file is re-synced without the alias. The new gate rejects any new `FiberState` or `fiber.state` read outside the allowlist and fails when an allowlisted file loses its recorded read.
