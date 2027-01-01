---
description: "Browser Chat target that renders Session conversation nodes, historical images, actions, localization, and scroll state."
kind: "package-reference"
---
# @qilin-agent/client-ui-chat

English | [中文](README.zh.md)

## Summary

Render a browser chat from recorded Session conversations: historical images, localized actions, restored scroll position, and compact folds of completed-turn process rows that keep the final answer visible. Local admitting and steering submissions appear once the Host accepts them and hand off atomically to authoritative Session records; queued submissions stay outside Chat, and Host-projected admitting rows render only in Chat. The package does not assemble or modify model requests. File-mention providers receive the viewed Session and closing-turn owner, and file gestures resolve against the Session's live directory.

## Table of Contents

- [Reference previews](#reference-previews)
- [Quoted excerpts](#quoted-excerpts)
- [Markdown fences and text gestures](#markdown-fences-and-text-gestures)
- [Quota notice host](#quota-notice-host)
- [Hidden Chat rows](#system-prompt-row)
- [Turn token usage](#turn-token-usage)
- [Completed-turn footer](#completed-turn-footer)
- [Turn Process Folding](#turn-process-folding)
- [Grouped rendering](#grouped-rendering)
- [Turn triggers](#turn-triggers)
- [Tool call nodes](#tool-call-nodes)
- [Scroll ownership](#scroll-ownership)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="reference-previews"></a>
## Reference previews

Sent generic-file attachments retain the draft card's large radius token (`--qilin-radius-lg`).

Chat supplies file and HTTP(S) navigation through one `MarkdownDelegateProvider` around its node list. Assistant Markdown file links open in the right Sidebar after the message settles, including references to unmodified files. Relative paths resolve in the viewed Session's current working directory when the gesture begins, so one written before a directory move follows the move; absolute paths retain the same Session's filesystem access and name their file wherever the Session works. Opening a file addresses it by the resolved absolute path, so its Sidebar tab keeps that file after the Session moves. [Supported Markdown line references](../ui-primitives/README.md#rendering-agent-output) navigate to the first specified line and reuse an existing file tab. Missing files show the preview's error state.

Standalone Markdown images show contained previews and open the shared image lightbox; after settlement, an absolute local path loads as written and a relative one resolves against the Session's current working directory, as a relative file link does. Image file links keep their sidebar activation and show a thumbnail after hover dwell or keyboard focus. Escape dismisses the thumbnail. Failed images retain a localized status and their description; no duplicate-image filtering is applied.

HTTP(S) links in Assistant Markdown open a new right-Sidebar Browser tab on ordinary clicks when that type is registered, or the system browser otherwise; modified clicks retain the native external-link behavior. Sent file references and skills confirmed by the message’s logged invocation also open in the right Sidebar. File paths use the viewed Session; skill names resolve through its current input-trigger source. Both use the prose file-link dotted underline on hover or focus. Sessions, directories, and command labels remain non-navigating references.

<a id="quoted-excerpts"></a>
## Quoted excerpts

A sent user message may carry Markdown blockquotes. Each consecutive `> ` run renders as one quote surface instead of literal markers: the excerpt, a copy control that writes exactly the quoted characters, and — when the block's first line names a source as `[quoted](qilin-quote:<node-key>)` — a jump control that scrolls that Chat row into view. The jump does nothing while the quoted message sits outside the loaded window. The scanner, decoder, and the insertion serializer live in [`ui-primitives`' quote-text](../ui-primitives/src/quote-text.ts); Chat owns the localized control names and the jump, because it is the layer that knows the rendered rows. A recognized credential inside a quote keeps its masking: that span stays plain text instead of becoming a quote surface, so the excerpt never prints a value the bubble would otherwise mask.

<a id="markdown-fences-and-text-gestures"></a>
## Markdown fences and text gestures

Every code fence in the flow dispatches by language through the `conversation.chat.markdown.fence` hoc slot, with the plain code block as the innermost content. Chat registers the `math` layer (display TeX once the document settles, the source code block while streaming) and the `diff`/`patch` layer (unified-diff rows with per-file grammar tokens); a language without a layer renders the plain code block. Assistant prose and expanded reasoning bodies are text-gesture sources: Chat validates the browser selection against rendered text (`text-selection`), owns area-local placement and dismissal (`text-interaction`), and offers each gesture to the Conversation interaction registry, which dispatches it to registered consumers; the one selected consumer renders in the `conversation.chat.text-interaction` keyed slot over the transcript. Selection quotes read through the flow's `MarkdownDelegateProvider.selectionRef`: prose serializes back to GFM + TeX Markdown, so headings, lists, fences with their info strings, tables, links, images, and formulas keep their authored structure, while detail blocks (reasoning bodies) and sources the serializer cannot restore keep the plain-text projection.

<a id="quota-notice-host"></a>
## Quota notice host

One live quota failure (`QUOTA` or `ACCOUNT_QUOTA` on a `turn/end` error) publishes a frame-wide notice through the `shell.overlay`-mounted host, so it survives leaving the Chat panel; it publishes only while a main-view reference retains the Session, never for history replacement or paging, and a `shell.quota-notice` chain consumer can claim the notice for codes it renders itself. Dismissal clears every hold; `keepOpen` holds suppress later failures without replaying them.

Every terminal Turn failure renders its inline red-dot row, whose copy [`failure-copy.ts`](src/client/chat/failure-copy.ts) selects by the stable failure code: the localized cause, then the next step. A code without its own copy reads as an internal error. When the recorded provider or runtime message adds facts, a collapsed Details control under the copy opens it with the code above the message; the messages of `AUTH` and `ACCOUNT_TOKEN_INVALID` never reach the row because a provider may echo the rejected credential in them. The automatic-retry row names the cause only, because the chain may still recover on its own.

<a id="system-prompt-row"></a>
## Hidden Chat rows

Chat omits `system-prompt` and `permission` command rows in every work-details mode, and keeps every logged Context as a collapsed disclosure row — workspace instructions, the skill catalog, snapshot notices, relays, recalls, and tool-registry changes. Expanding a row reads what the model received, using the producer-declared form; an absent or unreadable form falls back to the opaque body. The filter changes neither recorded Session events nor Trajectory inspection: the dropped Nodes stay logged and addressable while [`orderedVisibleChatNodes`](src/client/conversation-nodes/chat-snapshot-builder.ts) applies the rule before ordering, grouping, and rendering. Non-human Turn triggers remain independent, bordered notices with a contrasting neutral background; other command rows remain in Chat.

<a id="turn-token-usage"></a>
## Turn token usage

A completed Turn shows an expandable usage row only when the loaded window includes `turn/start` and every started model attempt reports safe, exact usage. The row omits unavailable optional buckets. Incomplete or contradictory accounting hides the complete disclosure instead of presenting a partial total.

After Assistant replies settle, the completed-turn footer carries the usage disclosure alone: elapsed Turn time stays in the Turn-process control's title, and neither TTFT nor decoding speed appears after live replies or after reopening history. The Session Stats pill reads timing independently from its durable projection.

<a id="completed-turn-footer"></a>
## Completed-turn footer

The completed-turn action footer starts 20px below the preceding prose or extension content.

-----

<a id="turn-process-folding"></a>
## Turn Process Folding

Each reasoning row starts collapsed, including during streaming and in reasoning-only replies. Clicking the row opens or closes its complete Markdown; incoming answer text, Tool calls, and stream completion preserve that choice. Expanded reasoning uses compact secondary typography: headings add bold weight without changing text size, line height, or color. The collapsed summary stays on one line, follows the latest reasoning line while streaming, and shows the first line after settlement.

Settings → General exposes a persisted, localized `Compact` / `Standard` / `Detailed` / `Full detail` conversation-display preference in the `ui-chat` namespace; `Standard` is the default. `Full detail` leaves process rows visible and renders no Turn-process control. Context injection, reasoning, Assistant material, Tool rows, and Retry rows remain expanded while a Turn is open. At `turn/end`, its latest Step becomes the final-answer boundary only when it contains non-blank text, an image, or an unknown visible block—and no Tool-call block; preceding Context injection, reasoning, earlier Assistant material, Tool rows, and Retry rows then collapse by default. A running Turn renders no control; its live process rows carry the state. The settled control's title reports the Turn's status rather than its counts: then `Took <duration>`, `Worked`, `Stopped`, or `Failed`. A stopped or failed Turn keeps its process visible instead of folding as a whole: a stop reads `Stopped` without elapsed time, and a Turn closed by restart recovery after the QiLin process exited also renders the localized stopped row without a code chip. A failed Turn keeps a Retry action beside its message: it re-runs that ended Turn through the conversation service without resending the prompt, and a signed-out Turn has no action until the account returns. A Turn ended at the output-token cap keeps a Continue generating action instead: it sends one queued follow-up prompt through the same service, and a notice without that wiring keeps the typed alternative in its hint. A retry asked for while the Turn still runs waits for the Session to settle: the row reads `Retry queued` until the running Turn ends, then re-runs the failed Turn without another click. Scrolling upward into the top band of the transcript loads the next older page once per approach; the Load older control stays for readers who reach the very top, and a page still in flight or a Session without retained history does not trigger it. Turn-wide durable counts for non-subagent Tool calls, reply-bearing Assistant messages before the final answer, and subagent delegation calls stay on the control's data attributes for test assertions. A Turn with neither external process nor inline reasoning has nothing to collapse: the control renders disabled without a collapse action. A full-width divider below the summary separates it from the answer or expanded process rows. User and steering messages, error, max-token, and turn-tail rows stay outside, and a closed Turn with no final answer keeps all process evidence visible. The preference scales the transcript itself: `Compact` drops the settled reasoning preview and the running-activity detail in group titles; every mode keeps settled tool bodies behind the row toggle, opened only by a reader click; `Full detail` alone leaves the completed Turn unfolded. The separate `Performance & usage` setting gates the composer statistics dialogs and the per-turn usage pill; its `Compact` level keeps only the speed and cache-hit readings. A newly available process control is inserted without changing the relative order of existing rows: opening human input precedes the control and process rows from their first projection. A loaded Turn end is enough to fold: unloaded older history no longer withholds the control. Each group header names its ranked activity categories and the running activity instead of listing them inside the answer row. Stable Chat Node Seats keep every renderer mounted, hidden members add no flow spacing, and a closed control sits 8px above its answer only when no independent input intervenes. Completion collapse does not depend on tail-follow position, so a reader above the tail may see the transcript reflow. An automatic collapse that would hide keyboard focus keeps the group open and leaves focus in place; a manual close focuses the process control before hiding its members. The session-scoped store records only manually expanded Turn-and-answer-Step generations; a different answer generation starts collapsed.

Text and reasoning contribute to Assistant visibility only when they contain a non-whitespace character. Streaming appends reuse each block's visibility; block replacement and finalized messages recalculate it while preserving the original text. A published Assistant node whose attempt retires without visible content keeps its key and hides instead; the same Step's retry shows it again.

The composer reads activity from [`sessionStats`](../../session/session-stats/README.md) and usage from `tokenUsage`. Each control stays hidden until its projection supplies a reading. Both modes wait for the first `step/end` before showing activity, even if the model has already reported output tokens. Loading older messages or compacting history leaves whole-Session totals unchanged.

The composer statistics are two `conversation.composer.dock` list entries: `activity` (order 0, turn and step counts and output speed, with LLM time, tool time, and TTFT) and `usage` (order 1, token total and cache hit). Another plugin replaces one pill by registering the same id and the same `order`; the dock orders rows by `order`, while a lower `priority` picks the replacement: a dynamic plugin receives one automatically, and a statically composed plugin passes it explicitly. A new id adds a pill. Each pill carries its id in `data-composer-stat`. An open pill dialog closes on Escape or on a pointerdown or click outside it, so activating another pill by pointer or keyboard swaps dialogs instead of stacking them. When an ellipsis cuts off a reading, a pill with a dialog shows the full reading in a tooltip on hover or keyboard focus while its dialog is closed, and a reading without a dialog shows it on hover, click, or tap. The session statistics dialog heads its rows with the turn and step counts.

-----

<a id="grouped-rendering"></a>
## Grouped rendering

Consecutive reasoning, Tool, and Assistant rows between independent inputs become activity groups owned by one Chat Group Definition. A group seat subscribes only to its member array, and each member keeps its keyed Node source and renderer. `groupPart` selects the renderer-owned part, with a distinct DOM anchor per part. `isVisibleChatNode` removes only system-prompt and permission-command Nodes from the visible order before ordering and grouping; logged Context keeps its disclosure row and its own group. Presentation modes change group visibility, never member parents. The [business-rule reference](src/client/conversation-nodes/README.md) owns segmentation, display-mode titles, and activity summaries.

The Settings row below Work details offers an [independent collapse-timing preference](src/client/conversation-nodes/README.md#collapse-timing), saved through the same Host profile configuration.

The Chat Builder publishes `bottomSource` per Node: true for visible Nodes belonging to the latest loaded exchange, not just the final row. Nodes declare their group-tree position through `groupTree`; a Turn holding an `exchange` Node opens an exchange, and the exchange lasts until the next opening Turn. Moving the exchange start notifies only Nodes in Turns that entered or left it. Groups read their first member's position. Pending-input deduplication and collapse decisions remain in the Chat view, outside the Builder.


-----

<a id="turn-triggers"></a>
## Turn triggers

Non-human input claimed from the next-turn Inbox appears as an independent trigger notice instead of a context row. A first-step next-step claim also qualifies when that Turn has no next-turn claim or human input in its next-step batch. Titles recognize schedules, jobs, goals, agent and team messages, subagent settlements, webhooks, and Cordis runner outcomes; unknown sources keep generic attribution. The notice starts collapsed and expands independently of process folding.

-----


<a id="tool-call-nodes"></a>
## Tool call nodes

The `tool-call` Chat Node owns one call's preparing, dispatched, and result stages under a single callId, so a call that the model names before its arguments are complete appears once and keeps its identity when `tool/call` arrives. Live tool deltas share reasoning's frame-batched publication; durable calls and results publish immediately. Native and nested results retain event presentation metadata, so historical file and command labels use the operation's location. Repeated named deltas retain the Tool node and its data reference when the projected call, anchor, location, and visibility are unchanged. Historical windows never expand a settled Assistant message back into live deltas, so replay presents start → result directly.

-----

<a id="scroll-ownership"></a>
## Scroll ownership

Under completion-time folding, Chat restores semantic anchors across history prepend and renderer remounts. `ChatViewport` owns the scrollport's DOM operations, the ledger that attributes each delivery to the reader or to a programmatic write, and every landing write. Pinned deliveries without reader movement update follow ownership immediately, before subsequent layout changes can invalidate their floor; reader movement remains pending until the sampling interval or `scrollend`, even inside the follow threshold, so layout growth cannot erase small scroll gestures. While the reader is pinned to the floor, the transcript disables native scroll anchoring (`data-chat-following-tail`) and `ResizeObserver` follows the new floor, selecting the latest loaded Turn without reading row geometry. Once the reader moves away, a layout change re-aligns their sampled row and the reading-line geometry selects the active Turn; paging retains one semantic row, plus its group's inner scroller, and compensates the inner scroll range first. Wheel, touch, pointer, key, and find-in-page intents release that retention, and rail scrolling never reaches the transcript. Turn-rail previews paint above sticky Markdown code-block banners, while the rail frame remains inside the transcript band above the composer. The rail occupies the gutter left of the message column and appears only when that gutter fits it; narrowing the transcript hides it, and the transcript takes the focus back when a focused mark disappears with the rail. `use-chat-viewport` owns geometry and landings, `use-chat-reading` owns follow intent, reader sampling, and the active Turn, `use-chat-navigation` owns Turn jumps and prepend anchoring, and `use-chat-scroll` reconciles them after each commit; `ChatView` renders what they publish.

The delayed-fold experiment pauses automatic tail following and browser scroll anchoring while process rows fade and close. Bottom space preserves the scroll range; final content and the new input move upward together. Once the rows close, remaining input is revealed with native smooth scrolling, without a fixed continuation speed. Reader gestures cancel waiting and active follow motion; unloading Chat cancels its waiting callbacks and row transitions. Reduced-motion users receive immediate visibility and positioning changes.

Fold coordination is viewport-local: reservations and idle callbacks never broadcast to other Chat views. ChatView supplies its motion capability once to `conversation.chat.flow` through the render's `hookContext`. Flow binds the group and header behavior hooks, owns node and image rendering, and shares the existing Chat store and Session node sources. Layout nodes and inline reasoning receive the bound hooks without receiving the motion controller or changing content parents. Generic searchable hiding applies before paint and owns focus protection and beforematch handling; ChatView renders `SessionSnapshot.inbox` directly and keeps only Turn-progress selectors local. `ChatView` wraps the flow slot in `UserMessageBubble.Group` so fitted user bubbles share one measurement observer, and `UserContent` enables `fit` for text-only bubbles. While a fold batch runs, the composer seat carries `data-input-fold`, disabling its height transition so the transcript settles in one movement.


-----

<a id="model-experience"></a>
## Model Experience

None, as this package renders logged conversation state in the browser and registers nothing model-facing.

#### KV Cache effect

None; Chat presentation does not assemble or mutate provider requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **The transcript reflects the loaded Session window** — older transcript nodes become available only after Session Controller loads the preceding event page. Turn navigation is wider than the window: the rail merges the loaded Turns with the host `turnOutline` projection, so every started Turn gets a fixed-pitch mark (10px apart; the rail virtualizes, mounting only the marks near its own viewport, and a ladder taller than the frame scrolls inside it with gradient fades without consuming transcript wheel input), and activating an unloaded mark pages history through the Turn's `turn/start` seq before landing on its row. Without the projection (assemblies not mounting `qilin-session-turn-outline`) the rail falls back to loaded Turns only.
- **Rail previews are card-sized** — one prompt line (50 characters) and up to three response lines (120), on loaded and unloaded Turns alike; an unloaded Turn's response arrives from the outline only once the Turn settled, so an open Turn previews its prompt (or just the Turn number) until then.
- **Inserting a quote into the composer is not wired** — Chat declares the `conversation.chat.text-interaction` keyed slot and dispatches selection and context-menu gestures on message text through the Conversation interaction registry, but no package registers a consumer that offers quote insertion, and `InputActions` has no `insertQuote` verb. `InputActions.insertText(text, span)` remains the available entry point and `quoteInsertionOf(fragment)` produces the exact draft text, so a quote reaches a message by being typed or pasted.


<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
