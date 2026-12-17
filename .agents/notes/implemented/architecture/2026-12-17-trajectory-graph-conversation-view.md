# Agent Note: The trajectory graph is a conversation View tab

Status: implemented

English | [中文](2026-12-17-trajectory-graph-conversation-view.zh.md)

## Problem

The trajectory graph lived in the right Sidebar's guide page while the conversation header already carries the View tab strip the user reads first. Reaching the graph cost a sidebar expansion, a guide-page click, and a pane swap away from the conversation that produced the records. The projection also stopped at the ledger's structural facts: the serving model a request reports, its retry schedule, the model-visible prompt change it introduced, cumulative token spend, assistant TTFT and decode throughput, the declared tool description, a tool failure's raw reason, and a compaction checkpoint's replaced-item count were all recorded by the engine and drawn only by the ledger, not the graph.

## Decision

The graph is a conversation View: `ui-trajectory` registers the `conversation.view` entry with the id `trajectory` at order 10, directly after Chat, and `ui-conversation`'s existing roster rule hides that id while Developer tools are off. The Sidebar's `trajectory-graph` tab type, its guide entry, and its keyed body seat are removed; the right Sidebar keeps the `trajectory` ledger type, opened by kind from the graph toolbar's Ledger control and from a Chat tool card's inspect action. The graph body renders under one seat now, so its props are the union of the Sidebar pane seat (which the ledger body still uses) and the conversation View seat, and the conversation-only owner share is read through `in` narrowing rather than a hand-typed face.

Focus navigation rides the conversation View request instead of Sidebar tab navigation parameters: a request addressed to `trajectory` carries the tool-call id, the body selects and reveals that record, and `completeViewRequest` consumes it. The body applies a request once by reference and ignores requests addressed to other views without consuming them.

Every enrichment is a fact the engine already records, read through the existing `TrajectorySnapshot` — no new session event and no projection invention:

- request nodes carry `providerMetadata`/`requestConfig` as the serving model (the chip badge), `retry`/`maxRetries`/`retryDelayMs` as the retry schedule, `promptChange.kind` as the prompt-change badge copy, and session-cumulative tokens accumulated over `requests` in `startSeq` order;
- assistant nodes carry the model when the message names no tool calls, plus TTFT and decode throughput derived from `timing` and recorded output tokens, mirroring the ledger's timing panel guards;
- tool records carry `callSchemas`' description and `error.reason`; compaction checkpoints carry `shadowedItemCount`;
- the stats line adds tools, errors, wall-time span, and distinct serving models; turn bands carry the opening clock; search matches the serving model.

## Alternatives considered

**Keep the Sidebar page and add the conversation tab.** Two live graphs of one ledger invite divergent seats and duplicate guide copy; the relocation was the request, and the ledger's Sidebar entry already demonstrates that one trajectory page per surface is the shipped shape.

**Link tool nodes to subagent child sessions.** `SubagentCatalogEntry` records the child's id, creation time, and label — not the dispatching call id — so a graph edge from a Task tool node to a child session would pair records the log never associates. Deferred until a per-call fact exists.

**Show per-request option JSON (thinking, temperature, maxTokens) on graph chips.** The ledger inspector already renders the full request state; duplicating it in the graph inspector buys width, not facts. The graph carries the identity facts (model, retry, prompt change) that change between chips.

## Consequences

The trajectory tab appears beside Chat without touching the Sidebar, and Developer tools keep gating it through `ui-conversation`'s roster rule rather than a new toggle. The Sidebar guide lists the upstream surfaces only. Chat's inspect action still lands in the ledger; the Agent-team tab's port then shipped the cross-package switcher as `uiConversation.openView` ([the Agent-team conversation View note](2026-12-17-agent-team-conversation-view.md)), so a "view in graph" affordance can call it with the trajectory View id.

## Verification

- `pnpm vitest run packages/client/ui-trajectory` — projection, layout, view, registration, and bundle suites, including the new model/retry/cumulative/TTFT/schema/reason/stats cases and the focus-request cases.
- `apps/web/tests/sidebar-right.e2e.ts` asserts the guide lists `files`, `terminal`, and `browser` only; `openTrajectoryTab` in `apps/web/tests/support.ts` and the jsdom scenario in `trajectory-image-display.expected.e2e.ts` walk the conversation tab and the Ledger control.
