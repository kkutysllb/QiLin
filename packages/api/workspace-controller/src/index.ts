/** Host Workspace Remote owner: explicit commands and reconnect-safe state. */

import { Context } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import { Remote, TypertRemoteService } from '@qilin-agent/typert-protocol'
import { WorkspaceCommands } from './commands.ts'
import { DirectoryPickerController } from './directory-picker.ts'
import { FileHostsController } from './file-hosts.ts'
import { WorkspaceFeed } from './feed.ts'
import { validateInstallationDirectory } from './installation-directory.ts'
import { WorkspaceKinds } from './kinds.ts'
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
  WorkspaceFollowFrame,
  WorkspaceInsertBeforeRequest,
  WorkspaceInsertSessionBeforeRequest,
  WorkspaceOrderValue,
  WorkspacePinSessionRequest,
  WorkspacePinValue,
  WorkspaceRenameRequest,
  WorkspaceSetPinnedRequest,
  WorkspaceUnarchiveSessionRequest,
  WorkspaceUnpinSessionRequest,
  WorkspaceValue,
} from './types.ts'

export type * from './types.ts'
export { DirectoryPickerController } from './directory-picker.ts'
export { FileHostsController } from './file-hosts.ts'

declare module '@qilin-agent/kylin' {
  interface Context {
    /** Host Workspace business API and Remote namespace owner. */
    workspaceController: WorkspaceController
  }
}

/** Workspace directory policy for the Host account. */
export interface Config {
  /**
   * Fully qualified Windows path of the directory that an application update replaces as a whole; only the
   * installed Windows application has one. A request to create a Workspace in it or below it, or to add such a
   * directory to an environment, is refused as `workspace/installation-directory` until the request accepts that
   * location; an already registered Workspace still resolves, and a directory an environment already holds
   * stays. Omitted, no path is refused for this reason.
   */
  installationDirectory?: string
}

/** Host service backing the generated `ctx.remote.workspace` namespace. */
export class WorkspaceController extends TypertRemoteService {
  static inject = ['typert', 'workspaceRegistry']

  static Config: z<Config> = z.object({
    installationDirectory: z.string(),
  })

  private readonly commands: WorkspaceCommands
  private readonly feed: WorkspaceFeed

  /**
   * @param ctx - Host context containing the Workspace registry.
   * @param config - Workspace directory policy.
   */
  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'workspaceController', { namespace: 'workspace' })
    const resolved = WorkspaceController.Config(config)
    if (resolved.installationDirectory !== undefined) validateInstallationDirectory(resolved.installationDirectory)
    // One classification cache serves the command echoes and the follow
    // baseline, so a browser sees the same kind for one directory either way.
    const kinds = new WorkspaceKinds(ctx)
    this.commands = new WorkspaceCommands(ctx, kinds, resolved.installationDirectory)
    this.feed = new WorkspaceFeed(ctx, kinds)
    // This package is the Loader entry for both Remote owners it hosts: the
    // directory-picking seam is abstract and never an entry itself. The child
    // stays pending until a picking backend is composed, so a host without one
    // registers no picking namespace instead of answering an unservable verb.
    ctx.use(DirectoryPickerController)
    // Same rationale as the picking seam: the exec-host registry is an optional
    // composition, so a host without one registers no file-host namespace.
    ctx.use(FileHostsController)
  }

  /**
   * Create or idempotently resolve one Workspace over an existing directory. A directory inside the configured
   * installation directory that is not yet a Workspace is refused as `workspace/installation-directory` unless the
   * request accepts it.
   * @param request - directory path to register, and whether a location inside the installation directory is accepted.
   * @returns the Workspace and whether this call created it.
   */
  @Remote('create')
  create(request: WorkspaceCreateRequest): Promise<WorkspaceCreateValue> {
    return this.commands.create(request)
  }

  /**
   * Rename one Workspace to a non-blank title, which other Workspaces may also hold.
   * @param request - Workspace identity and proposed title.
   * @returns the updated Workspace projection.
   */
  @Remote('rename')
  rename(request: WorkspaceRenameRequest): Promise<WorkspaceValue> {
    return this.commands.rename(request)
  }

  /**
   * Pin or unpin one Workspace. At most five Workspaces may be pinned; a sixth
   * pin is refused as `workspace/pin-limit` without changing state.
   * @param request - Workspace identity and desired pin state.
   * @returns the updated Workspace projection.
   */
  @Remote('setPinned')
  setPinned(request: WorkspaceSetPinnedRequest): Promise<WorkspaceValue> {
    return this.commands.setPinned(request)
  }

  /**
   * Replace the resources of one saved environment with a complete list, the
   * main directory first. Each resource names its `kind`; a directory is the
   * only kind. An unknown environment is refused as
   * `workspace/environment-not-found`, and a list that is empty, repeats a
   * directory, or names a new entry that is not an existing directory as
   * `workspace/environment-resources-invalid`. A list that adds a directory
   * inside the configured installation directory is refused as
   * `workspace/installation-directory` unless the request accepts it.
   * @param request - environment identity, the complete new resource list, and whether an added directory inside
   * the installation directory is accepted.
   * @returns the stored environment after the change.
   */
  @Remote('updateEnvironment')
  updateEnvironment(request: EnvironmentUpdateRequest): Promise<EnvironmentValue> {
    return this.commands.updateEnvironment(request)
  }

  /**
   * Report which of the given resources are unavailable on this Host now: a
   * directory whose path does not resolve to an existing directory, by the
   * rule a write applies to a new entry. The list need not be stored, so a
   * caller can ask about the list a refused write named. The Host watches no
   * directory: the answer describes the moment of the call.
   * With an installation directory configured, the answer also names the
   * checked directories inside it, so a surface can ask the person before it
   * adds one.
   * @param request - resources to check.
   * @returns the unavailable ones and, with an installation directory, the ones inside it, each in the given order.
   */
  @Remote('checkResources')
  checkResources(request: EnvironmentResourcesCheckRequest): Promise<EnvironmentResourcesCheckValue> {
    return this.commands.checkResources(request)
  }

  /**
   * Remove one Workspace registration while retaining files and Sessions.
   * @param request - Workspace identity to remove.
   * @returns deletion confirmation.
   */
  @Remote('delete')
  delete(request: WorkspaceDeleteRequest): Promise<WorkspaceDeleteValue> {
    return this.commands.delete(request)
  }

  /**
   * Move one Workspace within the registry display order.
   * @param request - moved Workspace and optional anchor.
   * @returns the complete resulting Workspace order.
   */
  @Remote('insertBefore')
  insertBefore(request: WorkspaceInsertBeforeRequest): Promise<WorkspaceOrderValue> {
    return this.commands.insertBefore(request)
  }

  /**
   * Move one accounted Session within a Workspace.
   * @param request - Workspace, Session, and optional anchor identities.
   * @returns the updated Workspace projection.
   */
  @Remote('insertSessionBefore')
  insertSessionBefore(request: WorkspaceInsertSessionBeforeRequest): Promise<WorkspaceValue> {
    return this.commands.insertSessionBefore(request)
  }

  /**
   * Hide one known Session from Workspace grouping surfaces.
   * @param request - Session identity to archive.
   * @returns the complete resulting archive set.
   */
  @Remote('archiveSession')
  archiveSession(request: WorkspaceArchiveSessionRequest): Promise<WorkspaceArchiveValue> {
    return this.commands.archiveSession(request)
  }

  /**
   * Restore one archived Session to Workspace grouping surfaces.
   * @param request - Session identity to unarchive.
   * @returns the complete resulting archive set.
   */
  @Remote('unarchiveSession')
  unarchiveSession(request: WorkspaceUnarchiveSessionRequest): Promise<WorkspaceArchiveValue> {
    return this.commands.unarchiveSession(request)
  }

  /**
   * Permanently delete one Session together with its subagent and side-conversation
   * descendants, freeing the disk space their stored history holds.
   * @param request - Session identity to delete.
   * @returns the complete resulting archive set and the members confirmed gone.
   */
  /**
   * Permanently delete one Session together with its subagents and side
   * conversations; ordinary forks stay. Refusals and failures use
   * `session/not-found`, `gateway/bad-request` (a subagent),
   * `session/delete-unsupported`, `workspace/session-delete-busy` (a member
   * is still held), and `workspace/session-delete-failed`.
   * @param request - Session identity to delete.
   * @returns the deleted Session ids, the requested Session first.
   */
  @Remote('deleteSession')
  deleteSession(request: WorkspaceDeleteSessionRequest): Promise<WorkspaceDeleteSessionValue> {
    return this.commands.deleteSession(request)
  }

  /**
   * Surface one known unarchived Session ahead of unpinned Sessions.
   * @param request - Session identity to pin.
   * @returns the complete resulting pin set, most recently pinned first.
   */
  @Remote('pinSession')
  pinSession(request: WorkspacePinSessionRequest): Promise<WorkspacePinValue> {
    return this.commands.pinSession(request)
  }

  /**
   * Remove one Session's pin without changing its saved Session order.
   * @param request - Session identity to unpin.
   * @returns the complete resulting pin set, most recently pinned first.
   */
  @Remote('unpinSession')
  unpinSession(request: WorkspaceUnpinSessionRequest): Promise<WorkspacePinValue> {
    return this.commands.unpinSession(request)
  }

  /**
   * Stream a complete Workspace baseline followed by ordered increments.
   * @param signal - generation cancellation.
   * @returns baseline followed by ordered Workspace increments.
   */
  @Remote({ mode: 'stream' })
  follow(signal: AbortSignal): AsyncIterable<WorkspaceFollowFrame> {
    return this.feed.follow(signal)
  }
}

export default WorkspaceController
