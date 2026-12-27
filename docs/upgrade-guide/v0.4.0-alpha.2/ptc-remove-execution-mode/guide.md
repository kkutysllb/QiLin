---
kind: upgrade-guide
description: "QiLin keeps the three coding-runtime execution modes and their configuration; the upstream scoped-repl convergence does not apply to this release."
---

# Node coding-runtime mode convergence is deferred in QiLin

English | [中文](guide.zh.md)

## Change

QiLin keeps `@qilin-agent/coding-runtime-node` on its three execution modes: `executionMode: 'per-call'` (default, fresh async function bodies), `'persistent-in-memory'` (one REPL per owner), and `'vm-script'`. `scriptPersistence` stays a vm-script option and `replScoped` a persistent-in-memory option; `@qilin-agent/coding-runtime-node/configuration` still exports the resolver, and `CuaAccess.ptcConfiguration()` still returns `{ persistent, writable }` with `enablePersistentPtc()` updating profile state.

QiLin has not adopted the upstream convergence onto a single strict `scoped-repl` evaluator, so the upstream migration steps — removing `executionMode`, `scriptPersistence`, `replScoped`, and the configuration module — do not apply to this release. No QiLin surface was removed, and nothing needs rewriting this round. The compatibility constraints that validation already enforces remain: `scriptPersistence` requires `vm-script`, `replScoped` requires `persistent-in-memory`, and `disableNodeApi` is unsupported with `per-call`.

## Migration

Nothing to migrate in this release. Keep your existing `standaloneRunCode.runtime` entries, imports from `@qilin-agent/coding-runtime-node/configuration`, and `per-call` bodies with top-level `return`. A future release that adopts the scoped-repl convergence will carry its own guide.
