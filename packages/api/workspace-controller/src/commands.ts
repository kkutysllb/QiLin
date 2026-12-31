/** Workspace command implementation and stable Remote failure mapping. */

import type { Context } from '@qilin-agent/kylin'
import { brandString } from '@qilin-agent/brand'
import type { Workspace } from '@qilin-agent/workspace'
import type { EnvironmentId } from '@qilin-agent/workspace/types'
import type { SessionId } from '@qilin-agent/session'
import {
  EnvironmentResourcesInvalidError,
  EnvironmentUnknownError,
  WorkspaceArchivedSessionPinError,
  WorkspaceId,
  WorkspaceMoveInvalidError,
  WorkspaceOrderInvalidError,
  WorkspacePinLimitError,
  WorkspaceSessionDeleteFailedError,
  WorkspaceSessionDeleteOriginError,
  WorkspaceSessionDeleteUnsupportedError,
  WorkspaceSessionReleaseTimeoutError,
  WorkspaceUnknownSessionError,
} from '@qilin-agent/workspace'
import {
  SessionAlreadyOwnedError,
  SessionPersistenceBusyError,
  SessionPersistenceDeletionUnsupportedError,
} from '@qilin-agent/session-persistence'
import { RemoteError, remoteErrorOf } from '@qilin-agent/typert-protocol'
import { environmentView, workspaceView } from './feed.ts'
import { insideInstallationDirectory } from './installation-directory.ts'
import type { WorkspaceKinds } from './kinds.ts'
import type {
  EnvironmentResourcesCheckRequest,
  EnvironmentResourcesCheckValue,
  EnvironmentUpdateRequest,
  EnvironmentValue,
  WorkspaceArchiveSessionRequest,
  WorkspaceArchiveValue,
  WorkspaceCreateRequest,
  WorkspaceCreateValue,
  WorkspaceDeleteRequest,
  WorkspaceDeleteSessionRequest,
  WorkspaceDeleteSessionValue,
  WorkspaceDeleteValue,
  WorkspaceInsertBeforeRequest,
  WorkspaceInsertSessionBeforeRequest,
  WorkspaceOrderValue,
  WorkspacePinSessionRequest,
  WorkspacePinValue,
  WorkspaceRenameRequest,
  WorkspaceSetPinnedRequest,
  WorkspaceUnarchiveSessionRequest,
  WorkspaceUnpinSessionRequest,
  WorkspaceView,
  WorkspaceValue,
} from './types.ts'

/** Implements Workspace mutations against the authoritative registry. */
export class WorkspaceCommands {
  private operationTail = Promise.resolve()

  /**
   * @param ctx - Host context containing the Workspace registry.
   * @param kinds - directory classification every echoed row carries.
   * @param installationDirectory - Windows directory an application update replaces; omitted, no path needs acceptance.
   */
  constructor(
    private readonly ctx: Context,
    private readonly kinds: WorkspaceKinds,
    private readonly installationDirectory?: string,
  ) {}

  /**
   * Create or resolve one Workspace over an existing directory.
   * A directory inside the installation directory that is not yet a Workspace is refused as
   * `workspace/installation-directory` unless the request accepts it.
   * @param request - directory path to register, and whether a location inside the installation directory is accepted.
   * @returns the Workspace and whether this call created it.
   */
  create(request: WorkspaceCreateRequest): Promise<WorkspaceCreateValue> {
    return this.enqueue(async () => {
      try {
        const existing = await this.ctx.workspaceRegistry.resolveByPath(request.path)
        if (existing !== undefined) {
          return { workspace: await this.viewOf(existing), created: false }
        }
        if (request.acceptInstallationDirectory !== true && this.installationDirectory !== undefined
          && insideInstallationDirectory(request.path, this.installationDirectory)) {
          throw new RemoteError(
            'workspace/installation-directory',
            `"${request.path}" is inside the installation directory, which an application update replaces`,
            { path: request.path },
          )
        }
        const workspace = await this.ctx.workspaceRegistry.create(request.path)
        return { workspace: await this.viewOf(workspace), created: true }
      } catch (error) {
        if (remoteErrorOf(error) !== undefined) throw error
        throw new RemoteError(
          'workspace/invalid-path',
          `cannot create a Workspace at "${request.path}": ${errorMessage(error)}`,
          { path: request.path },
          { cause: error },
        )
      }
    })
  }

  /**
   * Rename one Workspace. Other Workspaces may hold the same title; a Workspace is identified by its id.
   * @param request - Workspace identity and proposed title.
   * @returns the updated Workspace projection.
   */
  rename(request: WorkspaceRenameRequest): Promise<WorkspaceValue> {
    const title = request.title.trim()
    if (title === '') {
      return Promise.reject(new RemoteError('gateway/bad-request', 'Workspace rename requires a non-blank title', {}))
    }
    return this.enqueue(async () => {
      const workspace = this.requireWorkspace(request.workspaceId)
      if (title !== workspace.title) await workspace.setTitle(title)
      return { workspace: await this.viewOf(workspace) }
    })
  }

  /**
   * Pin or unpin one Workspace. Pinning is idempotent; more than five pinned
   * Workspaces is refused with `workspace/pin-limit` without changing state.
   * @param request - Workspace identity and desired pin state.
   * @returns the updated Workspace projection.
   */
  setPinned(request: WorkspaceSetPinnedRequest): Promise<WorkspaceValue> {
    return this.enqueue(async () => {
      const workspace = this.requireWorkspace(request.workspaceId)
      try {
        await workspace.setPinned(request.pinned)
      } catch (error) {
        if (error instanceof WorkspacePinLimitError) {
          throw new RemoteError('workspace/pin-limit', error.message, { limit: error.limit }, { cause: error })
        }
        throw error
      }
      return { workspace: await this.viewOf(workspace) }
    })
  }

  /**
   * Ask the registry which of the given resources are unavailable on this Host now, and name the ones inside the
   * installation directory when one is configured. Reads the filesystem alone; no record changes.
   * @param request - resources to check.
   * @returns the unavailable ones and, with an installation directory, the ones inside it, each in the given order.
   */
  async checkResources(request: EnvironmentResourcesCheckRequest): Promise<EnvironmentResourcesCheckValue> {
    const unavailable = await this.ctx.workspaceRegistry.environments.unavailable(request.resources)
    const { installationDirectory } = this
    if (installationDirectory === undefined) return { unavailable }
    return {
      unavailable,
      insideInstallationDirectory: request.resources
        .filter(resource => insideInstallationDirectory(resource.path, installationDirectory)),
    }
  }

  /**
   * Replace the resources of one saved environment with a complete list. No
   * Session changes: one that follows the environment takes the new
   * directories when its next turn starts. A list that adds a directory inside the installation directory is
   * refused as `workspace/installation-directory` unless the request accepts it; a directory the environment
   * already holds needs no acceptance.
   * @param request - environment identity, the complete new resource list, and whether an added directory inside
   * the installation directory is accepted.
   * @returns the stored environment after the change.
   */
  async updateEnvironment(request: EnvironmentUpdateRequest): Promise<EnvironmentValue> {
    const environmentId = brandString(request.environmentId)
    const added = this.unacceptedAddition(environmentId, request)
    if (added !== undefined) {
      throw new RemoteError(
        'workspace/installation-directory',
        `"${added.path}" is inside the installation directory, which an application update replaces`,
        { path: added.path },
      )
    }
    try {
      const environment = await this.ctx.workspaceRegistry.environments.setResources(environmentId, request.resources)
      return { environment: environmentView(environment) }
    } catch (error) {
      if (error instanceof EnvironmentUnknownError) {
        throw new RemoteError(
          'workspace/environment-not-found',
          `environment "${error.environmentId}" not found`,
          { environmentId: error.environmentId },
          { cause: error },
        )
      }
      if (error instanceof EnvironmentResourcesInvalidError) {
        throw new RemoteError(
          'workspace/environment-resources-invalid',
          error.message,
          { resources: request.resources },
          { cause: error },
        )
      }
      throw error
    }
  }

  /**
   * Delete one Workspace registration without deleting its directory or Sessions.
   * @param request - Workspace identity to remove.
   * @returns deletion confirmation.
   */
  delete(request: WorkspaceDeleteRequest): Promise<WorkspaceDeleteValue> {
    return this.enqueue(async () => {
      if (!await this.ctx.workspaceRegistry.delete(WorkspaceId(request.workspaceId))) {
        throw workspaceNotFound(request.workspaceId)
      }
      return { deleted: true }
    })
  }

  /**
   * Move one Workspace within the durable registry order.
   * @param request - moved Workspace and optional anchor.
   * @returns the complete resulting Workspace order.
   */
  async insertBefore(request: WorkspaceInsertBeforeRequest): Promise<WorkspaceOrderValue> {
    try {
      const workspaceIds = await this.ctx.workspaceRegistry.insertBefore(
        WorkspaceId(request.workspaceId),
        request.beforeWorkspaceId === undefined
          ? undefined
          : WorkspaceId(request.beforeWorkspaceId),
      )
      return { workspaceIds: [...workspaceIds] }
    } catch (error) {
      if (!(error instanceof WorkspaceOrderInvalidError)) throw error
      throw workspaceNotFound(error.workspaceId)
    }
  }

  /**
   * Move one accounted Session within a Workspace's manual order.
   * @param request - Workspace, Session, and optional anchor identities.
   * @returns the updated Workspace projection.
   */
  async insertSessionBefore(request: WorkspaceInsertSessionBeforeRequest): Promise<WorkspaceValue> {
    const workspace = this.requireWorkspace(request.workspaceId)
    try {
      await workspace.insertSessionBefore(request.sessionId, request.beforeSessionId)
    } catch (error) {
      if (!(error instanceof WorkspaceMoveInvalidError)) throw error
      throw new RemoteError(
        'workspace/move-invalid',
        error.message,
        {
          workspaceId: request.workspaceId,
          sessionId: request.sessionId,
          ...request.beforeSessionId === undefined
            ? {}
            : { beforeSessionId: request.beforeSessionId },
        },
        { cause: error },
      )
    }
    return { workspace: await this.viewOf(workspace) }
  }

  /**
   * Project one Workspace with its classified directory kind.
   * @param workspace - authoritative registry entity.
   * @returns the Remote row a mutation echo carries.
   */
  private async viewOf(workspace: Workspace): Promise<WorkspaceView> {
    const path = this.ctx.workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)
    return workspaceView(workspace, this.ctx.workspaceRegistry.environments, await this.kinds.resolve(path))
  }

  /**
   * Add one known Session to the registry-global archive set.
   * @param request - Session identity to archive.
   * @returns the complete resulting archive set.
   */
  async archiveSession(request: WorkspaceArchiveSessionRequest): Promise<WorkspaceArchiveValue> {
    try {
      await this.ctx.workspaceRegistry.archiveSession(request.sessionId)
    } catch (error) {
      if (!(error instanceof WorkspaceUnknownSessionError)) throw error
      throw new RemoteError('session/not-found', error.message, { sessionId: request.sessionId }, { cause: error })
    }
    return { archivedSessionIds: [...this.ctx.workspaceRegistry.archivedSessionIds] }
  }

  /**
   * Drop one Session from the registry-global archive set. An id that is not
   * archived is not an error: the call is idempotent, so a lost race with
   * another surface resolves as a no-op.
   * @param request - Session identity to unarchive.
   * @returns the complete resulting archive set.
   */
  async unarchiveSession(request: WorkspaceUnarchiveSessionRequest): Promise<WorkspaceArchiveValue> {
    await this.ctx.workspaceRegistry.unarchiveSession(request.sessionId)
    return { archivedSessionIds: [...this.ctx.workspaceRegistry.archivedSessionIds] }
  }

  /**
   * Permanently delete one Session together with its subagent and
   * side-conversation descendants.
   *
   * Every refusal names what still holds the deletion set: an unknown Session,
   * a subagent whose creator still exists, a write lock another holder keeps,
   * a backend that cannot delete, a stop release that did not finish in time,
   * and a removal that failed part-way. A refusal leaves the surviving
   * Sessions' state unchanged.
   * @param request - Session to delete.
   * @returns the complete resulting archive set and the members confirmed gone.
   */
  async deleteSession(request: WorkspaceDeleteSessionRequest): Promise<WorkspaceDeleteSessionValue> {
    const { sessionId } = request
    let deletedSessionIds: readonly SessionId[]
    try {
      deletedSessionIds = await this.ctx.workspaceRegistry.deleteSession(sessionId)
    } catch (error) {
      if (error instanceof WorkspaceUnknownSessionError && error.message.startsWith('cannot delete')) {
        throw new RemoteError('session/not-found', error.message, { sessionId }, { cause: error })
      }
      if (error instanceof WorkspaceSessionDeleteOriginError) {
        throw new RemoteError('session/delete-origin', error.message, { sessionId }, { cause: error })
      }
      if (error instanceof SessionAlreadyOwnedError || error instanceof SessionPersistenceBusyError) {
        throw new RemoteError('session/delete-busy', error.message, { sessionId }, { cause: error })
      }
      if (error instanceof SessionPersistenceDeletionUnsupportedError || error instanceof WorkspaceSessionDeleteUnsupportedError) {
        throw new RemoteError('session/delete-unsupported', error.message, { sessionId }, { cause: error })
      }
      if (error instanceof WorkspaceSessionReleaseTimeoutError) {
        throw new RemoteError('session/delete-timeout', error.message, {
          sessionId,
          sessionIds: error.sessionIds,
        }, { cause: error })
      }
      if (error instanceof WorkspaceSessionDeleteFailedError) {
        throw new RemoteError('session/delete-failed', error.message, {
          sessionId,
          remainingSessionIds: error.remainingSessionIds,
        }, { cause: error })
      }
      throw error
    }
    return {
      archivedSessionIds: [...this.ctx.workspaceRegistry.archivedSessionIds],
      deletedSessionIds: [...deletedSessionIds],
    }
  }

  /**
   * Add one known unarchived Session to the registry-global pin set.
   * @param request - Session identity to pin.
   * @returns the complete resulting pin set, most recently pinned first.
   */
  async pinSession(request: WorkspacePinSessionRequest): Promise<WorkspacePinValue> {
    try {
      await this.ctx.workspaceRegistry.pinSession(request.sessionId)
    } catch (error) {
      if (error instanceof WorkspaceUnknownSessionError) {
        throw new RemoteError('session/not-found', error.message, { sessionId: request.sessionId }, { cause: error })
      }
      // Pin and archive are mutually exclusive on the registry: an archived
      // Session is refused without a write rather than silently unpinned.
      if (error instanceof WorkspaceArchivedSessionPinError) {
        throw new RemoteError(
          'gateway/bad-request',
          'the Session is archived; unarchive it before pinning',
          {},
          { cause: error },
        )
      }
      throw error
    }
    return { pinnedSessionIds: [...this.ctx.workspaceRegistry.pinnedSessionIds] }
  }

  /**
   * Drop one Session from the registry-global pin set. An id that is not
   * pinned is not an error: the call is idempotent, so a lost race with
   * another surface resolves as a no-op.
   * @param request - Session identity to unpin.
   * @returns the complete resulting pin set, most recently pinned first.
   */
  async unpinSession(request: WorkspaceUnpinSessionRequest): Promise<WorkspacePinValue> {
    await this.ctx.workspaceRegistry.unpinSession(request.sessionId)
    return { pinnedSessionIds: [...this.ctx.workspaceRegistry.pinnedSessionIds] }
  }

  private requireWorkspace(workspaceId: WorkspaceId): Workspace {
    const workspace = this.ctx.workspaceRegistry.get(WorkspaceId(workspaceId))
    if (workspace === undefined) throw workspaceNotFound(workspaceId)
    return workspace
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operationTail.then(operation)
    this.operationTail = result.then(() => undefined, () => undefined)
    return result
  }

  /**
   * The first directory a list adds inside the installation directory without the request accepting it. A
   * directory the environment already holds is no addition, and an unknown environment is left to the write.
   */
  private unacceptedAddition(environmentId: EnvironmentId, request: EnvironmentUpdateRequest): { readonly path: string } | undefined {
    const { installationDirectory } = this
    if (installationDirectory === undefined || request.acceptInstallationDirectory === true) return undefined
    const environment = this.ctx.workspaceRegistry.environments.get(environmentId)
    if (environment === undefined) return undefined
    const held = new Set(environment.resources.map(resource => resource.path))
    return request.resources.find(resource =>
      !held.has(resource.path) && insideInstallationDirectory(resource.path, installationDirectory))
  }
}

function workspaceNotFound(workspaceId: WorkspaceId): RemoteError<'workspace/not-found'> {
  return new RemoteError(
    'workspace/not-found',
    `Workspace "${workspaceId}" not found`,
    { workspaceId },
  )
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
