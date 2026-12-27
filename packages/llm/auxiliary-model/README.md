---
description: "Configure a shared auxiliary model and per-task model and reasoning-effort overrides for title, report, translation, and review requests."
kind: "package-reference"
---

# @qilin-agent/auxiliary-model

English | [中文](README.zh.md)

## Summary

Auxiliary tasks — session titles, Timeline reports, translation, and Auto review — send model requests outside the conversation. This service collects one declaration per task through `AuxiliaryModel.bindSlot`, exposes the active tasks on `auxiliary-model/changed`, and resolves each request's provider, model, and reasoning effort from an independent `auxiliary-model-<task>` preference row, falling back to the task's declared policy (`primary` or the shared auxiliary model) when the row is absent.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The base bundle mounts the shared `auxiliary-model` row and one `auxiliary-model-<task>` slot row per built-in task (`session-title`, `timeline-report`, `translation`, `auto-review`), even while the owning plugin is disabled, so a saved preference survives plugin updates. A slot row accepts `model` (`primary`, `auxiliary`, or a provider/model pair) and `reasoningEffort`; omitted fields follow the task's declared policy. `Automatic` on the shared row walks `candidates` — by default the DeepSeek API-key route (`deepseek-official` / `deepseek-flash`) — then the caller's primary model. Credentials stay with QiLin's existing model-provider settings and the credential store; this package adds no account or telemetry dependency.

The slot resolves the exact route once per operation without inheriting the conversation's sampling controls; callers prepare the call with `llm.prepareCall(route, signal, selection.configure)`, which rejects an unsupported explicit reasoning effort before dispatch. Tasks with `defaultEffort: 'lowest'` use the least effort the selected model advertises; `inherit` tasks take the shared auxiliary effort. Discovery failures and a missing primary model throw `AuxiliaryModelError` with `AUXILIARY_MODEL_UNAVAILABLE`; duplicate or conflicting declarations throw `AUXILIARY_TASK_CONFLICT`.

## Model Experience

### Auxiliary requests

#### What the model sees

Only the caller's own prompt and messages. The auxiliary route can differ from the conversation's provider, which bills that provider; the Session's logged request record names the exact route prepared through `llm.prepareCall`.

#### Token effect

Each auxiliary request is an independent completion capped by its caller; the shared model choice does not change conversation token accounting.

#### KV Cache effect

Auxiliary requests share no prefix with the conversation cache.

## Known Limitations and Deferred Work

- **Availability is provider-owned** — selecting a route does not verify credentials, quota, or exact-model support; request preparation and the provider own those checks.
- **Fallback requires caller context** — the resolver cannot infer the primary model from a Session; the caller must supply it when a task follows primary or falls back to the primary model.

<a id="dev-note"></a>
### Dev Note

QiLin resolves model metadata separately from call preparation, so `AuxiliarySelection.configure` receives the `LlmResolvedModelInfo` from `llm.resolveModelInfo` inside `prepareCall`, matching the upstream compose point without a second resolution.
