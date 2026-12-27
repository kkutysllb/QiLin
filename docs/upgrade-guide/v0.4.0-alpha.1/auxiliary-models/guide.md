---
description: "QiLin moves each auxiliary request's model onto one shared auxiliary-model service with per-task preference rows."
kind: "upgrade-guide"
---

# Configure auxiliary request models

English | [中文](guide.zh.md)

## Change

Session titles, Timeline reports, translation, and Auto review send model requests outside the conversation. QiLin now resolves those routes through the shared `@qilin-agent/auxiliary-model` service: each task declares one slot, and an independent `auxiliary-model-<task>` preference row pins the task's provider, model, and reasoning effort. A row naming no route follows the task's declared policy — session titles, Timeline reports, and translation follow the shared auxiliary model at its lowest supported effort, Auto review follows the primary model. The shared `auxiliary-model` row chooses the shared model (`Automatic` walks the DeepSeek API-key candidate `deepseek-official` / `deepseek-flash`, then the conversation's model), its reasoning effort, and the candidate order. Credentials stay on QiLin's existing model-provider settings and credential store.

An auxiliary request can send conversation content to a provider other than the conversation's provider and bills that provider. Select `primary` on the task row to keep a task with the current conversation's provider. The existing [session log upload setting](../../../../packages/session/session-log-deepseek/README.md) still applies.

## Migration

1. Title plugins: remove the `provider` and `model` pair from `session-title-first-prompt-llm` (and the all-prompts variant); keeping it fails configuration with `SESSION_TITLE_INVALID_CONFIG`. Set `model` on the `auxiliary-model-session-title` row instead.
2. Timeline: remove `reportReasoningEffort` from the `experimental-timeline` config; configuration rejects it with a pointer to the slot row. Set `model` and `reasoningEffort` on the `auxiliary-model-timeline-report` row.
3. Auto review: no configuration existed before; the task now follows the primary model unless the `auxiliary-model-auto-review` row says otherwise.
4. Translation: replace `deepseek-official` with `llm` in the `provider` field of the `translator` and `cot-translation` entries where present; leave `bing` and `google` unchanged. Rename `translator` fields `deepseekTimeoutMs` and `deepseekMaxOutputTokens` to `llmTimeoutMs` and `llmMaxOutputTokens`; non-default retired limits block translator activation. The `auxiliary-model-translation` row pins the model translation route; without it, model translation follows the shared auxiliary model at its lowest supported effort. Reusing a paid translation requires the same provider, model, output limit, and explicit effort.
5. Each patch entry replaces its target row's entire configuration. Restart the profile, then verify one title request and one Timeline report against the providers you expect.
