/**
 * Producer of the `changes` stream: every `fs/observed` emission whose target
 * lies inside a generation's workspace root becomes one frame of that
 * generation. Instrumented filesystem operations emit these observations; the
 * operating system is not watched.
 * Each generation acknowledges its observation queue and resolved workspace
 * root with `ready` before emitting any queued or live changes.
 */

import type { Context } from '@qilin-agent/kylin'
import { Deque } from '@qilin-agent/deque'
import type { FsObservation, FsTarget } from '@qilin-agent/fs'
import type { WorkspaceFileWatchFrame } from './types.ts'

/** One `fs/observed` emission as received, before any generation filters it. */
type Observed = readonly [target: FsTarget, observation: FsObservation]

/** Owns `fs/observed` observation and every open `changes` generation. */
export class WorkspaceChangeFeed {
  private readonly followers = new Set<ChangeFollower>()

  /** @param ctx - Host context carrying the filesystem the observations come from. */
  constructor(private readonly ctx: Context) {
    ctx.on('fs/observed', (target, observation) => {
      for (const follower of this.followers) follower.push([target, observation])
    })
    ctx.effect(() => () => {
      for (const follower of this.followers) follower.close()
      this.followers.clear()
    }, 'workspace-files.changes')
  }

  /**
   * Open one generation reporting observations inside any of the authorized
   * workspace roots.
   * @param workspaceRoots - the Session's authorized local root paths.
   * @param signal - generation cancellation.
   * @returns `ready` after observation is active and the roots resolve, then
   *   observations made after the generation was first pulled, in emission order.
   */
  async *follow(workspaceRoots: readonly string[], signal: AbortSignal): AsyncIterable<WorkspaceFileWatchFrame> {
    signal.throwIfAborted()
    // Registered before the roots resolve, so nothing observed while they do is
    // missed; the roots only filter at drain time.
    const follower = new ChangeFollower()
    this.followers.add(follower)
    try {
      // Under the generation's signal, so a consumer leaving mid-resolve on a slow
      // backend releases the follower now rather than when the resolve settles;
      // a rejection the abort caused is the quiet end every other abort takes here.
      const roots: FsTarget[] = []
      for (const workspaceRoot of workspaceRoots) {
        const root = await this.ctx.fs.resolve(workspaceRoot, { signal }).catch((error: unknown) => {
          if (signal.aborted) return undefined
          throw error
        })
        if (root !== undefined) roots.push(root)
      }
      if (roots.length === 0 || signal.aborted || follower.isClosed) return
      yield { kind: 'ready' }
      for await (const [target, observation] of follower.read(signal)) {
        if (!roots.some(root => this.ctx.fs.contains(root, target))) continue
        const absolutePath = this.ctx.fs.processPath(target)
        yield {
          kind: 'change',
          change: observation.kind === 'present'
            ? { absolutePath, version: observation.version }
            : { absolutePath, absent: true },
        }
      }
    } finally {
      this.followers.delete(follower)
      follower.close()
    }
  }
}

/** One generation's queue: observations wait here until its consumer pulls them. */
class ChangeFollower {
  private readonly queue = new Deque<Observed>()
  private wake: (() => void) | undefined
  private closed = false

  /** Whether the generation was closed while its workspace root resolved. */
  get isClosed(): boolean {
    return this.closed
  }

  push(observed: Observed): void {
    this.queue.pushBack(observed)
    this.wake?.()
  }

  close(): void {
    this.closed = true
    this.wake?.()
  }

  /** Drain until closed or aborted; anything still queued then is dropped with the generation. */
  async *read(signal: AbortSignal): AsyncIterable<Observed> {
    const abort = (): void => { this.close() }
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    try {
      while (!this.closed) {
        const observed = this.queue.popFront()
        if (observed !== undefined) {
          yield observed
          continue
        }
        await new Promise<void>((resolve) => { this.wake = resolve })
        this.wake = undefined
      }
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }
}
