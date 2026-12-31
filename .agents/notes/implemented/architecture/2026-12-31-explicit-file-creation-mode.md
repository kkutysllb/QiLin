# Agent Note: Explicit file creation mode on full-file writes

Status: implemented

English | [中文](2026-12-31-explicit-file-creation-mode.zh.md)

## Problem

Full-file writes passed only an optional version guard, so plugins could not choose the permissions of a newly created file independently of its content, new POSIX text files inherited narrow defaults, and the SSH helper accepted writes without validating a creation mode. The same write path also had to keep unconditional creation, stale-version protection, and replacement of existing permissions intact across local, sandboxed, remote, and execution-host filesystems.

## Decision

`writeText` and `writeBytes` take a required third argument `FsWriteOptions`: a `FsCreateMode` integer from `0o000` through `0o777` and an optional `expected` `FsWriteIntent` guard. Omitting the object or passing a bare guard fails with `FS_INVALID_ARGUMENT`; `isFsCreateMode` validates the mode before a provider sees it. New files request the given mode subject to the writing host's umask on POSIX, replacements preserve the existing read, write, and execute bits, and `writeBytes` now also honors the host umask for owner permissions. Tool writers request `0o644` for workspace text files and the media preview path requests `0o600`; [packages/fs/fs/README.md](../../../../packages/fs/fs/README.md) owns the complete contract.

The SSH protocol version moves from 2 to 4: `ssh.write` carries `{ target, options: { createMode, expected? }, policy }`, the helper distinguishes malformed requests (`FS_IO_ERROR`) from invalid options (`FS_INVALID_ARGUMENT`), and the handshake rejects a mismatched protocol or `helperHash`. Deployments rebuild the helper entry and recompute `helperHash` from it. The fs-sandbox, fs-ssh, fs-exec-host, tool-fs, str-replace-editor, workspace-files, preview-media, and claude-code-mods callers are migrated in the same change.

## Alternatives considered

**Keep the guard optional and default the mode.** A hidden `0o600` default made tools create files other users could not read and left permission choice implicit; the explicit object makes the caller decide at the package boundary.

**Accept a bare guard during a transition.** A transitional overload would let callers postpone the choice without a name to remove later, so the required object fails immediately and names the missing field.

**Bump only the SSH client.** The helper validates the new write options; upgrading one side alone would either send an unvalidated request or fail the handshake, so both sides and the helper digest change together.

## Consequences

Every write caller must supply a creation mode, and the POSIX permission assertions cover umask-restricted creation and replacement preservation; those assertions skip on Windows, where the mode is advisory. An SSH deployment must ship a protocol 4 helper and its matching `helperHash` before remote writes succeed. Execution-host wrappers reuse the same options through their existing interface, so they gain the validation without a separate wire change.
