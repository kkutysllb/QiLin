---
description: "Shared Workspace browser and picker plugin for the qilin web client: grouped or flat session rows, add/edit/reorder, search, fork, archive, and the directory-flow picking holes."
kind: "package-reference"
---

# @qilin-agent/client-ui-workspace

English | [中文](README.zh.md)

## Summary

This package lets users browse grouped or flat Session lists, choose a Workspace for a new Session, and manage Workspaces and Sessions through add, edit, reorder, pin, search, fork, archive, and Workspace deletion. Pending interactions appear as warning dots, active scheduled tasks as alarm markers, and subagent-origin Sessions remain hidden. Canonically distinct folder paths remain separate Workspaces. Adding a Workspace requires a composed directory picker; without one, the add action is unavailable. The new-task screen carries the run-mode chip: each tag remembers its own preset and offers the others, the coding preset included.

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

Use the sidebar to browse Workspaces and their Sessions, reorder them, and start new ones; use the picker in the Session Intent hero to choose a Workspace for a new session. An open Workspace shows five non-blank Sessions by default and keeps the selected blank **New Session** as one provisional extra row until its first prompt. **Show more** reveals the hidden remainder; closing and reopening the Workspace restores this folded projection.

### Reordering and view options

**Last updated** orders ordinary Sessions by their latest user prompt or steer time, newest first, in both grouped and flat views. **Manual** freezes the current displayed order and holds positions when activity changes; newly discovered ordinary Sessions append to the end, newest first when several arrive together. Returning to Last updated discards every manual position, and entering Manual again freezes the then-current recency order. The browser defaults to Last updated and remembers the selected mode across reloads. Dragging an ordinary Session applies the move locally and selects Manual. The selected blank **New Session** is always pinned first and cannot be dragged; after its first prompt it becomes an ordinary draggable row, retaining its first position in Manual or following its current timestamp in Last updated. In a collapsed group, drag boundaries follow rendered rows and place the source before intervening hidden rows, so a drag cannot hide its source. Session display orders for real Workspaces, Ungrouped, and the flat list are browser-local; Workspace group drag order remains Host-durable. In the flat list, Sessions belonging to pinned Workspaces lead as a block without gaining Session-level pin markers or changing their saved positions.

### Session folding

Each Workspace shows a contiguous prefix of its Sessions up to a per-group watermark. Five non-blank rows are the base, and the selected blank row always shows. The watermark rises to cover every running, waiting, unread-completion, or current Session within the first 50 rows, and to a search-reveal target at any row; it never falls on its own. **Show more** raises it by one base step, or to every row when the remainder fits, and **Show less** or folding the group — including any ancestor — resets it. A group hidden under a folded ancestor raises no watermark while it is hidden.

### Workspace hierarchy

Choose **Add workspace** and select a directory to register it and open a Session. **View options → Group by** defaults to **WorkSpace**, which lists Workspaces as sibling sections: pinned Workspaces lead (most recently pinned first), then unpinned Workspaces inside a Git work tree, the rest, and finally Ungrouped Sessions. A pinned Workspace opens with its Sessions unless the user collapsed it, and a divider separates the pinned block from unpinned Workspaces. The Ungrouped section has no backing Workspace, so its row offers no New Session control. Each project row names its own kind in a leading badge — **Code** for a repository, **Other** for a plain directory — and draws a branch glyph in the first case and a folder glyph in the second. Repositories lead whatever order the Host lists, and each kind keeps the Host's own project order inside it, so dragging a project reorders it only among its own kind. The first page holds every pinned Workspace plus the most recently used unpinned Workspaces up to ten — activity is the newest Session update inside a Workspace, or the Workspace's own last mutation when it holds no Session — and the rest fold under **More {n} workspaces**; that disclosure expands, collapses, and remembers its state in the browser. Select **Workspace Tree** to nest each Workspace under its nearest registered ancestor, including Workspaces added later. Each Workspace keeps its own Sessions and row actions. Child Workspaces appear before the parent's own Sessions. Ancestors start expanded unless a saved collapsed state exists. A saved collapse also hides the current Session; ancestor folder icons stay highlighted when a descendant Workspace contains it. Row fills and hit targets span the same width at every level; only the contents indent. Workspace dragging reorders siblings; dropping on a descendant targets the nearest compatible ancestor, so an expanded parent can be moved past without collapsing it. Search-result navigation expands every ancestor. Grouping and expansion are saved in the current browser; switching modes preserves each Workspace's expansion preference, and the single-list view stays flat.

Hierarchy uses registered canonical paths only. It does not scan for projects or resolve symlink aliases. Nesting does not change Session working directories, logs, or Workspace membership. Deleting a parent Workspace leaves its child Workspaces registered and places them under their next registered ancestor, or at the root.

### Search

Collapsed search is one header action beside the view and add actions: activating it expands the field across the header. The **View options** menu carries an archived filter (**Hide archived** / **Show archived** / **Archived only**); the choice persists with the other view preferences and drives the list and its search together — search results arrive with the matching `archived` choice, and an archived-only empty list offers the way back to the default view.

A non-blank query replaces either browsing mode with one flat result list — case-insensitive title and Workspace substring matches appear immediately, with the query's terms marked in place, while a 250 ms debounced `session/searchStream` request adds ranked content hits as the Host index finds them, each excerpt carrying its matched ranges marked in place. Each new query or filter change aborts the preceding stream. A `done` frame with `complete: false` keeps the earlier pages in place, pulses a skeleton tail, and repeats itself on the configured retry pause (backing off to `searchRetryMaxMs`) until the index settles; a failed stream leaves the current hits visible with a failure notice, and a `done` frame reporting no usable search index shows the metadata-only notice. When the Host reports more matches than the window holds, a **Show more results** control requests the next larger window (`expanded` with the already-delivered ids as `seen` and `continuation`); the merged window caps at the `searchExpandedLimit` Host bound. An archived result row renders grayed with a restore control that unarchives the Session in place, gated by the viewer's `workspace/unarchiveSession` access. Choosing a result clears and collapses search, opens the Session, and scrolls its row into view in the configured browsing mode; grouped browsing also expands its Workspace and the full Session list when required. Opening or closing search in the expanded sidebar animates the header's trailing inset, inline padding, and gap together with the field over 180 ms, and a reduced-motion preference settles them at once.

### Managing sessions

The Session row's Rename action opens a dialog prefilled with the row's display title; confirming an unchanged title is deliberately allowed — it pins the current automatic title against regeneration. Rename uses a temporary `workspaceOperation` reference, while fork-title assignment uses a temporary `controllerOperation` reference inside Session Controller; both await the reference's initial history opening. Archive commits without a confirmation dialog, from the row menu or the hover strip, and the row disappears from every grouping surface when the archive-set echo lands. Fork forks at the source's last completed turn, increments the inherited persisted title on the client, and then opens the child. Workspace Delete opens a confirmation that states the retention boundary; success removes the group while its Sessions remain under Ungrouped. The Workspace row menu leads with Edit workspace — the Edit workspace dialog holds the Workspace's name and the folders of its saved environment: add a folder, remove one, make one the main folder, with at least one kept, and a folder the Host reports missing or not a folder is marked Unavailable instead of its path; saving writes a changed name and the changed folder list, and a save the Host refuses keeps the dialog open with the reason. The Workspace row menu next offers Pin workspace or Unpin workspace, capped at five pinned Workspaces; a sixth pin is refused by the Host and reported as a notice. It also offers Archive all sessions, which archives every unarchived member of that Workspace in turn, and is disabled when all members are already archived. The Session row menu lists Pin or Unpin, Rename, Mark as read or Mark as unread (unarchived Sessions only, through the Host reading record), Fork, Copy Session ID, and Archive or Unarchive; the same actions are contributed to the shared context menu.

The Session row's **Copy Session ID** action closes the menu and writes the complete id to the clipboard without retaining the Session, loading its history, or calling the Host; it sits before Archive or Unarchive in the menu. A successful copy reports through the notice slot; a failed copy can be retried from the menu. The conversation header also offers a More menu with the same Copy Session ID action.

Delete, the last item of the Session menu after Archive, shows in the error color and appears only while the Host's Session storage supports deletion and access allows `workspace/deleteSession`; subagent and side Sessions have no row, so this entry deletes ordinary Sessions only, and another plugin's menu raises the same confirmation and notices through `uiWorkspace.requestSessionDelete`, as the side conversation plugin does for a side conversation. It asks "Delete this session?", or "Delete this side conversation?" for a Session whose origin is `side`, which also states that the main conversation it came from is not affected, and closes as soon as Delete is pressed. Once the deletion is confirmed, this window hides the Session from the list, search, and recent views and moves a main view showing it to its Workspace's New Session page; after the deletion completes, its subagents and side conversations are hidden too, and other windows drop the Sessions as the Host removes them. Archiving or deleting the Session in the main view, or finding that the Host no longer stores it, opens the New Session page of the Workspace that lists it; the main view stays empty when no Workspace lists it. Success, or a Session already deleted elsewhere, shows "Deleted" without undo; when the Session is still in use, or the deletion fails for another reason, a notice says so and the Session reappears in every window.

Notices are keyed: the browser raises one `{ kind, seq }` notice, a `shell.overlay` entry dispatches it to the keyed `workspace.toast` slot, and each shipped kind registers its own localized display data. One package-local Factory renders every notice through the shared Toast primitive, so a new notice kind needs only its display registration.

Workspace pinning is Host-durable too: pinned Workspaces lead the project list, open with their Sessions and draw a pin marker that unpins on click, at most five may be pinned, a divider separates them from unpinned Workspaces, and unpinning clears the pin timestamp. Session pinning is a registry-global fact, not a browser-local order: the row menu and its hover button toggle it, a pinned row leads its group and the flat list and draws a marker in the trailing cell, and the Host call fronts the Session in every saved manual order that owns it. Unpin leaves those saved positions alone. An archived Session cannot be pinned, and archiving drops its pin in the same durable write.

A Session title wider than its row is clipped with an ellipsis at rest. Hovering the row marquees the title at a constant speed to its far edge — the incremented title of a fork, for example — and reveals it without the ellipsis, fading both clipping edges over 12 px while it travels; leaving the row returns the title to its start in one step. Overflow of 8 px or less stays put, and a reduced-motion preference jumps straight to the far edge instead of crawling.

### Pending interactions

Session rows render the runtime's live `pendingInteraction` classification: approvals report **Waiting for approval**, plan reviews report **Plan awaiting review**, and ordinary questions report **Waiting for answer**. Every pending interaction uses an amber warning dot that takes precedence over the running indicator.

### Active Schedule markers

Grouped and flat Session rows, plus search results, show an outline alarm when `SessionSummary.projectionValues.schedule` is a non-empty array. The marker sits after the title; an ordinary row keeps its update time after the marker, while a search result has no update time. It is not a button, has no independent pointer action or tab stop, and clicking its area still opens the row. The localized tooltip and matching screen-reader label say **Has active scheduled task**.

The value is intentionally best effort for cold Sessions. An identity-matching usable projection-cache row can prewarm the alarm without opening the Session; a missing or stale cache may briefly omit or retain it. The marker means only that the current list value contains an undispatched or undeleted Schedule record. It does not report whether a Schedule runtime is live or able to wake the Session.

-----

`ctx.uiWorkspace.openSession(target)` synchronously replaces the owned `mainView` reference and returns the main area to Conversation without waiting for `reference.ready`, so history loading renders inside the selected Session view. The target may be a known Session id or a durable direct-parent subagent address; an explicit address does not require a preloaded parent catalog. `openWorkspace(id, beforeOpen?)` and `forkSession(id)` open their result only if no later navigation has superseded the request; New Session uses `openWorkspace`. The optional synchronous preparation callback runs after the target is retained and only for a current Workspace request, so superseded requests do not move composer drafts. Navigation or owner disposal suppresses the late UI commit, not the underlying Session creation. Archiving the main Session releases its reference and clears the main selection. Selection failure leaves a global panel visible. Session rows read `usePanelInfo` to suppress their selected appearance while a global panel is active; search and directory-picker focus alone do not leave that panel.

Leaving the main view keeps the Session's loaded history through a `recentViews` reference (default limit 10, excluding blank, archived, removed, running, waiting, and unread-completion Sessions from eviction). Returning to a recent Session reuses its resident Session scope and loaded event window instead of reopening from disk, so the conversation stays rendered without a reload; pinned Sessions take eviction slots only after unpinned ones, and evicted Sessions return only after the main view leaves them again.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The package is one composition: both target slots are declared by other plugins, so `apply` uses `slots.inject()` to register for each declaration lifetime and re-register after a declaring slot is restored.

### The directory-flow hole

Each registration declares a **directory-flow child hole** (`single` kind: `conversation.hero.workspace.directoryFlow` / `sidebar.workspaces.directoryFlow`) that the composed picker package's client half fills with its picking interaction — the `-native` backend's renderless OS-chooser driver, an in-app browsing dialog under a `-browse` composition. The flat **Add workspace...** action renders only while the surface's hole is occupied; an empty hole means the composition has no picking affordance. This package owns the trigger and the adoption: the occupant reports one picked path per open through the hole's owner conversation (`open`/`busy`/`onPicked`/`onCancel`/`onError`), and the owner adopts it through the object layer, selecting the committed Workspace only after its list projection has refreshed. When the Host withholds a directory as `workspace/installation-directory`, because it lies inside the installation directory that an application update replaces, the owner shows its own dialog instead of the folder-error dialog: **Add anyway** repeats the request with `acceptInstallationDirectory`, **Choose again** reopens the flow, and closing the dialog adds nothing; the adoption stays busy until the person answers. The Edit workspace dialog asks the Host with `insideInstallationDirectory` before a picked folder joins the folder list: a folder inside shows the same dialog, **Add anyway** lists it and the save then sets `acceptInstallationDirectory`, **Choose again** reopens the picker, and closing lists nothing; a reader who may not call `workspace/checkResources` is asked when the Host refuses the save instead, with **Cancel** in place of **Choose again**.

### The hero run-mode chip

The chip occupies the conversation hero's `conversation.hero.agentPreset` hole and turns the workbench owner's per-tag preset memory into a choice: the menu lists the active tag's shipped presets in tag order, trails a roster preset neither tag names (a user copy), and hides itself while the roster is unavailable, failed, or offers fewer than two choices. A pick records the tag's new-task preset — the next task names it at create — and immediately rebinds the on-screen blank session, whose composition the Host locks once a turn runs. The registration sits below the default priority so a composition that deliberately re-enables the retired `ui-agent-preset` seat keeps the cell.

### View state

Workspace and Session rows take their metrics from the properties the sidebar root inherits to this region. The expanded-row padding minus the paint inset sets the leading cell, the label gap spaces the cells, and the inset itself rides a transparent border so the hover fill stays inset without moving content; a Session row shows the same gap on its title margin instead of the row. Trailing actions sit 13 px apart on 16 px control cells, and each button carries a 24 px click target centred by a -4 px margin. The time label pulls 1 px so its edge matches the action strip, the section label keeps a 1 px left offset, and Session insertion markers compensate the row's transparent border. On a coarse pointer the hover-only verb strip is always drawn, the archive verb yields its cell to the menu and pin verbs (it stays in the row menu), a tapped row keeps no hover fill, and a Workspace row toggles from Enter or Space.

Once the Workspace list baseline is ready, browser-persisted expansion and manual Session-order records retain only current Workspace ids plus Ungrouped and the flat-list account. `WorkspaceView.sessionIds` supplies real-Workspace membership, not Session display order. View actions require the current account orders explicitly. Flat-list membership and ordering use Session ids; row rendering adds status indicators once. Entering Manual snapshots every active account from the current display; reconciliation retains saved members that still belong to the account, removes departed members, and appends newly known members by recency. A new membership entry without a Session summary is omitted until that summary arrives, while an already saved slot survives a temporarily missing summary. During Workspace reconnection, Manual records an observed blank Session at the front of its saved flat and known group orders without removing other saved members; full membership reconciliation waits for the Workspace baseline. This reconciliation remains mounted while the sidebar is a rail or search replaces its body. Last updated derives directly from each current list snapshot without reading or writing saved positions; equal timestamps use Session ids as a stable tie-break. The shared sidebar projection hides rows whose durable Session summary has `origin: 'subagent'`, and each visible ordinary row inherits the blue activity indicator while any descendant reached through uninterrupted subagent-origin lineage is running. The same pure derivation reads the Schedule key from list projection values for grouped, flat, and search nodes; the package uses only the type-only `@qilin-agent/schedule/client` dependency and does not import the Schedule runtime or `ui-schedule`.

Row motion belongs to [AnimatedRows](../ui-primitives/src/AnimatedRows.tsx). The grouped tree and the flat list render through it and key every row with `data-row-key` (`workspace:<key>`, `session:<id>`, `overflow:<group>`, `workspaces:pin-divider`, `empty`); it measures keyed rows before and after commits that change membership or order, glides and fades them with native animations, and paints removed rows as inert copies outside the scrolling list. Initial loading, drag commits, overflow expansion, and view-option changes settle immediately, and a reduced-motion preference skips the animation.

### Hover cards

Workspace and Session hover cards copy the value their row clips: activating a Workspace card writes its full directory path, while activating a non-blank Session card writes its full display title. A provisional blank New Session card remains read-only because its localized label is a placeholder rather than session content.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

These pages cover the sidebar host, the hero surface, and the picking backends.

- [ui-sidebar](../ui-sidebar/README.md) — the sidebar shell hosting the `sidebar.workspaces` hole.
- [ui-conversation](../ui-conversation/README.md) — the chat surface hosting the Session Intent hero's picker hole.
- [directory-picker-native](../../host/directory-picker-native/README.md) — the OS-chooser backend filling the directory-flow hole.
- [Workspace Controller](../../api/workspace-controller/README.md) — the Host mutations and framework-neutral Client projection that own Workspaces, membership, and Workspace group order.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package is a browser-side UI plugin layer that registers nothing model-facing.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits define the search depth, the archive surface, and the picking carrier; they are current package constraints.

- **No fuzzy content search or event deep links** — the content backend uses literal token/phrase matching, and selecting a result opens the Session rather than the matching event.
- **Session deletion has no undo, and unarchive lives in Settings** — a deleted Session cannot be restored; browser-persisted view records keep the ids of deleted Sessions and never read them again because ids are not reused. The archived-sessions Settings page ([ui-settings-unarchive-sessions](../ui-settings-unarchive-sessions/README.md)) owns viewing and restoring archived Sessions; Workspace registration deletion does not delete Sessions.
- **Pending user interaction is not aggregated into collapsed groups** — a waiting row inside a collapsed group lights no group-header indicator and becomes visible only after that group is expanded.
- **Native folder selection depends on the local Host carrier** — under the `-native` composition, in-process or remote browser deployments cannot open a local operating-system dialog; remote-capable picking is the `-browse` composition's in-app flow.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
