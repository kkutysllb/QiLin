---
description: "Client Tool presentation plugin for the qilin web client: whole-call tree composition, the keyed per-tool view slot, and the built-in atomic tool cards."
kind: "package-reference"
---

# @qilin-agent/client-ui-tool

English | [中文](README.zh.md)

## Summary

`qilin-client-ui-tool` is the client Tool presentation plugin of the qilin web client: it renders every tool call in the conversation. `ui-conversation` dispatches each ordered `tool-call` Conversation Node through the matching key of `conversation.chat.node`; this package renders its root and coding dispatch children, then dispatches every atomic call through the keyed `tool.call.toolview` slot. Unregistered Tool names use the generic card. Business UI packages register only their wire Tool names and atomic views — they do not pair Session events, rebuild the transcript, or own root/subcall topology, because the Runtime remains authoritative for call/result pairing, lifecycle, and recursive `subCalls` projection.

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

Tool calls appear in the conversation as cards: a root call tree with its nested subcalls, each atomic call rendered by its owning view. Users see running, successful, failed, and interrupted states that come only from the frozen call/result slice, and can open files or inspect calls through the Host callbacks.

The `list_agents` summary counts subagents in the recorded result. The expanded list keeps the root `lead`, which the count excludes. A nonempty result without a named root shows the total agent count.

A program call (`run_code`, `cua_run_code`) appears as one row. Before its first subcall the row shows the program's description; from then on it shows what the subcalls do, their count as text after that title when there are several (“Read file ×2”), and then the description: most built-in tools belong to one activity named by a short singular phrase (“Read file”, “Run command”, “Computer use”), so a program that reads a file and an image shows “Read file” with that activity's icon. The computer and browser activities share the cursor glyph. Subcalls of different activities, and tools no activity covers, show “Tool call”. The row starts collapsed; with Work details set to Verbose it stays open and cannot be collapsed. A failed call shows “Failed” after the description and an interrupted call “Stopped”; a narrow row truncates the description and keeps the rest whole. Opening the row lists the source-code row, which opens the program source and output and shows a failed call's first error line, followed by the subcalls. More than 24 subcalls list the first 20 followed by a “Show more” row stating how many are hidden; each click doubles the listed count until every subcall shows, and collapsing and reopening returns to the first 20. QiLin also registers dedicated views for its workflow and Ralph loop tools, which the program row does not wrap.

A collapsed `web_fetch` row links its http(s) URL, which opens in a new browser tab; a failed fetch with a classified network-failure code shows a localized cause and hint as its failure summary and keeps the recorded message in its output. Settled foreground commands with a nonzero exit code, a terminating signal, or an explicit missing exit code keep their description in ordinary text and show a neutral red-dot capsule with the recorded status; running, successful, and background calls omit it.

`subagent` and `subagent_fork` creation rows stream the first line of `description`, falling back to the first nonempty `prompt` line after preparation. Creation receipts read `kind: activation` and `name` from result metadata; historical metadata with `subagentId` shows the agent Session id, and only results without metadata use text parsing.

Before dispatch, a named model call appears as one non-expandable row with its tool-owned icon and title. A generic row shows `Tool call · <tool name>`. Read/write/edit show an openable path once `file_path` closes and decodes without errors; write/edit show `NKB` after that path once content arrives. That path, and each file a multi-file patch names, leads with a file-type badge and keeps the blue link text in every row state; the row's own shimmer signals activity. Error and stopped rows omit the size and diff totals. `tool/call` enables the existing call presentation; completing an argument block alone does not start execution.

### Registering a business tool view

An owning business package registers its wire Tool name into `tool.call.toolview`:

```text
ctx.slots.inject('tool.call.toolview', () =>
  ctx.slots.register({
    name: 'tool.call.toolview',
    key: '<wire tool name>',
  }, BusinessToolRow))
```

The owner payload is `ToolCallOwnerProps`: `callId`, `toolName`, the `phase` discriminant and its stage-specific `block`, optional `cwd` and `home`, the Gateway-authorized `loadImage` loader (for a view whose result carries durable images), and plain `openFile`/`inspect` callbacks. A PTC dispatch block retains its event's `parentCallId`; a root Session call has no such field, so descendants route through the same keyed dispatch — a registered view such as `read_image`, `web_search`, or `web_fetch` renders its card there, and unregistered descendants keep the generic flattened form. Path summaries relativize to the Session cwd first, then replace a leftover POSIX Host home with `~`; `filePath` and Host open prefer the operation-time absolute result path while displayed labels keep the authored argument. Successful older root results retain their argument fallback; pending relative paths wait for a result. The registration receives the normal Session slot runtime share but no React node or Runtime service. Generic result output preserves block order and displays image attachment names or IDs with dimensions and byte counts.

### Registering a call annotation

A package that owns a fact about calls, such as a review result, registers an entry into the `tool.call.annotation` list slot to show it beside every call's summary line without replacing the call view:

```text
ctx.slots.inject('tool.call.annotation', () =>
  ctx.slots.register({ name: 'tool.call.annotation', id: '<owner id>' }, Annotation))
```

The owner payload is `ToolCallAnnotationOwnerProps`: `callId` and `toolName`. The call tree renders the list slot once per call and supplies the result through a `DisclosureAccessoryProvider` to the accessory seat after the row's header line, outside the disclosure target; a row built on `DisclosureRow` shows it without placing anything, a view with other row markup shows none, and a program call shows its entries on its header row instead of its disclosed rows. Entries render a compact inline element no taller than that line, or nothing.

### Built-in views

Every registered view receives the explicit `preparing`, `start`, and `result` props declared in [the Tool slot types](src/client/contract/slots.ts). Shared rows use the same `ToolRow` in all stages. Their row model selects the title and combines any generic tool-name prefix with the available argument summary independently of lifecycle state. Tool-owned titles omit the English name. The shared argument parser returns no call during preparation and does not parse partial JSON. Write/edit use separate preparing and dispatched components, so only the preparing component invokes `useToolCallArgumentsPartial`; start and result share the dispatched component. Custom renderers such as Bash, Skill, and Cordis handle preparation separately; their argument-dependent components accept `StartedToolCallViewProps`.

This package owns the generic fallback and the built-in shell/pwsh, read, read_image, write/edit, running `str_replace_editor` `create`/`str_replace`, grep/glob, web, todo, question, and coding dispatch presentations. Structured cards derive directly from first-party raw event fields; Host `presentCall` and `presentResult` values never enter the Client. Running atomic rows share one left-to-right highlight across their titles, separators, summaries, and suffixes, while settled rows stay static. Running and settled foreground standard `bash`/`pwsh` and `terminal_send` calls use terminal cards at the root and in coding dispatch children, subject to the same argument, result, and error checks. Persistent `bash`/`pwsh` calls use terminal cards only while running. Shell output ending in a recognized spill-policy notice uses expandable generic output in shell rows and generic output in Details; a displaced or omitted exit marker cannot establish success. Settled persistent-shell results stay generic because reset and partial-output diagnostics do not always describe one process exit status; root persistent results are expandable. Valid explicit background `bash`/`pwsh` calls use the terminal Start presentation; a successful launch acknowledgement retains the command and cwd in a static command-only card without output or execution status. Launch failures retain generic arguments and errors, while background `terminal_send` stays generic. Inspect preserves the original arguments and acknowledgement; later job output is not attached to this card. The acknowledgement does not report the job's exit status. A settled foreground command with a nonzero exit code, a terminating signal, or an explicit missing exit code keeps its description in ordinary text and shows a neutral red-dot capsule with the recorded status; the description truncates to reserve the capsule's space, and running, successful, and background calls omit it. A native or coding dispatch failure carrying `AUTO_REVIEW_DENIED`, `AUTO_REVIEW_STOPPED`, `AUTO_REVIEW_USER_REJECTED`, or `AUTO_REVIEW_FAILED` keeps the call's title and summary in the error or stopped state and shows one normalized not-executed reason or cause when expanded; a missing or whitespace-only reason uses localized fallback text. A program call keeps its description on its header row, which shows Failed or Stopped as for any other program call; its source code row is that generic row. Session and SDK error details keep the original reason. A successful question row pairs call questions with result answers by their stable ids and shows readable question/answer lines when expanded. A cancelled or interrupted row shows its verdict and original questions without inventing answers. Unsupported, malformed, or ambiguous inputs fall back to flattened Tool input/result text. `ui-skill` demonstrates a business-owned registration for `skill`.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The package realizes one dispatch rule: atomic Tool views are keyed by wire Tool name and registered by their owning business packages; this package only renders the tree and the fallback.

### Rendering contract

`ToolCallTree` receives one Tool node, Session `cwd`, and navigation callbacks. Each branch receives a stable block and memoizes its explicit phase props, so changing one subcall leaves unchanged sibling branches unrendered. It dispatches each tool by name through `tool.call.toolview`. Dispatched roots retain their recursive `subCalls`; preparation has no children. A call's `subCalls` render inside a `data-subcalls` container. Above `SUB_CALL_LIST_LIMIT` subcalls, the container mounts only the first `SUB_CALL_LIST_INITIAL` branches, followed by a `data-subcalls-omitted` button row; the omitted calls dispatch no toolview. Each activation of that row doubles the mounted count, up to every subcall. The count is local state of the `data-subcalls` container, so remounting the container resets it. A call whose tool has the `code` row variant renders a `data-program-call` header row, which carries the wire tool name and `data-state`. `sharedSubCallActivity` names the activity the call's direct subcalls share from a hard-coded map of built-in tool names and the `subagent_` name prefix, and the header row takes its title and icon from that activity; any other tool name has no activity. That row starts collapsed, or stays open without a toggle while the presentation policy's `programCallsOpen` is set, and mounts the call's own toolview and its `data-subcalls` container only while open, so a collapsed program call dispatches no toolview; a preparing program call has no disclosure. A collapsed program call mounts no row but its header row: the header row's title, icon, and count are the whole live report of what the program is doing, and `inline` thumbnails of the images its nested `read_image` calls returned and its nested `web_search` results name follow them in call order, outside the row's toggle. A failed or interrupted program call shows no thumbnails, so the row ends with its state. A description left with less than 32px leaves the row together with the separator before it. An open program call leaves the images to its nested rows. The program tools' own row, `SourceCodeRow`, omits the description because the header row shows it. The header row uses the same `useDisclosure` Hook as the other rows and resets with the enclosing Turn. Each root and mounted child wrapper preserves the `data-chat-anchor-key="call:<id>"` and `data-chat-call-id` DOM contract used for paging and selection. The Tool node keeps the same callId across all three stages.

The slot-injected `useToolCallArgumentsPartial` Hook lazily subscribes to the owning Step's `assistant-step` source and selects this callId's raw argument prefix. Missing sources or calls return an empty string. Other calls in the same Step may trigger a snapshot check, but an unchanged selected string does not refresh the consumer. Tools that do not invoke the Hook add no subscription; dispatched calls have no argument-prefix source.

### Cards


Every card is read in place in the call tree; there is no second, full-height presentation of a selected call. Row renderers share one pure card model for each terminal, read, diff, search, and web card, and the image card's gallery renders through the tool-owned `tool.call.images` slot, followed by the full recorded path and each attached image's pixel size (with the original size when downscaled) and byte count. While an image row is collapsed, the same slot draws its images as `inline` thumbnails at the end of the row, outside the row's toggle; without a plugin that fills the slot the row stays plain text. A collapsed `web_search` row whose card has images to load draws them the same way, through the root-scoped `conversation.images.content` Factory: each thumbnail is the image its tile loads, named by the tile's caption and linked to the source page. A `web_search` or `web_fetch` call that a program made uses the same web card and preview when its dispatch record carries the presentation metadata; the read, search, and diff cards serve root calls only. A search whose only input is an image of the conversation is summarized as "Image in this conversation", because the call names that image by a content id or a read-only path. These models validate raw call arguments, result content, failure state, persisted metadata, PTC dispatch `parentCallId`, and Session path facts. Unsupported or malformed inputs use flattened Tool result text. A file-path summary opens the file through the owner's `openFile`, which the chat view routes to the right Sidebar's text preview; `inspect` opens the trajectory view and is absent when that View is unavailable; cards then omit Inspect. Card-specific limits and fallback rules for the terminal, diff, read, search, and web cards remain in [the ui-primitives README](../ui-primitives/README.md); the image card's model in this package carries its own fallback rules.

Chat diff cards keep nine rows before folding, enough for a file header, one removed/added pair, and three context lines on either side. The collapsed row and expanded footer share the primitive's exact or coarse-replacement counts.

An Auto denial takes precedence over keyed specialized views. Its generic row preserves the call identity, omits raw arguments, and normalizes the stored reason only for display: trim surrounding whitespace and collapse line separators to spaces, with localized fallback for an empty result. Session and SDK error details keep the original reason.

Recorded tool details cover goal and schedule tools, Cordis inspection, workflow and Ralph reports, Session event/search/trace queries, agent and teammate controls, background jobs, persistent terminals, and LSP navigation. These expanded bodies read successful logged results, preserve generic input/output for failures or unsupported data, and keep Inspect available. Dates include the viewer's time zone, and statuses reflect the call result rather than current session state. Session traces preserve descendant indentation. LSP results open filesystem paths through the Host callback and display other URIs as text. A `todo_write` row diffs its list against the preceding recorded write, separating added, status-changed, reordered, removed, and unchanged entries. The browser adapter consumes recorded producer text and JSON; Host service objects and presenter callbacks do not cross into the Client.

Expanded status dots and labels use static semantic colors. Receipt and job-output headers keep neutral text and omit the status while expanded. An interruption receipt confirms only that interruption was requested.

The terminal model uses `hasSpillNotice` from the browser-safe `@qilin-agent/spill-policy/notice` entry, not an independent UI pattern. The [spill-policy README](../../spill/spill-policy/README.md#shared-notice-ownership) owns notice formatting and recognition. This check conservatively selects generic output; matching text cannot authenticate its source, and replay leaves recorded result bytes untouched.

Terminal prompt labels prefer a recorded result `cwd`. When a Bash call omits `description`, an absolute `cwd` in its result identifies a one-shot command; without it, the result stays generic to avoid inferring an exit status for a persistent shell. A successful root shell call without recorded metadata falls back to its original workspace and authored workdir; nested and running calls show a directory only when their workdir is absolute. Terminal sends do not infer a process directory from the Session.
</details>

-----

<a id="further-exploration"></a>
## Further Exploration

These pages cover the conversation host, the view slots, and the card models.

- [ui-conversation](../ui-conversation/README.md) — the chat surface dispatching `tool-call` nodes to this package.
- [ui-primitives](../ui-primitives/README.md) — the output card atoms the built-in views compose.
- [ui-skill](../ui-skill/README.md) — a business-owned registration for the `skill` tool.
- [Auto review](../../experimental/auto-review/README.md) — the structured denial identity and user-visible reason owner.
- [Conversation subsystem](../../../docs/subsystems/conversation.md) — how a business-owned feature registers a Conversation node.
- [Slot system standard](../../../.agents/notes/implemented/architecture/2026-07-22-slot-type-chain-implementation.md) — the composition model behind the keyed slot.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package renders streamed tool identities and logged calls without changing model context.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits define the dispatch depth and the view ownership; they are current package constraints.

- **The Host excludes `run_code` from coding mode program bindings** — production events produce one dispatch level; the recursive Runtime/UI contract supports nesting.
- **Historical nested relative locations** — A nested dispatch that persists presentation metadata uses its recorded target; older records without it fall back to the call's own arguments, so a relative target stays as authored.
- **First-party Tool views are colocated here** — they can move to their owning business packages independently through the keyed slot.
- **Tool copy reuses the `ui-conversation` locale namespace** — tool titles, row chrome, and Kylin-free primitive labels use that dictionary; presenter models retain locale keys or data rather than rendered wording.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
