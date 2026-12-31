/**
 * Host-filesystem implementation of `ctx.fs`. Realpath-derived target identity makes aliases
 * share stale guards, and writes through a symlink update its target without replacing the link.
 * @module @qilin-agent/fs-local
 */

import { applyHunks } from '@qilin-agent/fs-patch'
import type { PatchHunk } from '@qilin-agent/fs-patch'
import { Context } from '@qilin-agent/kylin'
import { constants as bufferConstants } from 'node:buffer'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import z from '@qilin-agent/schemastery'
import { FileSystem, FsError, FsVersion, isFsCreateMode } from '@qilin-agent/fs'
import type {
  FsDeleteOutcome,
  FsDirEntry,
  FsEditOutcome,
  FsEditRequest,
  FsInfo,
  FsMoveFileOutcome,
  FsMoveOutcome,
  FsPathInfo,
  FsRemoveOutcome,
  FsTarget,
  FsWriteIntent,
  FsWriteOutcome,
  FsWriteOptions,
} from '@qilin-agent/fs'
import {
  applyLiteralEdit,
  createDirectoryPath,
  listDirectory,
  localDisplayPath,
  movePath,
  normalizeLineEndings,
  probe,
  probeNoFollow,
  readForEdit,
  readByteWindow,
  readTextForDiff,
  readWholeBytes,
  readWholeText,
  removeFile,
  removePath,
  resolveLocalTarget,
  restoreLineEndings,
  streamWholeText,
  writeFileAtomic,
} from './fsio.ts'
import type { FsIoInternals, PathInfo } from './fsio.ts'

/** Configuration for the local filesystem backend. */
export interface Config {
  /** Base directory for relative paths. Defaults to `process.cwd()`. */
  cwd?: string
  /**
   * Exclusive UTF-8 byte limit on each overwrite-diff side, capped by the
   * runtime's safe allocation/decode maximum. Defaults to 10 MiB.
   */
  diffBasisMaxBytes?: number
}

type ResolvedConfig = Required<Config>
const DEFAULT_DIFF_BASIS_MAX_BYTES = 10 * 1024 * 1024
const MAX_DIFF_BASIS_BYTES = Math.min(
  bufferConstants.MAX_LENGTH,
  bufferConstants.MAX_STRING_LENGTH,
)

/**
 * The host-filesystem backend. Reads resolve relative paths from {@link Config.cwd}
 * (a resolution default, NOT a containment boundary — see the filesystem
 * capability-seam Agent Note); enforce
 * containment with a stricter backend or a `tools/execute` permission plugin.
 */
export class LocalFileSystem extends FileSystem {
  static Config: z<Config> = z.object({
    cwd: z.string().default(process.cwd()),
    diffBasisMaxBytes: z.number().default(DEFAULT_DIFF_BASIS_MAX_BYTES),
  })

  /** Validated config (schemastery applied the defaults before construction). */
  readonly config: ResolvedConfig
  /** Test hook forwarded to fsio for atomic-publication boundaries. */
  internals: FsIoInternals = {}
  /** Per-targetKey tail promise: serializes mutating ops so the read→guard→write
   * window can't interleave, making concurrent writes/edits deterministically
   * ordered (one wins, the rest see the new version and reject as stale). */
  private locks = new Map<string, Promise<unknown>>()

  constructor(ctx: Context, config: Config) {
    super(ctx)
    const resolved = config as ResolvedConfig
    if (!Number.isSafeInteger(resolved.diffBasisMaxBytes)
      || resolved.diffBasisMaxBytes <= 0
      || resolved.diffBasisMaxBytes > MAX_DIFF_BASIS_BYTES) {
      throw new Error(`fs-local: diffBasisMaxBytes must be a positive safe integer no greater than ${MAX_DIFF_BASIS_BYTES}`)
    }
    this.config = resolved
  }

  /** Run one mutation under the same lock ordering as multi-target operations. */
  private withLock<T>(targetKey: string, op: () => Promise<T>): Promise<T> {
    return this.withLocks([targetKey], op)
  }

  /**
   * Acquire distinct keys in lexical order, so two operations sharing keys
   * serialize instead of deadlocking, and release inner locks before outer locks.
   * @param keys - the target keys the operation touches.
   * @param op - the critical section holding every key.
   * @returns the operation's result.
   */
  private withLocks<T>(keys: readonly string[], op: () => Promise<T>): Promise<T> {
    const ordered = [...new Set(keys)].sort()
    const acquire = async (index: number): Promise<T> => {
      const key = ordered[index]
      if (key === undefined) return op()
      const prior = this.locks.get(key) ?? Promise.resolve()
      const run = prior.then(() => acquire(index + 1))
      // Keep the chain alive but swallow this op's result/throw for the *next* waiter.
      const tail = run.then(() => undefined, () => undefined)
      this.locks.set(key, tail)
      try {
        return await run
      } finally {
        if (this.locks.get(key) === tail) this.locks.delete(key)
      }
    }
    return acquire(0)
  }

  override async resolve(path: string, opts?: { cwd?: string; signal?: AbortSignal }): Promise<FsTarget> {
    if (opts?.signal?.aborted) throw new FsError('resolve aborted', 'FS_ABORTED')
    const local = await resolveLocalTarget(opts?.cwd ?? this.config.cwd, path)
    if (opts?.signal?.aborted) throw new FsError('resolve aborted', 'FS_ABORTED')
    return { targetKey: local.targetKey, displayPath: local.displayPath }
  }

  override processPath(target: FsTarget): string {
    return String(target.targetKey)
  }

  override processPathFromHostPath(hostPath: string): string | undefined {
    return isAbsolute(hostPath) ? resolve(hostPath) : undefined
  }

  override fileUrl(target: FsTarget): string {
    return pathToFileURL(this.processPath(target)).href
  }

  override contains(parent: FsTarget, child: FsTarget): boolean {
    const path = relative(this.processPath(parent), this.processPath(child))
    return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path))
  }

  override async stat(target: FsTarget, signal?: AbortSignal): Promise<FsInfo | undefined> {
    if (signal?.aborted) throw new FsError('stat aborted', 'FS_ABORTED')
    const info = await probe(target.targetKey)
    if (signal?.aborted) throw new FsError('stat aborted', 'FS_ABORTED')
    if (!info) return undefined
    return { version: info.version, type: info.type, size: info.size }
  }

  override async lstat(path: string, opts?: { cwd?: string }, signal?: AbortSignal): Promise<FsPathInfo | undefined> {
    if (signal?.aborted) throw new FsError('lstat aborted', 'FS_ABORTED')
    if (path.trim().length === 0) throw new FsError('file_path must be a non-empty string', 'FS_NOT_FOUND')
    const cwd = opts?.cwd ?? this.config.cwd
    const info = await probeNoFollow(localDisplayPath(cwd, path))
    if (signal?.aborted) throw new FsError('lstat aborted', 'FS_ABORTED')
    if (!info) return undefined
    return { version: info.version, type: info.type, size: info.size }
  }

  override async readText(target: FsTarget, signal?: AbortSignal): Promise<string> {
    return readWholeText({ displayPath: target.displayPath, targetKey: target.targetKey }, signal)
  }

  override streamText(target: FsTarget, signal?: AbortSignal): Promise<AsyncIterable<string>> {
    return Promise.resolve(streamWholeText({ displayPath: target.displayPath, targetKey: target.targetKey }, signal))
  }

  override async readBytes(target: FsTarget, signal: AbortSignal | undefined, maxBytes: number): Promise<Uint8Array> {
    return readWholeBytes({ displayPath: target.displayPath, targetKey: target.targetKey }, signal, maxBytes, this.internals)
  }

  override async readByteRange(target: FsTarget, range: { offset: number; length: number }, signal?: AbortSignal): Promise<Uint8Array> {
    return readByteWindow({ displayPath: target.displayPath, targetKey: target.targetKey }, range, signal)
  }

  override async listDir(target: FsTarget, signal?: AbortSignal): Promise<FsDirEntry[]> {
    const entries = await listDirectory({ displayPath: target.displayPath, targetKey: target.targetKey }, signal)
    return entries.map(entry => ({
      name: entry.name,
      type: entry.type,
      target: { targetKey: entry.target.targetKey, displayPath: entry.target.displayPath },
      ...(entry.version !== undefined ? { version: entry.version } : {}),
      ...(entry.size !== undefined ? { size: entry.size } : {}),
      ...(entry.symlink === true ? { symlink: true } : {}),
    }))
  }

  /**
   * Validate the caller-supplied write options at the provider boundary.
   * @param target - the file being written, for failing-path diagnostics.
   * @param options - the requested creation mode and optional write guard.
   * @returns the validated creation mode and write guard.
   * @throws {FsError} `FS_INVALID_ARGUMENT` for a missing or malformed options object.
   */
  private requireWriteOptions(target: FsTarget, options: unknown): FsWriteOptions {
    const invalid = (): FsError => new FsError(
      `cannot write "${target.displayPath}": set createMode to an integer from 0o000 through 0o777 and put the write guard in options.expected`,
      'FS_INVALID_ARGUMENT',
    )
    if (typeof options !== 'object' || options === null || !('createMode' in options)) throw invalid()
    if (Object.keys(options).some(key => key !== 'createMode' && key !== 'expected')) throw invalid()
    const { createMode } = options as { createMode?: unknown }
    if (!isFsCreateMode(createMode)) throw invalid()
    const guard = 'expected' in options ? (options as { expected?: unknown }).expected : undefined
    if (guard === undefined) return { createMode }
    if (typeof guard !== 'object' || guard === null || !('kind' in guard)) throw invalid()
    const candidate = guard as { kind?: unknown; version?: unknown }
    if (candidate.kind === 'createIfAbsent' && Object.keys(guard).length === 1) {
      return { createMode, expected: { kind: 'createIfAbsent' } }
    }
    if (candidate.kind === 'replaceIfVersion' && typeof candidate.version === 'string' && Object.keys(guard).length === 2) {
      return { createMode, expected: { kind: 'replaceIfVersion', version: FsVersion(candidate.version) } }
    }
    throw invalid()
  }

  /**
   * The state a locked target must be in before either writer replaces it: a
   * regular file, and the caller's expectation — the version it observed, or
   * that nothing is there yet. No expectation means an unconditional but still
   * atomic write.
   * @param target - the file being written, for the failing-path diagnostics.
   * @param expected - the caller's read-derived intent, when it has one.
   * @returns the target's state before the write.
   * @throws {FsError} `FS_NOT_REGULAR_FILE`, `FS_STALE_VERSION`, or `FS_NOT_OBSERVED`.
   */
  private async writePrecondition(target: FsTarget, expected?: FsWriteIntent): Promise<PathInfo | null> {
    const existing = await probe(target.targetKey)
    if (existing && existing.type !== 'file') {
      throw new FsError(`cannot write "${target.displayPath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
    }
    if (expected?.kind === 'replaceIfVersion') {
      // Stale guard: the file must still exist at the version the owner observed.
      if (!existing) throw new FsError(`cannot write "${target.displayPath}": file no longer exists`, 'FS_STALE_VERSION')
      if (existing.version !== expected.version) {
        throw new FsError(`cannot write "${target.displayPath}": file changed since it was read`, 'FS_STALE_VERSION')
      }
    } else if (expected?.kind === 'createIfAbsent' && existing) {
      // createIfAbsent onto an existing file: a blind overwrite — require a read first.
      throw new FsError(`cannot overwrite existing "${target.displayPath}" without reading it first`, 'FS_NOT_OBSERVED')
    }
    return existing
  }

  /**
   * Replace the locked target's content atomically and re-probe it.
   * @param target - the file being written.
   * @param content - the whole new content.
   * @param existing - the pre-write state, whose mode the replacement keeps.
   * @param options - the validated creation mode and write guard.
   * @param signal - caller cancellation.
   * @returns the target's state after the write.
   */
  private async replaceTarget(
    target: FsTarget,
    content: string | Uint8Array,
    existing: PathInfo | null,
    options: FsWriteOptions,
    signal: AbortSignal | undefined,
  ): Promise<PathInfo | null> {
    await writeFileAtomic(
      target.targetKey,
      content,
      existing === null
        ? { kind: 'create', createMode: options.createMode, createIfAbsent: options.expected?.kind === 'createIfAbsent' }
        : { kind: 'replace', mode: existing.mode },
      signal,
      this.internals,
      { displayPath: target.displayPath },
    )
    return probe(target.targetKey)
  }

  override async writeText(
    target: FsTarget,
    content: string,
    options: FsWriteOptions,
    signal?: AbortSignal,
  ): Promise<FsWriteOutcome> {
    return this.withLock(target.targetKey, async () => {
      const validated = this.requireWriteOptions(target, options)
      const existing = await this.writePrecondition(target, validated.expected)

      // Capture an optional contextual-diff basis before the write. The bounded
      // reader checks the opened file itself, so an external replacement after
      // `probe()` cannot turn this best-effort presentation read into an
      // unbounded allocation. Either side at/above the configured limit yields
      // `before: null`; consumers retain their whole-file fallback.
      const diffable = existing !== null
        && Buffer.byteLength(content, 'utf8') < this.config.diffBasisMaxBytes
      const before = diffable
        ? await readTextForDiff(target.targetKey, this.config.diffBasisMaxBytes, signal)
        : null
      const after = await this.replaceTarget(target, content, existing, validated, signal)
      return {
        operation: existing ? 'update' : 'create',
        version: this.versionAfterWrite(after, target),
        before,
        // LF-normalized to share the diff basis with `before` (also LF): a CRLF
        // overwrite must not read as every line changed. Line-ending restoration
        // is a storage detail the applied-hunk diff ignores.
        after: normalizeLineEndings(content),
      }
    })
  }

  override async writeBytes(
    target: FsTarget,
    content: Uint8Array,
    options: FsWriteOptions,
    signal?: AbortSignal,
  ): Promise<FsWriteOutcome> {
    return this.withLock(target.targetKey, async () => {
      const validated = this.requireWriteOptions(target, options)
      const existing = await this.writePrecondition(target, validated.expected)
      const after = await this.replaceTarget(target, content, existing, validated, signal)
      return { operation: existing ? 'update' : 'create', version: this.versionAfterWrite(after, target), before: null, after: null }
    })
  }

  override async editText(
    target: FsTarget,
    edit: FsEditRequest,
    expected?: { version: FsVersion },
    signal?: AbortSignal,
  ): Promise<FsEditOutcome> {
    return this.withLock(target.targetKey, async () => {
      const existing = await probe(target.targetKey)
      // Stale guard before literal matching: an edit based on an old read reports
      // FS_STALE_VERSION, not FS_EDIT_NOT_FOUND/FS_AMBIGUOUS_EDIT against newer content.
      // Missing targets use the same stale code on guarded and unconditional edit paths.
      if (!existing) throw new FsError(`cannot edit "${target.displayPath}": file changed since it was read`, 'FS_STALE_VERSION')
      if (existing.type !== 'file') throw new FsError(`cannot edit "${target.displayPath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
      // expected === undefined: unconditional edit of the current content — no
      // version guard. Still inside the per-target lock, so the read→match→write
      // window is serialized and atomic.
      if (expected && existing.version !== expected.version) {
        throw new FsError(`cannot edit "${target.displayPath}": file changed since it was read`, 'FS_STALE_VERSION')
      }

      const original = await readForEdit(target.targetKey, target.displayPath, signal)
      const edited = applyLiteralEdit(original.content, edit.oldString, edit.newString, edit.replaceAll, target.displayPath)
      const content = restoreLineEndings(edited.content, original.lineEndings)
      await writeFileAtomic(target.targetKey, content, { kind: 'replace', mode: existing.mode }, signal, this.internals, { displayPath: target.displayPath })

      const after = await probe(target.targetKey)
      return {
        version: this.versionAfterWrite(after, target),
        // The LF-normalized before/after text (the applied-hunk diff basis);
        // line-ending restoration is a storage detail the diff ignores.
        before: original.content,
        after: edited.content,
      }
    })
  }

  override async patchText(
    target: FsTarget,
    hunks: readonly PatchHunk[],
    expected?: { version: FsVersion },
    signal?: AbortSignal,
  ): Promise<FsEditOutcome> {
    return this.withLock(target.targetKey, async () => {
      const existing = await this.requireFile(target, expected, 'patch')
      const original = await readForEdit(target.targetKey, target.displayPath, signal)
      const after = this.patchContent(target, original.content, hunks)
      await writeFileAtomic(target.targetKey, restoreLineEndings(after, original.lineEndings), { kind: 'replace', mode: existing.mode }, signal, this.internals,
        { displayPath: target.displayPath })
      return { version: this.versionAfterWrite(await probe(target.targetKey), target), before: original.content, after }
    })
  }

  override async deleteFile(
    target: FsTarget,
    expected?: { version: FsVersion },
    signal?: AbortSignal,
  ): Promise<FsDeleteOutcome> {
    return this.withLock(target.targetKey, async () => {
      await this.requireFile(target, expected, 'delete')
      const before = await readTextForDiff(target.targetKey, this.config.diffBasisMaxBytes, signal)
      await this.internals.inspectBeforeMutation?.(target)
      if (signal?.aborted) throw new FsError('delete aborted', 'FS_ABORTED')
      await removeFile(target.targetKey, target.displayPath, this.internals)
      return { before }
    })
  }

  override async moveFile(
    source: FsTarget,
    destination: FsTarget,
    options: Parameters<FileSystem['moveFile']>[2],
    signal?: AbortSignal,
  ): Promise<FsMoveFileOutcome> {
    if (source.targetKey === destination.targetKey) {
      throw new FsError(`cannot move "${source.displayPath}" to itself`, 'FS_SAME_TARGET')
    }
    return this.withLocks([source.targetKey, destination.targetKey], async () => {
      const sourceInfo = await this.requireFile(source, options.expectedSource, 'move')
      const existing = await this.writePrecondition(destination, options.expectedDestination)
      const original = await readForEdit(source.targetKey, source.displayPath, signal)
      const after = options.hunks === undefined ? original.content : this.patchContent(source, original.content, options.hunks)
      const content = restoreLineEndings(after, original.lineEndings)
      const before = existing && Buffer.byteLength(content, 'utf8') < this.config.diffBasisMaxBytes
        ? await readTextForDiff(destination.targetKey, this.config.diffBasisMaxBytes, signal) : null
      await this.internals.inspectBeforeMutation?.(source)
      if (signal?.aborted) throw new FsError('move aborted', 'FS_ABORTED')
      // After this checkpoint, complete both effects and report them even if cancellation arrives.
      await writeFileAtomic(destination.targetKey, content, {
        kind: 'move', mode: sourceInfo.mode,
        existingDestination: existing !== null,
        createIfAbsent: options.expectedDestination?.kind === 'createIfAbsent',
      }, undefined, this.internals, {
        displayPath: destination.displayPath,
      })
      const outcome: FsWriteOutcome = {
        operation: existing ? 'update' : 'create',
        version: this.versionAfterWrite(await probe(destination.targetKey), destination), before, after,
      }
      const sourceBefore = Buffer.byteLength(original.content, 'utf8') < this.config.diffBasisMaxBytes ? original.content : null
      try {
        await removeFile(source.targetKey, source.displayPath, this.internals)
      } catch (error) {
        // removeFile maps I/O failures; unexpected defects must still reject.
        if (!(error instanceof FsError)) throw error
        return { sourceBefore, destination: outcome, sourceDeleted: false, sourceFailure: { code: error.code, message: error.message } }
      }
      return { sourceBefore, destination: outcome, sourceDeleted: true }
    })
  }

  /**
   * The state a locked source must be in before a patch, delete, or move reads it.
   * @param target - the source being mutated, for failing-path diagnostics.
   * @param expected - the caller's observed version, when it has one.
   * @param verb - the operation name used in diagnostics.
   * @returns the source's state before the mutation.
   * @throws {FsError} `FS_STALE_VERSION` for an absent or changed source, `FS_NOT_REGULAR_FILE` for a non-file.
   */
  private async requireFile(target: FsTarget, expected: { version: FsVersion } | undefined, verb: string): Promise<PathInfo> {
    const existing = await probe(target.targetKey)
    if (!existing) throw new FsError(`cannot ${verb} "${target.displayPath}": file changed since it was read`, 'FS_STALE_VERSION')
    if (existing.type !== 'file') throw new FsError(`cannot ${verb} "${target.displayPath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
    if (expected && existing.version !== expected.version) {
      throw new FsError(`cannot ${verb} "${target.displayPath}": file changed since it was read`, 'FS_STALE_VERSION')
    }
    return existing
  }

  /**
   * Apply parsed hunks to LF-normalized content.
   * @param target - the file being patched, for failing-hunk diagnostics.
   * @param before - the file's LF-normalized current text.
   * @param hunks - ordered hunks from the patch parser.
   * @returns the patched LF-normalized text.
   * @throws {FsError} `FS_PATCH_MISMATCH` naming the failing hunk's patch line and stage.
   */
  private patchContent(target: FsTarget, before: string, hunks: readonly PatchHunk[]): string {
    const result = applyHunks(before, hunks)
    if (!result.ok) {
      throw new FsError(`cannot patch "${target.displayPath}": hunk at patch line ${result.failure.hunkLineNumber} (${result.failure.stage}) does not match`, 'FS_PATCH_MISMATCH')
    }
    return result.after
  }

  override async remove(
    target: FsTarget,
    opts: { recursive: boolean },
    signal?: AbortSignal,
  ): Promise<FsRemoveOutcome> {
    return this.withLock(target.targetKey, () => removePath(target, opts.recursive, signal))
  }

  override async move(
    from: FsTarget,
    to: FsTarget,
    opts: { overwrite: boolean },
    signal?: AbortSignal,
  ): Promise<FsMoveOutcome> {
    // Both ends take a lock, in a fixed key order, so two moves that touch the
    // same pair of targets serialize instead of deadlocking on one another.
    const keys = [...new Set([from.targetKey, to.targetKey])].sort()
    return this.withLocks(keys, () => movePath(from, to, opts.overwrite, signal))
  }

  override async createDirectory(
    target: FsTarget,
    opts: { recursive: boolean },
    signal?: AbortSignal,
  ): Promise<void> {
    return this.withLock(target.targetKey, () => createDirectoryPath(target, opts.recursive, signal))
  }

  /* v8 ignore next 5 -- the post-write probe finding the file absent requires a
   * concurrent unlink between rename and stat; fall back to a sentinel version. */
  private versionAfterWrite(after: { version: FsVersion } | null, target: FsTarget): FsVersion {
    if (after) return after.version
    return FsVersion(`missing:${target.targetKey}`)
  }
}

export default LocalFileSystem
