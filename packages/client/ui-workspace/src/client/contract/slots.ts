/**
 * ui-workspace contracts. Two registrations share this package:
 *
 * - WorkspaceBrowser fills the sidebar shell's `sidebar.workspaces` hole —
 *   the whole browsing region (section header, search, grouped/flat session
 *   list, workspace dialogs, the Edit workspace dialog). It registers this package's viewing store and
 *   consumes the shell's two-fact owner share (wide / expandSidebar).
 * - WorkspacePicker fills the conversation empty-state hole (menu + error
 *   dialog shared with the browser).
 *
 * Each registration also declares one **directory-flow hole** (`single`
 * kind): the slot a composed picker package's client half fills with its
 * picking interaction — a renderless native-chooser driver or an in-app
 * browsing dialog. ui-workspace owns the trigger (the "Add workspace…"
 * entry, present only while the hole is occupied) and the adoption
 * semantics (`createWorkspace({ path })`, the retryable error dialog,
 * Choose again); the occupant owns everything between `open` and the picked path,
 * including creating a new directory to hand back. That occupant-owned
 * creation is why adding a workspace has a single route: an unoccupied hole
 * leaves the surface with no add affordance at all.
 * Three holes exist because the trigger surfaces are independent slot entries
 * and a hole has exactly one declaring entry — they carry the same owner
 * contract and the same occupant.
 */
import type { HostObservable, PropsHooks, PropsLocale, PropsRenderSlots, PropsRuntime, PropsStore } from '@qilin-agent/client-ui-slots'
// Type-only: pull the owner SlotMap merges into programs that resolve the
// runtime shares below.
import type {} from '@qilin-agent/client-ui-sidebar/client'
import type {} from '@qilin-agent/client-ui-conversation/client'
// Type-only: pulls the `useRemoteAccess` standard-hook merge.
import type {} from '@qilin-agent/api-remote-access/client'
import type { SessionSearchFrame, SessionSearchStreamRequest } from '@qilin-agent/api-session-controller/client'
import type { RemoteHostFacts } from '@qilin-agent/api-remotes/client'
import type {
  EnvironmentResource, EnvironmentView, WorkspaceCreateRequest, WorkspaceId, WorkspaceView,
} from '@qilin-agent/api-workspace-controller/client'
import type { SessionId } from '@qilin-agent/session/types'
import type { createWorkspaceViewStore } from '../stores.ts'
import type { ShortcutCatalogEntry } from '@qilin-agent/client-shortcuts/client'
import type { WorkspaceShortcutState } from '../shortcuts.ts'

declare module '@qilin-agent/client-ui-context-menu/client' {
  interface ContextMenuTargetMap {
    /** Registered Workspace header; path and title belong to the clicked row. */
    workspace: { readonly workspaceId: WorkspaceId; readonly path: string; readonly displayTitle: string }
    /** Session header More menu, capturing only the Session identity. */
    sessionHeader: { readonly sessionId: SessionId }
  }
}

/** One menu request for the browser-owned Session rename dialog. */
export type SessionRenameRequest = {
  readonly sessionId: SessionId
  readonly currentTitle: string
}

/** One menu request for the browser-owned Workspace delete dialog. */
export type WorkspaceActionRequest = {
  readonly action: 'delete'
  readonly workspaceId: WorkspaceId
  readonly currentTitle: string
}

/** One menu request for the Session permanent-delete confirmation dialog. */
export type SessionDeleteConfirmRequest = {
  readonly sessionId: SessionId
  /** Stored title trimmed; empty when the Session has no title yet. */
  readonly title: string
  /** True while the Session is the provisional blank row. */
  readonly blank: boolean
  /** True for a side conversation, which names its own deletion copy. */
  readonly sideConversation: boolean
}

/**
 * Owner share of the directory-flow holes: the complete conversation between
 * the trigger surface and the picking interaction. The occupant reads `open`
 * to run/render its interaction and reports exactly one outcome per open.
 */
export interface DirectoryFlowOwnerProps {
  /** True while a picking interaction is requested; flipping back to false withdraws the request. */
  open: boolean
  /** True while the owner adopts a picked path (`createWorkspace` in flight); occupants disable their commit affordances. */
  busy: boolean
  /** The operator picked a directory (absolute host path); the owner adopts it. */
  onPicked: (path: string) => void
  /** The operator dismissed the interaction; the owner just closes the flow. */
  onCancel: () => void
  /** The interaction itself failed (chooser missing, listing denied); the owner shows its error surface. */
  onError: (message: string) => void
}

/** Owner share of one action in the header of the sidebar's browsing region. */
export interface WorkspaceHeaderActionOwnerProps {
  /**
   * True while the region's directory flow is open or a directory is being adopted. The action disables its control
   * meanwhile, so one interaction that adds a workspace runs at a time.
   */
  busy: boolean
  /**
   * Add a workspace for an existing directory of this machine the action obtained by its own means (absolute host
   * path), as the region does for a directory its own picker returns: the Workspace is created, or found when the
   * directory already is one, and a new Session opens in it. `busy` is true until the Host answers. One interaction
   * adds a workspace at a time, so a call is refused while the region's directory flow is open or a directory is
   * being adopted, whether or not `busy` has reached the action yet.
   * A directory inside the Host's installation directory first opens the region's installation-directory dialog,
   * with Cancel in place of the retry, and the promise settles once the person answers.
   * @returns true once the Workspace was added and its Session requested. False in three cases: the person declined
   *   the installation-directory dialog; the Host refused the directory, which the region's folder-error dialog
   *   shows without a retry; or the call was refused and changed nothing, because another interaction is in
   *   progress or the region is not rendered. The promise never rejects.
   */
  addWorkspace: (path: string) => Promise<boolean>
}

/**
 * Owner share of the two Session-row schedule seats. Both receive only the
 * row's Session identity: the occupant reads that Session's own scheduled
 * tasks, and reading them activates nothing.
 */
export interface SessionRowScheduleOwnerProps {
  /** Session this row shows; the occupant addresses its own data by this id. */
  readonly sessionId: SessionId
}

/**
 * Owner share of the trailing icon list after a Session row's time cell;
 * rendering does not bind the Session.
 */
export interface SessionRowTrailingOwnerProps {
  /** Session this row shows. */
  readonly sessionId: SessionId
}

declare module '@qilin-agent/client-ui-slots' {
  interface SlotMap {
    /** Directory-flow hole under the conversation empty-state picker (declared by the WorkspacePicker entry). */
    'conversation.hero.workspace.directoryFlow': { kind: 'single'; scope: 'root'; owner: DirectoryFlowOwnerProps }
    /** Directory-flow hole under the sidebar browsing region (declared by the WorkspaceBrowser entry). */
    'sidebar.workspaces.directoryFlow': { kind: 'single'; scope: 'root'; owner: DirectoryFlowOwnerProps }
    /**
     * Directory-flow hole under the Edit workspace dialog (declared by that
     * `shell.overlay` entry): the dialog's "Add folder" opens it. A
     * directory-picker package registers the same occupant here as in the
     * other directory-flow holes; while this hole is empty, the dialog offers
     * no way to add a folder.
     */
    'workspace.dialogs.directoryFlow': { kind: 'single'; scope: 'root'; owner: DirectoryFlowOwnerProps }
    /**
     * Actions in the header of the sidebar's browsing region, immediately after its "Add workspace" button: one
     * more way to add a workspace, such as a folder that is not picked on this machine. An entry owns its control
     * and every dialog it opens, and adds a workspace through `addWorkspace` of its owner props. It renders one
     * button and nothing else in the header: the shared `Button` holding a 16px icon, with an `aria-label`, inside
     * the shared `Tooltip` (`side="bottom"`, `delayMs={500}`, `portal`), disabled while `busy`. The header gives
     * the button the size, color, hover fill, and focus ring of its own buttons. An entry's dialogs leave the
     * header through a portal. An entry does not create a Workspace or open a Session by another route, which
     * would skip the region's busy state and error dialog.
     *
     * The header has room for one action: beside it the section's label keeps the 45% of the header it is limited
     * to. Each further action takes 32px from the label, which shortens to an ellipsis. At the narrowest sidebar,
     * 264px, two actions leave the label 76px, three 44px, and four 12px; a fifth does not fit the header.
     *
     * The wide sidebar renders the list, and hides it with the header's own buttons while the search is expanded;
     * the collapsed rail does not render it. While no entry is registered the header's markup is the one it has
     * without this list, and while no entry renders content the header is laid out as it is without the list.
     */
    'sidebar.workspaces.header.action': { kind: 'list'; scope: 'root'; owner: WorkspaceHeaderActionOwnerProps }
    /**
     * Leading decoration of one Session row, in the 16px cell before the title
     * that the row's own state dot otherwise occupies. A higher-priority state
     * (a pending interaction, a new message, live activity) replaces the seat
     * with that dot for the same row, so an occupant here never renders beside
     * a status dot and is mounted only by a row whose primary state is idle.
     * An archived row keeps that cell blank — neither its status dot nor this
     * seat renders there, and its live status appears on the hover card only.
     */
    'sidebar.session.row.leading': { kind: 'list'; scope: 'root'; owner: SessionRowScheduleOwnerProps }
    /**
     * Trailing icon list after the row's time cell, hidden on blank rows; occupants address their own data by
     * Session id and must not bind or retain the Session.
     */
    'sidebar.session.row.trailing': { kind: 'list'; scope: 'root'; inline: true; owner: SessionRowTrailingOwnerProps }
    /**
     * Section of the Session row's hover card between its relative time and
     * its trailing status line. Mounted only while that card is open.
     */
    'sidebar.session.row.hover': { kind: 'list'; scope: 'root'; owner: SessionRowScheduleOwnerProps }
  }
}

/** The directory-flow holes; a flow package's client half registers its one component into each. */
export type DirectoryFlowSlotName =
  | 'conversation.hero.workspace.directoryFlow'
  | 'sidebar.workspaces.directoryFlow'
  | 'workspace.dialogs.directoryFlow'

/**
 * Directory-picking share both trigger surfaces consume. Occupancy rides the
 * inject face's reserved `hooks` compartment: the renderer binds the source
 * into the `useDirectoryFlow` selector hook, so an empty hole hides the
 * "Add workspace…" entry reactively and the surface withdraws an open
 * flow whose occupant unloaded mid-interaction (nobody is left to cancel).
 */
export type DirectoryPickingInjected = {
  hooks: {
  /** True while this surface's directory-flow hole is occupied. */
    directoryFlow: HostObservable<boolean>
  }
}

/** Component-side view of the picking share: the bound occupancy selector hook. */
export type DirectoryPickingHooks = PropsHooks<DirectoryPickingInjected['hooks']>

/**
 * Browser-private injected share (arrives via the register inject factory).
 * Data reads use the global framework hooks; these are the Host actions the
 * browsing region drives.
 */
export type WorkspaceBrowserInjected = {
  hooks: DirectoryPickingInjected['hooks'] & {
    /** Number of entries in the header's action list; the header renders the list only while it holds one. */
    headerActionCount: HostObservable<number>
    /**
     * Fixed Host facts, reached through a hook rather than injected as values:
     * the renderer memoizes an entry's inject result for the registration's
     * lifetime, so facts read there would freeze at whatever the first render
     * saw. Select the field the surface needs (`info => info.home`).
     */
    hostInfo: HostObservable<RemoteHostFacts>
    /** Keyboard-command opening requests the browser consumes. */
    workspaceShortcuts: HostObservable<WorkspaceShortcutState>
    /** Effective command catalog for row shortcut hints. */
    shortcuts: HostObservable<readonly ShortcutCatalogEntry[]>
    /** Session rename requested by the shared context menu. */
    sessionRenameRequest: HostObservable<SessionRenameRequest | null>
    /** Workspace delete requested by the shared context menu. */
    workspaceActionRequest: HostObservable<WorkspaceActionRequest | null>
    /** Synced initial pause in milliseconds before repeating an incomplete search. */
    searchRetryMs: HostObservable<number | undefined>
    /** Synced upper bound in milliseconds between repeated incomplete-search requests. */
    searchRetryMaxMs: HostObservable<number | undefined>
  }
  /** Open the browser search and focus its input. */
  requestSearch: () => void
  /** Request the existing directory picker. */
  requestAddWorkspace: () => void
  /** Consume the directory-picker opening request. */
  closeAddWorkspace: () => void
  /** Consume the rename-dialog opening request. */
  closeRenameRequest: () => void
  /** Publish directory interaction occupancy for command availability. */
  setDirectoryBusy: (busy: boolean) => void
  /**
   * Start a New Session in a Workspace: reuse-or-create its blank session and
   * open it; without an explicit workspace, inherit the current Session
   * Workspace, then the recent Workspace, or clear into the New Session view.
   */
  startSession: (workspaceId?: WorkspaceId) => void
  /** Open a real Session. */
  open: (sessionId: SessionId) => void
  /**
   * Stream ranked Host content-search hits for one query: `matches` batches arrive best first,
   * followed by one `done` frame. A `done` frame with `available: false` reports a deployment
   * without a usable index.
   * @param request - search text and follow-up options.
   * @param signal - cancellation for a superseded search; it closes the stream.
   * @returns the frame stream.
   */
  searchSessions: (
    request: SessionSearchStreamRequest,
    signal: AbortSignal,
  ) => AsyncIterable<SessionSearchFrame>
  /** Maximum number of merged rows rendered for one search. */
  searchResultLimit: number
  /** Rename a Session (explicit user title; resolves on host acceptance). */
  renameSession: (sessionId: SessionId, title: string) => Promise<void>
  /** Fork a Session at its last completed turn and open the child. */
  forkSession: (sessionId: SessionId) => void
  /** Ask for the Edit workspace dialog of one Workspace; a Workspace the current Peer may not rename opens nothing. */
  requestProjectEdit: (workspaceId: WorkspaceId) => void
  /** Delete only a Host Workspace registration; directory and Session logs remain. */
  deleteWorkspace: (workspaceId: WorkspaceId) => Promise<void>
  /**
   * Reorder a Workspace in the durable registry display order.
   * Omitted anchor appends to the end.
   */
  insertWorkspaceBefore: (workspaceId: WorkspaceId, beforeWorkspaceId?: WorkspaceId) => Promise<void>
  /**
   * Archive a Session into the registry-global set: hidden from grouping
   * surfaces, log and accounting slot retained. Archiving the current
   * session clears the selection into the New Session view state.
   */
  archiveSession: (sessionId: SessionId) => Promise<void>
  /** Restore an archived Session to its recorded Workspace position. */
  unarchiveSession: (sessionId: SessionId) => Promise<void>
  /** Archive every unarchived Session of one Workspace. */
  archiveAllSessions: (workspaceId: WorkspaceId) => void
  /** Mark one Session read or unread through the Host reading record. */
  markSession: (sessionId: SessionId, unread: boolean) => void
  /**
   * Pin a Session ahead of unpinned ones in its group and the flat list, and
   * front its saved manual position. Rejects on Host failure so the caller
   * can report it.
   */
  pinSession: (sessionId: SessionId) => Promise<void>
  /** Drop one Session's pin; saved positions stay as they are. */
  unpinSession: (sessionId: SessionId) => Promise<void>
  /** Pin a Workspace above the ordinary project list; rejects at the five-pin limit. */
  pinWorkspace: (workspaceId: WorkspaceId) => Promise<void>
  /** Drop a Workspace's pin. */
  unpinWorkspace: (workspaceId: WorkspaceId) => Promise<void>
  /** Adopt a picked host directory as a real Workspace before targeting a Session. */
  createWorkspace: (input: WorkspaceCreateRequest) => Promise<WorkspaceView>
  /** Copy the complete Session id and report acceptance or failure through the keyed notice. */
  copySessionId: (sessionId: SessionId) => Promise<void>
  /** Consume a menu-originated Session rename request once its dialog is open. */
  settleSessionRename: () => void
  /** Consume a menu-originated Workspace delete request once its dialog is open. */
  settleWorkspaceAction: () => void
  /** Ask the user to confirm the permanent deletion of one Session. */
  requestSessionDelete: (sessionId: SessionId) => void
}

/** Share of the Session permanent-delete confirmation dialog entry. */
export type SessionDeleteConfirmInjected = {
  hooks: {
    /** The deletion awaiting confirmation, or none. */
    deleteRequest: HostObservable<SessionDeleteConfirmRequest | null>
  }
  /** Consume or cancel the pending request. */
  settleSessionDelete: () => void
  /** Start the permanent deletion and report its outcome through the Workspace notice. */
  deleteSession: (sessionId: SessionId) => void
}

/** Props of the Session permanent-delete confirmation dialog entry in `shell.overlay`. */
export type SessionDeleteConfirmProps =
  PropsRuntime<'shell.overlay'>
  & PropsLocale<'workspace'>
  & PropsHooks<SessionDeleteConfirmInjected['hooks']>
  & Omit<SessionDeleteConfirmInjected, 'hooks'>

/**
 * Edit workspace dialog share: the pending request, its settlement, and the
 * write the dialog confirms with.
 */
export type EditProjectDialogInjected = {
  hooks: DirectoryPickingInjected['hooks'] & {
    /** The Workspace whose dialog is asked for, until the entry settles the request. */
    editProjectRequest: HostObservable<WorkspaceId | null>
    /** Environments the Host delivered; a Workspace's folders are the resources of the one its `defaultEnvironmentId` names. */
    environments: HostObservable<readonly EnvironmentView[]>
    /**
     * Fixed Host facts, reached through a hook rather than injected as values,
     * so they never freeze at what the first render saw. The dialog abbreviates
     * folders under the account home (`info => info.home`).
     */
    hostInfo: HostObservable<RemoteHostFacts>
    /** Paths of the folders the Host last reported unavailable: missing, or not a folder. */
    unavailableDirectories: HostObservable<ReadonlySet<string>>
  }
  /** Consume or cancel the pending request. */
  settleEditProject: () => void
  /**
   * Ask the Host which of the given folders are unavailable now. The answer arrives through the
   * `unavailableDirectories` hook; a check the Host does not answer changes nothing.
   */
  checkFolders: (resources: readonly EnvironmentResource[]) => void
  /**
   * Ask the Host whether a folder is its installation directory or below it, where an application update
   * replaces every file. Resolves false when it is not, and when the Host did not answer; never rejects.
   */
  insideInstallationDirectory: (path: string) => Promise<boolean>
  /**
   * Save a Workspace's new name, the new resource list of its environment, or
   * both; an omitted field stays. `resources` is the complete list, the main
   * folder first. Resolves after the Host accepted every write and the local
   * lists reflect them, and rejects with the failure the dialog shows. The Host
   * refuses a list that adds a folder inside its installation directory as
   * `workspace/installation-directory` unless `acceptInstallationDirectory` is set.
   */
  saveProject: (
    project: Pick<WorkspaceView, 'workspaceId' | 'defaultEnvironmentId'>,
    change: {
      readonly title?: string
      readonly resources?: readonly EnvironmentResource[]
      readonly acceptInstallationDirectory?: boolean
    },
  ) => Promise<void>
}

/** Props of the Edit workspace dialog entry in `shell.overlay`. */
export type EditProjectDialogProps =
  PropsRuntime<'shell.overlay'>
  & PropsRenderSlots<'workspace.dialogs.directoryFlow'>
  & Omit<EditProjectDialogInjected, 'hooks'>
  & PropsHooks<EditProjectDialogInjected['hooks']>
  & PropsLocale<'workspace'>

/** One transient Workspace notice rendered by the overlay toast entry. */
export type RowToast =
  | { kind: 'sessionIdCopied' }
  | { kind: 'sessionIdCopyFailed' }
  | { kind: 'sessionDeleted' }
  | { kind: 'sessionDeleteBusy' }
  | { kind: 'sessionDeleteFailed' }
  | { kind: 'createFailed'; message: string }

/** The notice on display; `seq` keys remounts so a repeated notice restarts its hold. */
export type RowToastState = RowToast & { seq: number }

/** Existing overlay share: the current notice and its dismissal. */
export interface RowToastInjected {
  hooks: {
    /** The notice on display, or none. */
    toast: HostObservable<RowToastState | null>
  }
  /** Take the notice down. */
  dismissToast: () => void
}

/** Props of the existing overlay's keyed notice dispatcher. */
export type RowToastProps =
  PropsRuntime<'shell.overlay'>
  & PropsRenderSlots<'workspace.toast'>
  & Pick<RowToastInjected, 'dismissToast'>
  & PropsHooks<RowToastInjected['hooks']>

/** Full browser props: shell owner share + viewing store + injected actions + the locale seat. */
export type WorkspaceBrowserProps =
  PropsRuntime<'sidebar.workspaces'>
  & PropsRenderSlots<
    | 'sidebar.workspaces.directoryFlow'
    | 'sidebar.workspaces.header.action'
    | 'sidebar.session.row.leading'
    | 'sidebar.session.row.trailing'
    | 'sidebar.session.row.hover'
  >
  & PropsStore<ReturnType<typeof createWorkspaceViewStore>>
  & Omit<WorkspaceBrowserInjected, 'hooks'>
  & PropsHooks<WorkspaceBrowserInjected['hooks']>
  & PropsLocale<'workspace'>

/**
 * Picker-private injected share. Pick semantics remain in the owner's onPick
 * callback; this callback creates only the real Host Workspace. A type alias
 * supplies the implicit index signature required by the registry.
 */
export type WorkspacePickerInjected = DirectoryPickingInjected & {
  /** Adopt a picked host directory as a real Workspace before targeting a Session. */
  createWorkspace: (input: WorkspaceCreateRequest) => Promise<WorkspaceView>
}

/**
 * Full picker props: the owner share plus the creation callback and the
 * locale seat. The two picker holes (blank-session hero / New-Session view)
 * share one owner currency, so one composed type serves both registrations.
 */
export type WorkspacePickerProps =
  PropsRuntime<'conversation.hero.workspace'>
  & PropsRenderSlots<'conversation.hero.workspace.directoryFlow'>
  & Omit<WorkspacePickerInjected, 'hooks'>
  & DirectoryPickingHooks
  & PropsLocale<'workspace'>
