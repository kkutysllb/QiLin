---
description: "The ctx.fs filesystem service contract for deployments choosing or mounting a filesystem backend and developers implementing one."
kind: "package-reference"
---

# @qilin-agent/fs

English | [中文](README.zh.md)

## Summary

Use `qilin-fs` when an application needs consistent filesystem operations across host, confined, or remote execution environments. It lets consumers resolve stable file identities, map shared host files where supported, perform bounded text and byte reads, list directories, watch targets, apply atomic text writes and literal edits, and remove, move, or create directories. Version guards are optional, so a backend works without policy enforcement; callers can supply a guard to reject a mutation after the file changes. Choose `fs-local` or `fs-sandbox` for host execution. Model-facing filesystem tools are provided separately by `qilin-tool-fs`.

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

You rarely load `qilin-fs` directly: you mount a backend that registers as `ctx.fs`, then either call the service from your own plugin or let the `qilin-tool-fs` tools call it for you. This page serves the two audiences that do touch it — deployments choosing a backend, and developers implementing or consuming the contract.

### Choosing and mounting a backend

Pick [`fs-local`](../fs-local/README.md) for ordinary host files or [`fs-sandbox`](../fs-sandbox/README.md) when a session's mutations must be confined to its workspace and temp roots. Mounting any backend populates `ctx.fs`; swapping backends changes nothing for the policy plugin, the tools, or the tool schemas. A composition that mounts no backend has no `ctx.fs` at all, and the tools fail at registration.

### What the service lets you do

Through `ctx.fs` you can resolve any path to a stable target identity, read a whole text file or stream it in chunks, read raw bytes up to an explicit cap, list one directory level, atomically create or replace a file, apply a literal text edit atomically, apply parsed patch hunks atomically, delete one regular file, publish a file's text at a new destination and remove the source, remove a file or a directory, move or rename an entry inside one backend, and create a directory (with its missing parents when asked). The version guard on writes and edit-family mutations is optional: omit it for unconditional create-or-overwrite, or supply it to fail when the file changed since you last observed it. Pass `FsWriteOptions` as the third argument to `writeText` and `writeBytes`: choose `{ createMode: 0o644 }` for workspace files or `{ createMode: 0o600 }` for private files, keep any write guard in `options.expected`, and request an integer from `0o000` through `0o777`; the host umask can restrict the creation mode, replacements keep the target's read, write, and execute bits, and a missing or malformed options object fails with `FS_INVALID_ARGUMENT`. Read, listing, and mutation failures are typed `FsError`s with stable codes such as `FS_NOT_FOUND`, `FS_STALE_VERSION`, or `FS_AMBIGUOUS_EDIT`, so callers branch on the code, never on message text.

`patchText`, `deleteFile`, and `moveFile` are the parsed-patch family: an unmatched hunk reports `FS_PATCH_MISMATCH`, a move whose two targets are the same identity reports `FS_SAME_TARGET`, and a move reports its published destination separately from source removal, so a retained source is a final outcome (`sourceDeleted: false` with `sourceFailure`) rather than a lost destination. `moveFile` is the patch-level move; the separate `move` primitive is the rename within one backend, and its result type is `FsMoveOutcome` (`FsMoveFileOutcome` is the patch-level one).

`remove`, `move`, and `createDirectory` keep that vocabulary: an absent target is `FS_NOT_FOUND`, a directory removed without `recursive` while it still holds entries is `FS_NOT_EMPTY`, and a create or a move onto an entry that already exists is `FS_EXISTS`. A backend that cannot perform the move at all — a rename across filesystems, for instance — reports `FS_IO_ERROR` instead of copying the content.

`watch(target, changed, signal)` reports invalidations for one file or a directory's direct entries. It resolves once observation is ready with an asynchronous close function that the caller must await. The signal cancels initialization; unsupported providers reject without polling.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains the design decisions behind the contract and points at the code that realizes them; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design philosophy

The contract is built on one separation and three commitments:

- **Contract over mechanism.** The service names what a storage layer can do — resolve, stat, read, list, watch, write, edit, patch, delete, move, moveFile, createDirectory — and never how it stores bytes. Backends own target identity, execution-world coordinates, decoding, binary rejection, and atomicity.
- **Policy stays off the base class.** Observed-state, read-before-edit, and version-guarded mutations are a plugin's job (`qilin-fs-observation-policy`), added by supplying the optional guard — so a sandboxed or remote backend inherits no model-facing observation policy.
- **`editText` stays on the seam.** Version check, literal match, and atomic rewrite share one critical section, so error attribution and one-wins/one-stale concurrency stay correct; a remote backend may implement it as a native compare-and-edit.
- **Bounds live at this seam.** `readBytes` requires `maxBytes` and fails with `FS_TOO_LARGE` rather than truncating, so no backend ever buffers an unbounded file. `readByteRange` is bounded by its window instead: a backend transfers at most the requested `length` beyond the prefix it skips, so the caller's cap on `length` is the guard.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Service definition: the abstract `FileSystem` class, the `ctx.fs` declaration, and the `fs/*` event vocabulary |
| [`src/types.ts`](src/types.ts) | Vocabulary: `FsTarget`/`FsTargetKey`, `FsVersion`, `FsObservation`, `FsWriteIntent`, `FsRemoveOutcome`, `FsMoveOutcome`, `FsDeleteOutcome`, `FsMoveFileOutcome`, `FS_ERROR_CODES`, and `FsError` |
| [`src/create-mode.ts`](src/create-mode.ts) | `FsCreateMode`: the 512 POSIX read, write, and execute bit combinations from `0o000` through `0o777` |
| [`src/write-options.ts`](src/write-options.ts) | `FsWriteOptions` and `isFsCreateMode`: the creation mode and optional write guard for full-file writes |

### How a call flows

Every ordinary operation starts with `resolve(path, { cwd })`, which produces a stable `FsTarget` (an opaque `targetKey` plus a `displayPath` for model/UI output); the same file reached through different paths yields the same key. `processPathFromHostPath(hostPath)` separately maps an absolute host file into this execution world when the backend shares or explicitly maps it, and otherwise returns `undefined`. Reads then go `stat` → `readText`/`streamText`/`readBytes`/`readByteRange`, listings go `listDir` (whose entries report the resolved type plus a `symlink` flag when the listed name itself is a link), and mutations go through one per-target critical section: the optional guard is checked, the new content is applied, and the result is published atomically. A move holds the critical section of both ends, taken in a fixed key order, so two moves touching the same pair of targets serialize instead of deadlocking; the other two take the single lock of the target they touch.

### The `fs/*` policy events

The package declares four events so the emitter (`qilin-tool-fs`) and the policy listener (`qilin-fs-observation-policy`) share a vocabulary without the emitter depending on the policy plugin. `fs/write-intent`, `fs/edit-intent`, and `fs/delete-intent` are single-slot decision waterfalls: the first listener decides outright and never calls `next()`. `fs/observed` is a fire-and-forget recording event carrying an `FsObservation` — present with a version, or confirmed absent. The events carry only `qilin-fs` vocabulary plus an opaque `object` actor.

### Invariants

- `targetKey` and `version` are branded opaque ids: consumers must not parse or interpret them; only `displayPath` is for model/UI output.
- Read, listing, and mutation failures are typed `FsError`s with stable codes, never ad-hoc message strings; watch initialization may reject with an ordinary exception.
- The seam arms no I/O deadline; cancellation is an optional per-primitive `AbortSignal`.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package-level contract is not enough. They move from the exhaustive contract to the backends and consumers built on it.

- [Filesystem subsystem](../../../docs/subsystems/filesystem.md) — exhaustive provider contract, policy events, and error taxonomy.
- [fs-local](../fs-local/README.md) — the host-filesystem backend implementing this contract.
- [fs-sandbox](../fs-sandbox/README.md) — the sandbox-enforcing backend implementing this contract.
- [tool-fs](../tool-fs/README.md) — the model-facing tools that consume `ctx.fs`.
- [fs-observation-policy](../fs-observation-policy/README.md) — the policy plugin that guards mutations through the `fs/*` events.
- [Capability seams note](../../../.agents/notes/implemented/architecture/2026-06-13-capability-seams.md) — why the filesystem stack splits into contract, provider, policy, and tools.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through `qilin-tool-fs`, which renders provider text and errors as bounded, retained filesystem tool results.

#### KV Cache effect

No direct invalidation; the named consumer owns any request-prefix changes.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits define when the contract is a poor fit or needs special operational care. They are current package constraints, not a general filesystem comparison or a task backlog.

- **Text-only mutations by contract** — text reads and both mutations reject binary or non-UTF-8 content with `FS_NOT_TEXT`; `readBytes` and `readByteRange` are the raw-byte primitives, and binary-safe mutations remain deferred.
- **No copy** — a move stays inside one backend and never copies across filesystems, and `listDir` still lists a single level, with globbing, pagination, and search out of scope ([directory-listing note](../../../.agents/notes/archived/architecture/2026-07-03-filesystem-directory-listing-seam.md)).
- **No I/O deadline** — the seam arms no timeout; cancellation is a best-effort optional `AbortSignal` per primitive ([fs family stance](../README.md)).
- **Resolve-then-operate costs a remote backend two round-trips per tool call** — folding or caching resolution is left to such a backend.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
