/**
 * Vocabulary of the execution-host file seam: host identities, per-host access,
 * and the per-Session host binding. Types only — the id factory lives in
 * `index.ts` (this file carries no runtime code).
 * @module @qilin-agent/fs-exec-host/types
 */

import type { Branded } from '@qilin-agent/brand'
import type { FileSystem } from '@qilin-agent/fs'
import type { SessionId } from '@qilin-agent/session/types'

/** Identifies one execution host across the file seam and the workspace-files scope. A nonempty string without a NUL byte. */
export type ExecHostId = Branded<'ExecHostId'>

/** One declared execution host: its identity and the absolute directory its file operations resolve against. */
export interface ExecHostSpec {
  /** Stable host identity the wire carries as `hostId`. */
  readonly id: ExecHostId
  /** Absolute directory root of the host’s file view. */
  readonly rootDir: string
}

/** Resolved file access of one execution host: its filesystem view and root. */
export interface ExecHostAccess {
  /** Filesystem view of the host. The same view serves reads, listings, and mutations. */
  readonly fs: FileSystem
  /** Absolute directory root every authorized operation is confined to. */
  readonly rootDir: string
}

/** The per-Session host bindings the registry keeps for live Sessions. */
export interface ExecHostBindingStore {
  /**
   * Read the execution host a Session targets.
   * @param sessionId - Live Session identity.
   * @returns the bound host id, or `undefined` when the Session targets no execution host.
   */
  hostOf(sessionId: SessionId): ExecHostId | undefined
}
