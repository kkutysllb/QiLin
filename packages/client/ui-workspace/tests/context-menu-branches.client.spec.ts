// @vitest-environment jsdom
/** Branch coverage for the built-in Session and Workspace menu contributions. */
import { createElement } from 'react'
import { Context } from '@qilin-agent/kylin'
import { createSnapshotStore } from '@qilin-agent/client-store'
import { makeTranslate } from '@qilin-agent/client-test-runtime'
import { zh as commonZh } from '@qilin-agent/client-locale/src/locales/zh.ts'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { GroupNode } from '../src/client/tree.ts'
import { ProjectRowItem } from '../src/client/rows/Rows.tsx'
import { MenuRegistry } from '@qilin-agent/client-ui-context-menu/src/client/registry.ts'
import { LocaleRuntime } from '@qilin-agent/client-locale/client'
import { SessionId } from '@qilin-agent/session/types'
import { afterEach, expect, it, vi } from 'vitest'
import type { WorkspaceId, WorkspaceSnapshot, WorkspaceView } from '@qilin-agent/api-workspace-controller/client'
import { en, zh } from '../src/client/locales.ts'
import { registerWorkspaceMenus, type WorkspaceMenuActions } from '../src/client/context-menus.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

/** The row seat's dictionary chain, as the browser root passes it. */
const rowT = makeTranslate(zh, commonZh) as never

interface MenuAction {
  readonly id: string
  readonly label: string
  readonly icon: { readonly key: string }
  readonly commandId?: string
  readonly danger?: boolean
  readonly separatorBefore?: boolean
  readonly afterContent?: boolean
  readonly disabled?: boolean
  readonly run?: () => void
}

type Actions = readonly MenuAction[]

interface Contribution {
  readonly id: string
  readonly target: string
  readonly resolve: (target: Record<string, unknown>, signal: AbortSignal) => Actions
}

async function bench(over: { pinned?: readonly string[] } = {}) {
  const ctx = new Context()
  const contributions: Contribution[] = []
  const failed = vi.fn()
  const registry = new MenuRegistry(failed)
  ctx.provide('contextMenus', {
    register: (contribution: Contribution) => {
      contributions.push(contribution)
      const remove = registry.register(contribution as never)
      return () => { remove(); contributions.splice(contributions.indexOf(contribution), 1) }
    },
    notify: vi.fn(),
  } as never)
  const list = createSnapshotStore<WorkspaceSnapshot>({
    items: [], archivedSessionIds: [], pinnedSessionIds: [...over.pinned ?? []].map(id => SessionId(id)),
    deletingSessionIds: [], capabilities: { sessionDelete: true },
    state: 'idle', phase: 'ready', error: null,
  })
  ctx.provide('workspaces', { list } as never)
  ctx.provide('remoteAccess', { source: () => ({ getSnapshot: () => true }) } as never)
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('en')
  ctx.provide('locale', locale)
  ctx.locale.register('workspace', { zh, en })
  const status = new Map<string, { readonly completionUnread: boolean }>()
  const sessionStatus = {
    getSnapshot: () => status,
    subscribe: () => () => {},
    readingReady: { getSnapshot: () => true, subscribe: () => () => {} },
  }
  ctx.provide('uiSession', { sessionStatus } as never)
  const actions: WorkspaceMenuActions = {
    pin: vi.fn(),
    unpin: vi.fn(),
    requestSessionRename: vi.fn(),
    fork: vi.fn(),
    copySessionId: vi.fn(),
    archive: vi.fn(),
    unarchive: vi.fn(),
    markSession: vi.fn(),
    archiveAllSessions: vi.fn(),
    requestProjectEdit: vi.fn(),
    pinWorkspace: vi.fn(),
    unpinWorkspace: vi.fn(),
    requestWorkspaceDelete: vi.fn(),
    requestSessionDelete: vi.fn(),
  }
  const fiber = ctx.use({ name: 'workspace-menus', apply: (child) => {
    registerWorkspaceMenus(child, actions)
  } })
  await fiber
  const contribution = (id: string): Contribution => {
    const found = contributions.find(entry => entry.id === id)
    if (found === undefined) throw new Error('missing contribution ' + id)
    return found
  }
  const resolve = (id: string, target: Record<string, unknown> = { sessionId: SessionId('s1'), displayTitle: 'Title' }): Actions =>
    contribution(id).resolve(target, new AbortController().signal)
  const byId = (actions: Actions, id: string): MenuAction => {
    const found = actions.find(action => action.id === id)
    if (found === undefined) throw new Error('missing action ' + id)
    return found
  }
  return { ctx, fiber, contributions, failed, registry, list, status, actions, resolve, byId }
}

it('pins and unpins the clicked Session through the row callbacks', async () => {
  const b = await bench()
  try {
    const [pin] = b.resolve('workspace.session.pin')
    expect(pin).toMatchObject({ id: 'pin', label: 'Pin session', icon: { key: 'workspace.pin' } })
    pin?.run?.()
    expect(b.actions.pin).toHaveBeenCalledWith(SessionId('s1'))
    expect(b.actions.unpin).not.toHaveBeenCalled()

    const pinned = await bench({ pinned: ['s1'] })
    try {
      const [unpin] = pinned.resolve('workspace.session.pin')
      expect(unpin).toMatchObject({ id: 'pin', label: 'Unpin session', icon: { key: 'workspace.unpin' } })
      unpin?.run?.()
      expect(pinned.actions.unpin).toHaveBeenCalledWith(SessionId('s1'))
      expect(pinned.failed).not.toHaveBeenCalled()
    } finally { await pinned.fiber.dispose() }
  } finally { await b.fiber.dispose() }
})

it('renames, forks, copies the id of, and archives the clicked Session', async () => {
  const b = await bench()
  try {
    const [rename] = b.resolve('workspace.session.rename')
    expect(rename).toMatchObject({ id: 'rename', label: 'Rename', commandId: 'session.rename' })
    rename?.run?.()
    expect(b.actions.requestSessionRename).toHaveBeenCalledWith(SessionId('s1'), 'Title')

    const [fork] = b.resolve('workspace.session.fork')
    expect(fork).toMatchObject({ id: 'fork', label: 'Fork session', commandId: 'session.fork' })
    fork?.run?.()
    expect(b.actions.fork).toHaveBeenCalledWith(SessionId('s1'))

    const [copy] = b.resolve('workspace.session.id')
    expect(copy).toMatchObject({ id: 'copy', label: 'Copy Session ID', separatorBefore: true })
    copy?.run?.()
    expect(b.actions.copySessionId).toHaveBeenCalledWith(SessionId('s1'))

    const [archive] = b.resolve('workspace.session.archive')
    expect(archive).toMatchObject({
      id: 'archive', label: 'Archive session', separatorBefore: true, afterContent: true, commandId: 'session.archive',
    })
    archive?.run?.()
    expect(b.actions.archive).toHaveBeenCalledWith(SessionId('s1'))
  } finally { await b.fiber.dispose() }
})

it('opens the edit dialog, archives all sessions, and deletes the clicked Workspace through the shared menu', async () => {
  const b = await bench()
  try {
    const workspace = { workspaceId: 'ws-1' as WorkspaceId, displayTitle: 'Project' }
    const [edit] = b.resolve('workspace.edit', workspace)
    expect(edit).toMatchObject({ id: 'edit', label: 'Edit workspace…', icon: { key: 'workspace.rename' } })
    edit?.run?.()
    expect(b.actions.requestProjectEdit).toHaveBeenCalledWith('ws-1')
    expect(b.resolve('workspace.pin', workspace)).toEqual([])

    const item = { workspaceId: 'ws-1' as WorkspaceId, defaultEnvironmentId: 'env-1' as WorkspaceView['defaultEnvironmentId'], path: '/projects/one', kind: 'directory' as const, title: 'Project', sessionIds: [SessionId('s1'), SessionId('s2')], pinned: false, createdAt: '', updatedAt: '' }
    b.list.set({ items: [item], archivedSessionIds: [], pinnedSessionIds: [], deletingSessionIds: [], capabilities: { sessionDelete: true }, state: 'idle', phase: 'ready', error: null })
    const [pin] = b.resolve('workspace.pin', workspace)
    expect(pin).toMatchObject({ id: 'pin', label: 'Pin workspace', icon: { key: 'workspace.pin' } })
    pin?.run?.()
    expect(b.actions.pinWorkspace).toHaveBeenCalledWith('ws-1')
    b.list.set({ items: [{ ...item, pinned: true, pinnedAt: '2026-01-02T00:00:00.000Z' }], archivedSessionIds: [], pinnedSessionIds: [], deletingSessionIds: [], capabilities: { sessionDelete: true }, state: 'idle', phase: 'ready', error: null })
    const [unpin] = b.resolve('workspace.pin', workspace)
    expect(unpin).toMatchObject({ id: 'pin', label: 'Unpin workspace', icon: { key: 'workspace.unpin' } })
    unpin?.run?.()
    expect(b.actions.unpinWorkspace).toHaveBeenCalledWith('ws-1')
    const [archiveAll] = b.resolve('workspace.archiveAllSessions', workspace)
    expect(archiveAll).toMatchObject({ id: 'archiveAllSessions', label: 'Archive all sessions', icon: { key: 'workspace.archive' } })
    expect(archiveAll?.disabled).toBe(false)
    archiveAll?.run?.()
    expect(b.actions.archiveAllSessions).toHaveBeenCalledWith('ws-1')

    const [remove] = b.resolve('workspace.delete', workspace)
    expect(remove).toMatchObject({
      id: 'delete', label: 'Delete workspace', icon: { key: 'workspace.delete' }, danger: true, separatorBefore: true,
    })
    remove?.run?.()
    expect(b.actions.requestWorkspaceDelete).toHaveBeenCalledWith('ws-1', 'Project')
  } finally { await b.fiber.dispose() }
})

it('marks a Session read or unread and restores archived Sessions', async () => {
  const b = await bench()
  try {
    b.status.set('s1', { completionUnread: false })
    const [markUnread] = b.resolve('workspace.session.read')
    expect(markUnread).toMatchObject({ id: 'mark', label: 'Mark as unread', icon: { key: 'workspace.markUnread' } })
    markUnread?.run?.()
    expect(b.actions.markSession).toHaveBeenCalledWith(SessionId('s1'), true)

    b.status.set('s1', { completionUnread: true })
    const [markRead] = b.resolve('workspace.session.read')
    expect(markRead).toMatchObject({ id: 'mark', label: 'Mark as read', icon: { key: 'workspace.markRead' } })
    markRead?.run?.()
    expect(b.actions.markSession).toHaveBeenCalledWith(SessionId('s1'), false)

    b.list.set({ items: [], archivedSessionIds: [SessionId('s1')], pinnedSessionIds: [], deletingSessionIds: [], capabilities: { sessionDelete: true }, state: 'idle', phase: 'ready', error: null })
    expect(b.resolve('workspace.session.pin')).toEqual([])
    expect(b.resolve('workspace.session.read')).toEqual([])
    const [archive] = b.resolve('workspace.session.archive')
    expect(archive).toMatchObject({ label: 'Unarchive session', icon: { key: 'workspace.unarchive' } })
    expect(archive?.commandId).toBeUndefined()
    expect(archive?.separatorBefore).toBe(true)
    expect(archive?.afterContent).toBe(true)
    archive?.run?.()
    expect(b.actions.unarchive).toHaveBeenCalledWith(SessionId('s1'))
  } finally { await b.fiber.dispose() }
})

it('offers Copy Session ID in the Session header menu', async () => {
  const b = await bench()
  try {
    const [copy] = b.resolve('workspace.session.header.id', { sessionId: SessionId('s1') })
    expect(copy).toMatchObject({ id: 'copy', label: 'Copy Session ID' })
    copy?.run?.()
    expect(b.actions.copySessionId).toHaveBeenCalledWith(SessionId('s1'))
  } finally { await b.fiber.dispose() }
})

it('refreshes the pin label from the observed workspace snapshot', async () => {
  const b = await bench()
  try {
    const occurrence = b.registry.resolve({ kind: 'session', value: { sessionId: SessionId('s1'), displayTitle: 'Title' } } as never)
    await occurrence.ready
    const label = (): string | undefined => occurrence.source.getSnapshot()
      .find(action => action.id === 'workspace.session.pin/pin')?.label
    expect(label()).toBe('Pin session')
    b.list.set({ items: [], archivedSessionIds: [], pinnedSessionIds: [SessionId('s1')], deletingSessionIds: [], capabilities: { sessionDelete: true }, state: 'idle', phase: 'ready', error: null })
    await vi.waitFor(() => { expect(label()).toBe('Unpin session') })
    // Every contribution shares the one Session occurrence and disposes with it.
    expect(occurrence.source.getSnapshot().map(action => action.id)).toEqual([
      'workspace.session.pin/pin', 'workspace.session.rename/rename', 'workspace.session.read/mark',
      'workspace.session.fork/fork', 'workspace.session.id/copy', 'workspace.session.archive/archive',
      'workspace.session.delete/delete',
    ])
    occurrence.dispose()
    expect(b.failed).not.toHaveBeenCalled()
  } finally { await b.fiber.dispose() }
})
it('leaves a Workspace header toggle to a menu binding that already handled the key', () => {
  const onToggle = vi.fn()
  const onKeyDown = vi.fn((event: { preventDefault: () => void }) => { event.preventDefault() })
  const group: GroupNode = {
    key: 'project', workspaceId: 'project' as WorkspaceId, section: 'directory', cwd: '/projects/project', createdAt: 0, pinned: false, label: 'Project',
    sessionCount: 0, expanded: false, containsCurrent: false, sessions: [],
  }
  render(createElement(ProjectRowItem, {
    group, onToggle, onCreate: vi.fn(), t: rowT,
    menu: () => ({ onKeyDown }),
  } as never))
  fireEvent.keyDown(screen.getByRole('treeitem'), { key: 'Enter' })
  // The shared-menu binding owns the key once it prevents the default.
  expect(onKeyDown).toHaveBeenCalledOnce()
  expect(onToggle).not.toHaveBeenCalled()
})
