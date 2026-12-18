---
description: "Built-in Context Conversation View: session context activity, attributed token and timing stats, current context composition, and a per-request context browser and timeline."
kind: "package-reference"
---

# @qilin-agent/client-ui-context

English | [中文](README.zh.md)

## Summary

`@qilin-agent/client-ui-context` adds the built-in Context tab directly after Trajectory in the conversation View strip. It shows session context activity, provider-anchored token usage attributed to context categories, timing attribution, current context occupancy, and a per-request context browser and timeline. It is read-only: no Host service, session event, network request, or prompt. Approximate figures marked with ≈ are character-density estimates attributed to reported usage, not billing detail.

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

The web-app bundle mounts this package by default as the `ui-context` row, so users need no installation or configuration. The browser half registers the Context View on `conversation.view` with id `context` and order `15`: after Chat (`0`) and Trajectory (`10`), before the Agent Team View (`20`). It is always visible in every Session and follows the active locale.

The View reads the loaded Session snapshot through framework hooks. The Context stats card counts turns, steps, skill loads, model replies, injections, compactions, user messages, file reads, file writes, tool calls, and shell command names. The Token stats card aggregates reported request usage into system prompt, tool definitions, user messages, injected content, skill injections, tool calls, assistant messages, model thinking, and replies, with the cache hit rate. The Timing stats card attributes active time to model waiting, thinking, replies, tool arguments, tool execution, and other overhead. Current context anchors the latest request composition to the context pressure projection and shows window capacity when the route reports it. The Context browser steps through every request and expands seven groups; the timeline plots each request's input context or its change. No plugin information, promotion, cost estimate, or external link is shown.

## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The package registers one `conversation.view` entry and its `context` locale dictionary; both ride effect wrappers so disposal removes them. The component receives `useTrajectory`, `useProjection`, `t`, and `sessionId` through derived slot props and never holds a transport subscription of its own. `context-model.ts` is a pure fold over `TrajectorySnapshot` and `contextPressure`; the SVG ring and horizontal bar primitives, plus the scrolling stacked-column timeline, live in `ContextCharts.tsx`. The node half `src/index.ts` is an empty Loader entry.

| File | Role |
|---|---|
| [`src/client/index.ts`](src/client/index.ts) | Client plugin entry: dictionaries and the `conversation.view` registration |
| [`src/client/ContextView.tsx`](src/client/ContextView.tsx) | Read-only dashboard sections, browser controls, and timeline mode state |
| [`src/client/context-model.ts`](src/client/context-model.ts) | Pure counts, token and timing attribution, browser groups, timeline, and current composition |
| [`src/client/ContextCharts.tsx`](src/client/ContextCharts.tsx) | Donut and stacked-bar primitives, plus the scrolling stacked-column timeline |
| [`src/client/locales.ts`](src/client/locales.ts) | `context` namespace dictionaries (zh source of truth, en) |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [`@qilin-agent/client-ui-trajectory`](../ui-trajectory/README.md) — the Trajectory snapshot and the view this dashboard follows.
- [`@qilin-agent/token-meter`](../../llm/token-meter/README.md) — provider usage, context pressure, and the context breakdown projection.
- [`@qilin-agent/client-ui-conversation`](../ui-conversation/README.md) — the Conversation View roster, locale seat, and standard Session props.

-----

<a id="model-experience"></a>
## Model Experience

None, as the dashboard only reads the already-loaded Session snapshot and projections for a human and contributes no prompt, model-facing text, tool schema, message, or tool result. The panel does not alter model behavior, Session state, or persisted data.

#### KV Cache effect

None; the package never assembles or sends provider requests and adds no model-visible input.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define current package constraints, not a task backlog.

- **Attribution is heuristic** — input categories split provider-reported prompt tokens by character-density estimates; timing splits generation time by output-token weights, and shell commands are derived from recorded bash/pwsh arguments only, including subcalls present in the loaded window.
- **Loaded window only** — the dashboard folds the loaded Trajectory snapshot; older Session history outside the window is not included. Compaction requests have no prompt snapshot, so their system and tool shares are not attributed.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

Run `pnpm exec vitest run packages/client/ui-context/tests` for the pure model, component, formatter, and registration tests. Rebuild client artifacts with `pnpm run build` before checking the live Web UI.

</details>
