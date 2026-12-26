---
kind: upgrade-guide
description: "QiLin configures each auxiliary request's model on the plugin that issues it: model-backed session title plugins name a provider and model, Timeline reports take a reasoning effort, and translation keeps its provider field."
---

# Configure auxiliary request models

English | [中文](guide.zh.md)

## Change

Session titles, Timeline reports, and model translation each send a model request outside the conversation. QiLin keeps each of these models on the plugin that issues the request, so changing one does not move the others.

Model-backed title plugins (`@qilin-agent/session-title-llm`, `@qilin-agent/session-title-first-prompt-llm`) name an optional `provider` and `model` pair on their own config; without the pair, the title request uses the Session's model route. Timeline reports take `reportReasoningEffort` (and `reportMaxTokens`) on the `@qilin-agent/experimental-timeline` config. Translation stays on `@qilin-agent/experimental-translator`, whose `provider` accepts `google`, `bing`, or `deepseek-official`.

A title, report, or translation request sends conversation content to the provider it names, which can differ from the conversation's provider and bills that provider. When an auxiliary and the primary model use different providers, the existing [session log upload setting](../../../../packages/session/session-log-deepseek/README.md) still applies. To disable that extra upload, set `config.enabled` to `false` on the `session-log-deepseek` entry; the task input and model choice stay unchanged.

## Migration

1. To move a title to another model, set `provider` and `model` together on the title plugin's entry in `cordis.patch.yml`; the fields are paired and optional. To keep following the conversation's model, remove both fields.
2. To change the Timeline report effort, set `reportReasoningEffort` on the `timeline-experimental` entry; omit it to use the selected model's default. An explicit effort the model does not support fails before dispatch.
3. To change the translation provider, set `provider` on the `translator` entry to `google`, `bing`, or `deepseek-official`. The endpoint fields `googleEndpoint` and `bingEndpoint` exist for self-hosted translation endpoints; leave them alone otherwise.
4. Each patch entry replaces its target row's entire configuration. Restart the profile, then verify one title request, one Timeline report, and one translation against the providers you expect.
