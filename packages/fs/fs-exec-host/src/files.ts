/**
 * File views of execution hosts: one read-oriented file view per host whose
 * text streaming decodes from byte-range windows, and the normalization that
 * reports an unreachable host as one message.
 * @module @qilin-agent/fs-exec-host/files
 */

import { posix } from 'node:path'
import { FsError, FsTargetKey } from '@qilin-agent/fs'
import type { FsDirEntry, FsInfo, FsPathInfo, FsTarget } from '@qilin-agent/fs'
import type { ExecHostAccess } from './types.ts'

/** Largest decoded chunk one byte-range text stream emits. */
export const STREAM_CHUNK_BYTES = 64 * 1024

/** Backend refusals and transport failures this package recognizes by code alone. */
function hasErrorCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code
}

/**
 * The message reporting an execution host the Host cannot reach, or `undefined`
 * when the failure is not an availability failure. Connection failures are
 * recognized one cause deep, because transports wrap them.
 * @param error - The failure a host file operation rejected with.
 * @returns the availability message, or `undefined` for any other failure.
 */
export function unavailableMessage(error: unknown): string | undefined {
  const codes = [
    'EXEC_HOST_UNKNOWN',
    'EXEC_HOST_UNAVAILABLE',
    'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EHOSTUNREACH',
  ]
  const causes = error instanceof Error && error.cause !== undefined ? [error.cause] : []
  for (const candidate of [error, ...causes]) {
    if (codes.some(code => hasErrorCode(candidate, code))) {
      return `Execution host is unreachable: ${candidate instanceof Error ? candidate.message : String(candidate)}`
    }
  }
  return undefined
}

/** The file operations a workspace-files read or listing runs against one host. */
export interface HostFileView {
  /** Resolve a path in the host’s execution world. */
  resolve(path: string, opts?: { cwd?: string; signal?: AbortSignal }): Promise<FsTarget>
  /** The host’s process path of a resolved target. */
  processPath(target: FsTarget): string
  /** The host’s file URI of a resolved target. */
  fileUrl(target: FsTarget): string
  /** Whether the host’s view contains `child` inside `parent`. */
  contains(parent: FsTarget, child: FsTarget): boolean
  /** Stat a resolved target. */
  stat(target: FsTarget, signal?: AbortSignal): Promise<FsInfo | undefined>
  /** Inspect a path without following its final component. */
  lstat(path: string, opts?: { cwd?: string }, signal?: AbortSignal): Promise<FsPathInfo | undefined>
  /** Stream the file as decoded UTF-8 text, refusing binary content. */
  streamText(target: FsTarget, signal?: AbortSignal): Promise<AsyncIterable<string>>
  /** Read one byte window. */
  readByteRange(target: FsTarget, range: { offset: number; length: number }, signal?: AbortSignal): Promise<Uint8Array>
  /** List a directory’s direct children. */
  listDir(target: FsTarget, signal?: AbortSignal): Promise<FsDirEntry[]>
}

/**
 * One execution host’s file view over its resolved access. Every operation
 * delegates to the host filesystem except `streamText`, which decodes from
 * `readByteRange` windows so the connection never holds the whole file: each
 * window is the smaller of 64 KiB and twice the access’s chunk budget, the
 * first window is sampled for a NUL byte, and decoding is fatal, so a binary
 * or non-UTF-8 file refuses as `FS_NOT_TEXT` before a page is cut.
 */
export class ExecHostFileView implements HostFileView {
  /** Chunk budget each stream window may double; at least 1. */
  readonly chunkBytes: number

  /**
   * The byte length of one remote read window: the smaller of 64 KiB and twice
   * the connection's chunk budget. Consumers that page a host file themselves
   * read this instead of importing the chunk constant.
   */
  get remoteReadWindow(): number {
    return Math.min(STREAM_CHUNK_BYTES, 2 * this.chunkBytes)
  }

  /**
   * @param access - The resolved host access this view reads through.
   * @param chunkBytes - The per-window byte budget of the host connection; defaults to 32 KiB.
   */
  constructor(private readonly access: ExecHostAccess, chunkBytes = 32 * 1024) {
    this.chunkBytes = Math.max(1, chunkBytes)
  }

  resolve(path: string, opts?: { cwd?: string; signal?: AbortSignal }): Promise<FsTarget> {
    return this.access.fs.resolve(path, opts)
  }

  processPath(target: FsTarget): string { return this.access.fs.processPath(target) }

  fileUrl(target: FsTarget): string { return this.access.fs.fileUrl(target) }

  /** Remote paths compare in POSIX syntax regardless of the Host’s own platform. */
  contains(parent: FsTarget, child: FsTarget): boolean {
    const relative = posix.relative(this.processPath(parent), this.processPath(child))
    return relative === '' || (!relative.startsWith('../') && relative !== '..' && !posix.isAbsolute(relative))
  }

  stat(target: FsTarget, signal?: AbortSignal): Promise<FsInfo | undefined> {
    return this.access.fs.stat(target, signal)
  }

  lstat(path: string, opts?: { cwd?: string }, signal?: AbortSignal): Promise<FsPathInfo | undefined> {
    return this.access.fs.lstat(path, opts, signal)
  }

  readByteRange(target: FsTarget, range: { offset: number; length: number }, signal?: AbortSignal): Promise<Uint8Array> {
    return this.access.fs.readByteRange(target, range, signal)
  }

  listDir(target: FsTarget, signal?: AbortSignal): Promise<FsDirEntry[]> {
    return this.access.fs.listDir(target, signal)
  }

  streamText(target: FsTarget, signal?: AbortSignal): Promise<AsyncIterable<string>> {
    return Promise.resolve(streamTextByRanges(this, target, signal))
  }
}

/**
 * Decode `readByteRange` windows of one host file as UTF-8 text. Each window is
 * the smaller of 64 KiB and twice the connection's chunk budget; the first
 * window is sampled for a NUL byte and decoding is fatal, so a binary or
 * non-UTF-8 file refuses as `FS_NOT_TEXT` before a page is cut.
 */
async function* streamTextByRanges(
  fs: Pick<ExecHostFileView, 'readByteRange' | 'remoteReadWindow'>,
  target: FsTarget,
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const decoder = new TextDecoder('utf8', { fatal: true })
  let offset = 0
  let sampled = false
  while (true) {
    signal?.throwIfAborted()
    const window = fs.remoteReadWindow
    const bytes = await fs.readByteRange(target, { offset, length: window }, signal)
    if (bytes.length === 0) return
    if (!sampled) {
      sampled = true
      if (bytes.includes(0)) throw new FsError('file is not UTF-8 text', 'FS_NOT_TEXT')
    }
    let text: string
    try {
      text = decoder.decode(bytes, { stream: true })
    } catch (cause: unknown) {
      throw new FsError('file is not UTF-8 text', 'FS_NOT_TEXT', { cause })
    }
    if (text.length > 0) yield text
    if (bytes.length < window) return
    offset += bytes.length
  }
}

/**
 * Build a target the way the local provider spells resolved paths, for tests and local exec hosts.
 * @param processPath - path string in the host filesystem's path syntax.
 * @returns target carrying that path as both its key and display path.
 */
export function targetOf(processPath: string): FsTarget {
  return { targetKey: FsTargetKey(processPath), displayPath: processPath }
}
