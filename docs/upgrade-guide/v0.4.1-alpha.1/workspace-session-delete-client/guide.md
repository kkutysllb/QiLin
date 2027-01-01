---
kind: upgrade-guide
description: "The Workspace Client service gains deleteSession, Workspace snapshots gain deletingSessionIds and capabilities, Workspace baselines gain capabilities, and QiLin removes the legacy session/delete-* codes and archivedSessionIds field."
---

# Workspace Client implementations add Session deletion

English | [中文](guide.zh.md)

## Change

`@qilin-agent/api-workspace-controller` adds permanent Session deletion to its Client face and its Workspace state:
- `IWorkspaces` declares `deleteSession(sessionId)`, which resolves every Session the deletion removed and rejects with `WorkspaceSessionDeleteError` (exported from the Client entrypoint and carrying the Host's `rpcError`) when the Host refuses or the deletion fails.
- `WorkspaceSnapshot` and `WorkspaceBaseline` declare the required field `capabilities`, a `WorkspaceCapabilities` object whose `sessionDelete` says whether the Host can delete Sessions; before the first baseline arrives the Client treats `sessionDelete` as `false`.
- `WorkspaceSnapshot` also declares the required field `deletingSessionIds`, the Sessions this Client deleted or is deleting, which grouping surfaces hide. A deletion enters the set before its request; a failed request removes it; a successful deletion or `session/not-found` result stays in the set and a baseline does not clear it.

Affected are third-party packages that implement `IWorkspaces` or construct `WorkspaceSnapshot` or `WorkspaceBaseline` values, including test doubles and fixtures: TypeScript rejects them until they add the members. Clients that only read `list` and call the existing operations are unaffected.

QiLin migrates its own delete contract in the same change. The Host's `deleteSession` result now carries only `deletedSessionIds`; the legacy `archivedSessionIds` field is removed. The Host reports refusals as `session/not-found` (an unknown Session), `gateway/bad-request` (a subagent root), `session/delete-unsupported`, `workspace/session-delete-busy` (a member is held by another writer or its release timed out), and `workspace/session-delete-failed` (a partial failure, with `remainingSessionIds`). The legacy codes `session/delete-origin`, `session/delete-busy`, `session/delete-timeout`, and `session/delete-failed` are removed from `RemoteErrorDetailsMap`. Update handlers in `@qilin-agent/client-ui-workspace`, `@qilin-agent/client-ui-settings-unarchive-sessions`, and third-party clients to match the new codes; those two client packages share the new deletion contract and confirmation flow. Permanent deletion also removes the Session's subagent and side-conversation descendants; schedule, webhook, worktree, and projection-cache owners clean up through `workspace/session-deleted`.

## Migration

1. In each class or object that implements `IWorkspaces`, add `deleteSession(sessionId)`. A double that does not exercise deletion can resolve `[sessionId]` or reject.
2. In each `WorkspaceSnapshot` value, add `deletingSessionIds: []` and `capabilities: { sessionDelete: false }`; in each `WorkspaceBaseline` value, add `capabilities: { sessionDelete: false }`. Use `true` where the fixture represents a Host that deletes Sessions.
3. Replace matches on the removed `session/delete-origin`, `session/delete-busy`, `session/delete-timeout`, and `session/delete-failed` codes with the new codes, and read removed Session ids from `deletedSessionIds` instead of `archivedSessionIds`.
4. Run your TypeScript build. It compiles once every implementation and value declares the new members.
