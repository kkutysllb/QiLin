# Agent Note: The Agent-team tab is a conversation View, and View switching is a service

Status: implemented

English | [中文](2026-12-17-agent-team-conversation-view.zh.md)

## Problem

The Agent-team panel lived in the right Sidebar behind a guide entry, with a header tag toggling it and a task-row control opening it by tab kind — three seats for one surface. The main window's tab strip already hosts the conversation's Views, and the trajectory graph had just moved there ([the trajectory graph conversation View note](2026-12-17-trajectory-graph-conversation-view.md)). Moving the Team tab left its two openers pointing at a seat that would no longer exist, and no cross-package channel could switch a conversation View: the selection store is framework-bound per mounted occurrence, so only ui-conversation's own shell could write it.

## Decision

`ui-agent-team` registers the Team page as the `agent-team` conversation View at order 20 — directly after Trajectory — with the same page store and write face the Sidebar body carried. The Sidebar tab type, its guide entry, its keyed body and title seats, and the header's toggle tag are removed; the Session panel keeps the shared-tasks activity, and its row control switches the View instead of opening a Sidebar tab.

View switching becomes a service capability on ui-conversation, the owner of View selection: `uiConversation.openView(sessionId, view)` and the delegate/queue pair behind it. The shell's own registration installs a delegate carrying its framework-bound store actions; `openView` applies at once when the request names the mounted Session and otherwise queues the request, and the named Session's shell mount consumes the queue ahead of its persisted preference. The roster (including the Developer-tools hiding of the trajectory View) resolves inside the shell's delegate, so a service caller cannot bypass the roster. The Write face, the store factory, and the TeamBody props move to the conversation View seat unchanged.

## Alternatives considered

**Keep the header tag and point it at the tab strip.** The tag duplicated the tab strip's own switcher one row above it; after the port it had no seat to toggle and no state to reflect that `aria-selected` does not already cover.

**Expose the conversation store handle on the service.** The store handle mints instances per scope outside the framework's cache; writing through a fresh instance would land beside, not in, the mounted shell's store. The delegate carries the framework-bound actions instead, and the queue covers the not-mounted case.

**Keep the row control opening a Sidebar tab.** The Sidebar page would have to survive only as a row-action target, splitting one surface across two seats — the exact shape the trajectory port removed.

## Consequences

The Agent-team tab sits beside Chat and Trajectory without touching the Sidebar, and the experimental profile gates it as before. `uiConversation.openView` is now the one cross-package way to switch a conversation View; a Chat tool card's "view in graph" affordance can call it with the trajectory View id, replacing the prediction in the trajectory note. The queue is last-wins per Session and drains on mount, so a burst of requests leaves exactly one pending switch.

## Verification

- `pnpm vitest run packages/client/ui-agent-team packages/client/ui-conversation` — 799 tests, including the `agent-team` conversation View registration (order 20, label from the dictionary), the row control's `openView` call, and the service's immediate/queued/unknown-session branches.
- `npx tsc --build --force` on both packages is clean.
