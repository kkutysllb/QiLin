/**
 * Workspace file service: file previews, one guarded text write, workspace
 * entry mutations (removal, move, directory creation), workspace directory
 * listings, filename searches, and the filesystem-observation change feed,
 * exposed as `workspaceFiles`. Every operation names its target with a
 * `WorkspaceLocation`: the wire may carry an explicit `hostId` to route the
 * operation at one authorized execution host, and its absence keeps the local
 * filesystem. The authorized `(host, rootDir)` bindings resolve once per
 * Session through the `workspaceFileScope` lookup, and directory operations
 * confine their target to the matched host's roots in scope-auth, so an
 * operation can neither cross roots nor cross hosts.
 *
 * File reads follow the composed filesystem's read access, including paths
 * outside the workspace. The selected Session header supplies the base for
 * relative paths — the matched host's first authorized root — not a
 * read-containment restriction. Writes and other mutations are confined to the
 * matched host's authorized roots: the resolved target must lie inside one of
 * them and the path itself must not be a symbolic link. Directory listings,
 * searches, and change observations stay workspace-scoped too. File-kind checks
 * and configured read caps apply to every preview, and the configured
 * complete-file cap applies to a write.
 *
 * A page is cut from `streamText`, which decodes and rejects non-UTF-8 as it
 * goes, so the file is read only up to the first character past the page and
 * never held whole in memory; the NUL scan runs on the page itself.
 *
 * This is NOT modelled on `session.openWorkspacePath`. That endpoint hands a
 * path to the local opener and leaves the effect on the machine; this one sends
 * file content across the wire, which is a different level of exposure.
 */

import { posix, win32 } from 'node:path'
import type { Context } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import {
  FsVersion,
  type FsDirEntry,
  type FsInfo,
  type FsTarget,
  type FileSystem,
  type FsWriteIntent,
} from '@qilin-agent/fs'
import type {} from '@qilin-agent/sandbox-policy'
import type { SandboxExecutionPolicy } from '@qilin-agent/sandbox'
import type {} from '@qilin-agent/session'
import type {} from '@qilin-agent/session-persistence'
import type { SessionId } from '@qilin-agent/session/types'
import { Remote, RemoteError, TypertRemoteService, type TypertLookup } from '@qilin-agent/typert-protocol'
import { WorkspaceChangeFeed } from './changes.ts'
import type { ExecHostRegistry, HostFileView } from '@qilin-agent/fs-exec-host'
import {
  authorizeDirectory, confineTargetToRoots, matchAuthorizedHost, NUL, resolveWorkspaceFileScope,
  type WorkspaceFileHost,
  type WorkspaceFileScope,
} from './scope-auth.ts'
import type {
  WorkspaceByteRange,
  WorkspaceDirectoryEntry,
  WorkspaceDirectoryListing,
  WorkspaceFileBytes,
  WorkspaceFileNameMatch,
  WorkspaceFileNameSearch,
  WorkspaceFileNameSearchRequest,
  WorkspaceFileRange,
  WorkspaceFileStat,
  WorkspaceFileText,
  WorkspaceFileWatchFrame,
  WorkspaceFileWriteRequest,
  WorkspaceLocation,
} from './types.ts'

export type * from './types.ts'

declare module '@qilin-agent/kylin' {
  interface Context {
    /** Host owner of the `workspaceFiles` Remote namespace. */
    workspaceFiles: WorkspaceFiles
  }
}

declare module '@qilin-agent/typert-protocol' {
  interface TypertLookupMap {
    /** Authorize a Session's workspace hosts and directory roots without loading its event body or activating an Agent. */
    workspaceFileScope: TypertLookup<WorkspaceFileScope, SessionId>
  }
}

export type { WorkspaceFileScope, WorkspaceFileHost, WorkspaceRootBinding } from './scope-auth.ts'
export { NUL } from './scope-auth.ts'


/** Deployment caps on one page or one listing. */
export interface Config {
  /**
   * Inclusive byte cap on one page's text and on one byte window.
   *
   * A page above this fails; it is not shortened, because a silently cut page
   * reads as the whole page. A byte window asking for more is refused the same
   * way. The file itself has no size cap: a caller pages through it.
   */
  readonly maxBytes: number
  /** Inclusive byte cap on a complete-file read; larger files are refused, never truncated. */
  readonly maxFileBytes: number
  /** Default and largest page size in lines; a request asking for more is refused. */
  readonly maxLines: number
  /** Cap on returned directory entries; the rest is dropped and reported cut. */
  readonly maxEntries: number
  /** Cap on returned filename-search matches; the walk stops at this many and reports the cut. */
  readonly maxSearchMatches: number
  /** Cap on directory entries one filename search visits; past it the walk reports the cut. */
  readonly maxSearchVisited: number
  /**
   * Directory basenames a filename search neither matches nor descends into.
   *
   * Version-control and dependency stores plus build outputs carry generated
   * names that crowd out project files, so the default skips them; a workspace
   * that keeps sources in one of them narrows the list here.
   */
  readonly searchExcludedDirectories: string[]
}

/** One page cut from a decoded text stream. */
interface Page {
  readonly text: string
  /** Lines in `text`; `0` for a page past the last line. */
  readonly lines: number
  readonly eof: boolean
}



/**
 * Host Remote file reads, writes, entry mutations, listings, and searches over
 * local or execution-host filesystems. Every operation authorizes its
 * `WorkspaceLocation` through the scope lookup, resolves the matched host's
 * access, and reports host availability failures under one code.
 */
export class WorkspaceFiles extends TypertRemoteService {
  static inject = ['fs', 'sandboxPolicy', 'sessions', 'typert']

  static Config: z<Config> = z.object({
    maxBytes: z.number().step(1).min(1).default(2 * 1024 * 1024),
    maxFileBytes: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER - 1).default(32 * 1024 * 1024),
    maxLines: z.number().step(1).min(1).default(5000),
    maxEntries: z.number().step(1).min(1).default(2000),
    maxSearchMatches: z.number().step(1).min(1).default(100),
    maxSearchVisited: z.number().step(1).min(1).default(100_000),
    searchExcludedDirectories: z.array(z.string()).default([
      '.git',
      'node_modules',
      '.pnpm-store',
      '.yarn',
      '.turbo',
      '.next',
      '.nuxt',
      '.output',
      '.cache',
      'coverage',
      'dist',
      'build',
      'out',
      'target',
      '.venv',
      '__pycache__',
    ]),
  })

  private readonly feed: WorkspaceChangeFeed
  /** Loaded when a composition provides the registry; its absence refuses exec-host operations. */
  private execHosts: ExecHostRegistry | undefined

  /**
   * @param ctx - Host context carrying the filesystem and the sandbox policy.
   * @param config - deployment caps on one page or one listing.
   */
  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'workspaceFiles')
    this.feed = new WorkspaceChangeFeed(ctx)
    ctx.inject(['execHosts'], (scope) => {
      this.execHosts = scope.execHosts
    })
    ctx.inject(['sessions', 'typert'], (scope) => {
      scope.typert.lookups.register('workspaceFileScope', {
        parameter: 'workspaceFileScope',
        wire: 'workspaceFileScopeId',
        hostTypeSymbol: '@qilin-agent/api-workspace-files#WorkspaceFileScope',
        wireTypeSymbol: '@qilin-agent/session/types#SessionId',
        resolve: sessionId => resolveWorkspaceFileScope(this.ctx, sessionId),
      })
    })
  }

  /**
   * Read one regular file's complete bytes on the host authorized for `location.hostId`, chunking
   * execution-host reads to the host connection's window and rejecting mid-read changes with
   * `workspace-file/changed`. Host services such as Office conversion use this instead of the
   * Remote methods, whose wire caps bound a single response.
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param location - target host and absolute file path.
   * @param maxBytes - inclusive byte cap; exceeding it rejects with `workspace-file/too-large`.
   * @param signal - cancels the active read and prevents subsequent range requests.
   * @returns the file's absolute path, version at the preceding stat, and complete bytes.
   */
  async readFileBytes(
    workspaceFileScope: WorkspaceFileScope,
    location: WorkspaceLocation,
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<{ readonly absolutePath: string; readonly version: string; readonly data: Uint8Array }> {
    assertPath(location.path)
    return this.withAuthorizedFile(workspaceFileScope, location, async (access, primaryRoot) => {
      const { target, info } = await this.locateFile(access, primaryRoot, location.path, signal)
      const absolutePath = access.fs.processPath(target)
      const tooLarge = (cause?: unknown): RemoteError => new RemoteError(
        'workspace-file/too-large', `"${location.path}" exceeds the ${maxBytes} byte cap`, { path: location.path, limit: maxBytes }, { cause },
      )
      if (info.size !== undefined && info.size > maxBytes) throw tooLarge()
      const refuseTooLarge = (cause: unknown): never => { throw isFsRefusal(cause, 'FS_TOO_LARGE') ? tooLarge(cause) : cause }
      const { remoteWindow } = access
      if (remoteWindow === undefined) {
        const data = await access.fs.readBytes(target, signal, maxBytes).catch(refuseTooLarge)
        return { absolutePath, version: info.version, data }
      }
      const chunks: Uint8Array[] = []
      let offset = 0
      let ended = false
      while (!ended) {
        // Reading one byte past the cap detects an oversized file whose stat omits its size.
        const length = Math.min(remoteWindow, maxBytes - offset + 1)
        const part = await access.view.readByteRange(target, { offset, length }, signal).catch(refuseTooLarge)
        signal.throwIfAborted()
        offset += part.length
        if (offset > maxBytes) throw tooLarge()
        chunks.push(part)
        ended = part.length < length
      }
      const changed = (cause?: unknown): RemoteError => new RemoteError(
        'workspace-file/changed', `"${location.path}" changed while reading`, { path: location.path }, { cause },
      )
      let after: { target: FsTarget; info: FsInfo }
      try {
        after = await this.locateFile(access, primaryRoot, location.path, signal)
      } catch (cause: unknown) {
        if (cause instanceof RemoteError && (cause.code === 'workspace-file/not-found' || cause.code === 'workspace-file/not-regular-file')) {
          throw changed(cause)
        }
        throw cause
      }
      if (access.fs.processPath(after.target) !== absolutePath
        || after.info.version !== info.version
        || (info.size !== undefined && offset !== info.size)) {
        throw changed()
      }
      const [first] = chunks
      const data = first !== undefined && chunks.length === 1 ? first : Buffer.concat(chunks, offset)
      return { absolutePath, version: info.version, data }
    })
  }

  /**
   * Read one page of lines from a UTF-8 file readable by the authorized host's filesystem.
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
   * @param range - the line window; omitted fields take the page defaults.
   * @param signal - caller cancellation.
   * @returns the page, the file's version at the stat before it, and whether it reaches the last line.
   */
  @Remote
  async read(
    workspaceFileScope: WorkspaceFileScope,
    location: WorkspaceLocation,
    range: WorkspaceFileRange,
    signal: AbortSignal,
  ): Promise<WorkspaceFileText> {
    const { offset, limit } = this.resolvePage(range)
    assertPath(location.path)
    return this.withAuthorizedFile(workspaceFileScope, location, async (access, primaryRoot) => {
      const { target, info } = await this.locateFile(access, primaryRoot, location.path, signal)
      const page = await this.cutPage(access, target, offset, limit, signal, location.path)
      if (page.text.includes(NUL)) {
        throw new RemoteError('workspace-file/not-text', `"${location.path}" contains NUL bytes`, { path: location.path })
      }
      return { ...this.statOf(access, target, info), offset, text: page.text, lines: page.lines, eof: page.eof }
    })
  }

  /**
   * Read one byte window of a regular file readable by the authorized host's filesystem: raw
   * bytes, no text decoding and no binary rejection.
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
   * @param range - the byte window; omitted fields take the window defaults.
   * @param signal - caller cancellation.
   * @returns the window in base64, the file's version and size at the stat before it, and whether it reaches the last byte.
   */
  @Remote
  async readBytes(
    workspaceFileScope: WorkspaceFileScope,
    location: WorkspaceLocation,
    range: WorkspaceByteRange,
    signal: AbortSignal,
  ): Promise<WorkspaceFileBytes> {
    const { offset, length } = this.resolveWindow(range, location.path)
    assertPath(location.path)
    return this.withAuthorizedFile(workspaceFileScope, location, async (access, primaryRoot) => {
      const { target, info } = await this.locateFile(access, primaryRoot, location.path, signal)
      const data = await access.view.readByteRange(target, { offset, length }, signal)
      const eof = info.size === undefined ? data.length < length : offset + data.length >= info.size
      return { ...this.statOf(access, target, info), offset, data: Buffer.from(data).toString('base64'), eof }
    })
  }

  /**
   * Read a complete regular file as bytes, subject to the configured full-file cap.
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
   * @param signal - caller cancellation.
   * @returns one complete base64 window with offset zero and eof true; oversized files fail with too-large.
   */
  @Remote
  async readAll(
    workspaceFileScope: WorkspaceFileScope,
    location: WorkspaceLocation,
    signal: AbortSignal,
  ): Promise<WorkspaceFileBytes> {
    assertPath(location.path)
    return this.withAuthorizedFile(workspaceFileScope, location, async (access, primaryRoot) => {
      const { target, info } = await this.locateFile(access, primaryRoot, location.path, signal)
      const limit = this.config.maxFileBytes
      const data = await access.fs.readBytes(target, signal, limit).catch((cause: unknown) => {
        if (isFsRefusal(cause, 'FS_TOO_LARGE')) {
          throw new RemoteError('workspace-file/too-large', `"${location.path}" exceeds the ${limit} byte full-file cap`, { path: location.path, limit }, { cause })
        }
        throw cause
      })
      return { ...this.statOf(access, target, info), offset: 0, data: Buffer.from(data).toString('base64'), eof: true }
    })
  }

  /**
   * Read a complete file relative to another file's directory on the same host.
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param location - target host and base file path: absolute, or relative to the matched host's first authorized root.
   * @param relativePath - relative filesystem path, not a URL or absolute path.
   * @param signal - caller cancellation.
   * @returns the complete related file using the ordinary file-size and access checks.
   */
  @Remote
  async readRelated(
    workspaceFileScope: WorkspaceFileScope,
    location: WorkspaceLocation,
    relativePath: string,
    signal: AbortSignal,
  ): Promise<WorkspaceFileBytes> {
    assertPath(location.path)
    const relative = relativePath.replace(/\\/g, '/')
    if (relative.length === 0 || relative.startsWith('/') || /^[a-z][a-z\d+.-]*:/iu.test(relative) || relative.includes(NUL)) {
      throw new RemoteError('gateway/bad-request', 'relativePath must be a relative filesystem path', {})
    }
    return this.withAuthorizedFile(workspaceFileScope, location, async (access, primaryRoot) => {
      const { target } = await this.locateFile(access, primaryRoot, location.path, signal)
      const absolute = access.fs.processPath(target)
      const paths = absolute.startsWith('/') ? posix : win32
      const resolved = paths.resolve(paths.dirname(absolute), relative)
      const next = location.hostId === undefined ? { path: resolved } : { hostId: location.hostId, path: resolved }
      return this.readAll(workspaceFileScope, next, signal)
    })
  }

  /**
   * Report one regular file's identity, version, and size without its content.
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
   * @param signal - caller cancellation.
   * @returns the file's absolute path, current version, and byte size.
   */
  @Remote
  async stat(
    workspaceFileScope: WorkspaceFileScope,
    location: WorkspaceLocation,
    signal: AbortSignal,
  ): Promise<WorkspaceFileStat> {
    assertPath(location.path)
    return this.withAuthorizedFile(workspaceFileScope, location, async (access, primaryRoot) => {
      const { target, info } = await this.locateFile(access, primaryRoot, location.path, signal)
      return this.statOf(access, target, info)
    })
  }

  /**
   * Search file names below one authorized directory of the matched host for a
   * substring, comparing each basename or workspace path case-insensitively as
   * the request selects. The walk visits directories breadth-first, so a
   * shallow match precedes a deeper one, and every match is reported as a path
   * relative to the searched directory. Only regular files match: a directory
   * is walked, never offered.
   *
   * This is a name lookup, not a code search: no ignore file is consulted, and
   * the configured excluded directories are neither matched nor descended. The
   * walk never leaves the authorized roots of the matched host: a symbolic link
   * to a directory elsewhere neither reports names outside them nor loops the
   * walk.
   *
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param location - target host and the directory to search: absolute, or relative to the matched host's first authorized root.
   * @param request - the query, the matched text, and this walk's exclusions and hidden kinds.
   * @param signal - caller cancellation.
   * @returns the matching paths, cut to the configured match cap, and whether a cap stopped the walk.
   */
  @Remote
  async searchNames(
    workspaceFileScope: WorkspaceFileScope,
    location: WorkspaceLocation,
    request: WorkspaceFileNameSearchRequest,
    signal: AbortSignal,
  ): Promise<WorkspaceFileNameSearch> {
    const needle = request.query.trim().toLowerCase()
    if (needle === '') return { matches: [], truncated: false }
    // An empty directory path searches the matched host's primary root.
    const directory = location.path === '' ? { ...location, path: this.primaryRootOf(workspaceFileScope, location) } : location
    return this.withAuthorizedDirectory(workspaceFileScope, directory, signal, async ({ access, target }) => {
      const mode = request.mode ?? 'name'
      const hideDotfiles = request.hidden?.dotfiles === true
      const excluded = new Set([
        ...this.config.searchExcludedDirectories
          .filter(name => !(request.hidden?.nodeModules === false && name.toLowerCase() === 'node_modules')),
        ...(request.extraExcludedDirectories ?? []),
      ].map(name => name.toLowerCase()))
      const matches: WorkspaceFileNameMatch[] = []
      let visited = 0
      let truncated = false
      let frontier: { target: FsTarget; path: string }[] = [{ target, path: '' }]
      while (frontier.length > 0 && !truncated) {
        const below: { target: FsTarget; path: string }[] = []
        for (const directory of frontier) {
          signal.throwIfAborted()
          for (const child of await access.view.listDir(directory.target, signal)) {
            if (visited >= this.config.maxSearchVisited) {
              truncated = true
              break
            }
            visited += 1
            if (hideDotfiles && child.name.startsWith('.')) continue
            const path = directory.path === '' ? child.name : `${directory.path}/${child.name}`
            if (child.type === 'directory') {
              if (!excluded.has(child.name.toLowerCase()) && access.view.contains(target, child.target)) {
                below.push({ target: child.target, path })
              }
              continue
            }
            const matched = (mode === 'path' ? path : child.name).toLowerCase()
            if (child.type !== 'file' || !matched.includes(needle)) continue
            if (matches.length >= this.config.maxSearchMatches) {
              truncated = true
              break
            }
            matches.push({ path, ...child.size === undefined ? {} : { bytes: child.size } })
          }
          if (truncated) break
        }
        frontier = below
      }
      return { matches, truncated }
    })
  }

  /**
   * Save one complete UTF-8 text file inside the Session's authorized roots on
   * the matched host: replace an existing regular file or create one. The path
   * is refused before anything is written when its own entry is not a regular
   * file (a final symbolic link included) or when the resolved target lies
   * outside the matched roots. An execution host accepts the write through its
   * own filesystem; the local change feed observes only local writes.
   *
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
   * @param text - the complete new file content, written as UTF-8; more bytes than the configured `maxFileBytes` fails with too-large.
   * @param request - the freshness basis; an omitted `baseVersion` writes unconditionally.
   * @param signal - caller cancellation.
   * @returns the saved file's absolute path, its version after the write, and the saved byte size.
   */
  @Remote
  async write(
    workspaceFileScope: WorkspaceFileScope,
    location: WorkspaceLocation,
    text: string,
    request: WorkspaceFileWriteRequest,
    signal: AbortSignal,
  ): Promise<WorkspaceFileStat> {
    assertPath(location.path)
    const bytes = Buffer.byteLength(text, 'utf8')
    const limit = this.config.maxFileBytes
    if (bytes > limit) {
      throw new RemoteError('workspace-file/too-large', `"${location.path}" exceeds the ${limit} byte write cap`, { path: location.path, limit })
    }
    return this.withAuthorizedFile(workspaceFileScope, location, async (access, primaryRoot, rootDirs) => {
      const { target } = await this.locateWritable(access, primaryRoot, rootDirs, location, signal)
      const outcome = await access.fs.writeText(
        target, text, { createMode: 0o644, expected: this.writeIntent(request) }, signal, this.policyAt(primaryRoot),
      ).catch((cause: unknown) => {
        if (isFsRefusal(cause, 'FS_STALE_VERSION')) {
          throw new RemoteError('workspace-file/stale', `"${location.path}" changed since baseVersion`, { path: location.path }, { cause })
        }
        throw cause
      })
      if (isLocal(location)) {
        this.ctx.emit('fs/observed', target, { kind: 'present', version: outcome.version }, undefined)
      }
      return { absolutePath: access.fs.processPath(target), version: outcome.version, bytes }
    })
  }

  /**
   * List the direct children of one directory confined to the Session's
   * authorized roots on the matched host.
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param location - target host and directory path: absolute, or relative to the matched host's first authorized root.
   * @param signal - caller cancellation.
   * @returns the directory's children in the backend's stable name order, bounded by the entry cap, as
   *   paths relative to the most specific containing root.
   */
  @Remote
  async list(
    workspaceFileScope: WorkspaceFileScope,
    location: WorkspaceLocation,
    signal: AbortSignal,
  ): Promise<WorkspaceDirectoryListing> {
    assertPath(location.path)
    return this.withAuthorizedDirectory(workspaceFileScope, location, signal, async ({ access, target, workspacePath }) => {
      const entry = await access.view.lstat(location.path, undefined, signal)
      if (entry === undefined) {
        throw new RemoteError('workspace-file/not-found', `no entry at "${location.path}"`, { path: location.path })
      }
      // A final link is listed through the directory it resolves to, matching
      // the child type `listDir` reports for that entry; `read` keeps its own
      // no-follow gate on the final component.
      if (entry.type !== 'directory' && entry.type !== 'symlink') {
        throw new RemoteError(
          'workspace-file/not-directory',
          `"${location.path}" is a ${entry.type}`,
          { path: location.path, kind: entry.type },
        )
      }
      if (entry.type === 'symlink') {
        const info = await access.view.stat(target, signal)
        if (info?.type !== 'directory') {
          throw new RemoteError(
            'workspace-file/not-directory',
            `"${location.path}" does not resolve to a directory`,
            { path: location.path, kind: 'symlink' },
          )
        }
      }
      const children = await access.view.listDir(target, signal)
      return {
        path: workspacePath,
        entries: children.slice(0, this.config.maxEntries).map(directoryEntry),
        truncated: children.length > this.config.maxEntries,
      }
    })
  }

  /**
   * Stream every `fs/observed` observation of the Session's authorized local
   * roots. Only instrumented filesystem operations report here; the OS is not
   * watched, and an execution host contributes no observations.
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param location - the host whose authorized roots the feed filters by; `path` is unused, the feed is session-wide.
   * @param signal - generation cancellation.
   * @returns `ready` once the Host observation queue is active and the roots
   *   are resolved, then queued and live observations in emission order.
   */
  @Remote({ mode: 'stream' })
  async *changes(
    workspaceFileScope: WorkspaceFileScope,
    location: WorkspaceLocation,
    signal: AbortSignal,
  ): AsyncIterable<WorkspaceFileWatchFrame> {
    const { host, rootDirs } = matchAuthorizedHost(workspaceFileScope, location)
    if (host.kind === 'exec-host') {
      throw new RemoteError(
        'workspace-file/watch-unsupported',
        'Watching files or directories on a remote execution host is not supported',
        { path: location.path },
      )
    }
    yield* this.feed.follow(rootDirs, signal)
  }

  /**
   * Delete one file or directory inside the Session's authorized roots on the
   * matched host. A final symbolic link is refused before resolution follows
   * it, so a delete never reaches through a link to a file the caller did not
   * name; a directory is either emptied by the caller or removed whole with
   * `recursive`. A local removal emits `fs/observed` with an absent
   * observation; an execution host reports through its own operations.
   *
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
   * @param recursive - remove a directory with all its contents; `false` refuses a non-empty directory with not-empty.
   * @param signal - caller cancellation.
   * @returns nothing; the caller observes the removal through `list`/`stat`.
   */
  @Remote
  async delete(
    workspaceFileScope: WorkspaceFileScope,
    location: WorkspaceLocation,
    recursive: boolean,
    signal: AbortSignal,
  ): Promise<void> {
    if (typeof recursive !== 'boolean') {
      throw new RemoteError('gateway/bad-request', 'recursive must be a boolean', {})
    }
    assertPath(location.path)
    return this.withAuthorizedFile(workspaceFileScope, location, async (access, primaryRoot, rootDirs) => {
      const { target } = await this.locateMutable(access, primaryRoot, rootDirs, location, signal)
      try {
        await access.fs.remove(target, { recursive }, signal, this.policyAt(primaryRoot))
      } catch (error: unknown) {
        throw refusalFor(error, location.path)
      }
      if (isLocal(location)) this.ctx.emit('fs/observed', target, { kind: 'absent' }, undefined)
    })
  }

  /**
   * Move or rename one entry inside the Session's authorized roots on the
   * matched host. Both ends are gated the same way: each path's own entry is
   * probed before resolution follows it, a final symbolic link on either end is
   * refused, and both resolved targets must stay inside the matched roots, so a
   * move can never land outside them. An existing destination is refused rather
   * than replaced. A local move emits `fs/observed` for both ends.
   *
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param from - the source on the matched host.
   * @param to - the destination on the same host; its parent directory must exist.
   * @param signal - caller cancellation.
   * @returns nothing; the caller observes the destination through `list`/`stat`.
   */
  @Remote
  async move(
    workspaceFileScope: WorkspaceFileScope,
    from: WorkspaceLocation,
    to: WorkspaceLocation,
    signal: AbortSignal,
  ): Promise<void> {
    assertPath(from.path)
    assertPath(to.path)
    if ((from.hostId ?? undefined) !== (to.hostId ?? undefined)) {
      throw new RemoteError('gateway/bad-request', 'move endpoints must name the same host', {})
    }
    return this.withAuthorizedFile(workspaceFileScope, from, async (access, primaryRoot, rootDirs) => {
      const source = await this.locateMutable(access, primaryRoot, rootDirs, from, signal)
      const destination = await this.locateMutable(access, primaryRoot, rootDirs, to, signal)
      let version: FsVersion | undefined
      try {
        const outcome = await access.fs.move(
          source.target, destination.target, { overwrite: false }, signal, this.policyAt(primaryRoot),
        )
        version = outcome.version
      } catch (error: unknown) {
        // An existing destination is named by its own path; a missing source by the source's.
        if (isFsRefusal(error, 'FS_EXISTS') || isFsRefusal(error, 'FS_NOT_EMPTY')) throw refusalFor(error, to.path)
        throw refusalFor(error, from.path)
      }
      if (isLocal(from)) this.ctx.emit('fs/observed', source.target, { kind: 'absent' }, undefined)
      if (isLocal(from)) await this.observePresent(access, destination.target, signal, version)
    })
  }

  /**
   * Create one directory inside the Session's authorized roots on the matched
   * host. A final symbolic link is refused before resolution follows it, and
   * the resolved target must stay inside the matched roots. A local creation
   * emits `fs/observed` with a present observation.
   *
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param location - target host and path: absolute, or relative to the matched host's first authorized root.
   * @param signal - caller cancellation.
   * @returns nothing; the caller observes the directory through `list`.
   */
  @Remote
  async createDirectory(
    workspaceFileScope: WorkspaceFileScope,
    location: WorkspaceLocation,
    signal: AbortSignal,
  ): Promise<void> {
    assertPath(location.path)
    return this.withAuthorizedFile(workspaceFileScope, location, async (access, primaryRoot, rootDirs) => {
      const { target } = await this.locateMutable(access, primaryRoot, rootDirs, location, signal)
      try {
        await access.fs.createDirectory(target, { recursive: false }, signal, this.policyAt(primaryRoot))
      } catch (error: unknown) {
        throw refusalFor(error, location.path)
      }
      if (isLocal(location)) await this.observePresent(access, target, signal)
    })
  }


  /**
   * Resolve the authorized scope other Host services use to stat files of one Session.
   * @param sessionId - Session identity.
   * @returns the authorized scope, or undefined when no live or stored Session has that identity.
   */
  scopeOf(sessionId: SessionId): Promise<WorkspaceFileScope | undefined> {
    return resolveWorkspaceFileScope(this.ctx, sessionId)
  }

  /**
   * The matched host's first authorized root directory, for an operation that
   * addresses the whole workspace with an empty path.
   */
  private primaryRootOf(scope: WorkspaceFileScope, location: WorkspaceLocation): string {
    return matchAuthorizedHost(scope, location).rootDirs[0] ?? ''
  }

  /** Apply the page defaults and caps here, so the request never carries them implicitly. */
  private resolvePage(range: WorkspaceFileRange): { offset: number; limit: number } {
    const offset = range.offset === undefined ? 1 : integerAtLeast(range.offset, 1, 'offset')
    const limit = range.limit === undefined ? this.config.maxLines : integerAtLeast(range.limit, 1, 'limit')
    if (limit > this.config.maxLines) {
      throw new RemoteError('gateway/bad-request', `limit must be at most ${this.config.maxLines}`, {})
    }
    return { offset, limit }
  }

  /** Apply the byte-window defaults and cap; a window above the cap is refused, not shortened. */
  private resolveWindow(range: WorkspaceByteRange, path: string): { offset: number; length: number } {
    const offset = range.offset === undefined ? 0 : integerAtLeast(range.offset, 0, 'offset')
    const length = range.length === undefined ? this.config.maxBytes : integerAtLeast(range.length, 1, 'length')
    if (offset + length > Number.MAX_SAFE_INTEGER) {
      throw new RemoteError('gateway/bad-request', 'offset plus length must stay a safe integer', {})
    }
    if (length > this.config.maxBytes) {
      throw new RemoteError(
        'workspace-file/too-large',
        `${length} bytes of "${path}" exceed the ${this.config.maxBytes} byte cap`,
        { path, limit: this.config.maxBytes },
      )
    }
    return { offset, length }
  }

  /**
   * Authorize a file location's host, then run against that host's access. A
   * relative path resolves against the matched host's first authorized root.
   */
  private withAuthorizedFile<T>(
    scope: WorkspaceFileScope,
    location: WorkspaceLocation,
    run: (access: HostAccess, primaryRoot: string, rootDirs: readonly string[]) => Promise<T>,
  ): Promise<T> {
    const { host, rootDirs } = matchAuthorizedHost(scope, location)
    return this.withHostAccess(host, rootDirs[0], rootDirs, run)
  }

  /** Authorize a directory location on its host and confine it to the matched roots. */
  private withAuthorizedDirectory<T>(
    scope: WorkspaceFileScope,
    location: WorkspaceLocation,
    signal: AbortSignal,
    run: (authorized: {
      readonly access: HostAccess
      readonly target: FsTarget
      readonly workspacePath: string
    }) => Promise<T>,
  ): Promise<T> {
    return this.withAuthorizedFile(scope, location, async (access) => {
      const { target, workspacePath } = await authorizeDirectory(scope, location, access.view, signal)
      return run({ access, target, workspacePath })
    })
  }

  /** Resolve the host's access, normalizing an unreachable host into host-unavailable. */
  private async withHostAccess<T>(
    host: WorkspaceFileHost,
    primaryRoot: string | undefined,
    rootDirs: readonly string[],
    run: (access: HostAccess, primaryRoot: string, rootDirs: readonly string[]) => Promise<T>,
  ): Promise<T> {
    if (host.kind === 'local') {
      if (primaryRoot === undefined) throw new RemoteError('workspace-file/host-not-authorized', 'Local host is not authorized for this Session', {})
      return run({ fs: this.ctx.fs, view: this.ctx.fs }, primaryRoot, rootDirs)
    }
    const execHosts = this.execHosts
    if (execHosts === undefined) {
      throw new RemoteError(
        'workspace-file/host-unavailable',
        `Execution host "${host.id}" is unavailable: no exec-host registry is loaded`,
        { host: host.id },
      )
    }
    try {
      const access = execHosts.resolve(host.id)
      const view = execHosts.files(host.id)
      return await run({ fs: access.fs, view, remoteWindow: view.remoteReadWindow }, access.rootDir, rootDirs)
    } catch (error: unknown) {
      if (error instanceof RemoteError) throw error
      const unavailable = execHosts.unavailableMessage(error)
      if (unavailable === undefined) throw error
      throw new RemoteError('workspace-file/host-unavailable', unavailable, { host: host.id }, { cause: error })
    }
  }

  /**
   * All gates for a regular file, ending in the one stat that names its version
   * and size. The stat re-checks what `lstat` saw: the file may have gone or
   * changed kind in between. A relative path resolves against `primaryRoot`.
   */
  private async locateFile(
    access: HostAccess,
    primaryRoot: string,
    path: string,
    signal: AbortSignal,
  ): Promise<{ target: FsTarget; info: FsInfo }> {
    const entry = await access.view.lstat(path, { cwd: primaryRoot }, signal)
    if (entry === undefined) {
      throw new RemoteError('workspace-file/not-found', `no entry at "${path}"`, { path })
    }
    if (entry.type !== 'file') {
      throw new RemoteError('workspace-file/not-regular-file', `"${path}" is a ${entry.type}`, { path, kind: entry.type })
    }
    const target = await access.fs.resolve(path, { cwd: primaryRoot, signal })
    const info = await access.view.stat(target, signal)
    if (info === undefined) {
      throw new RemoteError('workspace-file/not-found', `no entry at "${path}"`, { path })
    }
    if (info.type !== 'file') {
      throw new RemoteError('workspace-file/not-regular-file', `"${path}" is a ${info.type}`, { path, kind: info.type })
    }
    return { target, info }
  }

  /**
   * The provider guard a save runs under: the caller's token as an equality
   * check, or no guard at all. The token is opaque — the wire string is branded
   * and never parsed, ordered, or interpreted.
   */
  private writeIntent(request: WorkspaceFileWriteRequest): FsWriteIntent | undefined {
    return request.baseVersion === undefined
      ? undefined
      : { kind: 'replaceIfVersion', version: FsVersion(request.baseVersion) }
  }

  /**
   * The per-call `workspace-write` policy at the matched host's primary root, so
   * a sandboxing backend fences a mutation where it was already checked instead
   * of falling back to the deployment root.
   */
  private policyAt(primaryRoot: string): SandboxExecutionPolicy {
    return { mode: 'workspace-write', workspaceRoot: primaryRoot }
  }

  /**
   * All gates for a path mutation: the path's own entry is probed before
   * resolution follows it, a final symbolic link is refused exactly as the
   * write path refuses one, and the resolved target must stay inside the
   * matched roots. The entry may be absent — a create needs that, and the
   * provider reports an absent source for a removal or a move.
   */
  private async locateMutable(
    access: HostAccess,
    primaryRoot: string,
    rootDirs: readonly string[],
    location: WorkspaceLocation,
    signal: AbortSignal,
  ): Promise<{ target: FsTarget }> {
    return this.locate(access, primaryRoot, rootDirs, location, signal, 'mutable')
  }

  /**
   * Resolve `location` on its host and confine the resolved target to the
   * matched roots; the entry gate stays with each caller.
   */
  private async resolveConfined(
    access: HostAccess,
    primaryRoot: string,
    rootDirs: readonly string[],
    location: WorkspaceLocation,
    signal: AbortSignal,
  ): Promise<FsTarget> {
    const target = await access.fs.resolve(location.path, { cwd: primaryRoot, signal })
    await confineToRoots(access, rootDirs, target, location.path, signal)
    return target
  }

  /**
   * All gates for a text save: the path's own entry is probed before resolution
   * follows it, a non-file entry is refused as such, and the resolved target
   * must stay inside the matched roots. An absent entry is a create.
   */
  private async locateWritable(
    access: HostAccess,
    primaryRoot: string,
    rootDirs: readonly string[],
    location: WorkspaceLocation,
    signal: AbortSignal,
  ): Promise<{ target: FsTarget }> {
    return this.locate(access, primaryRoot, rootDirs, location, signal, 'writable')
  }

  /**
   * Shared entry gate for a path mutation and a text save: the path's own
   * entry is probed before resolution follows it, and the resolved target must
   * stay inside the matched roots. `mutable` refuses only a final symbolic link
   * and accepts an absent entry; `writable` refuses every non-file entry and
   * accepts an absent entry as a create.
   */
  private async locate(
    access: HostAccess,
    primaryRoot: string,
    rootDirs: readonly string[],
    location: WorkspaceLocation,
    signal: AbortSignal,
    gate: 'mutable' | 'writable',
  ): Promise<{ target: FsTarget }> {
    const entry = await access.view.lstat(location.path, { cwd: primaryRoot }, signal)
    const kind = gate === 'mutable'
      ? (entry?.type === 'symlink' ? 'symlink' : undefined)
      : (entry === undefined || entry.type === 'file' ? undefined : entry.type)
    if (kind !== undefined) {
      const description = kind === 'symlink' ? 'symbolic link' : kind
      throw new RemoteError('workspace-file/not-regular-file', `"${location.path}" is a ${description}`, { path: location.path, kind })
    }
    return { target: await this.resolveConfined(access, primaryRoot, rootDirs, location, signal) }
  }

  /**
   * Emit a present observation for `target` at `known`, or at the version a
   * fresh stat names when the backend reported none. A target the backend can
   * no longer observe emits nothing rather than a fabricated version.
   */
  private async observePresent(access: HostAccess, target: FsTarget, signal: AbortSignal, known?: FsVersion): Promise<void> {
    const version = known ?? (await access.view.stat(target, signal))?.version
    if (version === undefined) return
    this.ctx.emit('fs/observed', target, { kind: 'present', version }, undefined)
  }

  private statOf(access: HostAccess, target: FsTarget, info: FsInfo): WorkspaceFileStat {
    return {
      absolutePath: access.fs.processPath(target),
      version: info.version,
      ...info.size === undefined ? {} : { bytes: info.size },
    }
  }

  /** Stream the file as text and cut the page, classifying the backend's non-text refusal. */
  private async cutPage(
    access: HostAccess,
    target: FsTarget,
    offset: number,
    limit: number,
    signal: AbortSignal,
    path: string,
  ): Promise<Page> {
    try {
      return await cutPage(await access.view.streamText(target, signal), offset, limit, this.config.maxBytes, path)
    } catch (error: unknown) {
      if (isFsRefusal(error, 'FS_NOT_TEXT')) {
        throw new RemoteError('workspace-file/not-text', `"${path}" is not UTF-8 text`, { path }, { cause: error })
      }
      throw error
    }
  }
}

/**
 * Resolved filesystem access for one authorized host: the host's full
 * filesystem (mutations and byte reads use it) and its read-oriented view
 * (reads, listings, and searches use it, so an execution host streams text
 * over byte ranges).
 */
interface HostAccess {
  readonly fs: FileSystem
  /** The read-oriented view; the local filesystem serves its own reads. */
  readonly view: HostFileView
  /** Byte window for one range request on an execution host; absent for the local filesystem. */
  readonly remoteWindow?: number
}

/** Whether a location addresses the local filesystem. */
function isLocal(location: WorkspaceLocation): boolean {
  return location.hostId === undefined || location.hostId === ''
}

/** Refuse a wire path that is empty or carries a NUL byte. */
function assertPath(path: string): void {
  if (path.length === 0 || path.includes(NUL)) {
    throw new RemoteError('gateway/bad-request', 'path is required and must not carry a NUL byte', {})
  }
}

/** Refuse anything the wire schema admits as a number but a window cannot use: only safe integers index a file. */
function integerAtLeast(value: number, min: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RemoteError('gateway/bad-request', `${name} must be a safe integer of at least ${min}`, {})
  }
  return value
}

/**
 * Cut lines `offset` through `offset + limit - 1` from decoded chunks, stopping
 * at the first character past the page so the rest of the file is never read.
 * Lines before the page are counted, not kept, and the page is refused the
 * moment its bytes exceed `maxBytes`, so one giant line cannot grow memory past
 * the cap either.
 */
async function cutPage(
  chunks: AsyncIterable<string>,
  offset: number,
  limit: number,
  maxBytes: number,
  path: string,
): Promise<Page> {
  const last = offset + limit - 1
  const lines: string[] = []
  let current = ''
  let bytes = 0
  let lineNumber = 1
  const admit = (size: number): void => {
    bytes += size
    if (bytes > maxBytes) {
      throw new RemoteError(
        'workspace-file/too-large',
        `lines ${offset}-${last} of "${path}" exceed the ${maxBytes} byte cap`,
        { path, limit: maxBytes },
      )
    }
  }
  const complete = (): void => {
    if (lines.length > 0) admit(1)
    lines.push(current)
    current = ''
  }
  for await (const chunk of chunks) {
    let position = 0
    while (position < chunk.length) {
      if (lineNumber > last) return { text: lines.join('\n'), lines: lines.length, eof: false }
      const newline = chunk.indexOf('\n', position)
      const segment = newline === -1 ? chunk.slice(position) : chunk.slice(position, newline)
      if (lineNumber >= offset) {
        admit(Buffer.byteLength(segment, 'utf8'))
        current += segment
      }
      if (newline === -1) break
      if (lineNumber >= offset) complete()
      lineNumber += 1
      position = newline + 1
    }
  }
  // Only an in-page line can be pending here: earlier lines were never kept,
  // and a character past the page returned above.
  if (current.length > 0) complete()
  return { text: lines.join('\n'), lines: lines.length, eof: true }
}

/** One page cut from a decoded text stream. */
interface Page {
  readonly text: string
  /** Lines in `text`; `0` for a page past the last line. */
  readonly lines: number
  readonly eof: boolean
}

/** Strip the resolved child target: the wire carries names and metadata only. */
function directoryEntry(child: FsDirEntry): WorkspaceDirectoryEntry {
  return {
    name: child.name,
    type: child.type,
    ...child.size === undefined ? {} : { size: child.size },
    ...child.symlink === true ? { symlink: true } : {},
  }
}

/**
 * Resolve the authorized roots on the host and refuse a target outside every
 * one of them. Roots resolve so a symlinked root compares by its physical path.
 */
async function confineToRoots(
  access: HostAccess,
  rootDirs: readonly string[],
  target: FsTarget,
  requestedPath: string,
  signal: AbortSignal,
): Promise<void> {
  const rootPaths: string[] = []
  for (const rootDir of rootDirs) {
    rootPaths.push(access.fs.processPath(await access.fs.resolve(rootDir, { signal })))
  }
  confineTargetToRoots(access.view, rootPaths, target, requestedPath)
}

/**
 * The backend's refusal, recognized by its code alone: the error class belongs
 * to whichever `qilin-fs` instance the provider loaded, so no class identity is
 * shared across the package boundary.
 */
function isFsRefusal(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code
}

/**
 * Translate the provider's own refusals into this namespace's codes, naming the
 * path the caller gave. Anything else keeps its identity, so an unclassified
 * backend failure is not given a meaning this service cannot vouch for.
 */
function refusalFor(error: unknown, path: string): unknown {
  if (isFsRefusal(error, 'FS_NOT_FOUND')) {
    return new RemoteError('workspace-file/not-found', `no entry at "${path}"`, { path }, { cause: error })
  }
  if (isFsRefusal(error, 'FS_EXISTS')) {
    return new RemoteError('workspace-file/exists', `an entry already exists at "${path}"`, { path }, { cause: error })
  }
  if (isFsRefusal(error, 'FS_NOT_EMPTY')) {
    return new RemoteError('workspace-file/not-empty', `"${path}" is a non-empty directory`, { path }, { cause: error })
  }
  return error
}


export default WorkspaceFiles
