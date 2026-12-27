---
description: "Built-in Context Conversation View: session context activity, attributed token and timing stats, current context composition, and a per-request context browser and timeline."
kind: "package-reference"
---

# @qilin-agent/client-ui-context

English | [中文](README.zh.md)

## Summary

`@qilin-agent/client-ui-context` adds the built-in Context tab directly after Trajectory in the conversation View strip and a compact Context card to the Session panel's Environment area. The tab shows attributed token and timing stats with per-request activity strips, current context occupancy, a per-request browser with comparison modes, a scope-aware timeline, context events, file activity, and shell command history. It is read-only: no Host service, session event, network request, or prompt. Approximate figures marked with ≈ are character-density estimates attributed to reported usage, not billing detail.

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

The web-app bundle mounts this package by default as the `ui-context` row, so users need no installation or configuration. The browser half registers the Context View on `conversation.view` with id `context` and order `15`: after Chat (`0`) and Trajectory (`10`), before the Agent Team View (`20`). It also registers a `conversation.session.panel.section` entry with id `context` and order `10`, shown after the built-in Environment section. Its compact card summarizes current occupancy and composition, the recent delta bars, and tool, command, skill, and subagent counts; its summary, timeline, and count controls open the Context View with the matching focus identity. Both surfaces are always visible in every Session and follow the active locale.

The View reads the loaded Session snapshot through framework hooks. The Context stats card counts turns, steps, skill loads, model replies, injections, compactions, user messages, file reads, file writes, tool calls, and shell command names. The Token stats card aggregates reported request usage into system prompt, tool definitions, user messages, injected content, skill injections, tool calls, assistant messages, model thinking, and replies, with the cache hit rate and a per-request activity strip. The Timing stats card attributes active time to model waiting, thinking, replies, tool arguments, tool execution, and other overhead, with its own per-request strip. Current context anchors the latest request composition to the context pressure projection and shows window capacity when the route reports it. The Context browser steps through every request, compares it with the previous step, previous turn, the full loaded session, or changed groups only, shows estimated and reported totals, and expands seven groups, with DNA mode opening all of them. The timeline plots each request's input context or change, with step, turn, and all scopes, adaptive or fit width, a time-range selector, event markers, and a stacked area over stacked bars. The Context events card filters injections, compactions, prunes, and model switches with turn/step tags, token deltas, and clocks. The File activity card filters reads, writes, searches, and images, filters by path, sorts by count, lines, latest, path, or file name, and shows activity counts, line changes, and last activity. The Command execution card summarizes count, total duration, failures, and background launches, notes the slowest, failed, repeated, and background commands, filters by program, sorts newest or oldest, and shows status, description, program tags, command text, clock, duration, and output lines. No plugin information, promotion, cost estimate, or external link is shown.

## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The package registers one `conversation.view` entry, one `conversation.session.panel.section` entry, and its `context` locale dictionary; all ride effect wrappers so disposal removes them. The components receive `useTrajectory`, `useProjection`, `t`, and `sessionId` through derived slot props and never hold a transport subscription of their own. The panel card's injected `openContext` calls `uiConversation.openView(sessionId, 'context', focus)` and dismisses an overlay after navigation; ContextView consumes that one-shot `viewRequest`, switches the timeline to delta mode when asked, scrolls the addressed section into view, and acknowledges it. `context-model.ts` is a pure fold over `TrajectorySnapshot` and `contextPressure`; its event list consumes `pruneEvents`, the Trajectory snapshot's projection of logged `compaction/prune` entries. The SVG ring, horizontal bar, per-request activity-strip, and area-and-marker timeline primitives live in `ContextCharts.tsx`; event, file-activity, and command cards live in `ContextRecords.tsx`. The node half `src/index.ts` is an empty Loader entry.

| File | Role |
|---|---|
| [`src/client/index.ts`](src/client/index.ts) | Client plugin entry: dictionaries, the `conversation.view` registration, and the Session panel section registration |
| [`src/client/ContextView.tsx`](src/client/ContextView.tsx) | Read-only dashboard sections, browser comparison modes, timeline controls, DNA state, and one-shot focus handling |
| [`src/client/ContextRecords.tsx`](src/client/ContextRecords.tsx) | Context event, file activity, and command execution cards with filters, path search, sorting, and summary notes |
| [`src/client/ContextPanelCard.tsx`](src/client/ContextPanelCard.tsx) | Compact Environment-area card: occupancy, composition, delta bars, activity counts, folding, and Context View focus links |
| [`src/client/context-model.ts`](src/client/context-model.ts) | Pure counts, token and timing attribution with per-request activity, browser groups, timeline, current composition, events, file activity, and command statistics |
| [`src/client/ContextCharts.tsx`](src/client/ContextCharts.tsx) | Donut, stacked-bar, and activity-strip primitives, plus the scope-aware stacked-area and marker timeline |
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

- **Attribution is heuristic** — input categories split provider-reported prompt tokens by character-density estimates; timing splits generation time by output-token weights; shell commands are derived from recorded bash/pwsh arguments including loaded subcalls; file line changes are line diffs over recorded result metadata; event token deltas are estimates except model switches, which carry no delta. Malformed or window-cut tool arguments are omitted.
- **Loaded window only** — the dashboard folds the loaded Trajectory snapshot; older Session history outside the window is not included. Compaction requests have no prompt snapshot, so their system and tool shares are not attributed; prune events cover logged `compaction/prune` entries in the loaded window, and browser aggregation combines loaded requests only.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

Run `pnpm exec vitest run packages/client/ui-context/tests` for the pure model, component, formatter, and registration tests. Rebuild client artifacts with `pnpm run build` before checking the live Web UI.

</details>
