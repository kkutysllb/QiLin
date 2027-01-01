---
description: "The right Sidebar's file-tree and file-editor tab types for the qilin web client: the session workspace root listed one level at a time over the wire, files opened by resource address, and text or code files edited and saved back with version-checked writes."
kind: "package-reference"
---

# @qilin-agent/client-ui-sidebar-files

English | [中文](README.zh.md)

## Summary

The right Sidebar's navigator: the session's workspace root as a tree, listed one level at a time over the wire, plus a workbench that edits text and code files in place. Two tab types ship from this package. The `files` page is reached from the guide and claims no address; it opens files by address for the `qilin-resource://file` viewers to claim — nothing in `ui-sidebar-right` knows this package. The `file` type claims session file addresses with editable extensions, shows the same tree in a side pane, saves through the `workspaceFiles` write, and hands files to the preview viewer.

## Table of Contents

- [What it registers](#what-it-registers)
- [The tree](#the-tree)
- [The editor](#the-editor)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="what-it-registers"></a>
## What it registers

- **The `files` type** — `ctx.sidebarRightTabs.register(...)` with kind `files`, id `@qilin-agent/client-ui-sidebar-files`, band `builtin`, no patterns, and one guide entry (order 10, its title and description from the `sidebarFiles` namespace, its glyph the shared folder icon) that opens the type. One workspace tree per surface: it declares `single: true`.
  - **The `file` type** — kind `file`, id `@qilin-agent/client-ui-sidebar-files/file`, band `builtin`, patterns `qilin-resource://file/**`. Its `canOpen` takes only session-scoped addresses whose path carries a known text or code extension (the shared editable set in `@qilin-agent/util-workspace-path`), so images, PDFs, unknown extensions, and bare absolute addresses fall through to the `text` fallback viewer; an absolute address is refused because saving it has no authorizing Session. It declares no `single` (one tab per address, the registry's default), no guide entry, and no static `icon` — the chip's sheet is the open file's own, drawn by the title slot. The tab title is the address's decoded basename. It declares `keepMounted`, so a visited editor stays mounted and keeps its undo history and unsaved-tab guard live while another tab is selected.
- **The `files` body and chip title** — the keyed `sidebar.right.pane.tab` and `sidebar.right.pane.tab.title` seats under `@qilin-agent/client-ui-sidebar-files`: the header row, the filename search, and the tree. The header row is the document preview's (`ui-sidebar-documentpreview`): the root path, its directories greyed and its last segment in full ink, never ellipsized (a path wider than the row keeps its end and fades its start), with the one control, reload, at its right. The row is copied rather than shared because a plugin bundle shares runtime code only through the platform modules; once the artifact and slot surfaces settle, one copy in `ui-primitives` could serve every pane header.
- **The `file` body and chip title** — the same two seats under `@qilin-agent/client-ui-sidebar-files/file`: the workbench (tree pane left at a fixed width, collapsible; editor right) and the per-file `FileTypeIcon` sheet before the captured basename.

Both seats share one store instance per session, bucketed by tab id: the tree buckets and the editor buckets never mix.

The browser half lives under `src/client/`: `definition.tsx` and `file-definition.ts` (what each type is), `store.ts` (what they keep), `face.ts`, `file-mutations.ts`, `file-face.ts`, and `file-pages.ts` (how they list, mutate, read, and save, Remote binding included), `file-preview.ts` (the preview open), `file-editor.ts` (the CodeMirror adapter), `file-guard.ts` (the claim gate and naming), `file-lang.ts` (grammar per extension), `file-failure.ts` (the editor's failure lines), `unsaved.ts` (the unsaved-tab close guard), `FileTree.tsx` (the shared tree), `FileSearch.tsx` (the search box and its matches), `FilesBody.tsx`, `FilesTitle.tsx`, `FileBody.tsx`, `FileTitle.tsx` (what they draw), `locales.ts` (what they say), and `index.ts` (the wiring).

<a id="the-tree"></a>
## The tree

The root is the session's working directory, read from `useSessions().byId[sessionId].cwd`, and split for the header row by `pathPartsOf` from `@qilin-agent/util-workspace-path`. Every level is keyed by absolute path; a child's path is its parent's joined with the entry name by `/`. A level is listed when it is first expanded, through `remote.workspaceFiles.list(sessionId, absolutePath)` on the `@qilin-agent/api-workspace-files` namespace; the adapter keeps the listing's entries and truncation flag and drops its workspace-relative path. Rows are ordered directories first, then by natural, case-insensitive name; dotfiles and `node_modules` are hidden by default. The header's view options toggle each kind per tab, and the hidden set lives in that tab's tree state, so a reload keeps it.

| Entry type | Row |
|---|---|
| `directory` | Toggles; the level is fetched the first time it opens and kept while collapsed. |
| `file` | Opens `qilin-resource://file/session/<sessionId>/<encoded path relative to the root>`, built by `fileAddressFor` from `@qilin-agent/util-workspace-path`, through `useTabInfo().tab.actions.openResource`, landing in the tab's own pane. From the editor's tree the open lands on the `file` type itself and de-duplicates by address, so the open file never switches in place. |
| `other` | Shown greyed and not clickable, so the directory is reported whole. |

A level cut by the endpoint's entry cap ends with a marker; an empty level says so; a level that failed shows one line per code — `workspace-file/not-found`, `outside-workspace`, `not-directory` — and the transport's own message otherwise. Reload drops every listed level and asks again for the expanded ones; collapsed levels are fetched again when they next open. A session without a working directory shows a single line instead of a tree.

Dropping files onto the pane uploads them (`UploadOverlay.tsx`): each file is PUT whole to the `preview-media` host route `sidebar/media/upload`, which writes it under the workspace root through the filesystem's `writeBytes`, and a finished batch reloads the open levels. The overlay reports per-file results; a failed upload changes nothing on disk.

A right-click on a directory or file row opens the row's own menu at the cursor (`FileTree.tsx`): a file row offers open, every row offers copying the workspace-relative path and the absolute path (`copyTextOf`, written to the host clipboard through `ui-primitives`' `writeClipboard`; the root itself copies as `.`). An `other` row has no menu. A child whose listed name is itself a symbolic link carries the link glyph beside its name, because its row icon and type still describe what it resolves to.

That menu also carries the tree's mutations (`file-mutations.ts`): a directory offers creating a file or a folder inside it, every row offers renaming itself and deleting itself, and a right-click on the tree's own background creates at the workspace root. A rename replaces the row with a name box — Enter commits, Escape abandons, and a composing Enter is left to its IME; creating and deleting ask through a dialog, because a name and a removal that takes everything inside a directory both need an answer. A name is one path segment: surrounding spaces are dropped, and a blank, a dot segment, or anything carrying a separator is refused in place. Creating writes an empty file through `workspaceFiles.write` without a `baseVersion`, or makes a directory through `createDirectory`; renaming moves the entry through `move`, which refuses an existing destination; deleting removes it through `remove`, with `recursive` for a directory. Each gesture's outcome lands in the tab's mutation record, which the strip above the rows reports — a `workspace-file/*` code in the tree's own words, the carrier's message otherwise — and a dismissal clears. On success the directory that held the entry is listed again, and the tabs open on it follow: a tab whose address names the moved path is reopened at its new address in its own place, and a tab at or under a removed path is closed, so none is left pointing at a path nothing holds. The Host refuses a final symbolic link for all three, and the strip says so rather than hiding it.

The same tree is this package's navigator face. `sidebar.files.navigator` draws one pane's tree beside the preview that pane shows, and `sidebar.files.navigator.toggle` shows or hides it from that preview's header; both are Session-scoped Factories that `ui-sidebar-right` renders through its preview frame. The navigator's tree is keyed by pane, not by tab, so switching previews in one pane redraws it unchanged and the last drawing to go forgets it. Its rows hand their gesture to the shared context menu (`getTriggerProps` from `@qilin-agent/client-ui-context-menu`) for `file` and `directory` targets instead of opening the popup above; the `files` page and the editor keep that popup, which owns this package's mutations.

Under the header row sits the filename search (`FileSearch.tsx`): one box whose text, once it settles, asks the `workspaceFiles` `searchNames` Remote for the files below the root, matching the basename or the workspace path case-insensitively as the row's name/path toggle selects. A settings panel at the row's end holds the hidden-entry kinds the search follows and this reader's own excluded directory names (add and remove; the Host's configured list applies underneath). While a query stands the matches take the body — a blank box, not an empty result, brings the tree back — and a click opens the match through the same session-scoped address a tree row uses. The box's text, its latest answer, the selected mode, and the exclusions live in the tab's store bucket, so a remounted body comes back with all four; typing drops the previous answer, because it describes a query the box no longer holds, and changing the mode, an exclusion, or a hidden kind re-asks a standing query with the new filters.

<a id="the-editor"></a>
## The editor

The tab's address names its whole file identity: `file-guard.sessionFileOf` decodes it once per render into the session and path the endpoints receive, and the address's session — not the slot's — authorizes both. The file is read whole on mount through `workspaceFiles.read`, one page of lines at a time until `eof`; the page walk assembles the exact disk text, restoring a file-final newline through the reported byte size, and the first page's byte size refuses anything past the editor's 2 MB cap with the endpoint's own `workspace-file/too-large` code. The grammar comes from `file-lang.ts`: the installed `@codemirror/lang-*` packages plus legacy modes for the shell family and config files; anything else edits as plain text. An extension that collides with an `Object.prototype` key (`constructor`, `__proto__`, `toString`) takes that plain-text path instead of resolving an inherited member.

The surface is CodeMirror 6 behind one adapter (`file-editor.ts`): line numbers, undo history, bracket matching, a wrap compartment, and a theme plus a syntax `HighlightStyle` (comment, string, keyword, number, function, type, property) colored only through `--qilin-*` tokens, so the token cascade carries light and dark schemes without a second style. A navigation carrying `{ line }` — a tool card's line reference — selects and scrolls to that line, clamped into the file, once per navigation revision; the answered revision is remembered in the bucket, so a remount keeps the reader where they were. Saving runs through `workspaceFiles.write(sessionId, path, text, { baseVersion }, signal)`, where `baseVersion` is the last version a read or save reported; `Mod-s` and the toolbar button both save, `Mod-Shift-z` redoes, controls disable while a save is in flight, and a finished save becomes the new clean content with its version. The draft lives in the package store, so it survives the body's unmounts; the surface remounts only when a load changes the file (the store's `loadSeq`), never for a draft or a save.

The toolbar's preview control (`file-preview.ts`) opens the tab's own address on the `text` type by naming that kind through the Sidebar controller with the tab's session as scope — the tab's own ranked open would land back on this type, which outranks the viewer. The preview shows the disk content, so an unsaved draft stays here untouched, and the viewer's matching edit control opens the ranked claim, which is this type. A save the disk refuses with `workspace-file/stale` keeps the draft intact and raises the conflict banner, whose two actions are the escape hatch: load the disk copy (a plain re-read that discards the draft) or overwrite with the editor's version (a forced write without `baseVersion`). Reload with unsaved changes asks first, for the same reason. Read and save failures show one line per code — `not-found`, `too-large` (sized), `not-text`, `not-regular-file`, `outside-workspace`, `stale` — and the transport's message otherwise.

While the editor holds unsaved changes — a draft, a save in flight, or an unresolved conflict — the body holds the tab occurrence dirty through `TabOccurrence.markDirty()`; the tab's chip or floating header shows the unsaved dot through `useTabDirty`, and the hold ends when the tab becomes clean or the occurrence ends. Closing an unsaved `file` tab asks first: the close handler registered for the `file` kind returns `false` and shows the confirmation banner in the tab body, where discarding closes the tab through `closeIn` and cancelling keeps the draft. While any editor tab is unsaved, the page's `beforeunload` guard asks the browser before leaving.

<a id="model-experience"></a>
## Model Experience

None, as this package draws a workspace file tree and an editor in the browser and registers nothing model-facing.

#### KV Cache effect

None; directory listings and file content travel over the Remote and assemble no model request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>
- **Listing, search, and row mutations only.** No artifact filter, current-file highlight, or filesystem watching; a level changes only through reload or a mutation's own re-list. Name and path search is the one global view (`searchNames`); nothing filters the tree in place, and upload is the tree's other write gesture (drop, `ui-sidebar-documentpreview` `preview-media`). A rename keeps the entry in its directory — there is no move, no multi-select, and no drag-and-drop of a row onto another directory; the tab reopened at the new address reads the file again, so an unsaved draft in a renamed file's tab does not survive the rename.
- **One root.** The tree is rooted at the session's working directory; there is no way to browse above it, and the Host refuses paths outside the workspace root anyway.
- **Editor caps.** A file past 2 MB does not open (the Host's own per-page caps bound each read); there is no search panel and no column selection.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The two tab kinds share one store factory (`createFilesStore`) and one registration-time handle, split into `byTab` (tree) and `edits` (editor) buckets keyed by tab id. The `files` page never seeds an `edits` bucket and the `file` tab renders the same tree component, so a file tab's tree and the page's tree stay independent buckets of one instance.

</details>
