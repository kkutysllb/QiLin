/** Reconnect-safe Workspace baseline and increment producer. */

import type { Context } from '@qilin-agent/kylin'
import type { SessionId } from '@qilin-agent/session'
import { Deque } from '@qilin-agent/deque'
import type { DomainChanged } from '@qilin-agent/storage-domain'
import type { Environment, EnvironmentId, EnvironmentStore, Workspace, WorkspaceRecord } from '@qilin-agent/workspace'
import {
  workspaceDomainState,
  workspaceRecord,
  WorkspaceId,
} from '@qilin-agent/workspace'
import { WorkspaceKinds } from './kinds.ts'
import type {
  EnvironmentView,
  WorkspaceBaseline,
  WorkspaceDirectoryKind,
  WorkspaceFollowFrame,
  WorkspaceView,
} from './types.ts'

/**
 * The later of a Workspace record's last change and its environment's. A view shows both records, and a client
 * keeps the newer of two views by this instant, so a view from before an environment change must compare as older.
 */
function viewUpdatedAt(updatedAt: string, environments: EnvironmentStore, environmentId: EnvironmentId): string {
  const environment = environments.require(environmentId).updatedAt
  return Date.parse(environment) > Date.parse(updatedAt) ? environment : updatedAt
}

/**
 * Project one authoritative Workspace entity into its Remote value.
 * @param workspace - authoritative registry entity.
 * @param environments - the registry's environments, which hold the Workspace's main directory.
 * @param kind - Git classification of the Workspace's main directory.
 * @returns detached Workspace projection for Remote consumers.
 */
export function workspaceView(
  workspace: Workspace,
  environments: EnvironmentStore,
  kind: WorkspaceDirectoryKind,
): WorkspaceView {
  return {
    workspaceId: workspace.id,
    defaultEnvironmentId: workspace.defaultEnvironmentId,
    path: environments.mainDirectory(workspace.defaultEnvironmentId),
    kind,
    title: workspace.title,
    sessionIds: [...workspace.sessionIds],
    pinned: workspace.pinned,
    ...workspace.pinnedAt === undefined ? {} : { pinnedAt: workspace.pinnedAt },
    createdAt: workspace.createdAt,
    updatedAt: viewUpdatedAt(workspace.updatedAt, environments, workspace.defaultEnvironmentId),
  }
}

/**
 * Project one saved environment into its Remote value.
 * @param environment - registry snapshot.
 * @returns detached environment projection for Remote consumers.
 */
export function environmentView(environment: Environment): EnvironmentView {
  return {
    environmentId: environment.id,
    resources: environment.resources,
    createdAt: environment.createdAt,
    updatedAt: environment.updatedAt,
  }
}

/**
 * Project one committed Workspace record into its Remote value. A changed row
 * comes from the committed payload rather than a registry re-read: the domain
 * event fires before the entity's in-memory mutation settles.
 * @param workspaceId - committed Workspace identity.
 * @param record - the committed durable record.
 * @param environments - the registry's environments.
 * @param kind - Git classification of the Workspace's main directory.
 * @returns detached Workspace projection for Remote consumers.
 */
function changedWorkspaceView(
  workspaceId: string,
  record: WorkspaceRecord,
  environments: EnvironmentStore,
  kind: WorkspaceDirectoryKind,
): WorkspaceView {
  return {
    workspaceId: WorkspaceId(workspaceId),
    defaultEnvironmentId: record.defaultEnvironmentId,
    path: environments.mainDirectory(record.defaultEnvironmentId),
    kind,
    title: record.title,
    sessionIds: [...record.sessionIds],
    pinned: record.pinned === true,
    ...record.pinnedAt === undefined ? {} : { pinnedAt: record.pinnedAt },
    createdAt: record.createdAt,
    updatedAt: viewUpdatedAt(record.updatedAt, environments, record.defaultEnvironmentId),
  }
}

/**
 * One frame the domain change asks the feed to publish. A row frame names the
 * Workspace and reads it at publication; a set frame publishes the set current
 * at its turn.
 */
type PlannedFrame =
  | { readonly kind: 'upsert'; readonly workspaceId: string; readonly value?: unknown }
  | { readonly kind: 'environment' | 'environmentRemoved'; readonly environmentId: string }
  | { readonly kind: 'remove'; readonly workspaceId: string }
  | { readonly kind: 'order' | 'archived' | 'pinned' }

/** Owns Workspace domain observation and all active follow generations. */
export class WorkspaceFeed {
  private readonly followers = new Set<WorkspaceFollower>()
  private knownIds: Set<string>
  private order: readonly WorkspaceId[]
  private archived: readonly SessionId[]
  private pinned: readonly SessionId[]
  /** Tail of the ordered publication chain (see {@link changed}). */
  private publication: Promise<void> = Promise.resolve()
  private readonly kinds: WorkspaceKinds

  /**
   * @param ctx - Host context containing the authoritative Workspace registry.
   * @param kinds - directory classification shared with the command echoes.
   */
  constructor(private readonly ctx: Context, kinds: WorkspaceKinds) {
    this.kinds = kinds
    const baseline = ctx.workspaceRegistry.list()
    this.knownIds = new Set(baseline.map(workspace => String(workspace.id)))
    this.order = baseline.map(workspace => workspace.id)
    this.archived = [...ctx.workspaceRegistry.archivedSessionIds]
    this.pinned = [...ctx.workspaceRegistry.pinnedSessionIds]
    ctx.on('domain/changed', (change: DomainChanged) => { this.changed(change) })
    ctx.effect(() => () => {
      for (const follower of this.followers) follower.close()
      this.followers.clear()
    }, 'workspace-controller.feed')
  }

  /**
   * Read the complete current projection, classifying every directory first so
   * a browser can group the projects it receives in one pass.
   * @param signal - optional cancellation for the directory classification.
   * @returns all active Workspaces, archived and pinned Session identities, and the capabilities.
   */
  async baseline(signal?: AbortSignal): Promise<WorkspaceBaseline> {
    const environments = this.ctx.workspaceRegistry.environments
    const workspaces = this.ctx.workspaceRegistry.list()
    const paths = workspaces.map(workspace => environments.mainDirectory(workspace.defaultEnvironmentId))
    await this.kinds.resolveAll(paths, signal)
    return {
      items: workspaces.map(workspace =>
        workspaceView(workspace, environments, this.kinds.kindOf(environments.mainDirectory(workspace.defaultEnvironmentId)) ?? 'directory')),
      environments: workspaces.map(workspace => environmentView(environments.require(workspace.defaultEnvironmentId))),
      archivedSessionIds: [...this.ctx.workspaceRegistry.archivedSessionIds],
      pinnedSessionIds: [...this.ctx.workspaceRegistry.pinnedSessionIds],
      capabilities: { sessionDelete: this.ctx.workspaceRegistry.canDeleteSessions },
    }
  }

  /**
   * Open one generation beginning with a complete baseline.
   * @param signal - generation cancellation.
   * @returns baseline followed by ordered Workspace increments.
   */
  async *follow(signal: AbortSignal): AsyncIterable<WorkspaceFollowFrame> {
    signal.throwIfAborted()
    const follower = new WorkspaceFollower()
    this.followers.add(follower)
    try {
      yield { type: 'baseline', value: await this.baseline() }
      yield* follower.read(signal)
    } finally {
      this.followers.delete(follower)
      follower.close()
    }
  }

  private changed(change: DomainChanged): void {
    if (change.domain !== 'workspace') return
    const plan = this.plan(change)
    if (plan === undefined) return
    // Classifying a new directory is asynchronous, so publication is chained:
    // every follower still sees the frames in the order the domain committed
    // them, and each frame publishes the state current at its turn.
    this.publication = this.publication
      .then(async () => { await this.publishPlanned(plan) })
      .catch((error: unknown) => {
        this.ctx.logger.warn(`workspace-controller: managed Workspace update was dropped: ${String(error)}`)
      })
  }

  /**
   * Validate one domain change and record the frames it publishes. Synchronous:
   * an inconsistent registry reference must fail the domain write here rather
   * than inside the publication chain.
   * @param change - committed domain change.
   * @returns the frame plan, or undefined for an irrelevant change.
   */
  private plan(change: DomainChanged): readonly PlannedFrame[] | undefined {
    if (change.table === '') {
      if (change.operation !== 'put') return undefined
      const state = workspaceDomainState.parse(change.value)
      const nextOrder = [...state.workspaceIds]
      const orderChanged = !sameStrings(this.order.map(String), nextOrder.map(String))
      const frames: PlannedFrame[] = []
      for (const id of state.workspaceIds) {
        if (this.knownIds.has(id)) continue
        if (this.ctx.workspaceRegistry.get(id) === undefined) {
          throw new Error(`committed Workspace registry references missing Workspace "${id}"`)
        }
        this.knownIds.add(id)
        frames.push({ kind: 'upsert', workspaceId: id })
      }
      this.order = nextOrder
      if (orderChanged) frames.push({ kind: 'order' })
      const nextArchived = [...state.archivedSessionIds]
      if (!sameStrings(this.archived.map(String), nextArchived.map(String))) {
        this.archived = nextArchived
        frames.push({ kind: 'archived' })
      }
      const nextPinned = [...state.pinnedSessionIds]
      if (!sameStrings(this.pinned.map(String), nextPinned.map(String))) {
        this.pinned = nextPinned
        frames.push({ kind: 'pinned' })
      }
      return frames.length === 0 ? undefined : frames
    }
    if (change.table === 'environments') {
      // An environment deletion reaches every client as the id alone; a put
      // also republishes the Workspace rows that name it (see publishPlanned).
      return [{ kind: change.operation === 'put' ? 'environment' : 'environmentRemoved', environmentId: change.key }]
    }
    if (change.table !== 'workspaces') return undefined
    if (change.operation === 'deleted') {
      if (!this.knownIds.delete(change.key)) return undefined
      return [{ kind: 'remove', workspaceId: change.key }]
    }
    if (!this.knownIds.has(change.key)) return undefined
    return [{ kind: 'upsert', workspaceId: change.key, value: change.value }]
  }

  /**
   * Publish one plan in order, reading each frame's state at its turn.
   * @param plan - frames recorded by {@link plan}.
   */
  private async publishPlanned(plan: readonly PlannedFrame[]): Promise<void> {
    for (const frame of plan) {
      switch (frame.kind) {
        case 'upsert': {
          // A Workspace removed while its directory was classified must not
          // reappear as a resurrected row.
          if (!this.knownIds.has(frame.workspaceId)) break
          const workspace = this.ctx.workspaceRegistry.get(WorkspaceId(frame.workspaceId))
          if (workspace === undefined) break
          const environments = this.ctx.workspaceRegistry.environments
          // A deleted environment reaches the client through its own removal
          // frame; the row waits for it instead of publishing a dangling id.
          const environmentId = frame.value === undefined
            ? workspace.defaultEnvironmentId
            : workspaceRecord.parse(frame.value).defaultEnvironmentId
          const path = environments.get(environmentId)?.resources[0].path
          if (path === undefined) break
          const kind = await this.kinds.resolve(path)
          this.publish({
            type: 'upsert',
            workspace: frame.value === undefined
              ? workspaceView(workspace, environments, kind)
              : changedWorkspaceView(frame.workspaceId, workspaceRecord.parse(frame.value), environments, kind),
          })
          break
        }
        case 'environment': {
          const environments = this.ctx.workspaceRegistry.environments
          const environment = environments.get(frame.environmentId as EnvironmentId)
          if (environment === undefined) break
          this.publish({ type: 'environment', environment: environmentView(environment) })
          // A changed environment can move the main directory of the Workspace that names it. The registry stores a
          // new Workspace's environment before the Workspace itself, and that write finds no listed Workspace.
          for (const workspace of this.ctx.workspaceRegistry.list()) {
            if (String(workspace.defaultEnvironmentId) !== frame.environmentId) continue
            if (!this.knownIds.has(String(workspace.id))) continue
            const kind = await this.kinds.resolve(environment.resources[0].path)
            this.publish({
              type: 'upsert',
              workspace: workspaceView(workspace, environments, kind),
            })
          }
          break
        }
        case 'environmentRemoved':
          this.publish({ type: 'environmentRemoved', environmentId: frame.environmentId as EnvironmentId })
          break
        case 'remove':
          this.publish({ type: 'remove', workspaceId: WorkspaceId(frame.workspaceId) })
          break
        case 'order':
          this.publish({ type: 'order', workspaceIds: [...this.order] })
          break
        case 'archived':
          this.publish({ type: 'archived', archivedSessionIds: [...this.archived] })
          break
        case 'pinned':
          this.publish({ type: 'pinned', pinnedSessionIds: [...this.pinned] })
          break
      }
    }
  }

  private publish(frame: Exclude<WorkspaceFollowFrame, { readonly type: 'baseline' }>): void {
    for (const follower of this.followers) follower.push(frame)
  }
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

class WorkspaceFollower {
  private readonly frames = new Deque<WorkspaceFollowFrame>()
  private waiting: (() => void) | undefined
  private closed = false

  push(frame: WorkspaceFollowFrame): void {
    /* v8 ignore next -- closed followers are removed before later publication can reach them. */
    if (this.closed) return
    this.frames.pushBack(frame)
    this.waiting?.()
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.waiting?.()
  }

  async *read(signal: AbortSignal): AsyncIterable<WorkspaceFollowFrame> {
    while (!this.closed && !signal.aborted) {
      const frame = this.frames.popFront()
      if (frame !== undefined) {
        yield frame
        continue
      }
      await this.wait(signal)
    }
  }

  private wait(signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const finish = (): void => {
        signal.removeEventListener('abort', finish)
        /* v8 ignore next -- one read owns the sole installed wait callback. */
        if (this.waiting === finish) this.waiting = undefined
        resolve()
      }
      this.waiting = finish
      signal.addEventListener('abort', finish, { once: true })
      /* v8 ignore next -- native signals and the private queue cannot change during this synchronous setup. */
      if (signal.aborted || this.closed || this.frames.size > 0) finish()
    })
  }
}
