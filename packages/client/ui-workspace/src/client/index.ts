/**
 * Workspace plugin, browser half. Two registrations: WorkspaceBrowser fills
 * the sidebar shell's `sidebar.workspaces` hole (the whole browsing region),
 * and WorkspacePicker fills the conversation hero's picker hole
 * (`conversation.hero.workspace` — both hero forms). Both read real Host
 * Workspaces through the global useWorkspaces hook, and each declares its
 * own `single` directory-flow child hole for the composed picker package's
 * client half (see the contract module doc). Export discipline:
 * packages/client/AGENTS.md.
 */
import type { Context } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import type { RemoteHostFacts } from '@qilin-agent/api-remotes/client'
import type { ISessions } from '@qilin-agent/api-session-controller/client'
import type { SessionId } from '@qilin-agent/session/types'
import type {
  IWorkspaces, WorkspaceCommandError, WorkspaceId, WorkspaceSessionDeleteError, WorkspaceSnapshot,
} from '@qilin-agent/api-workspace-controller/client'
import type { RemoteEndpoint } from '@qilin-agent/api-remote-access/client'
import {
  IconArchiveOutlineRegular, IconBranchOutlineRegular, IconCopyOutlineRegular, IconEditOutlineRegular,
  IconPinFillRegular, IconPinOutlineRegular, IconTrashOutlineRegular, IconUnarchiveOutlineRegular, writeClipboard,
} from '@qilin-agent/client-ui-primitives'
import { createSnapshotStore } from '@qilin-agent/client-store'
import type { HostObservable, SnapshotSelectorHook } from '@qilin-agent/client-ui-slots'
// Type-only: pulls the Controller service merges.
import type {} from '@qilin-agent/api-session-controller/client'
import type {} from '@qilin-agent/api-workspace-controller/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@qilin-agent/client-locale/client'
// Type-only: pulls the SlotRegistry service merge (ctx.slots).
import type {} from '@qilin-agent/client-ui-renderer/client'
import type {} from '@qilin-agent/client-ui-layout/client'
// Type-only: pulls the Session root standard-hook merge.
import type {} from '@qilin-agent/client-ui-session/client'
import type {} from '@qilin-agent/client-ui-session-status/client'
import {
  DirectoryFlowSlotName, type EditProjectDialogInjected, type RowToast, type RowToastInjected, type RowToastState,
  type SessionDeleteConfirmInjected, type SessionDeleteConfirmRequest, type SessionRenameRequest,
  type WorkspaceActionRequest, type WorkspaceBrowserInjected, type WorkspacePickerInjected,
} from './contract/slots.ts'
import type {} from '@qilin-agent/client-ui-context-menu/client'
import { registerWorkspaceMenus } from './context-menus.tsx'
import { EditProjectDialog } from './EditProjectDialog.tsx'
import { createWorkspaceShortcutControls, installWorkspaceShortcuts } from './shortcuts.ts'
import { UiWorkspaceService } from './navigation.ts'
import { createWorkspaceViewStore } from './stores.ts'
import { WorkspaceBrowser } from './rows/WorkspaceBrowser.tsx'
import { RowActionToast } from './toast/RowActionToast.tsx'
import { registerToasts } from './toast/register.ts'
import { WorkspacePicker } from './WorkspacePicker.tsx'
import { SessionHeaderMenu } from './SessionHeaderMenu.tsx'
import { SessionDeleteConfirmDialog } from './session-actions/DeleteSession.tsx'
import { MailReadIcon, MailUnreadIcon } from './mail-icons.tsx'
import { en, zh, type WorkspaceKey } from './locales.ts'

export type { MainSelection, StartSessionOptions, UiWorkspace } from './navigation.ts'
export type {
  DirectoryFlowOwnerProps, DirectoryFlowSlotName, DirectoryPickingHooks, DirectoryPickingInjected,
  EditProjectDialogInjected, EditProjectDialogProps, SessionRowScheduleOwnerProps,
  WorkspaceBrowserInjected, WorkspaceBrowserProps, WorkspacePickerInjected, WorkspacePickerProps,
} from './contract/slots.ts'
export type { WorkspaceKey } from './locales.ts'

declare module '@qilin-agent/client-ui-slots' {
  interface GlobalStandardProps {
    /** Selector hook over the pure Workspace Controller snapshot. */
    useWorkspaces: SnapshotSelectorHook<WorkspaceSnapshot>
    /** Whether the current Peer may call `action` on one Workspace resource. */
    useWorkspaceAccess: (workspaceId: WorkspaceId, action: RemoteEndpoint) => boolean
  }

  interface LocaleNamespaceMap {
    /** The workspace browsing region and pick/create flow copy. */
    workspace: WorkspaceKey
  }
}

declare module '@qilin-agent/api-session-controller/client' {
  interface SessionReferenceSourceMap {
    workspaceOperation: unknown
    /** Recently viewed Sessions kept receiving history after leaving the main view. */
    recentViews: unknown
  }
}

/** Workspace plugin runtime configuration. */
export interface Config {
  /** Count of recently viewed Sessions needing no attention kept besides the main-view Session. */
  recentViewLimit?: number
  /** Synced initial pause in milliseconds before repeating an incomplete search. */
  searchRetryMs?: number
  /** Synced upper bound in milliseconds between repeated incomplete-search requests. */
  searchRetryMaxMs?: number
}

/** Validated workspace plugin configuration. */
export const Config: z<Config> = z.object({
  recentViewLimit: z.natural().default(10),
  searchRetryMs: z.natural().min(100).max(60_000).default(2_000),
  searchRetryMaxMs: z.natural().min(100).max(300_000).default(30_000),
})

/** Localized follow-up text for the archive notice. */
export interface ArchiveNotice {
  readonly text: string
  readonly tone: 'success' | 'warning'
}

declare module '@qilin-agent/kylin' {
  interface Events {
    /**
     * Replace the archive notice with a localized follow-up description.
     * @param sessionId - Session whose archive has succeeded.
     * @param next - fallback to the remaining notice providers.
     * @mode waterfall
     */
    'workspace/archive-notice'(sessionId: SessionId, next: () => Promise<ArchiveNotice | undefined>): Promise<ArchiveNotice | undefined>
    /**
     * Report a failed admitted background operation after a successful archive.
     * @param sessionId - Session whose archive remains in effect.
     * @param text - localized failure and recovery guidance.
     * @mode emit
     */
    'workspace/archive-followup-failed'(sessionId: SessionId, text: string): void
    /**
     * Clear a follow-up announcement when its background operation ended without acting.
     * @param sessionId - Session whose archive remains in effect.
     * @mode emit
     */
    'workspace/archive-followup-settled'(sessionId: SessionId): void
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'workspace'

/**
 * Required services (cordis fiber inject). The target slots are declared by
 * the ui-sidebar / ui-conversation applies, whose activation order relative
 * to this one is NOT constrained: qilin.client.inject edges are informational
 * (loading/prefetch metadata, never apply sequencing) and neither owner
 * provides a waitable service. apply therefore depends on each slot
 * declaration through `slots.inject()` instead of assuming order.
 */
export const inject = [
  'contextMenus',
  'slots', 'sessions', 'workspaces', 'locale', 'remote', 'remote:directoryPicker',
  'layout', 'shortcuts', 'remoteAccess',
  'uiSession', 'uiSession:sessionStatus',
]

/**
 * Register the browser and picker once their slot declarations are on the
 * ledger. Inject factories return plain callbacks; data reads use the
 * framework's global hooks.
 * @param ctx - client root context.
 * @param config - validated navigation configuration.
 */
export function apply(ctx: Context, config: Config = Config({})): void {
  const sessions = ctx.get('sessions') as ISessions
  const workspaces = ctx.get('workspaces') as IWorkspaces
  // One viewing-store instance: the browser declares the handle and the
  // UiWorkspace service writes pin order through the same instance the
  // renderer hands the browser.
  const viewHandle = createWorkspaceViewStore()
  const viewInstance = viewHandle.create()
  const viewStore: typeof viewHandle = { ...viewHandle, create: () => viewInstance }
  const rowToast = createSnapshotStore<RowToastState | null>(null)
  // Menu-originated dialog requests cross from the apply world into the
  // browser component, which owns the dialogs and settles each request.
  const sessionRenameRequest = createSnapshotStore<SessionRenameRequest | null>(null)
  const workspaceActionRequest = createSnapshotStore<WorkspaceActionRequest | null>(null)
  let toastSeq = 0
  const notify = (toast: RowToast): void => { rowToast.set({ ...toast, seq: ++toastSeq }) }
  const recentViewLimit = createSnapshotStore<number | undefined>(config.recentViewLimit)
  // The Edit workspace dialog answers one request at a time; a later request replaces an open one.
  const editProjectRequest = createSnapshotStore<WorkspaceId | null>(null)
  const requestProjectEdit = (workspaceId: WorkspaceId): void => {
    if (!ctx.remoteAccess.source('workspace', workspaceId, 'workspace/rename').getSnapshot()) return
    editProjectRequest.set(workspaceId)
  }
  const uiWorkspace = new UiWorkspaceService(
    ctx, ctx.remote.directoryPicker, workspaces, sessions, viewInstance.actions, notify, recentViewLimit, requestProjectEdit)
  const deleteRequest = createSnapshotStore<SessionDeleteConfirmRequest | null>(null)
  const requestSessionDelete = (sessionId: SessionId): void => {
    const summary = sessions.list.getSnapshot().byId[sessionId]
    deleteRequest.set({
      sessionId,
      title: summary?.displayTitle.trim() ?? '',
      blank: summary?.blank ?? false,
      sideConversation: summary?.origin === 'side',
    })
  }
  // Deletion asks first because it cannot be undone. The dialog closes as soon
  // as it starts, the Session disappears while the Host deletes it, and a
  // notice reports the outcome; a Session already gone reads as deleted.
  const deleteSessionAndReport = (sessionId: SessionId): void => {
    uiWorkspace.deleteSession(sessionId).then(() => { notify({ kind: 'sessionDeleted' }) }).catch((reason: unknown) => {
      // Client plugin bundles do not share error-class identity, so the check goes by name.
      const code = reason instanceof Error && reason.name === 'WorkspaceSessionDeleteError'
        ? (reason as WorkspaceSessionDeleteError).rpcError.code
        : undefined
      if (code === 'session/not-found') {
        notify({ kind: 'sessionDeleted' })
        return
      }
      if (code === 'workspace/session-delete-busy') {
        notify({ kind: 'sessionDeleteBusy' })
        return
      }
      console.warn('session delete rejected:', reason)
      notify({ kind: 'sessionDeleteFailed' })
    })
  }
  ctx.slots.provideRoot({
    hooks: { workspaces: workspaces.list },
    keyedHooks: {
      workspaceAccess: (workspaceId, action) => action === undefined
        ? undefined
        : ctx.remoteAccess.source('workspace', workspaceId, action as RemoteEndpoint),
    },
  })
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-workspace: dictionaries')
  const shortcutControls = createWorkspaceShortcutControls()

  /** Fixed plugin-Config value as a never-changing observable source. */
  function constantObservable<T>(value: T): HostObservable<T> {
    return {
      getSnapshot: () => value,
      subscribe: () => () => {},
    }
  }

  const searchSessions: WorkspaceBrowserInjected['searchSessions'] = (request, signal) =>
    sessions.searchStream(request, signal)

  // Stable per-surface occupancy sources (the renderer's hook cache keys by
  // source identity): true while the surface's directory-flow hole is filled.
  const flowSource = (hole: DirectoryFlowSlotName): HostObservable<boolean> => ({
    getSnapshot: () => ctx.slots.entries(hole).length > 0,
    subscribe: listener => ctx.slots.subscribe(hole, listener),
  })
  const browserFlowSource = flowSource('sidebar.workspaces.directoryFlow')
  // The header renders its action list, and makes room for it, only while the list holds an entry.
  const headerActionCount: HostObservable<number> = {
    getSnapshot: () => ctx.slots.entries('sidebar.workspaces.header.action').length,
    subscribe: listener => ctx.slots.subscribe('sidebar.workspaces.header.action', listener),
  }
  const hostInfo: HostObservable<RemoteHostFacts> = {
    getSnapshot: () => ctx.remote.$host,
    subscribe: listener => ctx.on('connection/reset', listener),
  }
  const pickerFlowSource = flowSource('conversation.hero.workspace.directoryFlow')
  const dialogsFlowSource = flowSource('workspace.dialogs.directoryFlow')
  const openSession: WorkspaceBrowserInjected['open'] = (sessionId) => {
    uiWorkspace.openSession(sessionId)
  }
  /** Announce an archived Session through the follow-up waterfall; the default has no follow-up. */
  const announceArchive = async (sessionId: SessionId): Promise<void> => {
    try {
      await ctx.waterfall('workspace/archive-notice', sessionId, () => Promise.resolve(undefined))
    } catch (error) {
      console.warn('session archive notice unavailable:', error)
    }
  }
  const t = ctx.locale.bind(NS)
  const reportFailure = (key: WorkspaceKey): void => { ctx.contextMenus.notify(t(key), false) }
  /** Pin or unpin a Workspace, reporting the five-pin limit and other refusals through the notice channel. */
  const setWorkspacePinned = async (workspaceId: WorkspaceId, pinned: boolean): Promise<void> => {
    try {
      if (pinned) await uiWorkspace.pinWorkspace(workspaceId)
      else await uiWorkspace.unpinWorkspace(workspaceId)
    } catch (reason) {
      const code = reason instanceof Error && reason.name === 'WorkspaceCommandError'
        ? (reason as WorkspaceCommandError).rpcError.code
        : undefined
      reportFailure(code === 'workspace/pin-limit' ? 'notice.pinLimit' : pinned ? 'notice.pinFailed' : 'notice.unpinFailed')
      throw reason
    }
  }
  const archiveAllSessions = (workspaceId: WorkspaceId): void => {
    const snapshot = workspaces.list.getSnapshot()
    const archived = new Set(snapshot.archivedSessionIds)
    const pending = (snapshot.items.find(row => row.workspaceId === workspaceId)?.sessionIds ?? [])
      .filter(sessionId => !archived.has(sessionId))
    if (pending.length === 0) return
    void (async () => {
      let done = 0
      let failed = 0
      for (const sessionId of pending) {
        try {
          await uiWorkspace.archiveSession(sessionId)
          await announceArchive(sessionId)
          done += 1
        } catch (error: unknown) {
          failed += 1
          console.warn('workspace sessions archive rejected:', error)
        }
      }
      if (failed === 0) ctx.contextMenus.notify(t('notice.archiveAllDone', { n: done }), true)
      else if (done === 0) reportFailure('notice.archiveAllFailed')
      else ctx.contextMenus.notify(t('notice.archiveAllPartial', { n: done, failed }), false)
    })()
  }
  const browserInjected = (): WorkspaceBrowserInjected => ({
    // Explicit group actions keep their target; unscoped New Session inherits
    // the current Session Workspace before the recent-Workspace fallback.
    startSession: (workspaceId) => { uiWorkspace.startSession(workspaceId) },
    open: openSession,
    searchSessions,
    searchResultLimit: sessions.searchResultLimit,
    renameSession: async (sessionId, title) => {
      const result = await sessions.using(
        sessionId,
        { source: 'workspaceOperation' },
        reference => reference.binding.session.rename(title),
      )
      if (!result.ok) throw new Error(result.error.message)
    },
    forkSession: (sessionId) => {
      uiWorkspace.forkSession(sessionId)
        .catch(() => {
          // Fork or child-rename failure keeps the current selection.
        })
    },
    requestProjectEdit: (workspaceId) => { requestProjectEdit(workspaceId) },
    deleteWorkspace: async (workspaceId) => { await workspaces.delete(workspaceId) },
    insertWorkspaceBefore: async (workspaceId, beforeWorkspaceId) => {
      await workspaces.insertBefore(workspaceId, beforeWorkspaceId)
    },
    archiveSession: async (sessionId) => {
      await uiWorkspace.archiveSession(sessionId)
      await announceArchive(sessionId)
    },
    unarchiveSession: async (sessionId) => { await uiWorkspace.unarchiveSession(sessionId) },
    archiveAllSessions,
    markSession: (sessionId, unread) => {
      void ctx.uiSession.sessionStatus.mark(sessionId, unread).catch(() => { reportFailure('notice.readFailed') })
    },
    // A pin failure surfaces as a rejected promise: the row's own action
    // reports it, and nothing else on the surface moves.
    pinSession: sessionId => uiWorkspace.pinSession(sessionId),
    unpinSession: sessionId => uiWorkspace.unpinSession(sessionId),
    pinWorkspace: workspaceId => setWorkspacePinned(workspaceId, true),
    unpinWorkspace: workspaceId => setWorkspacePinned(workspaceId, false),
    createWorkspace: input => workspaces.create(input),
    requestSearch: shortcutControls.search,
    requestAddWorkspace: shortcutControls.add,
    closeAddWorkspace: shortcutControls.closeAdd,
    closeRenameRequest: shortcutControls.closeRename,
    setDirectoryBusy: shortcutControls.directoryBusy,
    copySessionId: async (sessionId) => {
      const copied = await writeClipboard(sessionId)
      notify({ kind: copied ? 'sessionIdCopied' : 'sessionIdCopyFailed' })
    },
    settleSessionRename: () => { sessionRenameRequest.set(null) },
    settleWorkspaceAction: () => { workspaceActionRequest.set(null) },
    requestSessionDelete,
    hooks: {
      directoryFlow: browserFlowSource, hostInfo, workspaceShortcuts: shortcutControls.state,
      headerActionCount,
      shortcuts: ctx.shortcuts.catalog,
      sessionRenameRequest, workspaceActionRequest,
      // The plugin Config is fixed for one activation, so the synced retry
      // pauses are constant observables; reactivation publishes new ones.
      searchRetryMs: constantObservable(config.searchRetryMs),
      searchRetryMaxMs: constantObservable(config.searchRetryMaxMs),
    },
  })
  installWorkspaceShortcuts(ctx, uiWorkspace, shortcutControls, (sessionId) => {
    void uiWorkspace.archiveSession(sessionId).then(() => announceArchive(sessionId))
  })
  ctx.slots.inject('contextMenu.icon', function* () {
    for (const [key, Icon] of Object.entries({
      'workspace.rename': IconEditOutlineRegular, 'workspace.delete': IconTrashOutlineRegular,
      'workspace.pin': IconPinOutlineRegular, 'workspace.unpin': IconPinFillRegular,
      'workspace.archive': IconArchiveOutlineRegular, 'workspace.unarchive': IconUnarchiveOutlineRegular,
      'workspace.fork': IconBranchOutlineRegular, 'workspace.copy': IconCopyOutlineRegular,
      'workspace.markRead': MailReadIcon, 'workspace.markUnread': MailUnreadIcon,
    })) yield ctx.slots.register({ name: 'contextMenu.icon', key }, Icon)
  })
  registerWorkspaceMenus(ctx, {
    pin: (sessionId) => { void uiWorkspace.pinSession(sessionId).catch(() => {}) },
    unpin: (sessionId) => { void uiWorkspace.unpinSession(sessionId).catch(() => {}) },
    pinWorkspace: (workspaceId) => { void setWorkspacePinned(workspaceId, true).catch(() => {}) },
    unpinWorkspace: (workspaceId) => { void setWorkspacePinned(workspaceId, false).catch(() => {}) },
    requestSessionRename: (sessionId, currentTitle) => {
      sessionRenameRequest.set({ sessionId, currentTitle })
    },
    fork: (sessionId) => { browserInjected().forkSession(sessionId) },
    copySessionId: (sessionId) => { void browserInjected().copySessionId(sessionId) },
    archive: (sessionId) => {
      void browserInjected().archiveSession(sessionId).catch(() => { reportFailure('notice.archiveFailed') })
    },
    unarchive: (sessionId) => {
      void uiWorkspace.unarchiveSession(sessionId).catch(() => { reportFailure('notice.archiveFailed') })
    },
    requestSessionDelete,
    markSession: (sessionId, unread) => {
      void ctx.uiSession.sessionStatus.mark(sessionId, unread).catch(() => { reportFailure('notice.readFailed') })
    },
    archiveAllSessions,
    requestProjectEdit,
    requestWorkspaceDelete: (workspaceId, currentTitle) => {
      // Menu actions are re-checked here: the stored title is what the dialog names.
      const workspace = workspaces.list.getSnapshot().items.find(row => row.workspaceId === workspaceId)
      if (workspace === undefined) return
      workspaceActionRequest.set({ action: 'delete', workspaceId, currentTitle })
    },
  })
  registerToasts(ctx)
  const rowToastInjected = (): Pick<RowToastInjected, 'hooks' | 'dismissToast'> => ({
    hooks: { toast: rowToast },
    dismissToast: () => { rowToast.set(null) },
  })
  const pickerInjected = (): WorkspacePickerInjected => ({
    createWorkspace: input => workspaces.create(input),
    hooks: { directoryFlow: pickerFlowSource },
  })
  // Each registration declares its directory-flow child in the same call;
  // slot injection follows both the owner and declaration HMR lifetimes.
  ctx.slots.inject('sidebar.workspaces', () => ctx.slots.register(
    {
      name: 'sidebar.workspaces',
      children: {
        'sidebar.workspaces.directoryFlow': { kind: 'single', scope: 'root' },
        'sidebar.workspaces.header.action': { kind: 'list', scope: 'root' },
        'sidebar.session.row.leading': { kind: 'list', scope: 'root' },
        'sidebar.session.row.trailing': { kind: 'list', scope: 'root', inline: true },
        'sidebar.session.row.hover': { kind: 'list', scope: 'root' },
      },
      store: viewStore,
      inject: browserInjected,
      locale: NS,
    },
    WorkspaceBrowser,
  ))
  ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
    name: 'conversation.session.header.utilities',
    id: 'session-menu',
    order: 100,
    locale: NS,
    inject: sessionId => ({
      open: (point: { readonly x: number; readonly y: number }) => {
        ctx.contextMenus.open({ kind: 'sessionHeader', value: { sessionId } }, point)
      },
    }),
  }, SessionHeaderMenu))
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'workspace.row-toast', inject: rowToastInjected,
    children: { 'workspace.toast': { kind: 'keyed', scope: 'root' } },
  }, RowActionToast))
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'workspace.session-delete', locale: NS,
    inject: (): SessionDeleteConfirmInjected => ({
      hooks: { deleteRequest },
      settleSessionDelete: () => { deleteRequest.set(null) },
      deleteSession: deleteSessionAndReport,
    }),
  }, SessionDeleteConfirmDialog))
  const editProjectInjected = (): EditProjectDialogInjected => ({
    hooks: {
      editProjectRequest, directoryFlow: dialogsFlowSource, hostInfo,
      environments: workspaces.environments, unavailableDirectories: workspaces.unavailableDirectories,
    },
    settleEditProject: () => { editProjectRequest.set(null) },
    checkFolders: (resources) => { void workspaces.checkResources(resources) },
    insideInstallationDirectory: path => workspaces.insideInstallationDirectory(path),
    saveProject: async ({ workspaceId, defaultEnvironmentId }, change) => {
      if (change.title !== undefined) await workspaces.rename(workspaceId, change.title)
      if (change.resources === undefined) return
      if (change.acceptInstallationDirectory === true) {
        await workspaces.updateEnvironment(defaultEnvironmentId, change.resources, { acceptInstallationDirectory: true })
      } else await workspaces.updateEnvironment(defaultEnvironmentId, change.resources)
      // A blank Session stays in the folder it was created in, so the New Session page moves to the main folder.
      uiWorkspace.realignBlank(workspaceId)
    },
  })
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'workspace.edit-project', locale: NS, inject: editProjectInjected,
    children: { 'workspace.dialogs.directoryFlow': { kind: 'single', scope: 'root' } },
  }, EditProjectDialog))
  ctx.slots.inject('conversation.hero.workspace', () => ctx.slots.register(
    {
      name: 'conversation.hero.workspace',
      children: { 'conversation.hero.workspace.directoryFlow': { kind: 'single', scope: 'root' } },
      inject: pickerInjected,
      locale: NS,
    },
    WorkspacePicker,
  ))

}
