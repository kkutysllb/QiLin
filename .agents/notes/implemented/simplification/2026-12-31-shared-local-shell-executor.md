# Agent Note: One shared executor for local Bash and PowerShell

Status: implemented

English | [中文](2026-12-31-shared-local-shell-executor.zh.md)

## Problem

The local Bash and PowerShell providers each carried their own timeout, cancellation, output collection, spill, and background-read lifecycle, so their `timedOut` and cancellation semantics drifted and every fix had to land twice. Both also exported near-identical `assertServiceable*` validation helpers, and QiLin's existing explicit `resolve(request)` split had to stay intact while the providers moved onto one implementation.

## Decision

`@qilin-agent/shell-local` supplies the shared `LocalShellExecutor` base, `LocalShellConfigFields`, and `LocalShellError` with `LOCAL_SHELL_INVALID_CONFIG` and `LOCAL_SHELL_INVALID_REQUEST`. `@qilin-agent/bash-local` and `@qilin-agent/pwsh-local` require `@qilin-agent/shell-local` as a peer, keep command defaulting, argument construction, terminal environment, and background read merging, and delete the `assertServiceableBashConfig` and `assertServiceablePwshConfig` exports. The shared base resolves the working directory and budgets, applies the terminal environment then `env` then `qilinEnv`, keeps the consuming cursor separate from offset reads, and enforces one deadline across preparation and execution through the subprocess service. Only the executor's own timer firing first sets `timedOut: true`; a caller cancellation during preparation rejects `execute()` with the caller's reason, cancellation after `done` and before the first `result()` read cannot change the result, and `start()` arms no deadline. The base depends on `@qilin-agent/timeout` and `@qilin-agent/util-error`.

## Alternatives considered

**Keep per-provider implementations.** The duplicated lifecycle was already drifting and each behavior fix needed two edits and two test sets; one base plus dialect hooks removes that duplication.

**Move the base into the `qilin-shell` Service Definition.** The seam declares the execution contract and is provider-neutral; a concrete local-process executor would widen that definition and couple every shell consumer to subprocess details.

**Keep the validation helper exports.** Callers can validate through the mounted provider's `resolve()`; extra header functions would preserve an implicit validation path outside the request/spec split.

## Consequences

Providers inherit a peer dependency on `@qilin-agent/shell-local` and share one timeout and cancellation implementation; tests cover the shared executor's foreground, background, cancellation, and output limits, while sandbox providers keep their own argument preparation. Callers that used the removed validation helpers switch to `ctx.shell.resolve(request)` and branch on `LocalShellError.code`. The [Bash/PowerShell tool parity decision](../feature/2026-08-02-pwsh-tool-bash-parity.md) still owns tool-facing parity.
