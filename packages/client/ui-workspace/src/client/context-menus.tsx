/** Structured Session and Workspace actions over the workspace owner's existing callbacks. */
import type { Context } from '@qilin-agent/kylin'
import type {} from '@qilin-agent/client-ui-context-menu/client'
import type {} from '@qilin-agent/client-locale/client'
import type {} from '@qilin-agent/client-ui-session-status/client'
import type { WorkspaceId } from '@qilin-agent/api-workspace-controller/client'
import type { ShortcutCommandId } from '@qilin-agent/client-shortcuts/client'
import type { SessionId } from '@qilin-agent/session/types'

/** The callbacks the browser already runs for its own row menus. */
export interface WorkspaceMenuActions {
  /** Pin a Session ahead of unpinned rows. */
  pin: (sessionId: SessionId) => void
  /** Drop one Session's pin. */
  unpin: (sessionId: SessionId) => void
  /** Open the browser-owned Session rename dialog. */
  requestSessionRename: (sessionId: SessionId, currentTitle: string) => void
  /** Fork a Session at its last completed turn. */
  fork: (sessionId: SessionId) => void
  /** Copy a Session's complete id and report the outcome. */
  copySessionId: (sessionId: SessionId) => void
  /** Archive a Session into the registry-global set. */
  archive: (sessionId: SessionId) => void
  /** Restore an archived Session. */
  unarchive: (sessionId: SessionId) => void
  /** Ask for the permanent-delete confirmation of one Session. */
  requestSessionDelete: (sessionId: SessionId) => void
  /** Mark one Session read or unread through the Host reading record. */
  markSession: (sessionId: SessionId, unread: boolean) => void
  /** Archive every unarchived Session of one Workspace. */
  archiveAllSessions: (workspaceId: WorkspaceId) => void
  /** Ask for the Edit workspace dialog of one Workspace. */
  requestProjectEdit: (workspaceId: WorkspaceId) => void
  /** Pin a Workspace above the ordinary project list. */
  pinWorkspace: (workspaceId: WorkspaceId) => void
  /** Drop a Workspace's pin. */
  unpinWorkspace: (workspaceId: WorkspaceId) => void
  /** Open the browser-owned Workspace delete dialog. */
  requestWorkspaceDelete: (workspaceId: WorkspaceId, currentTitle: string) => void
}

/**
 * Register the built-in Session and Workspace actions on the shared menu.
 * @param ctx - workspace plugin context owning menus, membership, and locale.
 * @param actions - shared row callbacks; execution always uses the captured object.
 */
export function registerWorkspaceMenus(ctx: Context, actions: WorkspaceMenuActions): void {
  const t = ctx.locale.bind('workspace')
  const state = () => ctx.workspaces.list.getSnapshot()
  const archived = (sessionId: SessionId): boolean => state().archivedSessionIds.includes(sessionId)

  ctx.effect(() => ctx.contextMenus.register({
    id: 'workspace.session.pin', target: 'session', order: 100,
    observe: () => [ctx.workspaces.list, ctx.locale],
    resolve: ({ sessionId }) => {
      if (archived(sessionId)) return []
      const pinned = state().pinnedSessionIds.includes(sessionId)
      return [{
        id: 'pin', label: t(pinned ? 'menu.unpinSession' : 'menu.pinSession'),
        icon: { key: pinned ? 'workspace.unpin' : 'workspace.pin' },
        run: () => { (pinned ? actions.unpin : actions.pin)(sessionId) },
      }]
    },
  }), 'ui-workspace: pin menu')

  ctx.effect(() => ctx.contextMenus.register({
    id: 'workspace.session.rename', target: 'session', order: 200,
    resolve: ({ sessionId, displayTitle }) => [{
      id: 'rename', label: t('rename'), icon: { key: 'workspace.rename' }, commandId: 'session.rename' as ShortcutCommandId,
      run: () => { actions.requestSessionRename(sessionId, displayTitle) },
    }],
  }), 'ui-workspace: rename menu')

  ctx.effect(() => ctx.contextMenus.register({
    id: 'workspace.session.read', target: 'session', order: 250,
    observe: () => [ctx.workspaces.list, ctx.locale, ctx.uiSession.sessionStatus, ctx.uiSession.sessionStatus.readingReady],
    resolve: ({ sessionId }) => {
      if (archived(sessionId)) return []
      const status = ctx.uiSession.sessionStatus
      const unread = status.getSnapshot().get(sessionId)?.completionUnread === true
      return [{
        id: 'mark', label: t(unread ? 'menu.markRead' : 'menu.markUnread'),
        icon: { key: unread ? 'workspace.markRead' : 'workspace.markUnread' },
        commandId: 'session.toggleRead' as ShortcutCommandId,
        disabled: !status.readingReady.getSnapshot(),
        run: () => { actions.markSession(sessionId, !unread) },
      }]
    },
  }), 'ui-workspace: reading menu')

  ctx.effect(() => ctx.contextMenus.register({
    id: 'workspace.session.fork', target: 'session', order: 300,
    resolve: ({ sessionId }) => [{
      id: 'fork', label: t('menu.fork'), icon: { key: 'workspace.fork' }, commandId: 'session.fork' as ShortcutCommandId,
      run: () => { actions.fork(sessionId) },
    }],
  }), 'ui-workspace: fork menu')

  ctx.effect(() => ctx.contextMenus.register({
    id: 'workspace.session.id', target: 'session', order: 450,
    resolve: ({ sessionId }) => [{
      id: 'copy', label: t('menu.sessionId'), icon: { key: 'workspace.copy' }, separatorBefore: true,
      run: () => { actions.copySessionId(sessionId) },
    }],
  }), 'ui-workspace: Session id menu')

  ctx.effect(() => ctx.contextMenus.register({
    id: 'workspace.session.archive', target: 'session', order: 600,
    observe: () => [ctx.workspaces.list, ctx.locale],
    resolve: ({ sessionId }) => {
      const restoring = archived(sessionId)
      return [{
        id: 'archive', label: t(restoring ? 'menu.unarchiveSession' : 'menu.archiveSession'),
        icon: { key: restoring ? 'workspace.unarchive' : 'workspace.archive' },
        separatorBefore: true, afterContent: true,
        ...restoring ? {} : { commandId: 'session.archive' as ShortcutCommandId },
        run: () => { (restoring ? actions.unarchive : actions.archive)(sessionId) },
      }]
    },
  }), 'ui-workspace: archive menu')

  // Same group as archive, after it; offered only where the Host's Session
  // storage supports deletion and the current Peer may call it.
  ctx.effect(() => ctx.contextMenus.register({
    id: 'workspace.session.delete', target: 'session', order: 700,
    resolve: ({ sessionId }) => {
      if (!state().capabilities.sessionDelete) return []
      if (!ctx.remoteAccess.source('session', sessionId, 'workspace/deleteSession').getSnapshot()) return []
      return [{
        id: 'delete', label: t('menu.deleteSession'), icon: { key: 'workspace.delete' },
        danger: true, afterContent: true,
        run: () => { actions.requestSessionDelete(sessionId) },
      }]
    },
  }), 'ui-workspace: session delete menu')

  ctx.effect(() => ctx.contextMenus.register({
    id: 'workspace.session.header.id', target: 'sessionHeader', order: 200,
    resolve: ({ sessionId }) => [{
      id: 'copy', label: t('menu.sessionId'), icon: { key: 'workspace.copy' },
      run: () => { actions.copySessionId(sessionId) },
    }],
  }), 'ui-workspace: header Session id menu')

  ctx.effect(() => ctx.contextMenus.register({
    id: 'workspace.edit', target: 'workspace', order: 100,
    resolve: ({ workspaceId }) => ctx.remoteAccess.source('workspace', workspaceId, 'workspace/rename').getSnapshot()
      ? [{ id: 'edit', label: t('project.edit'), icon: { key: 'workspace.rename' }, run: () => { actions.requestProjectEdit(workspaceId) } }]
      : [],
  }), 'ui-workspace: Workspace edit menu')

  ctx.effect(() => ctx.contextMenus.register({
    id: 'workspace.pin', target: 'workspace', order: 150,
    observe: () => [ctx.workspaces.list, ctx.locale],
    resolve: ({ workspaceId }) => {
      const workspace = state().items.find(row => row.workspaceId === workspaceId)
      if (workspace === undefined) return []
      return [{
        id: 'pin', label: t(workspace.pinned ? 'menu.unpinWorkspace' : 'menu.pinWorkspace'),
        icon: { key: workspace.pinned ? 'workspace.unpin' : 'workspace.pin' },
        run: () => { (workspace.pinned ? actions.unpinWorkspace : actions.pinWorkspace)(workspaceId) },
      }]
    },
  }), 'ui-workspace: Workspace pin menu')

  ctx.effect(() => ctx.contextMenus.register({
    id: 'workspace.archiveAllSessions', target: 'workspace', order: 250,
    observe: () => [ctx.workspaces.list, ctx.locale],
    resolve: ({ workspaceId }) => {
      const snapshot = state()
      const archivedIds = new Set(snapshot.archivedSessionIds)
      const members = snapshot.items.find(row => row.workspaceId === workspaceId)?.sessionIds ?? []
      return [{
        id: 'archiveAllSessions', label: t('menu.archiveAllSessions'), icon: { key: 'workspace.archive' },
        disabled: members.every(id => archivedIds.has(id)),
        run: () => { actions.archiveAllSessions(workspaceId) },
      }]
    },
  }), 'ui-workspace: archive all sessions menu')

  ctx.effect(() => ctx.contextMenus.register({
    id: 'workspace.delete', target: 'workspace', order: 300,
    resolve: ({ workspaceId, displayTitle }) => [{
      id: 'delete', label: t('delete.workspace'), icon: { key: 'workspace.delete' }, danger: true, separatorBefore: true,
      run: () => { actions.requestWorkspaceDelete(workspaceId, displayTitle) },
    }],
  }), 'ui-workspace: Workspace delete menu')
}
