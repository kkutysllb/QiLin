/**
 * Execution-host registry (`ctx.execHosts`): the declared hosts a Session may
 * target for workspace file operations, the file view each resolves to, and
 * the live per-Session binding a client sets to route a Session at one host.
 * Filesystem transport is a provider seam: hosts attach their own filesystem
 * view (the local filesystem by default, an SSH-backed one by composition),
 * so this service owns identity, binding, and authorization inputs only.
 *
 * Bindings are live-session state: they name the Session id and die with it,
 * and no durable record carries them.
 * @module @qilin-agent/fs-exec-host
 */

import { posix, win32 } from 'node:path'
import { brandString } from '@qilin-agent/brand'
import { HarnessError } from '@qilin-agent/util-error'
import { Service, type Context } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import type { SessionId } from '@qilin-agent/session/types'
import { ExecHostFileView, unavailableMessage } from './files.ts'
import type { ExecHostAccess, ExecHostBindingStore, ExecHostId, ExecHostSpec } from './types.ts'

export type { ExecHostAccess, ExecHostBindingStore, ExecHostSpec } from './types.ts'
export { ExecHostFileView, unavailableMessage, STREAM_CHUNK_BYTES } from './files.ts'
export type { HostFileView } from './files.ts'

declare module '@qilin-agent/kylin' {
  interface Context {
    /** Execution-host registry: declared hosts, their file views, and live Session bindings. */
    execHosts: ExecHostRegistry
  }
}

/** The registry refuses a bind or a resolve naming a host it does not declare. Code `EXEC_HOST_UNKNOWN`. */
export class ExecHostUnknownError extends HarnessError {
  /**
   * @param hostId - The unknown host id.
   */
  constructor(readonly hostId: string) {
    super(`no execution host has the id '${hostId}'`, 'EXEC_HOST_UNKNOWN')
  }
}

/** One configured execution host: a nonempty id and an absolute root directory. */
export interface ExecHostConfigEntry {
  /** Stable host identity the wire carries as `hostId`. */
  readonly id: string
  /** Absolute directory root of the host's file view. */
  readonly rootDir: string
}

/** Deployment declaration of the execution hosts a Session may target. */
export interface Config {
  /**
   * The declared hosts. Ids are unique and nonempty; root directories are
   * absolute in POSIX, UNC, or drive syntax. A host with no attached
   * filesystem resolves to the Host's own filesystem rooted at `rootDir`.
   */
  readonly hosts: ExecHostConfigEntry[]
}

/** Whether a path is absolute in POSIX, Windows drive, or UNC syntax. */
function isAbsolutePath(path: string): boolean {
  return path.startsWith('/') || path.startsWith('\\\\') || /^[A-Za-z]:[/\\]/u.test(path)
}

/** The loaded host records: declared identity plus the access a transport attached. */
interface HostRecord {
  readonly spec: ExecHostSpec
  /** Attached filesystem view; `undefined` resolves to the Host filesystem at load time. */
  access: ExecHostAccess | undefined
}

/** Execution-host registry: declared hosts, their file views, and live Session bindings. */
export class ExecHostRegistry extends Service implements ExecHostBindingStore {
  static inject = ['fs']

  static Config: z<Config> = z.object({
    hosts: z.array(z.object({
      id: z.string().required(),
      rootDir: z.string().required(),
    })).default([]),
  })

  private readonly records = new Map<string, HostRecord>()
  private readonly bindings = new Map<SessionId, ExecHostId>()

  /**
   * @param ctx - the owning plugin context, carrying the default filesystem.
   * @param config - the declared hosts.
   * @throws when two hosts share an id, or a root directory is relative or empty.
   */
  constructor(ctx: Context, config: Config = { hosts: [] }) {
    super(ctx, 'execHosts')
    const resolved = ExecHostRegistry.Config(config)
    for (const host of resolved.hosts) {
      if (host.id.length === 0 || host.id.includes(String.fromCharCode(0))) {
        throw new Error('exec-host id must be a nonempty string without a NUL byte')
      }
      if (this.records.has(host.id)) {
        throw new Error(`two exec hosts declare the id '${host.id}'`)
      }
      if (!isAbsolutePath(host.rootDir)) {
        throw new Error(`exec host '${host.id}' needs an absolute rootDir`)
      }
      const paths = host.rootDir.startsWith('/') ? posix : win32
      this.records.set(host.id, {
        spec: { id: ExecHostId(host.id), rootDir: paths.normalize(host.rootDir) },
        access: undefined,
      })
    }
  }

  /**
   * Attach the filesystem view one host's operations run through. Compositions
   * with a remote transport call this at load; a host without an attachment
   * resolves to the Host's own filesystem.
   * @param hostId - A declared host id.
   * @param access - The host's filesystem view and root.
   * @throws `ExecHostUnknownError` when no declared host carries that id.
   */
  attach(hostId: string, access: ExecHostAccess): void {
    const record = this.require(hostId)
    record.access = access
  }

  /**
   * Read the declared hosts.
   * @returns the hosts in declaration order.
   */
  list(): readonly ExecHostSpec[] {
    return [...this.records.values()].map(record => record.spec)
  }

  /**
   * Resolve one host's file access.
   * @param hostId - A declared host id.
   * @returns the host's access: its attached filesystem, or the Host filesystem rooted at its declared root.
   * @throws `ExecHostUnknownError` when no declared host carries that id.
   */
  resolve(hostId: string): ExecHostAccess {
    const record = this.require(hostId)
    if (record.access !== undefined) return record.access
    return { fs: this.ctx.fs, rootDir: record.spec.rootDir }
  }

  /**
   * Open one host's read-oriented file view.
   * @param hostId - A declared host id.
   * @returns the view whose text streaming runs over byte-range windows.
   * @throws `ExecHostUnknownError` when no declared host carries that id.
   */
  files(hostId: string): ExecHostFileView {
    return new ExecHostFileView(this.resolve(hostId))
  }

  /**
   * Bind one live Session to an execution host. The binding replaces any
   * previous one and dies with the Session; no durable record carries it.
   * @param sessionId - The live Session identity.
   * @param hostId - A declared host id.
   * @throws `ExecHostUnknownError` when no declared host carries that id.
   */
  bind(sessionId: SessionId, hostId: string): void {
    const record = this.require(hostId)
    this.bindings.set(sessionId, record.spec.id)
  }

  /**
   * Remove one Session's binding, when present.
   * @param sessionId - The Session identity.
   */
  unbind(sessionId: SessionId): void {
    this.bindings.delete(sessionId)
  }

  /**
   * Read the execution host a Session targets.
   * @param sessionId - The Session identity.
   * @returns the bound host id, or `undefined` when the Session targets no execution host.
   */
  hostOf(sessionId: SessionId): ExecHostId | undefined {
    return this.bindings.get(sessionId)
  }

  /**
   * The availability message of a failed host operation.
   * @param error - The failure a host file operation rejected with.
   * @returns the availability message, or `undefined` when the failure is not
   *   an availability failure and keeps its own identity.
   */
  unavailableMessage(error: unknown): string | undefined {
    return unavailableMessage(error)
  }

  /** Read a declared host record, refusing an unknown id. */
  private require(hostId: string): HostRecord {
    const record = this.records.get(hostId)
    if (record === undefined) throw new ExecHostUnknownError(hostId)
    return record
  }
}

/**
 * Brand a string as an `ExecHostId`. Callers pass wire ids through this gate before any registry read.
 * @param id - wire execution host id string.
 * @returns the branded execution host id.
 */
export function ExecHostId(id: string): ExecHostId {
  return brandString<ExecHostId>(id)
}

export default ExecHostRegistry
