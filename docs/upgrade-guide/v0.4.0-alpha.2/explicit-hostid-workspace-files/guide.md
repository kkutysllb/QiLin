---
kind: upgrade-guide
description: "Workspace Files takes a WorkspaceLocation ({ path, hostId? }) across its RPCs, exposes roots bindings in WorkspaceFileScope, adds the host-routed file media route, and requires absolute paths for Office conversion."
---

# Pass explicit WorkspaceLocation coordinates to Workspace Files

English | [中文](guide.zh.md)

## Change

The `workspaceFiles` Remote namespace (`@qilin-agent/api-workspace-files`), `WorkspaceFileScope`, and `FileAddress` change their wire and host signatures to make execution-host selection explicit.

1. Every `workspaceFiles` RPC (`read`, `readBytes`, `readAll`, `readRelated`, `stat`, `write`, `delete`, `move`, `createDirectory`, `list`, `searchNames`, and `changes`) accepts `(sessionId, location: WorkspaceLocation, ...)` where `location` is `{ path, hostId? }`. `hostId` is optional: omitting it targets the local filesystem. `path` may be absolute or relative to the matched host's first authorized root; directory operations confine the target to the matched host's roots, and `move` requires both locations on the same host. A `hostId` that is empty or carries a NUL byte is refused as `gateway/bad-request`; an unbound host is `workspace-file/host-not-authorized`, an unreachable host or missing exec-host registry is `workspace-file/host-unavailable`, and a change feed on an execution host is `workspace-file/watch-unsupported`.
2. `WorkspaceFileScope` exposes `roots`, a list of `{ host, rootDir }` bindings, authorizing both host selection and directory confinement through the single `workspaceFileScope` lookup. The bindings resolve once per Session lookup: while the Session has no execution-host binding, they come from the Session's cwd and the directories of the environment the Session follows; once the Session is bound to an execution host through the live file-host binding, that execution host's root is the only authorized root and local paths with the same name are not authorized.
3. `sessionFileAddress` and `fileAddressFor` accept an optional `hostId` encoded as `?host=<hostId>` on `qilin-resource://file/session/<sessionId>/<path>`. `fileMediaUrl(base, path, target?)` accepts `FileMediaTarget { sessionId, hostId? }` and adds `sessionId` and `host` to the media URL when `hostId` is set; `GET /api/file` accepts `sessionId`, `host`, and `v` query parameters. Without `sessionId` or `host`, the route reads the local `ctx.fs`; with either parameter it requires a non-empty `sessionId` and reads through `workspaceFiles.scopeOf`, `stat`, and `readFileBytes` on the authorized host, redirecting to the current version, rejecting unauthorized hosts with 403, rereading changed files, rejecting oversized files with 413, unavailable hosts with 503, and cancellation with 499.
4. `officeToPdf.render(workspaceFileScope, location, priority, signal)` takes `location: WorkspaceLocation` for both Host and Client callers and requires an absolute path, rejecting relative paths with `gateway/bad-request`. Remote Office reads use `workspaceFiles.readFileBytes` with an independent read timeout.
5. `FileHostsController` backs the `fileHosts` Remote namespace: `list(sessionId)` returns the local filesystem first, then each configured execution host with its root, and `bind({ sessionId, hostId? })` binds or unbinds the Session's execution host. Bindings are live-session state; a restarted Host keeps no record of them.

## Migration

1. Update every `workspaceFiles` caller to pass `(sessionId, { path, hostId? }, ...)`, keeping the same path syntax. Pass an absolute path to `officeToPdf.render`.
2. Update Host consumers of `WorkspaceFileScope` to inspect `scope.roots`, and pass `{ path, hostId? }` when calling `ctx.workspaceFiles` methods directly (`scopeOf`, `stat`, `readBytes`, `readFileBytes`).
3. For remote execution hosts, pass `hostId` when creating `FileAddress` values and `ContextMenuTargetMap['file' | 'directory' | 'image']` targets. Build media links with `fileMediaUrl(base, path, { sessionId, hostId })`; keep local links on `fileMediaUrl(base, path)`. Verify that remote file previews hide local-open actions and load images from the target host.
4. Read the current host from the Session's `fileHosts` binding or from an explicitly opened file target; list rows and open Session summaries have no `workingDirectoryHost` projection.
5. On the Host, call `officeToPdf.render(workspaceFileScope, { path, hostId? }, priority, signal)`; on the Client, call `ctx.remote.officeToPdf.render(sessionId, { path, hostId? }, priority, signal)`. Pass an absolute path and include `hostId` for files on a remote execution host.

## Limitations

- QiLin exposes no `workingDirectoryHost` projection on Session summaries or list rows. A client knows the host only when it opened a file on that host or read the Session's `fileHosts` binding; do not invent a host or hide local file images because the host is unknown. Apply host-aware media URLs only to targets with a known `hostId`.
- QiLin keeps its own `client-ui-sidebar-files` editing workbench and text file mutations (`write`, `delete`, `move`, `createDirectory`); there is no `writeBytes` RPC or in-preview editing. Remote file payloads still travel through base64 string windows, and QiLin has no binary Blob RPC; large remote reads use `workspaceFiles.readFileBytes` chunking and the byte caps on each RPC.
- QiLin has no `officeKit.render` or `officePreview.open` entry on its workspace-files path. Office preview conversion goes through `officeToPdf.render`; the experimental Desktop Office preview is a separate read-only surface.
- `fileMediaUrl` without a `hostId` keeps the local URL and carries no `sessionId`; code that needs a host-routed media URL passes a `FileMediaTarget` with `hostId`.
