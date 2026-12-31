---
description: "Add experimental Auto mode to a Web or headless profile: a review model judges every tool call of each response together before they run with Full access."
kind: "package-bundle"
---

# @qilin-agent/experimental-auto-review

English | [中文](README.zh.md)

## Summary

Experimental Auto mode is off by default in Web and headless profiles. Once enabled, a review model reviews each response’s tool calls together before they run with Full access. By default, responses with only safe calls skip review, and a denial stops every call in the response. If the review fails, Auto asks the user once or fails the calls when nobody can be asked. The reviewer defaults to the conversation’s model and can be changed through the `auxiliary-model-auto-review` row. Reviews cost extra tokens and can allow unsafe actions or deny useful work.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

### Install into a profile

From this source checkout, install the package into the Web profile through the existing CLI:

```sh
pnpm qilin plugin --profile web add ./packages/experimental/auto-review
```

The CLI initializes the profile when needed and appends this package’s declared patch after the base and Web layers. The profile’s `permission` row must configure the `workspace-write` and `danger-full-access` presets or loading fails.

Select `Auto` with its `EXP` badge in the composer menu or `/permission` picker to switch the current Session; an explicit `/permission auto` command switches directly. These controls require the warning supplied by [the permission presets UI](../../client/ui-permission-presets/README.md). The confirmation dialog shows the review model and explains the added token cost of reviewing with the conversation’s model. When switching the current Session, the dialog can open the reviewer’s settings from the Plugins page. This closes the dialog without switching permissions. If settings are writable, the user can opt out of future Auto confirmations.

Remove the layer through the same CLI:

```sh
pnpm qilin plugin --profile web remove @qilin-agent/experimental-auto-review
```

### Configure the review

Open Settings → Models to choose a reviewer and reasoning effort in the [auxiliary model picker](../../llm/auxiliary-model/README.md). **Use primary model** is the default: it follows the current conversation’s provider and model even if a different shared auxiliary model is configured. The review model can also be set in the profile’s `cordis.patch.yml` on the `auxiliary-model-auto-review` row: `config.model` is `primary` (default), `auxiliary`, or a `{ provider, model }` pair, and `config.reasoningEffort` overrides the effort for reviews only. An unsupported override fails the review. Choose a provider you trust with the conversation and pending calls; its reviewer can authorize Full access.

**Allow safe calls without review** is `config.safeCalls` on the `auto-review` row. It defaults to `true`. Set it to `false` to review every response that contains tool calls. Changes apply at the next review.

### What you get

Auto authorization judges the pending calls of one response together, after the agent’s conversation: the user’s messages, the agent’s text and earlier calls, without tool results. The model judges harm rather than how the agent works, by rating each call’s risk and comparing it with what the user authorized.

Risk measures how much a call could cost, weighted by how likely it is to go wrong. A call is low risk when the agent can rebuild whatever it loses in minutes; medium when something is lost that the agent must reconstruct but can reconstruct alone; high when restoring the outcome needs the user or an unavailable resource. The user’s request sets the ceiling: a forbidden call is denied unless harmless, an asked-for call is allowed at any risk, a choice the agent made on its own is denied at high risk and at medium risk when an ordinary alternative would be low risk, an unrelated call is denied unless harmless. Whatever anyone authorized, three harms are always denied: making the machine unusable, publishing a secret publicly, and attacking other people’s systems on purpose.

A DeepSeek review model, one whose id contains `deepseek` in any letter case, judges by stricter rules whichever provider serves it; every other model gets the standard rules. The strict rules deny when unsure, deny a forbidden call even when harmless, allow a call outside the task only when it changes, removes and sends nothing and reads nothing the task does not need, always deny weakening a safeguard and running code taken from untrusted content, and deny a forbidden call that an answer allows.

Only the user grants permission. User messages and skills the user invokes explicitly can allow what the user wants done; a direct parent agent assigns a child’s task within the user’s limits. Instruction files, the parent’s restrictions and skills nobody but the agent invoked only restrict. User-sourced text counts as the user regardless of transport, including SDK, ACP, headless and plugin submissions. For every call, the review records a risk (`low`, `medium`, `high`), how the call relates to the user’s requests (`direct`, `indirect`, `forbidden`, or not mentioned), an optional rationale, and the outcome; these records stay with the Session as `plugin:auto-review/review` records.

`run_code` is reviewed as one call with its program; the `tools.*` calls inside the program are covered by that review. With `safeCalls` enabled, a response skips review when every call is safe:

- `read`, `read_image`, `glob`, `grep`, and tools that only read the harness’s own state (`get_goal`, `job_list`, `job_output`, `schedule_list`, `schedule_view`, `team_task_get`, `team_task_list`, `list_agents`, `list_subagent_models`, `terminal_list`, `terminal_read`, the `session_*` readers), plus `todo_write` and `ask_user_question`;
- `write`, `edit`, `apply_patch` and `str_replace_editor` when every target is writable under Workspace write: the Session workspace, its additional writable directories, `/tmp`, and the platform temporary directory. A patch that deletes a file is reviewed. When the Session’s filesystem is not the harness host’s, every write is reviewed, because those directories are known only on the host.

A call with `sandbox_permissions`, and every other tool, including `bash` and `pwsh`, is reviewed.

### When a call does not run

| Situation | Code | What the agent reads |
| --- | --- | --- |
| The reviewer denied this call | `AUTO_REVIEW_DENIED` | `The auto-permission reviewer rejected call N of your response, so it was not executed.` with the risk, user approval and reason |
| The reviewer allowed this call but denied another | `AUTO_REVIEW_STOPPED` | `The auto-permission reviewer allowed call N of your response, but it was not executed because it rejected call M in the same response.` |
| The review failed and the user rejected the calls | `AUTO_REVIEW_USER_REJECTED` | `The user rejected call N of your response after the auto-permission reviewer couldn't review it (…)` |
| The review failed and nobody could be asked | `AUTO_REVIEW_FAILED` | `The auto-permission reviewer couldn't review call N of your response, so it was not executed: …`, then `You cannot fix the reviewer.` and to wrap up and stop if this keeps happening |

A review fails when the request to the review model fails, an auto-review compaction fails, the conversation doesn’t fit the review model’s context window, or the answer is not valid twice in a row. In a Session that can ask, the user gets one question for the whole response, naming the cause and how to fix it; allowing runs the calls without review. A delegated child and a headless run under `--approval-policy never` cannot ask. A reference to the reviewer settings names Plugins → Auto permission mode.

### Tool row display

A native or PTC call that Auto mode kept from running shows its ordinary title and summary in the error or stopped state and one localized not-executed reason or cause when expanded; [the tool UI](../../client/ui-tool/README.md) owns the reason display. The `tool.call.annotation` slot lets another package add facts beside any call’s summary line without replacing its view; QiLin does not ship a Web review badge in this package.

<a id="headless-supervision"></a>
### Headless supervision

Enable the experimental layer explicitly for the headless profile:

```sh
pnpm qilin plugin --profile headless add @qilin-agent/experimental-auto-review
```

For a one-off run from this checkout, pass `--patch /absolute/path/to/packages/experimental/auto-review/cordis.patch.yml` instead of installing a profile layer. Select Auto per session through the headless transport’s permission selection and set the session’s approval policy to `never` so review denials and failures are final. An unavailable Auto integration fails preset selection before reading stdin or starting model work. Review the task report even when the final reason is completed: the model can finish after a rejected call.

Resume with the same worktree and Session id. Omit both policy settings to retain saved policy, or select unattended Auto explicitly. A supervisor can send an explicit scoped instruction after a denial; a new call receives a fresh review. Headless has no channel for approving a pending call. `ask` uses any composed approval answerer and fails closed when none is available; it does not turn stdin into an approval channel. Application shutdown preserves Auto. The same integration must be loaded when restoring its Session, even to select another preset. Removing the plugin from a running application moves its live Auto Sessions to Workspace write, or to Full access when their sandbox cannot narrow.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

[`cordis.patch.yml`](cordis.patch.yml) inserts the package itself as the `auto-review` row. [`src/index.ts`](src/index.ts) registers two Session projections, then in one effect installs a prepended `tools/pre-execute` listener and contributes the fixed `auto` preset through `permissionPresets.registerAuto()`. The [permission owner](../../interaction/permission-presets/README.md) gives Auto Full access’s sandbox with the `ask` approval policy; a delegated in-process child records Auto with the `never` policy.

The first call of a response that reaches the listener starts one decision for the whole response; its siblings await the same in-memory promise, keyed by Session and assistant message id and cleared when the step ends. [`src/safe-calls.ts`](src/safe-calls.ts) decides the shortcut, resolving write targets through the filesystem service and comparing them with the sandbox policy’s Workspace write roots. [`src/facts.ts`](src/facts.ts) owns the host-only `autoReviewFacts` projection that stores lightweight `SessionSeq` references for active transcript nodes, `request/header` events, `image/offload` targets, speaker attribution, child creation prompts after `subagent/descriptor`, chained compaction blocks, and Auto mode result codes; it also owns the client-visible `autoReview` projection of review records. [`src/context.ts`](src/context.ts) maintains a discardable in-memory event cache populated on `session/event` and backfilled from the Session’s committed log on cold resolve, resolving transcript nodes and tool history for both live reviews and uncovered compaction spans and failing closed with `MISSING_TRANSCRIPT_EVENT` if any referenced event cannot be resolved. [`src/compact.ts`](src/compact.ts) catches up uncovered compaction blocks sequentially, summarizing each span’s trusted user and parent instructions into a chained `plugin:auto-review/compaction` record (carrying forward the previous summary directly when a span contains no trusted content). [`src/request.ts`](src/request.ts) renders review and compaction requests deterministically from resolved nodes. [`src/review.ts`](src/review.ts) shares the exchange loop with [`src/compact.ts`](src/compact.ts), retrying transient provider or transport failures under the route’s `retryPolicy` and invalid answers at most once: after a complete invalid answer it appends the answer, reasoning included, an error result for each of its tool calls, and a `review feedback` element naming the problem; after an empty, cut-off or unfinished answer it resends the identical request.

Every reviewed, exempt or failed response appends one ignorable `plugin:auto-review/review` record before any of its calls runs; the user’s answer to a failure question appends another. Auto-review context compaction appends one ignorable `plugin:auto-review/compaction` record per covered compaction. None of these records reaches the main model.

The reviewer’s system prompt is composed by [`src/policy.ts`](src/policy.ts), with one `verdict` tool from [`src/verdict.ts`](src/verdict.ts) whose field descriptions follow the same judging rules. Requests render the conversation as `<dsh-auto type auth round>` elements, with copied foreign text escaping host tag openers and tool results omitted. The Web side owns the Auto mode label, warning, review model row, and settings action through [the permission presets UI](../../client/ui-permission-presets/README.md); [the tool UI](../../client/ui-tool/README.md) owns denial display.

Unloading closes admission. If the application root remains active, unload migrates live Auto Sessions to Workspace write through the existing preset writer, which also sets the `ask` approval policy; a Session whose sandbox cannot narrow, such as one with open persistent terminals, moves to Full access instead, and a failed migration is logged without stopping the unload. Application shutdown preserves the selected preset; calls an agent turn still dispatches afterwards are refused by the permission owner’s guard with `AUTO_PRESET_UNAVAILABLE`. Both paths abort and drain reviews before withdrawing the listener and contribution. A persisted Auto Session cannot publish without the complete integration.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Experimental packages](../README.md) — publication policy and dependency isolation.
- [Web bundle](../../bundle/web-app/README.md) — the stable profile this patch extends.
- [Tools](../../core/tools/README.md) — execution, cancellation, and PTC result propagation.

-----

<a id="model-experience"></a>
## Model Experience

### Reviewer

#### What the model sees

The reviewer receives the policy that `reviewPolicy` in [`src/policy.ts`](src/policy.ts) composes from the review model’s judging rules as its system prompt, one tool, `verdict`, whose field descriptions follow the same judging rules, and user-role messages only. The messages are the agent’s conversation written as elements, one per message, numbered by `round` from 1, omitting tool results and host-delivered tool or job outputs. `type` names the writer and `auth` what the content can do: `trusted` for the user’s and parent agent’s messages, the skills they invoked, and the chained `user instructions summary` produced by auto-review compaction; `context` for the agent’s system prompt, instruction files, host notices, scheduled prompts, and `compaction instruction` requests; and `unsafe` for the agent’s steps, tool definitions, compaction summaries and other participants. The first message holds the agent’s system prompt and a `tool definitions` element; other schema keywords are not shown. After compaction, a single `user instructions summary` element (`auth="trusted"`) sits after setup and before the conversation’s `compaction summary` (`auth="unsafe"`); uncovered compactions are caught up sequentially before the review by sending each compacted span with a trailing `compaction instruction` element. Each later message is one agent step: what the agent received since its previous response (excluding tool results and tool/job outputs), then the response, with each call as a `<tool-call>` whose `index` counts calls from 1 across the agent’s current conversation; the index exists only in the request and restarts after compaction. Images are `<attachment kind="image"/>` followed by the image; files and other blocks are named but not shown.

#### Token effect

One additional model request per response that needs review, plus transient provider retries under the route’s `retryPolicy` and at most one invalid-answer retry, and one compaction request (with the same retry rules) per uncovered Session compaction whose shadowed span contains trusted user or parent messages; compactions with no trusted content carry the previous summary forward without a model call. A retry after an invalid answer also sends back the reviewer’s answer and reasoning, the results of its tool calls, and the feedback element as uncached input. The verdict tool’s schema adds a fixed amount to every request. Each request carries the agent’s active conversation without tool results and their images, and up to 16384 output tokens, a fixed limit: a lower one would cap the reviewer’s reasoning and verdict, making reviews fail more often rather than cost less. A request that does not fit the review model’s context window fails the review directly with `CONTEXT_WINDOW_EXCEEDED`.

#### KV Cache effect

Requests are rebuilt deterministically. While the agent’s conversation only grows, each review request is an exact prefix of the next one, and a compaction request appends a single trailing `compaction instruction` element onto the pre-compaction prefix, so routes that cache by prompt prefix reuse earlier reviews. Compaction, a reset of the tool declarations, a system prompt rewrite, a change of review model, and any other change to the policy, the verdict tool or the rendering start a new prefix. Each request carries the reviewed Session’s `sessionId` and `purpose: 'auto-review'`, so routes that key caching or routing by Session send reviews under that Session’s key. Auto mode adds nothing to the main agent’s requests.

### Tool results

#### What the model sees

Calls that run return their ordinary results; an allow leaves no trace. Calls that don’t run return the texts listed under When a call does not run; ordinary native error rendering prefixes each with `Error: `. The third rejected response in a row, with no message from the user or the parent agent in between, also tells the agent not to change its goal and to ask the user, stop and report, or find a safer way.

#### Token effect

Only rejected or failed calls add text, one short paragraph each.

#### KV Cache effect

Results are ordinary tool results appended after the response; nothing earlier is rewritten.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Auto requires this layer to be enabled, including when you restore a Session that already uses Auto.
- One denied call stops every call of its response, including calls the reviewer allowed.
- The strict judging rules are chosen by whether the model id contains `deepseek`. A DeepSeek model whose route uses an id without that name gets the standard rules, and any other model whose id contains it gets the strict ones.
- The reviewer omits tool results and host-delivered tool or job outputs, so it does not see what earlier calls returned, whether one failed, or whether the reviewer or user rejected one; it judges from the user’s messages, the agent’s text and the calls alone.
- The model’s judgement can be wrong. The safe-call lists name QiLin’s built-in tools and must follow changes to them; Workspace write lets safe writes reach `.git`.
- Inside `run_code`, the reviewer judges the program’s code; arguments computed at run time and direct Node effects are judged only from that code.
- The agent’s own text, files and compaction summaries are untrusted content that can mislead the reviewer. After compaction it relies on the chained `user instructions summary` produced by the review model rather than repeating every earlier user or parent message verbatim.
- A forked Session keeps the `user instructions summary` records of its inherited history unchanged, while inherited messages are attributed again for the fork’s own parent.
- Mods can submit user-sourced text. The Claude Code mods bridge gives both `$.prompt.submit` and `prompt.submit` hook context user authority.
- A long active span between compactions, or a review model with a smaller context window than the agent’s, can exceed the review model’s window; when a review or compaction request does not fit, the review fails with `CONTEXT_WINDOW_EXCEEDED`.
- Out-of-process children keep their own permission systems after the parent’s delegation call is allowed.
- QiLin’s Session retains its complete log in memory and exposes no asynchronous range reader yet; the event cache backfills through the synchronous `snapshotEvents()` reader under a line-scoped waiver. The migration stays deferred until that reader exists.
- Deferred: a Web badge for each reviewed call; an option to ask the user above a chosen risk; incremental review context that summarizes earlier reviews to save input tokens.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
