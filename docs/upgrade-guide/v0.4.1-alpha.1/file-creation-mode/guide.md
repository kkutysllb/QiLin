---
kind: upgrade-guide
description: "Plugins must supply a creation mode for full-file writes, and remote writes require protocol 4 SSH helpers with a recomputed helperHash."
---

# `writeText` and `writeBytes` require a creation mode

English | [中文](guide.zh.md)

## Change

The third argument to `writeText` and `writeBytes` changed from an optional guard to a required `FsWriteOptions` object. Plugins choose the permissions for a new file independently of its content. Omitting the object or passing a bare guard fails with `FS_INVALID_ARGUMENT`. The SSH client and helper now speak protocol 4: the helper validates `options.createMode` and `options.expected`, rejects malformed requests with `FS_IO_ERROR` and invalid write options with `FS_INVALID_ARGUMENT`, and a protocol or helper-digest mismatch stops the connection during the handshake.

## Migration

1. In plugins and filesystem providers, replace the third argument `expected` with `{ createMode: 0o644, expected }` for shared workspace files. For private files, use `0o600`. For unconditional writes, omit `expected` and keep `createMode`. Direct `FileOperationRequest` callers pass the same object in `options` for the `write` operation.
2. Choose an integer from `0o000` through `0o777` ([`FsCreateMode`](../../../../packages/fs/fs/README.md#use-this-package)). The previous requests were `0o644` for text and `0o600` for bytes. On POSIX, `writeBytes` now also respects the writing host's umask for owner permissions. For example, with `umask 0200`, requesting `0o600` creates a file with mode `0400` instead of `0600`. Replacing a file preserves its existing read, write, and execute bits. Recompile and verify that a stale replacement fails with `FS_STALE_VERSION`.
3. For SSH, upgrade the client and [helper](../../../../packages/ssh/ssh/README.md) together to protocol 4. Rebuild the helper entry, set `helperHash` to its new lowercase SHA-256 digest, and reconnect; a protocol mismatch stops the handshake. Create a remote file with `write` and verify its mode on the remote host.
4. QiLin's execution-host wrapper carries the same write options over its existing interface; it has no separate daemon protocol to upgrade.
