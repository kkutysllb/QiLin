# Agent Note: Permanent Session deletion

Status: implemented

English | [中文](2026-12-03-permanent-session-deletion.zh.md)

## Problem

Users can archive a Session and remove a Workspace registration, but neither removes a Session's stored history. Archiving keeps every log on disk, and the Workspace registration deletion decision deliberately never touches Sessions ([decision](2026-07-27-workspace-registration-deletion.md)). A user who wants a conversation gone has no supported way to delete it.

Deleting a Session is harder than deleting a file. A Session can have a live Agent with a running turn, resident subagents, background jobs, and scheduled reminders; another process can have it open; schedules, projection caches, Git worktrees, and webhook runs hold its id; and subagent and side-conversation children exist only as parts of it. A deletion must not remove a log that another process is writing and must not leave the sidebar showing a half-deleted Session.

## Decision

The GUI offers a Delete item in the Session menu and a Delete action on the archived-sessions Settings page. Deletion is permanent and covers the Session, its subagents, and its side conversations; ordinary forks keep their copied history. Only the GUI exposes it: there is no model tool and no CLI, ACP, or SDK entry.

**Orchestration.** `WorkspaceRegistry.deleteSession(sessionId, options?)` owns the flow because the registry already owns the archive set, the pin set, Workspace accounts, and the Host events that owners listen to ([Workspace registry](../../../../packages/workspace/workspace/README.md)). Deletions run one at a time on their own `deletionTail` chain; only the final registry update enters the registry write queue, and other archive and pin calls never wait for a release.

**Steps.** The registry checks the root and the backend and computes the deletion set from `collectDeletionSet`: the root, then its `subagent` and `side` descendants found through `parentSession` links; ordinary forks stay out. Then:

1. `workspace/session-stop`, the stop event shared with archive, is dispatched once with every member: providers stop the members' work, holders of live Agents dispose them, and owners record what their clean-up needs, with a `deleteReleaseTimeoutMs` limit (config, default 3 seconds); a timeout throws `WorkspaceSessionReleaseTimeoutError` while the stop continues in the background.
2. The registry takes a persistence deletion reservation (the cross-process write lock) for every member; a member another process still owns throws `SessionAlreadyOwnedError`. Once every lock is held it runs the optional `DeleteSessionOptions.precondition`; resolving false removes nothing, releases the locks, dispatches no `workspace/session-deleted`, and resolves with an empty id list, and a rejection refuses the deletion before anything is removed. Either refusal ends the deletion without writing registry state, and the Workspace Controller reports a stop timeout or a held member as `workspace/session-delete-busy`.
3. The reservations remove the stored history, descendants first; the JSONL backend renames the Session directory to a `~deleting-<hex>` residue, which removes it from every lookup in one step, ends the reservation, and removes the residue recursively. A failed rename leaves the Session intact; a residue removal failure leaves only residue, which the next project-directory listing removes.
4. After success or a removal failure, deleted members leave the header index, their Workspace accounts, and the archive and pin sets, and the registry also asks the optional `sessionProjectionCache` to forget them; surviving members keep their registry state.
5. `workspace/session-deleted`, the only deletion-specific event, announces the members that are gone, once and without being awaited; a deletion that removes no member announces nothing. A removal failure maps to `workspace/session-delete-failed` with the remaining ids.

**Persistence seam.** `SessionPersistence` provides `capabilities()` and `reserveDeletion(id)` ([persistence](../../../../packages/session/session-persistence-jsonl/README.md)). The JSONL backend reports `delete: true` and implements reservations; the base `SessionPersistence` reports `delete: false` and rejects reservations with `SessionPersistenceDeletionUnsupportedError`. QiLin ships no SQLite Session persistence backend, so this composition has no second backend refusing deletion.

**Owners.** The API Session Controller retains the handles of the Agents it creates, resumes, or forks, so `workspace/session-stop` can release them by disposing each Agent ([Session Controller](../../../../packages/api/session-controller/README.md)); sidechat threads are retained through the same handle map, and webhook runs release their minted Agent handles on the stop. Schedule's stop removes the active Host tasks whose target is a member and queues its usual `deleted` change notices. Owners clean up on `workspace/session-deleted` for the gone members: Schedule removes the remaining tasks that target them, retrying a failed batch from `pendingForget` on a later queue slot; the projection cache deletes their checkpoint records; Git worktrees schedule the archive cleanup for the checkouts the listener read on `workspace/session-stop` while the log still existed, so a deleted Session reclaims its checkout under the archive rules and reports the same `worktree/cleanup` events ([worktrees](../../../../packages/experimental/worktree/README.md)); and the Session Controller emits `api-session/removed` for every deleted member, so clients drop Sessions that were never live.

`api-session/removed` means that a Session is gone for clients. A Session leaving the Host registry is re-listed with `api-session/added` while a stored record with a working directory holds it, and announced with `api-session/removed` otherwise; a storage read that fails publishes nothing, leaving the unavailable row in place. The deletion handler clears a pending release for each gone member before emitting `api-session/removed` so a racing release check cannot re-add it. On the client, a removed Session's row is dropped even for a durable subagent, and an `api-session/added` that reports a previously live Session as unavailable discards that Session's projections.

Side conversations have their own unused-thread cleanup: the Session Controller's `sidechatDeleteUnused` Remote deletes one side conversation when its post-fork own log has no usage event, its sidechat descriptor is continuable, and the Session is unarchived; the registry repeats the archive, idle, and usage checks under the write lock through the deletion precondition. Closing an unused side conversation calls it after release and drops the thread from the roster when the Host deleted it; a used, busy, archived, or unopenable thread stays.

The archived-sessions Settings page's Delete action and the Session menu's Delete action consume the same Remote failure codes: `session/not-found`, `gateway/bad-request` for a subagent that must be deleted through its creator, `session/delete-unsupported`, `workspace/session-delete-busy`, and `workspace/session-delete-failed`. The settings page maps each code to its own localized explanation; the Session menu treats `session/not-found` as already deleted, names the busy code with its retry copy, and reports the remaining failures with its delete-failed copy ([settings](../../../../packages/client/ui-settings-unarchive-sessions/README.md)). The Workspace baseline carries a `sessionDelete` capability that gates the menu item; the client hides the members locally through `deletingSessionIds` from confirmation until the deletion settles and shows them again when it fails, and a successful deletion leaves the removed ids hidden. Deleting the current Session leaves it for the new-session page.

**No admission block.** The registry writes no state while a deletion runs, and admission gates keep reading the archive set only. A deletion takes a few seconds at most, so a fork, resume, or message that starts for a member in that window is treated as unexpected: it can make the deletion fail, and a side conversation forked from a member keeps the source's history.

**Left in place.** Content copied elsewhere stays: forks, quoted snapshots, spilled outputs until their retention ends, attachments, telemetry, and search index entries. Browser storage keyed by the Session id stays because nothing reads it again.

## Alternatives considered

**Deletion-specific release and outcome events.** A separate release event before the write locks, or one event whose payload settles with the outcome, would keep archive and deletion apart, but every owner would have to learn a deletion concept that differs from archive only in its timeout. Reusing the stop event leaves owners two concepts: stop, shared by archive and deletion, and deleted, for deletion only. The cost is that owner clean-up is not awaited and runs after the stored history is gone, so an owner that needs a log records what it needs on stop.

**Record the deletion in a durable marker.** A marker written at the start could block admission for the whole deletion, let the Host tell clients which Sessions to hide, and let the next start finish a deletion that a crash interrupted. Once every write lock is held, removal rarely fails, while the marker needs a storage version change, a finalization path at start, and a wire frame. A failure usually comes from the state at that moment, so letting the user retry is simpler; a backend with transactional removal can make removal atomic instead.

**Block admission in memory.** A member set held in memory during the deletion would refuse forks and resumes in the release window, but it covers this process only and adds a second admission source next to the archive set. The window lasts a few seconds, so it is not worth the extra state.

**Keep deletion off the archive stop event.** Deletion could dispose Agents without dispatching `workspace/session-stop`, so that a failed deletion keeps its reminders. A stop that also releases its holders is harmless for archive, since owners resume Agents on demand, and the failed deletion loses its reminders, which the user chose to delete anyway.

**Probe the write lock before releasing.** A read-only probe cannot tell this process's own Agent from another process. Releasing the local holders first and then taking the real reservation tests ownership in one step.

**Wait for the release without a limit.** Disposal waits for background work to settle, which can take arbitrarily long, and users often delete several Sessions in a row. A failed deletion that frees the chain is preferable to a stuck one.

**Refuse while the Session is active.** Archive admission refuses active Sessions. For deletion the user's choice to delete already implies stopping the work, so a refusal would only add a step.

**Allow deleting a subagent whose creator still exists.** A subagent's log is part of the parent's tool history; deleting it alone would leave the parent pointing at a missing child. A subagent whose creator no longer exists can be deleted alone, because no parent can refer to it.

**Delete ordinary forks with the source.** A fork carries its own copy of the inherited history and is an independent conversation.

## Consequences

Users can remove a conversation and everything that exists only as part of it, including from another window, and a deletion that fails before removal leaves the registry unchanged. The cost is that a failed deletion does not undo its effects:

- Stopped turns and cancelled jobs stay stopped, and the active reminders of every member are gone.
- After a release timeout the disposal continues in the background; until it ends the Session reappears but cannot be opened.
- A released Session that still exists, after a failed deletion or an archive that stops work, leaves the list of an open client until the page reloads, because the protocol does not resend a released Session's list item.
- A crash during a deletion is not recovered: removed members keep their archive and pin entries, and no deletion is announced, so owners do not clean up for them and rely on their own checks, such as the schedule's check at delivery.
- Nothing blocks a fork, resume, or message for a member during the deletion; such work can make the deletion fail or leave a side conversation with the deleted source's history.
- Owner clean-up runs after the history removal and is not awaited; the registry only logs its failures, which can leave orphaned records.
- The deletion set is computed once; a subagent created by a running turn after that stays on disk until its creator is gone and it is deleted separately.
- Copies of the content outside the Session, listed above, remain, and the GUI does not say so while the deletion confirmation only names subagents, side conversations, and scheduled tasks.

## Testing

Unit tests cover the persistence seam and the JSONL removal, the registry steps, refusals, and failures (`packages/workspace/workspace/tests/deletion.spec.ts`, `packages/session/session-persistence-jsonl/tests/deletion.spec.ts`), the owner listeners (`packages/schedule/schedule/tests/session-delete.spec.ts` and the session-controller and projection-cache suites), and the Workspace feed and Remote error mapping (`packages/api/workspace-controller/tests/workspace-controller.host.spec.ts`, `model.client.spec.ts`). The archived-sessions Settings page keeps its own delete coverage; `packages/client/ui-workspace/tests/workspaces-service.client.spec.ts`, `tree.client.spec.ts`, and `toast.client.spec.tsx` cover deletion navigation, hidden rows, and toast keys. The Session menu confirmation dialog and a cross-window browser scenario have no committed end-to-end coverage yet.

## Related

- [Workspace registration deletion](2026-07-27-workspace-registration-deletion.md) — the metadata-only delete this decision stays separate from.
- [Archiving a Session with running work](2026-09-21-archive-stops-running-session-work.md) — the stop event deletion reuses.
- [Session unarchive Settings page](2026-09-12-session-unarchive-settings-page.md) — the Settings page whose Delete action shares this lifecycle.
- [api-session/removed upgrade guide](../../../../docs/upgrade-guide/v0.4.1-alpha.1/api-session-removed-event/guide.md) and [Workspace Session delete client guide](../../../../docs/upgrade-guide/v0.4.1-alpha.1/workspace-session-delete-client/guide.md) — the wire and client changes for third-party consumers.
- [Cross-process session write lease](2026-08-31-cross-process-session-write-lease.md) — the write lock deletion reservations hold.
