---
description: "Use and drive the experimental Web Agent Teams roster, shared task board, and teammate navigation panel, including browser task edits through the Team write bridge."
kind: "package-reference"
---

# @qilin-agent/client-ui-agent-team

English | [中文](README.zh.md)

## Summary

This package ships the 智能体团队 View tab on the main window's tab strip after Trajectory, and reports the Team's shared tasks in the Session panel, where a task row opens the same View. The tab draws the formation graph above the roster and board, reads the Lead Session's `agentTeam` projection, and edits tasks through the Host's `agentTeams` write bridge: create, edit, complete, reopen, delete, and reassign as wire actions. Navigation stays on the addressed-subagent path. Choose it through the experimental Agent Teams Web profile. The projection does not extend the stable API Proxy, store Team state, or register model-facing input.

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

This package ships the Agent Teams Client plugin. No shipped bundle mounts it today; a custom Web profile can mount the `/client` export after the stable Web bundle and the Host-side Agent Teams profile. The root Host export is inert, and the package has no user configuration fields.

### Open the page

The Team page is a conversation View tab, so switching happens on the main window's tab strip beside Chat and Trajectory; the tab is one per Session and reads no View request payload. The shipped profile layer adds the service, tools, and UI without disabling the legacy subagent tools; it is hidden from the Plugins page because the collaboration switch lives per conversation, not as a global bundle toggle.

### Turn collaboration on per conversation

The collaboration switch is in the composer's model menu. The root menu lists `智能体团队协作` with the saved `开启`/`关闭` state; selecting it opens a detail pane holding a Switch and its explanation. Turning the mode on or off writes `team/mode` (source `user`) for the Lead Session through the mounted `agentTeams.setEnabled` bridge, and the Team tools and guidance follow that mode. Disabling a conversation that has already used a model asks for confirmation in a dialog outside the menu before the write; a rejected write stays visible for retry. Addressed and listed subagent Sessions show none of these controls: collaboration belongs to the Lead conversation.

### Read the formation

The `shared-tasks` activity sits in the Session panel after the subagents section and before background jobs. It lists every non-deleted task of the Lead Session's shared board — pending (blocked or ready), in progress, or completed — with its owner in the hover card and its description in the expanded row; a board failure is reported as one attention row. A teammate's panel reads its Lead's board. Each row's end control opens this Team View through `uiConversation.openView`: the mounted Session switches at once, and a request for another Session waits for that Session's shell to mount. Opening performs no projection request beyond the page's own reads; the toolbar refresh re-reads the viewed conversation's projections.

The page opens with the formation graph. Every agent of the conversation's family takes one card: an ordinal avatar, the durable label, its activity, the model its Session selected and creation mode, cumulative tokens, active-turn time, started step count, and whole-percent context occupancy coloured by pressure. Under those facts a stacked bar splits the used share into the meter's system, tool, and message composition with the free window behind it, and the legend above the canvas names the four segments plus the running edge. The Lead card carries the Lead mark, the conversation on screen carries the Current mark, and a running card shows the ongoing loader. Edges run from a parent card down to its children in the child's branch colour, and a running child's edge animates.

A card's facts come from the Session list itself: every summary projection (usage, step totals, timing, model, creation mode, mailbox messages) rides each row, so an unopened agent still states them. Occupancy and composition are summary-excluded, so the page asks the Host for that Session's own cell once per drawn child, bounded to sixteen per mount, instead of opening the conversation.

The canvas follows the measured stage: the tree re-flows on every width change, and when the leaves outgrow one row the levels pack into bands instead of overflowing sideways. Hovering or focusing a card keeps that agent, its parent, and its children lit and fades the rest; clicking or pressing Enter opens that agent's conversation through its durable subagent address. A solo formation states that the graph fills in once the Lead delegates.

Beside the graph, the cross-agent collaboration panel rows the durable traffic the page holds, newest first: a parent handing a child its label (with the child's creation mode and step count), and every peer message an agent received (with its sender and a bounded preview, read from the recipient's `agentMessages` projection). The same column summarizes the shared tasks as read-only rows — status dot, subject over its description, owner — while the editable board stays below. A wide pane seats graph and timeline side by side; a narrow one stacks them.

The board below shares the hovered owner with the graph: hovering a card tints the rows that agent owns, and hovering a row lights its owner's card.

### Inspect and navigate the roster

The page shows the Lead Session's roster from the shared Session store, and updates appear while it stays open. It shows a loading notice while the conversation or Session list is loading, and an unavailable notice when no Team value is present afterward.

Roster rows show durable names and phases. Provisioning and running members use the shared ongoing loader, inactive members use a person icon, and failed members use error. Live Session status supplies running activity; the shared `modelSelection` projection supplies a model when available. The current conversation carries a Current chat tag and cannot be selected. Selecting the Lead from a teammate conversation opens the Lead Session directly. Selecting an active teammate opens its ordinary continuable child address. The Host validates the parent, child, and mode when history opens; later human prompts use the same addressed-subagent conversation.

### Inspect the task board

Ready pending tasks use idle, blocked pending tasks use warning, in-progress tasks use ongoing, and completed tasks use done.

The task board shows task identity, owner, blockers, readiness, advisory write scopes, and overlap warnings. Section headings show member and task counts, and an empty board shows a short description. When the projection reports a rejected persisted Team record, the tab shows that failure above the last valid roster and tasks.

### Edit tasks from the browser

The toolbar refreshes the viewed conversation's projections and opens the create form. The create and edit forms take a subject, a description, blocked task ids, and advisory write scopes; the commit stays disabled until both texts are non-empty, and repeated list values collapse to one entry. Each task card offers complete on an in-progress task, reopen on a completed one, a two-step armed delete, and an owner selector over active members with an unowned option. Every control issues one typed wire action through the `agentTeams` bridge under the Lead's authority, so a teammate conversation performs its writes on the Lead Session.

While one write is in flight the page locks its controls and shows a busy notice. A stale-revision refusal records a conflict notice and refreshes the board so the next attempt starts from the committed revision; any other refusal records the wire diagnostic. A notice stays until dismissed, and an open form stays open beside a notice so the entered values survive a failed commit. Switching conversations resets the page state.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Client export registers its locale dictionaries, the Session panel's `shared-tasks` activity with its row control, and the right-sidebar Team tab through Kylin effects; it mounts the `agentTeams` Remote namespace for its write bridge. Disposing the plugin fiber removes the registrations and withdraws the namespace.

The graph reads the standing `useSessions` and `useSessionStatus` seats only. `squad-model.ts` resolves the family root by walking `parentId`, collects descendants in the parent's durable `subagentCatalog` order and appends rows the catalog does not know yet, then takes each agent's label, mode, running activity, ordinal, tokens, timing, occupancy, composition, and model from the projection values. `squadBarSegments` splits one card's occupancy into the reported composition plus the free remainder, and `layoutSquad` computes the tidy tree: leaves take slots on one row per depth level and each parent centers over its children, while a leaf count above the row capacity packs level bands instead. `TeamBoard.tsx` projects the board into panel rows (`teamActivities`) and supplies the expanded task content and the row control; the control switches the View with `ctx.uiConversation.openView(sessionId, 'agent-team')`, so no page of its own is created. `SquadFormation` measures its stage, draws the edges as one SVG behind absolutely positioned cards, and reports the hovered owner name; `TeamBody` holds that name and passes it back down, which is how a board row and its card light each other.


| File | Role |
|---|---|
| [`src/client/mount.ts`](src/client/mount.ts) | Locale, View-tab, navigation, slot, and Remote-namespace registrations |
| [`src/client/TeamBoard.tsx`](src/client/TeamBoard.tsx) | Shared-tasks activity projection, expanded task content, and the row control opening the Team View |
| [`src/client/SquadFormation.tsx`](src/client/SquadFormation.tsx) | Formation graph: agent cards, branch edges, hover neighbourhood, and card navigation |
| [`src/client/squad-model.ts`](src/client/squad-model.ts) | Pure family, count, layout, and formatting arithmetic for the graph |
| [`src/client/TeamBody.tsx`](src/client/TeamBody.tsx) | Team View tab: roster, board, forms, notices, and busy state |
| [`src/client/team-writes.ts`](src/client/team-writes.ts) | Write face over the `agentTeams` namespace with conflict and refusal handling |
| [`src/client/team-page-store.ts`](src/client/team-page-store.ts) | Page busy and notice state |
| [`src/client/team-model.ts`](src/client/team-model.ts) | Pure roster, board, and form helpers |
| [`src/client/locales.ts`](src/client/locales.ts) | English and Chinese page copy |
| [`src/index.ts`](src/index.ts) | Inert Host entry |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Agent Teams service](../../team/agent-team/README.md) — authoritative roster, task, and projection behavior.
- [Conversation UI](../../client/ui-conversation/README.md) — the stable header slot and addressed-subagent navigation surface.
- [Experimental packages](../README.md) — incubation status and publication policy.

-----

<a id="model-experience"></a>
## Model Experience

None, as this browser projection registers no model-facing input.

#### KV Cache effect

No direct effect; the Team tools and ordinary conversation submission own any later model-visible use.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **No mailbox timeline** — the projection view carries roster and tasks only; peer messages are not shown.
- **The formation draws what the page already holds** — a branch whose own catalog was never read shows as a leaf; the graph requests no projections of its own.
- **Facts stop at the last projection cut** — active-turn time and context occupancy do not tick while the page stays open; the next projection push or the toolbar refresh moves them.
- **No priced cost** — the page states no money. The host's `token-meter` carries route pricing, so a cost figure is one projection away; this package does not read it.
- **Messages are the recipient's own rows** — the timeline reads each agent's `agentMessages` projection, which folds the recipient's log. A deployment without the Agent Teams host service (which registers that unit) shows delegation rows only.
- **Late plugin activation** — after enabling Agent Teams in an already-open conversation, reload the page to receive its Team projection.
- **Model availability** — a model appears only when the shared store has a durable selection or request for that member. Missing cold-cache values stay absent until normal Session loading or a live update supplies them.
- **Ordinary child continuation** — a human message sent after navigation uses the stable addressed-subagent prompt path, not the Team peer mailbox.
- **No lifecycle or workspace controls** — the page cannot spawn, rename, delete, or interrupt teammates, and write scopes remain advisory metadata.
- **The collaboration summary clamps descriptions** — its rows state a task's subject over one ellipsized description line whose full text rides the row's tooltip; the board below carries the whole description.
- **Claim and release stay model-owned** — the browser edits tasks through edit, complete, reopen, delete, and reassign; claim and release remain Team-agent tool actions, and the board has no drag reordering or activity stream.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
