---
description: "Host and Client workspace control: mutate workspace navigation and follow its complete projection."
kind: "package-reference"
---
# Workspace Controller

English | [中文](README.zh.md)

## Summary

`@qilin-agent/api-workspace-controller` owns the Host `ctx.workspaceController` service and the generated Client `ctx.remote.workspace` namespace. Its Remote methods create, rename, remove, and reorder Workspaces, archive, unarchive, and permanently delete Sessions (`deleteSession` takes a Session's subagent and side descendants), pin and unpin Sessions ahead of unpinned ones on grouping surfaces, pin or unpin up to five Workspaces with `setPinned`, and follow the Workspace projection. Use it through API Gateway when a Client must change or follow Workspace navigation. The package also owns `ctx.directoryPickerController` and the generated `ctx.remote.directoryPicker` namespace, because the directory-picking seam it carries is abstract and never a Loader entry of its own.



## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Every Workspace row a Client receives — the `follow` baseline, each increment, and each mutation echo — carries `kind`: `repository` when the Workspace directory lies inside a Git work tree, `directory` otherwise. The Host classifies a path by walking from it toward the filesystem root for the first `.git` entry, a directory for a plain repository and a file for a linked worktree or submodule, so a Workspace opened inside a repository classifies with it; the walk spawns no Git process, caches one answer per path, and falls back to `directory` on a Host without a filesystem service. The classification finishes before the baseline or mutation echo that carries it, and a change committed while a directory is being classified publishes in commit order.

The Host controller serializes mutations whose correctness depends on current registry state and throws `RemoteError` with a stable `workspace/*`, `session/*`, or `directory-picker/*` code for expected failures. `deleteSession` reports its refusals as `session/not-found`, `gateway/bad-request` for a subagent Session (a side conversation is deletable), `session/delete-unsupported` when Session storage cannot delete, `workspace/session-delete-busy` when a member's release does not finish in time or another process holds a member, and `workspace/session-delete-failed` with the members that remain; it resolves the deleted Session ids. The baseline carries `capabilities.sessionDelete`; the stream carries no deletion progress. Its `follow()` stream synchronously attaches to durable Workspace changes, emits one complete baseline first, then emits ordered `upsert`, `remove`, `order`, `archived`, `pinned`, `environment`, and `environmentRemoved` increments. A reconnect starts another generation with a replacement baseline, so consumers do not depend on receiving every increment while disconnected.

The Client entry provides `ClientWorkspaceModel` and `createWorkspaceStateStream()`. The model owns Workspace rows, registry order, the saved environments, archived Session ids, unary mutation echoes, and stream/unary race resolution. A newer Host row wins by `updatedAt`; a committed stream order outranks an older unary response; a removed Workspace id cannot be resurrected by delayed data. The snapshot also carries the Host `capabilities`, which report nothing supported before the first baseline, and `deletingSessionIds`, which this Client fills itself. `deleteSession(sessionId)` adds the Session to `deletingSessionIds` before the request and removes it when the deletion fails; a completed deletion, or a Session the Host reports as already gone, keeps every deleted id there, because Session ids are never reused. It resolves the deleted ids and throws `WorkspaceSessionDeleteError` with the Host's `rpcError`. A command the Host refuses throws `WorkspaceCommandError` carrying the Host's `rpcError`, so a surface can explain the refusal by its code. `setPinned` echoes the updated row carrying `pinned` and `pinnedAt`; `workspace/pin-limit` includes the five-Workspace limit. The package exposes framework-neutral snapshots and subscriptions, leaving navigation policy and React hooks to the UI owner.

`create` registers an existing directory, and returns the Workspace that already owns it when there is one. With the plugin configuration `installationDirectory` set to a fully qualified Windows path — only the installed Windows application sets it, to the directory an application update replaces as a whole — a request for a directory that is not yet a Workspace and is that directory or below it fails as `workspace/installation-directory` without a write; the same request with `acceptInstallationDirectory: true` creates the Workspace. The comparison uses Windows path rules on every Host and reads no file: letter case is ignored, a sibling whose name starts with the directory's name is outside, and filesystem links are not resolved. `updateEnvironment` follows the same rule for a folder list: a list that adds a directory in the installation directory or below it fails as `workspace/installation-directory` without a write until the request sets `acceptInstallationDirectory`, and a directory the environment already holds needs no acceptance. With the directory configured, `checkResources` also returns `insideInstallationDirectory`, the checked directories inside it, and on the Client `workspaces.insideInstallationDirectory(path)` asks that question for one folder. On the Client, `workspaces.create(input)` takes `WorkspaceCreateRequest` and throws `WorkspaceCreateError` with the Host's `rpcError`, and `workspaces.updateEnvironment` takes `{ acceptInstallationDirectory }` as its optional third argument.

-----

<a id="model-experience"></a>
## Model Experience

None, as Workspace organization is browser and Host control state and registers no prompt, tool, or session event.

#### KV Cache effect

No direct effect; Workspace mutations do not alter model requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- `follow()` replaces the whole projection after reconnect and has no durable cursor or incremental catch-up protocol.
- Process-local deletion markers prevent delayed data from reviving a removed Workspace only for the lifetime of the Client model.


<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
