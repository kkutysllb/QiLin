# Agent Note: Auto review judges one model response at a time

Status: implemented

English | [中文](2026-12-31-auto-review-per-response.zh.md)

## Problem

The earlier [per-call Auto review layer](../feature/2026-08-28-auto-review.md) sent one review request for every native call and every started `run_code` inner call, then [asked the user after a denial](../feature/2026-09-24-auto-review-user-approval-fallback.md). That multiplied review round trips, let a partially allowed response execute some calls and reject others, turned reviewer failures into ordinary denials, and escalated live Auto Sessions to Full access when the plugin unloaded. The layer also had no safe-call skip, no shared verdict across calls, and no single failure question for the whole response.

## Decision

`@qilin-agent/experimental-auto-review` judges all tool calls of one model response together, after the conversation and without tool results, and reviews `run_code` as one call with its program including inner `tools.*` calls. Responses containing only safe calls skip review by default (`config.safeCalls`, default `true`). One denial stops the whole response under either approval policy: denied calls fail with `AUTO_REVIEW_DENIED` and allowed siblings with `AUTO_REVIEW_STOPPED`; result texts name the call's position in the response and the reviewer `the auto-permission reviewer`. A failed review asks an attended Session once for the response and rejects with `AUTO_REVIEW_USER_REJECTED` on refusal; `AUTO_REVIEW_FAILED` remains only when nobody can be asked, and a Session that still selects Auto without the plugin loaded gets `AUTO_PRESET_UNAVAILABLE`. Unloading moves live Auto Sessions to Workspace write, or to Full access only when persistent terminals prevent narrowing the sandbox; loading fails unless the `permission` row configures `workspace-write` and `danger-full-access`. The reviewer uses the auxiliary-model seam (`auxiliary-model-auto-review`), applies stricter rules when the model id contains `deepseek`, chains compaction summaries, exposes one `verdict` tool, and records one ignorable `plugin:auto-review/review` entry per reviewed response; the picker labels the mode 自动审查/Auto and the Plugins page 自动权限模式/Auto permission mode. QiLin has no `resolveHost`, so write review on non-local hosts is not implemented, and the event cache backfills through synchronous `snapshotEvents()` under a line-scoped waiver.

## Alternatives considered

**Keep per-call review.** It issued one model request per call and allowed mixed execution of one response; a single response-level decision removes partial execution and duplicate authority.

**Ask the user after every reviewer denial.** A denial is a policy decision; asking afterwards made Auto prompt on every refusal and let a person override the policy without a mode change. Asking once only after a technical failure keeps the failure path actionable.

**Fail closed on reviewer failure without asking.** That turned a transient provider error into a permanent refusal with no recovery; asking once then failing the response is both safe and usable.

**Move Auto Sessions to Full access on unload.** Removal of a safety layer must not escalate a Session; Workspace write is the narrow floor, and Full access is reserved for the case where open persistent terminals block confinement.

## Consequences

One denial beats every allowed sibling, so callers see `AUTO_REVIEW_STOPPED` alongside `AUTO_REVIEW_DENIED`; Auto requires the layer loaded, including when restoring an Auto Session. Safe-call lists name QiLin's built-in tools and must track them, and review cost and latency rise per response rather than per call. The earlier per-call and fallback notes remain as the record of the superseded design, and this note owns the current behavior.
