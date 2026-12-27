# Explicit hostId workspace files

English | [中文](guide.zh.md)

Workspace file operations now name their target with a `WorkspaceLocation`: the wire may carry an explicit `hostId` to route the operation at one authorized execution host, and its absence keeps the local filesystem. The Session’s authorized `(host, rootDir)` bindings resolve once per Session lookup — the header cwd root, the followed environment’s further directories, and the execution host a client binds the Session to — and every file, directory, search, and change operation verifies its host against them. Directory operations confine their target to the matched host’s roots, so an operation can neither cross roots nor cross hosts.

## What changed

- **Wire**: `read`, `readBytes`, `readAll`, `readRelated`, `stat`, `write`, `delete`, `move`, `createDirectory`, `list`, `searchNames`, and `changes` take a `{ path, hostId? }` location instead of a bare path. `hostId` is optional: omitting it keeps the local filesystem and every existing caller’s behavior.
- **Errors**: three codes join the file vocabulary — `workspace-file/host-not-authorized` (the addressed host matches no binding of the Session; details carry `host`), `workspace-file/host-unavailable` (the host cannot be reached, or no exec-host registry is loaded), and `workspace-file/watch-unsupported` (a remote execution host serves no change feed). A `hostId` that is empty or carries a NUL byte is refused as `gateway/bad-request`.
- **Addresses**: `qilin-resource://file/session/<sessionId>/<path>` may carry a `?host=<hostId>` query; file menus, previews, and downloads keep the host they opened at.
- **Hosts**: the new `fileHosts` Remote namespace lists the hosts a Session may target (local first, then each configured execution host) and binds or unbinds the Session’s choice. Bindings are live-session state; no durable record carries them, so a restarted Host forgets the routing until the client binds again.
- **Preview conversion is local-only**: the office preview refuses a file addressed at a remote host instead of converting it on the Host.

## What you must do

Clients that call the workspace file endpoints directly change the path argument to a one-field location (`{ path }`) and pass `hostId` only when they target an execution host. Clients that already go through the workspace-files Client provider, the file tree, or the file editor need no change beyond picking up the regenerated Client. To serve remote files, compose the exec-host registry (`@qilin-agent/fs-exec-host`) with the hosts’ filesystem views and let the file tree’s host chooser bind Sessions.
