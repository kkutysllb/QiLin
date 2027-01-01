# Agent Note: QiLin keeps its sidebar file workbench as the only file editor

Status: implemented

English | [中文](2027-01-01-sidebar-file-workbench-kept.zh.md)

## Problem

QiLin already had an independent editing workbench in `packages/client/ui-sidebar-files`: the `files` page with the workspace tree, search, upload, and file mutations, and the `file` tab type with a CodeMirror editor, draft, dirty flag, version-checked save, and conflict handling. Upstream dsh-v0.4.1-alpha.2 adds in-place editing to document previews and a `workspaceFiles.writeBytes` create/replace operation with its own base-version and UTF-8 rules. Running both would split edit state, unsaved content, and save semantics between two editors, and the upstream preview editor's binary read path depends on Blob transfer absent from QiLin's base64 read path. A decision had to say which editor owns editing and which upstream affordances are adopted.

## Decision

`ui-sidebar-files` is the only interactive file editor. It registers the `files` page and the `file` tab type in the `builtin` band over session-scoped `qilin-resource://file/**` addresses whose extension is in the shared editable set ([workbench](../../../../packages/client/ui-sidebar-files/README.md)). The workbench owns the tree pane, the CodeMirror editor, the unsaved draft, its dirty bit, the freshness version, and saving through `workspaceFiles.write(scopeId, path, text, { baseVersion? })`; `Mod-s` and the toolbar button save, a `workspace-file/stale` refusal keeps the draft and raises the conflict banner with reload or overwrite, reload with unsaved data asks first, and UTF-8/text checks, the 2 MB read cap, and per-code failure lines stay in the editor. The tree pane owns file creation, folder creation, rename (`move`), removal, drop-to-upload, and filename search; the editor's preview control opens the `text` viewer of the same address, which shows disk content while the draft stays in the editor.

`ui-sidebar-documentpreview` stays read-only. Its `TextPreview` shows the edit control only for a session-scoped file address whose extension the editor claims; the control calls the ranked `openResource(tab.contentId)`, which opens the `file` type or reveals its existing editor tab. The preview carries no editing state, no preview-side save, and no `writeBytes`; the preview's own controls are viewer choice, wrap, reload, and the read-only `code.viewer` ([preview operations](2026-09-08-document-preview-operations.md)). `ui-code-viewer` remains a read-only CodeMirror view shared through the `code.viewer` factory.

`workspaceFiles` keeps its existing text write and path operations: `write(scopeId, path, text, { baseVersion? })`, `createDirectory`, `move`, `delete`, `list`, `searchNames`, `stat`, `read`, `readBytes`, `readAll`, `readRelated`, and `changes` ([saving a workspace file](../feature/2026-09-14-workspace-file-save.md)); the workbench creates an empty file through `write` without a version, makes directories through `createDirectory`, renames through `move`, and removes through `delete`. The `workspaceFiles` service exposes no `writeBytes` operation and previews offer no in-place editing; binary uploads remain the tree's drop gesture to the `preview-media` Host route `sidebar/media/upload`, which writes bytes under the workspace root through the Host filesystem's own `writeBytes`. The browser file read path remains base64 and the workbench never sends binary bodies over `workspaceFiles`; the [binary RPC deferral](2026-12-31-binary-rpc-transport-deferred.md) remains in force.

QiLin adopts generic editor affordances only inside this workbench, consuming its own store: the CodeMirror editor accepts `Mod-s` for save and an explicit `Mod-Shift-z` for redo, and the workbench toolbar shows a dirty dot with the localized unsaved label while the draft differs from disk.

## Alternatives considered

**Port upstream preview-in-place editing and replace the workbench.** It would give every preview an editing mode and move save, conflict, and dirty state into `ui-sidebar-documentpreview`; the existing `ui-sidebar-files` tree, uploads, mutations, search, and their tests would either duplicate those states or be removed, while the preview editor's binary read path needs Blob transport QiLin does not have.

**Keep both editors (preview-in-place beside the file tab).** Two editors would fork the meaning of dirty, draft, and save across tabs of one file, and a save in one would leave the other's draft stale; the dual-track maintenance cost is larger than the preview edit convenience.

**Move the workbench into the document preview.** The workbench predates preview editing and already owns the tree, uploads, and path mutations that the preview viewer does not; moving it would merge two tab types and their stores for no user-visible gain.

**Add `workspaceFiles.writeBytes` now and keep the editor.** The text write already carries a base version and the preview editor is not ported, so the binary create/replace RPC would have no consumer and would cross the deferred K12 binary transport boundary.

## Consequences

- One editor, one draft store, and one save/conflict path; a file opened from the file tree, a tool row, or a preview edit control lands in the same `file` tab type, and an already-open editor tab is revealed rather than duplicated.
- Preview stays a viewer: unsaved editor content is not previewed, and the preview shows the disk copy. A preview edit click never edits in place.
- `workspaceFiles` writes text only; binary upload uses the Host route, and browser file reads stay on base64 until the deferred binary transport lands.
- Tab chrome now carries the unsaved marker: `file` tabs declare `keepMounted: true`, hold the tab occurrence's dirty state while the editor has unsaved, saving, or conflicting content, and show the unsaved dot on the tab chip. Closing a dirty tab asks for confirmation in a banner and returns `false` from the close handler until the user discards or cancels, while the editor body stays mounted off-screen so its draft and undo history survive.
- Failure and conflict wording for the workbench and preview is not unified beyond each package's own locale keys.

## Deferred

Unified editor failure and conflict wording across packages from upstream is not ported; each package keeps its own locale keys. Preview inline editing and `writeBytes` are declined product differences recorded in the Decision, not deferred work.

## Related

- [Saving a workspace file from the browser](../feature/2026-09-14-workspace-file-save.md) — the `workspaceFiles.write` freshness token and its alternatives.
- [Document preview and file addresses](2026-09-08-document-preview-operations.md) — the read-only preview, its renderers, and the edit handoff.
- [Sidebar text preview and file tree](../feature/2026-09-05-sidebar-text-preview-and-file-tree.md) — the original `files` page and `text` viewer.
- [Workspace Files service](2026-09-05-workspace-files-service.md) — the read, list, change, and address rules.
- [Binary RPC transport deferred](2026-12-31-binary-rpc-transport-deferred.md) — why browser binary transfer stays base64.
