// @vitest-environment jsdom
import type { GlobalStandardProps } from '@qilin-agent/client-ui-slots'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { allowAllAccess, bindSnapshotSelector, contextMenuHook, makeTranslate, responsiveHooks, themeHooks } from '@qilin-agent/client-test-runtime'
import type { SessionListState, SessionSummary } from '@qilin-agent/api-session-controller/client'
import type {
  WorkspaceId, WorkspaceSnapshot, WorkspaceView,
} from '@qilin-agent/api-workspace-controller/client'
import type { SessionStatus, SessionStatusSnapshot } from '@qilin-agent/client-ui-session-status/client'
import type { SessionId } from '@qilin-agent/session/types'
import type { MainPanelId } from '@qilin-agent/client-ui-layout/client'
import { zh as commonZh } from '@qilin-agent/client-locale/src/locales/zh.ts'
import type { DirectoryFlowOwnerProps, WorkspaceBrowserProps, WorkspaceHeaderActionOwnerProps } from '../src/client/contract/slots.ts'
import { createSnapshotStore } from '@qilin-agent/client-store'
import type { WorkspaceShortcutState } from '../src/client/shortcuts.ts'
import { createWorkspaceViewStore, FLAT_SESSION_ORDER_KEY } from '../src/client/stores.ts'
import { UNGROUPED_KEY } from '../src/client/tree.ts'
import { WorkspaceBrowser } from '../src/client/rows/WorkspaceBrowser.tsx'
import { zh } from '../src/client/locales.ts'

// Every fixture carries the resource hook the resources plugin merges into GlobalStandardProps.
const useResource = (() => ({ status: 'none' as const, value: undefined, failure: undefined, reload: () => {} })) as GlobalStandardProps['useResource']
const usePanelInfo: GlobalStandardProps['usePanelInfo'] = selector => selector({ activePanelId: null })

afterEach(cleanup)
const scrollIntoView = vi.fn()
beforeEach(() => {
  localStorage.clear()
  createWorkspaceViewStore().create().actions.setOrderBy('manual', {})
  Element.prototype.scrollIntoView = scrollIntoView
  scrollIntoView.mockClear()
})

// The seat's key domain is workspace ∪ common; the stub mirrors the real
// lookup chain (namespace, then common vocabulary, then the key).
const t: WorkspaceBrowserProps['t'] = makeTranslate(zh, commonZh)

const sid = (id: string) => id as SessionId
const wid = (id: string) => id as WorkspaceId
const summary = (id: string, updatedAt: number, overrides: Partial<SessionSummary> = {}): SessionSummary => ({
  id: sid(id), displayTitle: id, running: false, blank: false, updatedAt, ...overrides,
  retainedBy: overrides.retainedBy ?? {},
})
const sessionState = (
  items: readonly SessionSummary[],
  overrides: Partial<SessionListState> & { main?: SessionId } = {},
): SessionListState => {
  const { main, ...stateOverrides } = overrides
  const state: SessionListState = {
    ids: items.map(item => item.id),
    byId: Object.fromEntries(items.map(item => [item.id, item])),
    phase: 'ready',
    projectionsBySession: {},
    ...stateOverrides,
  }
  if (main === undefined) return state
  const row = state.byId[main]
  if (row === undefined) return state
  return {
    ...state,
    byId: { ...state.byId, [main]: { ...row, retainedBy: { ...row.retainedBy, mainView: 1 } } },
  }
}
const workspace = (id: string, sessionIds: string[], title = id, kind: WorkspaceView['kind'] = 'directory'): WorkspaceView => ({
  workspaceId: wid(id),
  defaultEnvironmentId: `env-${id}` as WorkspaceView['defaultEnvironmentId'], path: `/projects/${id}`, kind, title,
  sessionIds: sessionIds.map(sid), pinned: false, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
})
const workspaceState = (
  items: readonly WorkspaceView[],
  archivedSessionIds: readonly SessionId[] = [],
  pinnedSessionIds: readonly SessionId[] = [],
): WorkspaceSnapshot => ({
  items, archivedSessionIds, pinnedSessionIds, deletingSessionIds: [], capabilities: { sessionDelete: true },
  state: 'idle', phase: 'ready', error: null,
})
const noPendingInteraction: SessionStatusSnapshot = new Map()
function hook<T>(snapshot: T) {
  return function select<S>(selector: (state: T) => S): S { return selector(snapshot) }
}

/** jsdom lacks DragEvent — the fireEvent fallback drops clientY, so pin it on the built event. */
function fireDrag(row: HTMLElement, kind: 'dragOver' | 'drop', clientY: number): void {
  const event = kind === 'dragOver' ? createEvent.dragOver(row) : createEvent.drop(row)
  Object.defineProperty(event, 'clientY', { value: clientY })
  Object.defineProperty(event, 'dataTransfer', { value: { effectAllowed: '', dropEffect: '' } })
  fireEvent(row, event)
}

function dragData(): Pick<DataTransfer, 'effectAllowed' | 'dropEffect' | 'setData'> {
  return { effectAllowed: 'uninitialized', dropEffect: 'none', setData: vi.fn() }
}

function mount(overrides: Partial<WorkspaceBrowserProps> = {}) {
  const store = createWorkspaceViewStore().create()
  const shortcutStore = createSnapshotStore<WorkspaceShortcutState>({
    searchRequest: 0, addRequested: false, directoryBusy: false, renameTarget: null,
  })
  const shortcutChannel = {
    requestSearch: (): void => {
      shortcutStore.set({ ...shortcutStore.getSnapshot(), searchRequest: shortcutStore.getSnapshot().searchRequest + 1 })
    },
    requestAddWorkspace: (): void => { shortcutStore.set({ ...shortcutStore.getSnapshot(), addRequested: true }) },
    closeAddWorkspace: (): void => { shortcutStore.set({ ...shortcutStore.getSnapshot(), addRequested: false }) },
    closeRenameRequest: (): void => { shortcutStore.set({ ...shortcutStore.getSnapshot(), renameTarget: null }) },
  }
  const noShortcuts: readonly never[] = []
  const props: WorkspaceBrowserProps = {
    ...themeHooks(),
    ...responsiveHooks(),
    wide: true,
    expandSidebar: vi.fn(),
    useSessions: hook(sessionState([])),
    useSessionStatus: hook(noPendingInteraction),
    useSessionRetainInfo: () => undefined,
    usePanelInfo, useResource, ...allowAllAccess,
    useWorkspaces: hook(workspaceState([])),
    useStore: bindSnapshotSelector(store),
    actions: store.actions,
    startSession: vi.fn(),
    open: vi.fn(),
    searchSessions: vi.fn(pageStream({ items: [], hasMore: false })),
    searchResultLimit: 20,
    renameSession: vi.fn(async () => {}),
    forkSession: vi.fn(),
    requestProjectEdit: vi.fn(),
    deleteWorkspace: vi.fn(async () => {}),
    archiveSession: vi.fn(async () => {}),
    unarchiveSession: vi.fn(async () => {}),
    archiveAllSessions: vi.fn(),
    markSession: vi.fn(),
    copySessionId: vi.fn(async () => {}),
    pinSession: vi.fn(async () => {}),
    unpinSession: vi.fn(async () => {}),
    pinWorkspace: vi.fn(async () => {}),
    unpinWorkspace: vi.fn(async () => {}),
    insertWorkspaceBefore: vi.fn(async () => {}),
    createWorkspace: vi.fn(async () => workspace('created', [])),
    useDirectoryFlow: bindSnapshotSelector({ getSnapshot: () => true, subscribe: () => () => {} }),
    useHeaderActionCount: select => select(0),
    useHostInfo: selector => selector({ home: undefined, isLoopback: true }),
    useWorkspaceShortcuts: bindSnapshotSelector(shortcutStore),
    useShortcuts: bindSnapshotSelector({ getSnapshot: () => noShortcuts, subscribe: () => () => {} }),
    useContextMenu: contextMenuHook(),
    useSearchRetryMs: <S,>(select: (ms: number) => S) => select(2000),
    useSearchRetryMaxMs: <S,>(select: (ms: number) => S) => select(30000),
    useSessionRenameRequest: bindSnapshotSelector({ getSnapshot: () => null, subscribe: () => () => {} }),
    useWorkspaceActionRequest: bindSnapshotSelector({ getSnapshot: () => null, subscribe: () => () => {} }),
    settleSessionRename: vi.fn(),
    settleWorkspaceAction: vi.fn(),
    requestSessionDelete: vi.fn(),
    requestSearch: shortcutChannel.requestSearch,
    requestAddWorkspace: shortcutChannel.requestAddWorkspace,
    closeAddWorkspace: shortcutChannel.closeAddWorkspace,
    closeRenameRequest: shortcutChannel.closeRenameRequest,
    setDirectoryBusy: vi.fn(),
    renderSlot: ((_name: string, owner: { open: boolean }) => (owner.open ? <div data-testid="directory-flow" /> : null)) as never,
    t,
    ...overrides,
  }
  const view = render(<WorkspaceBrowser {...props} />)
  return { view, props, store }
}

/** Re-render with (possibly) changed props — WorkspaceBrowser has no side channel. */
function rerender(b: ReturnType<typeof mount>, overrides: Partial<WorkspaceBrowserProps>) {
  Object.assign(b.props, overrides)
  b.view.rerender(<WorkspaceBrowser {...b.props} />)
}

/** SessionSearchItem-shaped result row helper for stream stubs. */
type StubItem = { sessionId: SessionId; field: 'response'; snippet: string; highlights: [] }

/** Adapt a result page into the streamed searchSessions inject face. */
function streamPage(page: { items: readonly StubItem[]; hasMore: boolean }): WorkspaceBrowserProps['searchSessions'] {
  return () => (async function* () {
    for (const item of page.items) yield { type: 'matches' as const, items: [item] }
    yield { type: 'done' as const, hasMore: page.hasMore, available: true, complete: true }
  })()
}

/** A search stream that fails before its first frame. */
function failStream(error: Error): WorkspaceBrowserProps['searchSessions'] {
  return () => (async function* () { throw error })()
}

function pageStream(page: { items: readonly StubItem[]; hasMore: boolean }): WorkspaceBrowserProps['searchSessions'] {
  return streamPage(page)
}

describe('WorkspaceBrowser', () => {
  const tenWorkspaces = (): WorkspaceView[] => [
    ...Array.from({ length: 10 }, (_, index) => ({
      ...workspace(`w-${index + 1}`, index === 0 ? ['active'] : []),
      updatedAt: `2026-01-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`,
    })),
  ]
  const twelveWorkspaces = (): WorkspaceView[] => [
    ...tenWorkspaces(),
    { ...workspace('w-11', []), updatedAt: '2026-01-11T00:00:00.000Z' },
    { ...workspace('w-12', []), updatedAt: '2026-01-12T00:00:00.000Z' },
  ]

  it('keeps the newest ten workspaces on the first page and folds the rest under More', () => {
    mount({
      useSessions: hook(sessionState([summary('active', Date.parse('2026-03-01T00:00:00.000Z'))])),
      useWorkspaces: hook(workspaceState(twelveWorkspaces())),
    })

    // Session activity outranks the mutation time: w-1 leads the first page.
    expect(screen.getByText('w-1')).toBeTruthy()
    expect(screen.getByText('w-4')).toBeTruthy()
    // The two stale mutation times fold away.
    expect(screen.queryByText('w-2')).toBeNull()
    expect(screen.queryByText('w-3')).toBeNull()
    const more = document.querySelector('[data-row-key="workspaces:more"]') as HTMLElement
    expect(more.getAttribute('aria-expanded')).toBe('false')
    expect(more.textContent).toBe(t('workspaces.more', { n: 2 }))

    fireEvent.click(more)
    expect(screen.getByText('w-2')).toBeTruthy()
    expect(screen.getByText('w-3')).toBeTruthy()
    const less = document.querySelector('[data-row-key="workspaces:less"]') as HTMLElement
    expect(less.getAttribute('aria-expanded')).toBe('true')
    expect(less.textContent).toBe(t('workspaces.less'))

    fireEvent.click(less)
    expect(screen.queryByText('w-2')).toBeNull()
  })

  it('keeps pinned workspaces on the first page and leading even when stale', () => {
    const items = twelveWorkspaces().map(item => item.workspaceId === 'w-2'
      ? { ...item, pinned: true, pinnedAt: '2026-01-02T00:00:00.000Z' }
      : item)
    mount({
      useSessions: hook(sessionState([summary('active', Date.parse('2026-03-01T00:00:00.000Z'))])),
      useWorkspaces: hook(workspaceState(items)),
    })
    expect(screen.getByText('w-2')).toBeTruthy()
    expect(screen.queryByText('w-3')).toBeNull()
    expect(document.querySelectorAll('[data-row-key^="workspace:"]')[0]?.getAttribute('data-row-key'))
      .toBe('workspace:w-2')
    expect(document.querySelector('[data-row-key="workspaces:more"]')?.textContent)
      .toBe(t('workspaces.more', { n: 2 }))
  })

  it('opens pinned Workspaces with their Sessions and separates them from unpinned Workspaces', () => {
    const pinned = { ...workspace('alpha', ['a1'], 'Alpha'), pinned: true, pinnedAt: '2026-01-02T00:00:00.000Z' }
    mount({
      useSessions: hook(sessionState([
        summary('a1', 10, { displayTitle: 'Alpha session' }), summary('b1', 20, { displayTitle: 'Beta session' }),
      ])),
      useWorkspaces: hook(workspaceState([workspace('beta', ['b1'], 'Beta'), pinned])),
    })
    // A pinned Workspace opens by default so its Sessions travel with it.
    expect(screen.getByText('Alpha session')).toBeTruthy()
    expect(screen.queryByText('Beta session')).toBeNull()
    const alpha = document.querySelector('[data-row-key="workspace:alpha"]')!
    const divider = document.querySelector('[data-pinned-divider]')!
    const beta = document.querySelector('[data-row-key="workspace:beta"]')!
    expect(alpha.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(divider.compareDocumentPosition(beta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(divider.getAttribute('role')).toBe('separator')
  })

  it('carries Sessions of a pinned Workspace to the top of the flat list', () => {
    localStorage.clear()
    const preferences = createWorkspaceViewStore().create()
    preferences.actions.setGroupBy('flat')
    localStorage.setItem('qilin.workspace.view.v5', JSON.stringify(preferences.getSnapshot()))
    mount({
      useSessions: hook(sessionState([
        summary('pinned-session', 10, { displayTitle: 'Pinned session' }), summary('other-session', 20, { displayTitle: 'Other session' }),
      ])),
      useWorkspaces: hook(workspaceState([
        workspace('alpha', ['pinned-session'], 'Alpha'),
        { ...workspace('beta', ['other-session'], 'Beta'), pinned: true, pinnedAt: '2026-01-02T00:00:00.000Z' },
      ])),
    })
    const rows = screen.getAllByRole('treeitem').filter(row => row.getAttribute('aria-expanded') === null)
    expect(rows.map(row => row.querySelector('[class*="title"]')?.textContent))
      .toEqual(['Other session', 'Pinned session'])
    // Flat-list ordering follows the Workspace pin without inventing Session-level pins.
    expect(screen.queryByRole('img', { name: '已置顶' })).toBeNull()
  })

  it('remembers the folded tail expanded across mounts', () => {
    const b = mount({ useWorkspaces: hook(workspaceState(twelveWorkspaces())) })
    fireEvent.click(document.querySelector('[data-row-key="workspaces:more"]') as HTMLElement)
    expect(screen.getByText('w-2')).toBeTruthy()
    b.view.unmount()
    mount({ useWorkspaces: hook(workspaceState(twelveWorkspaces())) })
    expect(screen.getByText('w-2')).toBeTruthy()
  })

  it('shows no More row while every workspace fits the first page', () => {
    mount({ useWorkspaces: hook(workspaceState(tenWorkspaces())) })
    expect(document.querySelector('[data-row-key="workspaces:more"]')).toBeNull()
    expect(screen.getByText('w-10')).toBeTruthy()
  })

  it('badges every project with its kind ahead of the icon, keeping the caller order', () => {
    localStorage.clear()
    mount({
      useSessions: hook(sessionState([])),
      useWorkspaces: hook(workspaceState([workspace('plain', []), workspace('repo', [], 'repo', 'repository')])),
    })

    // The summary headings are gone; each row names its own kind instead.
    expect(document.querySelectorAll('[data-workspace-section]')).toHaveLength(0)
    const rows = [...document.querySelectorAll('[data-row-key^="workspace:"]')]
    expect(rows.map(row => row.querySelector('[data-workspace-kind]')?.textContent))
      .toEqual([zh['badge.coding'], zh['badge.ordinary']])
    expect(rows.map(row => row.querySelector('[data-workspace-icon]')?.getAttribute('data-workspace-icon')))
      .toEqual(['repository', 'folder'])
    for (const row of rows) {
      const badge = row.querySelector('[data-workspace-kind]')
      const icon = row.querySelector('[data-workspace-icon]')
      if (badge === null || icon === null) throw new Error('row without its badge or icon')
      expect(badge.compareDocumentPosition(icon) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it.each(['workspace', 'flat', 'ungrouped'] as const)('keeps %s recency independent of arrival order and saved manual positions', (mode) => {
    localStorage.clear()
    const preferences = createWorkspaceViewStore().create()
    preferences.actions.setGroupBy(mode === 'flat' ? 'flat' : 'workspace')
    const account = mode === 'ungrouped' ? UNGROUPED_KEY : 'alpha'
    preferences.actions.setSessionOrder(account, ['older', 'newer'], {})
    preferences.actions.setSessionOrder(UNGROUPED_KEY, ['older', 'newer'], {})
    preferences.actions.setSessionOrder(FLAT_SESSION_ORDER_KEY, ['older', 'newer'], {})
    preferences.actions.setGroupExpanded(account, true)
    preferences.actions.setGroupExpanded(UNGROUPED_KEY, true)
    localStorage.setItem('qilin.workspace.view.v5', JSON.stringify({ ...preferences.getSnapshot(), orderBy: 'updated' }))
    const b = mount({
      useSessions: hook(sessionState([summary('newer', 100)])),
      useWorkspaces: hook(workspaceState(mode === 'ungrouped' ? [] : [workspace(account, ['older', 'newer'])])),
    })
    const names = () => screen.getAllByRole('treeitem')
      .filter(row => row.getAttribute('aria-expanded') === null)
      .map(row => row.textContent?.includes('newer') ? 'newer' : 'older')
    expect(names()).toEqual(['newer'])
    rerender(b, { useSessions: hook(sessionState([summary('older', 20), summary('newer', 100)])) })
    expect(names()).toEqual(['newer', 'older'])
    rerender(b, { useSessions: hook(sessionState([summary('older', 80), summary('newer', 100)])) })
    expect(names()).toEqual(['newer', 'older'])
    rerender(b, { useSessions: hook(sessionState([summary('older', 120), summary('newer', 100)])) })
    expect(names()).toEqual(['older', 'newer'])
    rerender(b, { useSessions: hook(sessionState([summary('older', 80), summary('newer', 100)])) })
    expect(names()).toEqual(['newer', 'older'])
    expect(b.store.getSnapshot().sessionOrderByAccount[account]).toEqual(['older', 'newer'])
    b.view.unmount()
    const restored = mount({
      useSessions: hook(sessionState([summary('older', 80), summary('newer', 100)])),
      useWorkspaces: b.props.useWorkspaces,
    })
    expect(names()).toEqual(['newer', 'older'])
    act(() => { restored.store.actions.setOrderBy('manual', {}) })
    expect(names()).toEqual(['newer', 'older'])
  })

  it.each(['workspace', 'flat', 'ungrouped'] as const)('starts Manual from the current %s order and forgets discarded layouts', (mode) => {
    localStorage.clear()
    const preferences = createWorkspaceViewStore().create()
    preferences.actions.setGroupBy(mode === 'flat' ? 'flat' : 'workspace')
    const account = mode === 'flat' ? FLAT_SESSION_ORDER_KEY : mode === 'ungrouped' ? UNGROUPED_KEY : 'alpha'
    preferences.actions.setGroupExpanded(account, true)
    const b = mount({
      useSessions: hook(sessionState([summary('a', 30), summary('b', 20), summary('c', 10)])),
      useWorkspaces: hook(workspaceState(mode === 'ungrouped' ? [] : [workspace('alpha', ['c', 'a', 'b'])])),
    })
    const names = () => screen.getAllByRole('treeitem').filter(row => row.getAttribute('aria-expanded') === null)
      .map(row => row.querySelector('[class*="title"]')?.textContent)
    const pick = (name: string) => {
      fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
      fireEvent.click(screen.getByRole('menuitem', { name }))
    }
    expect(names()).toEqual(['a', 'b', 'c'])
    pick('手动排序')
    expect(names()).toEqual(['a', 'b', 'c'])
    const source = screen.getByText('c').closest('[role="treeitem"]') as HTMLElement
    const target = screen.getByText('a').closest('[role="treeitem"]') as HTMLElement
    target.getBoundingClientRect = () => ({
      top: 100, bottom: 134, left: 0, right: 200, width: 200, height: 34, x: 0, y: 100, toJSON: () => ({}),
    })
    fireEvent.dragStart(source, { dataTransfer: dragData() })
    fireDrag(target, 'drop', 102)
    expect(names()).toEqual(['c', 'a', 'b'])
    rerender(b, { useSessions: hook(sessionState([summary('a', 30), summary('b', 40), summary('c', 10)])) })
    expect(names()).toEqual(['c', 'a', 'b'])
    b.view.unmount()
    const restored = mount({ useSessions: b.props.useSessions, useWorkspaces: b.props.useWorkspaces })
    expect(names()).toEqual(['c', 'a', 'b'])
    expect(restored.store.getSnapshot().orderBy).toBe('manual')
    pick('最近更新')
    expect(names()).toEqual(['b', 'a', 'c'])
    pick('手动排序')
    expect(names()).toEqual(['b', 'a', 'c'])
  })

  it.each(['workspace', 'flat'] as const)('keeps the provisional blank first and time ties stable in %s recency', (groupBy) => {
    localStorage.clear()
    const preferences = createWorkspaceViewStore().create()
    preferences.actions.setGroupBy(groupBy)
    preferences.actions.setGroupExpanded('alpha', true)
    const b = mount({
      useSessions: hook(sessionState([
        summary('tie-b', 100), summary('blank', 1, { blank: true }), summary('tie-a', 100),
      ], { main: sid('blank') })),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['missing', 'tie-b', 'blank', 'tie-a'])])),
    })
    const rows = () => screen.getAllByRole('treeitem').filter(row => row.getAttribute('aria-expanded') === null)
    expect(rows().map(row => row.textContent)).toEqual([
      expect.stringContaining('新会话'), expect.stringContaining('tie-a'), expect.stringContaining('tie-b'),
    ])
    expect(b.store.getSnapshot().sessionOrderByAccount).toEqual({})
    rerender(b, { useSessions: hook(sessionState([
      summary('tie-b', 100), summary('blank', 1), summary('tie-a', 100),
    ], { main: sid('blank') })) })
    expect(rows().map(row => row.textContent)).toEqual([
      expect.stringContaining('tie-a'), expect.stringContaining('tie-b'), expect.stringContaining('blank'),
    ])
    expect(b.store.getSnapshot().orderBy).toBe('updated')
  })

  it('moves focus into Workspace controls without selecting a Session while a main panel is active', () => {
    const panelInfo = { activePanelId: 'panel-a' as MainPanelId }
    const b = mount({
      usePanelInfo: hook(panelInfo),
      useSessions: hook(sessionState([summary('current', 1)], { main: sid('current') })),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['current'])])),
    })
    fireEvent.click(screen.getByText('alpha'))
    const current = screen.getByText('current').closest('[role="treeitem"]')
    expect(current?.getAttribute('aria-selected')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: '搜索会话' }))
    const input = screen.getByPlaceholderText('搜索会话…')
    expect(document.activeElement).toBe(input)
    fireEvent.click(screen.getByRole('button', { name: '清除搜索' }))
    const add = screen.getByRole('button', { name: '添加工作区' })
    add.focus()
    fireEvent.click(add)
    expect(document.activeElement).toBe(add)
    expect(screen.getByTestId('directory-flow')).toBeTruthy()
    expect(panelInfo.activePanelId).toBe('panel-a')
    expect(b.props.open).not.toHaveBeenCalled()
    expect(b.props.startSession).not.toHaveBeenCalled()
  })

  it('workspace hover card shows a POSIX home descendant as ~', () => {
    vi.useFakeTimers()
    try {
      mount({
        useWorkspaces: hook(workspaceState([{
          ...workspace('project', []),
          path: '/home/u/Documents/project',
          title: 'Project',
        }])),
        useHostInfo: selector => selector({ home: '/home/u', isLoopback: true }),
      })
      fireEvent.pointerEnter(screen.getByRole('treeitem').parentElement as HTMLElement)
      act(() => { vi.advanceTimersByTime(500) })
      expect(screen.getByText('~/Documents/project')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('prunes deleted Workspace view state only after the Workspace baseline is ready', async () => {
    const pending = {
      ...workspaceState([]),
      phase: 'pending' as const,
      state: 'loading' as const,
    }
    const b = mount({ useWorkspaces: hook(pending) })
    act(() => {
      b.store.actions.setGroupExpanded('deleted', true)
      b.store.actions.setSessionOrder('deleted', ['session'], {})
    })
    expect(b.store.getSnapshot().groupExpansion).toEqual({ deleted: true })

    rerender(b, { useWorkspaces: hook(workspaceState([])) })
    await waitFor(() => {
      expect(b.store.getSnapshot().groupExpansion).toEqual({})
      expect(b.store.getSnapshot().sessionOrderByAccount).toEqual({
        [UNGROUPED_KEY]: [],
        [FLAT_SESSION_ORDER_KEY]: [],
      })
    })
  })

  it.each(['workspace', 'flat', 'ungrouped'] as const)('retains the new Session position through a %s Workspace reconnect', (mode) => {
    const account = mode === 'flat' ? FLAT_SESSION_ORDER_KEY : mode === 'ungrouped' ? UNGROUPED_KEY : 'alpha'
    const old = summary('old', 10)
    const absent = summary('absent', 5)
    const blank = summary('blank', 1, { blank: true })
    const groups = (ids: string[]) => workspaceState(mode === 'ungrouped' ? [] : [workspace('alpha', ids)])
    const preferences = createWorkspaceViewStore().create()
    preferences.actions.setGroupBy(mode === 'flat' ? 'flat' : 'workspace')
    preferences.actions.setGroupExpanded(account, true)
    preferences.actions.setSessionOrder(account, ['old', 'absent'], {})
    const b = mount({
      useSessions: hook(sessionState([old, absent])),
      useWorkspaces: hook(groups(['old', 'absent'])),
    })
    const names = () => screen.getAllByRole('treeitem')
      .filter(row => row.getAttribute('aria-expanded') === null)
      .map(row => row.textContent)
    rerender(b, {
      useSessions: hook(sessionState([old, blank], { main: blank.id })),
      useWorkspaces: hook({ ...groups(['old', 'blank']), state: 'loading' }),
    })
    expect(names()).toEqual([expect.stringContaining('新会话'), expect.stringContaining('old')])
    expect(b.store.getSnapshot().sessionOrderByAccount[account]).toEqual(['blank', 'old', 'absent'])

    rerender(b, {
      useSessions: hook(sessionState([old, { ...blank, blank: false, updatedAt: 20 }], { main: blank.id })),
    })
    expect(names()).toEqual([expect.stringContaining('blank'), expect.stringContaining('old')])
    expect(b.store.getSnapshot().sessionOrderByAccount[account]).toEqual(['blank', 'old', 'absent'])

    rerender(b, {
      useSessions: hook(sessionState([old, absent, { ...blank, blank: false, updatedAt: 20 }], { main: blank.id })),
      useWorkspaces: hook(groups(['old', 'absent', 'blank'])),
    })
    expect(names()).toEqual([
      expect.stringContaining('blank'), expect.stringContaining('old'), expect.stringContaining('absent'),
    ])
    expect(b.store.getSnapshot().sessionOrderByAccount[account]).toEqual(['blank', 'old', 'absent'])
    rerender(b, {
      useSessions: hook(sessionState([old, { ...blank, blank: false, updatedAt: 20 }], { main: blank.id })),
      useWorkspaces: hook(groups(['old', 'blank'])),
    })
    expect(b.store.getSnapshot().sessionOrderByAccount[account]).toEqual(['blank', 'old'])
  })

  it('reconciles a late blank and its first prompt while the sidebar is collapsed', async () => {
    const old = summary('old', 10)
    const blank = summary('blank', 1, { blank: true })
    const b = mount({
      wide: false,
      useSessions: hook(sessionState([old])),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['old', 'blank'])])),
    })
    await waitFor(() => {
      expect(b.store.getSnapshot().sessionOrderByAccount.alpha).toEqual(['old'])
    })

    rerender(b, {
      useSessions: hook(sessionState([old, blank], { main: blank.id })),
    })
    await waitFor(() => {
      expect(b.store.getSnapshot().sessionOrderByAccount.alpha).toEqual(['blank', 'old'])
    })

    rerender(b, {
      useSessions: hook(sessionState([old, { ...blank, blank: false, updatedAt: 20 }], { main: blank.id })),
    })
    await waitFor(() => {
      expect(b.store.getSnapshot().sessionOrderByAccount.alpha).toEqual(['blank', 'old'])
    })

    rerender(b, { wide: true })
    expect(screen.getAllByRole('treeitem').slice(1).map(row => row.textContent)).toEqual([
      expect.stringContaining('blank'),
      expect.stringContaining('old'),
    ])
  })

  it('drops the obsolete timestamp ledger from persisted viewing state', async () => {
    localStorage.clear()
    localStorage.setItem('qilin.workspace.view.v5', JSON.stringify({
      groupBy: 'workspace',
      orderBy: 'manual',
      groupExpansion: {},
      sessionOrderByAccount: {},
      sessionUpdatedAtByAccount: { alpha: { old: 10 } },
    }))
    mount()
    await waitFor(() => {
      const persisted = JSON.parse(localStorage.getItem('qilin.workspace.view.v5') ?? '{}') as Record<string, unknown>
      expect(persisted).not.toHaveProperty('sessionUpdatedAtByAccount')
    })
  })

  it('renders the grouped tree by default and switches to the flat list via Group by', () => {
    const sessions = sessionState([summary('alpha-s', 2), summary('beta-s', 1)])
    const b = mount({
      useSessions: hook(sessions),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['alpha-s']), workspace('beta', ['beta-s'])])),
    })
    expect(screen.getByText('工作区')).toBeTruthy()
    expect(screen.getByText('alpha')).toBeTruthy()
    // Sessions hidden while their group is folded.
    expect(screen.queryByText('alpha-s')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
    expect(screen.getByText('分组方式')).toBeTruthy() // the menu heading label
    expect(screen.getAllByRole('separator').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual([
      '按工作区', '按工作区树', '单列表', '手动排序', '最近更新',
      '隐藏已归档', '显示已归档', '仅看已归档',
    ])
    expect(screen.getByRole('menuitem', { name: '按工作区' }).querySelector('svg')).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: '手动排序' }).querySelector('svg')).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: '单列表' }))
    // Store-driven flip: title changes, rows flatten newest-first, headers gone.
    expect(b.store.getSnapshot().groupBy).toBe('flat')
    expect(screen.getByText('会话')).toBeTruthy()
    expect(screen.queryByText('alpha')).toBeNull()
    expect(screen.getByText('alpha-s')).toBeTruthy()
    expect(screen.getByText('beta-s')).toBeTruthy()

    // Back to workspace grouping through the same menu.
    fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
    expect(screen.getByRole('menuitem', { name: '手动排序' }).hasAttribute('disabled')).toBe(false)
    fireEvent.click(screen.getByRole('menuitem', { name: '按工作区' }))
    expect(b.store.getSnapshot().groupBy).toBe('workspace')
    expect(screen.getByText('工作区')).toBeTruthy()

    // Escape closes the menu without picking.
    fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(b.store.getSnapshot().groupBy).toBe('workspace')
  })

  it('keeps Workspaces as siblings by default and restores the selected tree grouping', () => {
    const workspaces = hook(workspaceState([
      { ...workspace('root', [], 'Projects'), path: '/projects' },
      workspace('child', ['child-session'], 'Child'),
    ]))
    const sessions = hook(sessionState([summary('child-session', 1)]))
    const b = mount({ useWorkspaces: workspaces, useSessions: sessions })
    const parentSection = () => screen.getByText('Projects').closest<HTMLElement>('[class*="groupSection"]')!
    const choose = (name: string) => {
      fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
      fireEvent.click(screen.getByRole('menuitem', { name }))
    }
    expect(b.store.getSnapshot().groupBy).toBe('workspace')
    expect(screen.getByText('Child')).toBeTruthy()
    expect(within(parentSection()).queryByText('Child')).toBeNull()
    choose('按工作区树')
    expect(b.store.getSnapshot().groupBy).toBe('workspace-tree')
    expect(within(parentSection()).getByText('Child')).toBeTruthy()
    fireEvent.click(screen.getByText('Projects'))
    expect(screen.queryByText('Child')).toBeNull()
    choose('按工作区')
    expect(screen.getByText('Child')).toBeTruthy()
    expect(within(parentSection()).queryByText('Child')).toBeNull()
    choose('按工作区树')
    expect(screen.queryByText('Child')).toBeNull()
    b.view.unmount()
    const restored = mount({ useWorkspaces: workspaces, useSessions: sessions })
    expect(restored.store.getSnapshot().groupBy).toBe('workspace-tree')
    expect(screen.queryByText('Child')).toBeNull()
    fireEvent.click(screen.getByText('Projects'))
    expect(within(parentSection()).getByText('Child')).toBeTruthy()
    choose('单列表')
    expect(screen.queryByText('Projects')).toBeNull()
    expect(screen.getByText('child-session')).toBeTruthy()
  })

  it('persists flat-list drag order locally and applies Last updated within that account', async () => {
    const sessions = sessionState([summary('one', 3), summary('two', 2), summary('three', 1)])
    const workspaces = workspaceState([
      workspace('alpha', ['one']),
      workspace('beta', ['two']),
    ])
    const b = mount({
      useSessions: hook(sessions),
      useWorkspaces: hook(workspaces),
    })
    fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '单列表' }))
    await waitFor(() => {
      expect(b.store.getSnapshot().sessionOrderByAccount[FLAT_SESSION_ORDER_KEY])
        .toEqual(['one', 'two', 'three'])
    })

    const one = screen.getByText('one').closest('[role="treeitem"]') as HTMLElement
    const three = screen.getByText('three').closest('[role="treeitem"]') as HTMLElement
    three.getBoundingClientRect = () => ({
      top: 150, bottom: 184, left: 0, right: 200, width: 200, height: 34,
      x: 0, y: 150, toJSON: () => ({}),
    })
    fireEvent.dragStart(one, { dataTransfer: dragData() })
    fireDrag(three, 'drop', 180)
    expect(b.store.getSnapshot().sessionOrderByAccount[FLAT_SESSION_ORDER_KEY])
      .toEqual(['two', 'three', 'one'])

    fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '最近更新' }))
    await waitFor(() => {
      expect(screen.getAllByRole('treeitem').map(row => row.textContent)).toEqual([
        expect.stringContaining('one'), expect.stringContaining('two'), expect.stringContaining('three'),
      ])
      expect(b.store.getSnapshot().sessionOrderByAccount).toEqual({})
    })

    fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '手动排序' }))
    fireEvent.dragStart(one, { dataTransfer: dragData() })
    fireDrag(three, 'drop', 180)
    b.view.unmount()

    const restored = mount({ useSessions: hook(sessions), useWorkspaces: hook(workspaces) })
    expect(restored.store.getSnapshot().groupBy).toBe('flat')
    expect(restored.store.getSnapshot().orderBy).toBe('manual')
    expect(screen.getAllByRole('treeitem').map(row => row.textContent)).toEqual([
      expect.stringContaining('two'),
      expect.stringContaining('three'),
      expect.stringContaining('one'),
    ])
  })

  it('expands a group on click and opens a session row', () => {
    const open = vi.fn()
    mount({
      useSessions: hook(sessionState([summary('alpha-s', 1)])),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['alpha-s'])])),
      open,
    })
    fireEvent.click(screen.getByText('alpha'))
    fireEvent.click(screen.getByText('alpha-s'))
    expect(open).toHaveBeenCalledWith(sid('alpha-s'))
    // Collapse hides the row again.
    fireEvent.click(screen.getByText('alpha'))
    expect(screen.queryByText('alpha-s')).toBeNull()
  })

  it('keys every row for the shared animated list', () => {
    const items = [summary('session-1', 1)]
    const b = mount({
      useSessions: hook(sessionState(items)),
      useWorkspaces: hook(workspaceState([workspace('alpha', items.map(item => item.id))])),
    })
    fireEvent.click(screen.getByText('alpha'))
    // AnimatedRows glides and fades by these attributes, which must cover every
    // rendered row in DOM order.
    expect(Array.from(
      screen.getByRole('tree', { name: '会话' }).querySelectorAll('[data-row-key]'),
      row => row.getAttribute('data-row-key'),
    )).toEqual(['workspace:alpha', 'session:session-1'])
    b.store.actions.setGroupBy('flat')
    rerender(b, {})
    expect(Array.from(
      screen.getByRole('tree', { name: '会话' }).querySelectorAll('[data-row-key]'),
      row => row.getAttribute('data-row-key'),
    )).toEqual(['session:session-1'])
  })

  it('shows five sessions by default and clears transient show-all when the Workspace collapses', () => {
    const items = Array.from({ length: 7 }, (_, index) => summary(`session-${index + 1}`, 7 - index))
    const b = mount({
      useSessions: hook(sessionState(items)),
      useWorkspaces: hook(workspaceState([workspace('alpha', items.map(item => item.id))])),
    })
    fireEvent.click(screen.getByText('alpha'))
    for (const item of items.slice(0, 5)) expect(screen.getByText(item.displayTitle)).toBeTruthy()
    expect(screen.queryByText('session-6')).toBeNull()
    expect(screen.queryByText('session-7')).toBeNull()

    expect(screen.getByRole('button', { name: '展开其余 2 个会话' }).getAttribute('data-row-key'))
      .toBe('overflow:alpha')
    fireEvent.click(screen.getByRole('button', { name: '展开其余 2 个会话' }))
    expect(screen.getByText('session-6')).toBeTruthy()
    expect(screen.getByText('session-7')).toBeTruthy()
    expect(screen.getByRole('button', { name: '收起' })).toBeTruthy()

    fireEvent.click(screen.getByText('alpha'))
    expect(b.store.getSnapshot().groupExpansion).toEqual({ alpha: false })
    fireEvent.click(screen.getByText('alpha'))
    expect(b.store.getSnapshot().groupExpansion).toEqual({ alpha: true })
    expect(screen.queryByText('session-6')).toBeNull()
    expect(screen.getByRole('button', { name: '展开其余 2 个会话' })).toBeTruthy()
  })

  it('keeps the blank New Session outside the five-row folding quota', () => {
    const ordinary = Array.from({ length: 6 }, (_, index) => summary(`session-${index + 1}`, 6 - index))
    const blank = summary('blank', 7, { blank: true })
    const b = mount({
      useSessions: hook(sessionState([blank, ...ordinary], { main: blank.id })),
      useWorkspaces: hook(workspaceState([workspace('alpha', [blank.id, ...ordinary.map(item => item.id)])])),
    })
    expect(screen.getByText('新会话')).toBeTruthy()
    for (const item of ordinary.slice(0, 5)) expect(screen.getByText(item.displayTitle)).toBeTruthy()
    expect(screen.queryByText('session-6')).toBeNull()
    expect(screen.getByRole('button', { name: '展开其余 1 个会话' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '展开其余 1 个会话' }))
    expect(screen.getByText('session-6')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '收起' }))
    expect(screen.queryByText('session-6')).toBeNull()

    rerender(b, {
      useSessions: hook(sessionState([{ ...blank, blank: false }, ...ordinary], { main: blank.id })),
    })
    expect(screen.getByText('blank')).toBeTruthy()
    expect(screen.queryByText('session-5')).toBeNull()
    expect(screen.getByRole('button', { name: '展开其余 2 个会话' })).toBeTruthy()
  })

  it('copies the Session id from the row menu without opening the session', () => {
    const items = [summary('session-1', 1)]
    const copySessionId = vi.fn(async () => {})
    mount({
      useSessions: hook(sessionState(items)),
      useWorkspaces: hook(workspaceState([workspace('alpha', items.map(item => item.id))])),
      copySessionId,
    })
    fireEvent.click(screen.getByText('alpha'))
    fireEvent.click(screen.getByRole('button', { name: '会话“session-1”的操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '复制 Session ID' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(copySessionId).toHaveBeenCalledWith(sid('session-1'))
    expect(screen.getByText('session-1')).toBeTruthy()
  })

  describe('session watermarks', () => {
    const statusOf = (entries: Record<string, Partial<SessionStatus>>) =>
      hook<SessionStatusSnapshot>(new Map(Object.entries(entries).map(([id, value]) => [sid(id), {
        running: false, pendingInteraction: undefined, completionUnread: false, completionFailed: false, ...value,
      }])))
    const titles = () =>
      screen.getAllByRole('treeitem').map(row => within(row).getByText(/^(alpha|session-\d+)$/u).textContent)
    const list = (count: number) =>
      Array.from({ length: count }, (_, index) => summary(`session-${index + 1}`, count - index))

    it('raises the watermark to the furthest attention row and never lowers it on its own', () => {
      const items = list(12)
      const b = mount({
        useSessions: hook(sessionState(items)),
        useWorkspaces: hook(workspaceState([workspace('alpha', items.map(item => item.id))])),
      })
      fireEvent.click(screen.getByText('alpha'))
      expect(titles()).toEqual(['alpha', ...items.slice(0, 5).map(item => item.displayTitle)])
      rerender(b, { useSessionStatus: statusOf({ 'session-9': { running: true } }) })
      expect(titles()).toEqual(['alpha', ...items.slice(0, 9).map(item => item.displayTitle)])
      expect(screen.getByRole('button', { name: '展开其余 3 个会话' })).toBeTruthy()
      // The attention ending does not fold the rows it revealed.
      rerender(b, { useSessionStatus: statusOf({}) })
      expect(titles()).toEqual(['alpha', ...items.slice(0, 9).map(item => item.displayTitle)])
      // Folding and unfolding resets the watermark to its base.
      fireEvent.click(screen.getByText('alpha'))
      fireEvent.click(screen.getByText('alpha'))
      expect(titles()).toEqual(['alpha', ...items.slice(0, 5).map(item => item.displayTitle)])
      // A pending interaction and an unread completion raise it again, to the furthest one.
      rerender(b, { useSessionStatus: statusOf({
        'session-7': { pendingInteraction: { key: 'q', kind: 'question', sessionId: sid('session-7') } as never },
      }) })
      expect(titles()).toEqual(['alpha', ...items.slice(0, 7).map(item => item.displayTitle)])
      rerender(b, { useSessionStatus: statusOf({ 'session-8': { completionUnread: true } }) })
      expect(titles()).toEqual(['alpha', ...items.slice(0, 8).map(item => item.displayTitle)])
      // Show more raises past the request by one base step; Show less resets it.
      fireEvent.click(screen.getByRole('button', { name: '展开其余 4 个会话' }))
      expect(titles()).toEqual(['alpha', ...items.map(item => item.displayTitle)])
      fireEvent.click(screen.getByRole('button', { name: '收起' }))
      expect(titles()).toEqual(['alpha', ...items.slice(0, 8).map(item => item.displayTitle)])
    })

    it('stops automatic raises at 50 rows while Show more continues past them', () => {
      const items = list(60)
      const b = mount({
        useSessions: hook(sessionState(items)),
        useWorkspaces: hook(workspaceState([workspace('alpha', items.map(item => item.id))])),
      })
      fireEvent.click(screen.getByText('alpha'))
      // Rows past the automatic maximum, and the current Session, raise nothing on their own.
      rerender(b, {
        useSessions: hook(sessionState(items, { main: sid('session-53') })),
        useSessionStatus: statusOf({
          'session-55': { running: true },
          'session-56': { completionUnread: true },
          'session-57': { pendingInteraction: { key: 'q', kind: 'question', sessionId: sid('session-57') } as never },
        }),
      })
      for (const id of ['session-53', 'session-55', 'session-56', 'session-57']) expect(screen.queryByText(id)).toBeNull()
      rerender(b, { useSessionStatus: statusOf({ 'session-50': { running: true }, 'session-55': { running: true } }) })
      expect(screen.getByText('session-50')).toBeTruthy()
      expect(screen.queryByText('session-51')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: '展开其余 10 个会话' }))
      expect(screen.getByText('session-55')).toBeTruthy()
      expect(screen.queryByText('session-56')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: '展开其余 5 个会话' }))
      expect(screen.getByText('session-60')).toBeTruthy()
    })

    it('covers the current Session and a parent with a running child', () => {
      const items = list(9)
      const child = { ...summary('child', 0), parentId: sid('session-7'), origin: 'subagent' as const, running: true }
      const b = mount({
        useSessions: hook(sessionState([...items, child])),
        useWorkspaces: hook(workspaceState([workspace('alpha', [...items, child].map(item => item.id))])),
      })
      fireEvent.click(screen.getByText('alpha'))
      // The running child raises its parent's watermark; the child row itself stays hidden.
      expect(screen.getByText('session-7')).toBeTruthy()
      expect(screen.queryByText('session-8')).toBeNull()
      expect(screen.queryByText('child')).toBeNull()
      rerender(b, { useSessions: hook(sessionState(items, { main: sid('session-8') })) })
      expect(screen.getByText('session-8')).toBeTruthy()
      expect(screen.queryByText('session-9')).toBeNull()
      expect(screen.getByRole('button', { name: '展开其余 1 个会话' })).toBeTruthy()
    })

    it('raises the watermark to a search result beyond the initial five rows', () => {
      const items = list(17)
      const b = mount({
        useSessions: hook(sessionState(items)),
        useWorkspaces: hook(workspaceState([workspace('alpha', items.map(item => item.id))])),
      })
      fireEvent.change(screen.getByPlaceholderText('搜索会话…'), { target: { value: 'session-11' } })
      fireEvent.click(screen.getByRole('treeitem'))
      expect(b.props.open).toHaveBeenCalledWith(sid('session-11'))
      expect(screen.getByText('session-11')).toBeTruthy()
      expect(screen.queryByText('session-12')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: '展开其余 6 个会话' }))
      expect(screen.getByText('session-16')).toBeTruthy()
    })
  })

  it('pins the blank while collapsed drags keep an ordinary source visible', async () => {
    const ordinary = Array.from({ length: 6 }, (_, index) => summary(`session-${index + 1}`, 6 - index))
    const blank = summary('blank', 7, { blank: true })
    const b = mount({
      useSessions: hook(sessionState([blank, ...ordinary], { main: blank.id })),
      useWorkspaces: hook(workspaceState([workspace('alpha', [blank.id, ...ordinary.map(item => item.id)])])),
    })
    await waitFor(() => {
      expect(b.store.getSnapshot().sessionOrderByAccount.alpha)
        .toEqual(['blank', 'session-1', 'session-2', 'session-3', 'session-4', 'session-5', 'session-6'])
    })

    const blankRow = screen.getByText('新会话').closest('[role="treeitem"]') as HTMLElement
    expect(blankRow.draggable).toBe(false)
    fireEvent.dragStart(blankRow, { dataTransfer: dragData() })
    expect(b.store.getSnapshot().sessionOrderByAccount.alpha)
      .toEqual(['blank', 'session-1', 'session-2', 'session-3', 'session-4', 'session-5', 'session-6'])

    blankRow.getBoundingClientRect = () => ({
      top: 200, bottom: 234, left: 0, right: 200, width: 200, height: 34,
      x: 0, y: 200, toJSON: () => ({}),
    })
    const session5 = screen.getByText('session-5').closest('[role="treeitem"]') as HTMLElement
    fireEvent.dragStart(session5, { dataTransfer: dragData() })
    fireDrag(blankRow, 'drop', 205)
    expect(b.store.getSnapshot().sessionOrderByAccount.alpha)
      .toEqual(['blank', 'session-5', 'session-1', 'session-2', 'session-3', 'session-4', 'session-6'])
    expect(screen.getByText('session-5')).toBeTruthy()
    expect(screen.queryByText('session-6')).toBeNull()
  })

  it('discards manual positions on recency selection and switches to Manual on drag', async () => {
    const initial = sessionState([summary('one', 3), summary('two', 2)])
    const b = mount({
      useSessions: hook(initial),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['two', 'one'])])),
    })
    fireEvent.click(screen.getByText('alpha'))
    fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '最近更新' }))
    await waitFor(() => {
      const rows = screen.getAllByRole('treeitem').slice(1)
      expect(rows[0]?.textContent).toContain('one')
      expect(rows[1]?.textContent).toContain('two')
    })

    const [one, two] = screen.getAllByRole('treeitem').slice(1) as [HTMLElement, HTMLElement]
    two.getBoundingClientRect = () => ({
      top: 150, bottom: 184, left: 0, right: 200, width: 200, height: 34, x: 0, y: 150, toJSON: () => ({}),
    })
    fireEvent.dragStart(one, { dataTransfer: dragData() })
    fireDrag(one, 'drop', 180)
    expect(b.store.getSnapshot().orderBy).toBe('updated')
    fireEvent.dragStart(one, { dataTransfer: dragData() })
    fireDrag(two, 'drop', 180)
    expect(b.store.getSnapshot().orderBy).toBe('manual')
    expect(b.store.getSnapshot().sessionOrderByAccount.alpha).toEqual(['two', 'one'])

    fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '手动排序' }))
    expect(screen.getAllByRole('treeitem').slice(1)[0]?.textContent).toContain('two')

    const updated = sessionState([summary('one', 4), summary('two', 2)])
    rerender(b, { useSessions: hook(updated) })
    expect(b.store.getSnapshot().sessionOrderByAccount.alpha).toEqual(['two', 'one'])
    expect(screen.getAllByRole('treeitem').slice(1)[0]?.textContent).toContain('two')

    fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '最近更新' }))
    await waitFor(() => {
      expect(b.store.getSnapshot().sessionOrderByAccount).toEqual({})
      expect(screen.getAllByRole('treeitem').slice(1)[0]?.textContent).toContain('one')
    })

    const promoted = sessionState([summary('one', 4), summary('two', 5)])
    rerender(b, { useSessions: hook(promoted) })
    await waitFor(() => {
      expect(b.store.getSnapshot().sessionOrderByAccount).toEqual({})
      expect(screen.getAllByRole('treeitem').slice(1)[0]?.textContent).toContain('two')
    })

    b.view.unmount()
    const restored = mount({
      useSessions: hook(promoted),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['two', 'one'])])),
    })
    expect(restored.store.getSnapshot().sessionOrderByAccount).toEqual({})
    expect(screen.getAllByRole('treeitem').slice(1)[0]?.textContent).toContain('two')
  })

  it('archives a session from the row menu and hides archived rows in both modes', async () => {
    const archiveSession = vi.fn(async () => {})
    const b = mount({
      useSessions: hook(sessionState([summary('kept-s', 2), summary('gone-s', 1)])),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['kept-s', 'gone-s'])])),
      archiveSession,
    })
    fireEvent.click(screen.getByText('alpha'))
    fireEvent.click(screen.getByRole('button', { name: '会话“gone-s”的操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '归档会话' }))
    expect(archiveSession).toHaveBeenCalledWith(sid('gone-s'))

    // The archive-set echo hides the row in grouped and flat modes.
    rerender(b, { useWorkspaces: hook(workspaceState([workspace('alpha', ['kept-s', 'gone-s'])], [sid('gone-s')])) })
    expect(screen.queryByText('gone-s')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '单列表' }))
    expect(screen.getByText('kept-s')).toBeTruthy()
    expect(screen.queryByText('gone-s')).toBeNull()
  })

  it('logs and keeps the tree when the archive call rejects', async () => {
    const rejection = new Error('archive exploded')
    const archiveSession = vi.fn(async () => { throw rejection })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      mount({
        useSessions: hook(sessionState([summary('alpha-s', 1)])),
        useWorkspaces: hook(workspaceState([workspace('alpha', ['alpha-s'])])),
        archiveSession,
      })
      fireEvent.click(screen.getByText('alpha'))
      fireEvent.click(screen.getByRole('button', { name: '会话“alpha-s”的操作' }))
      fireEvent.click(screen.getByRole('menuitem', { name: '归档会话' }))
      await Promise.resolve()
      await Promise.resolve()
      expect(warn).toHaveBeenCalledWith('session archive rejected:', rejection)
      expect(screen.getByText('alpha-s')).toBeTruthy()
    } finally {
      warn.mockRestore()
    }
  })


  it('pins and unpins a session from the row menu, fronting and marking it, and logs a rejection', async () => {
    const pinSession = vi.fn(async () => {})
    const unpinSession = vi.fn(async () => {})
    const b = mount({
      useSessions: hook(sessionState([summary('two', 2), summary('one', 1)])),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['two', 'one'])])),
      pinSession,
      unpinSession,
    })
    fireEvent.click(screen.getByText('alpha'))
    fireEvent.click(screen.getByRole('button', { name: '会话“one”的操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '置顶会话' }))
    expect(pinSession).toHaveBeenCalledWith(sid('one'))

    // The pin-set echo fronts the row and draws the marker in the same cell
    // the hover button occupies.
    rerender(b, { useWorkspaces: hook(workspaceState([workspace('alpha', ['two', 'one'])], [], [sid('one')])) })
    const rows = screen.getAllByRole('treeitem').slice(1)
    expect(rows[0]?.textContent).toContain('one')
    expect(rows[1]?.textContent).toContain('two')
    expect(screen.getByRole('img', { name: '已置顶' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '会话“one”的操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '取消置顶' }))
    expect(unpinSession).toHaveBeenCalledWith(sid('one'))

    const rejection = new Error('pin exploded')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      rerender(b, { pinSession: vi.fn(async () => { throw rejection }) })
      fireEvent.click(screen.getByRole('button', { name: '会话“two”的操作' }))
      fireEvent.click(screen.getByRole('menuitem', { name: '置顶会话' }))
      await Promise.resolve()
      await Promise.resolve()
      expect(warn).toHaveBeenCalledWith('session pin rejected:', rejection)
    } finally {
      warn.mockRestore()
    }
  })

  it('renders a fork child as a top-level row without a session twist', () => {
    const parent = summary('parent-s', 2)
    const child = { ...summary('child-s', 1), parentId: parent.id }
    mount({
      useSessions: hook(sessionState([parent, child])),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['parent-s', 'child-s'])])),
    })
    fireEvent.click(screen.getByText('alpha'))
    expect(screen.getByText('child-s')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /展开|收起/ })).toBeNull()
    expect(screen.getByText('child-s').closest('[role="treeitem"]')?.getAttribute('draggable')).toBe('true')
  })

  it('expands the target group before starting a session from its ＋', () => {
    const startSession = vi.fn()
    const b = mount({
      useSessions: hook(sessionState([summary('alpha-s', 1)])),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['alpha-s'])])),
      startSession,
    })
    startSession.mockImplementation(() => {
      expect(b.store.getSnapshot().groupExpansion).toEqual({ alpha: true })
    })
    expect(screen.queryByText('alpha-s')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '在“alpha”中新建会话' }))
    expect(b.store.getSnapshot().groupExpansion).toEqual({ alpha: true })
    expect(screen.getByText('alpha-s')).toBeTruthy()
    expect(startSession).toHaveBeenCalledWith(wid('alpha'))
  })

  it('auto-expands the Ungrouped bucket for a loose current session; its header has no menu and no New Session control', () => {
    const startSession = vi.fn()
    mount({
      useSessions: hook(sessionState([summary('loose', 1)], { main: sid('loose') })),
      useWorkspaces: hook(workspaceState([workspace('alpha', [])])),
      startSession,
    })
    // The loose session's group is UNGROUPED_KEY: expanded by the effect.
    expect(screen.getByText('loose')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '工作区“未分组”的操作' })).toBeNull()
    // Without a backing Workspace the bucket cannot start a Session, so it
    // offers no control that would do nothing.
    expect(screen.queryByRole('button', { name: '在“未分组”中新建会话' })).toBeNull()
    expect(startSession).not.toHaveBeenCalled()
  })

  it('keeps an already-expanded group when the selection moves within it', () => {
    const first = sessionState([summary('a', 2), summary('b', 1)], { main: sid('a') })
    const b = mount({
      useSessions: hook(first),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['a', 'b'])])),
    })
    expect(screen.getByText('a')).toBeTruthy()
    // Selection hop inside the same group: the effect re-runs and leaves the
    // expansion list unchanged (no duplicate key, group still open).
    rerender(b, { useSessions: hook({ ...first, main: sid('b') }) })
    expect(screen.getByText('b')).toBeTruthy()
    fireEvent.click(screen.getByText('alpha'))
    expect(screen.queryByText('b')).toBeNull()
  })

  it('shows only the current blank session as the localized New Session, excluded from search', () => {
    const currentBlank = summary('alpha-blank', 9, { blank: true })
    const staleBlank = summary('beta-blank', 8, { blank: true })
    const sessions = sessionState(
      [currentBlank, staleBlank],
      { main: currentBlank.id },
    )
    const b = mount({
      useSessions: hook(sessions),
      useWorkspaces: hook(workspaceState([
        workspace('alpha', ['alpha-blank']), workspace('beta', ['beta-blank']),
      ])),
    })
    expect(screen.getByText('新会话')).toBeTruthy()
    expect(screen.queryByText('alpha-blank')).toBeNull()
    expect(screen.queryByText('beta-blank')).toBeNull()

    rerender(b, { useSessions: hook({ ...sessions, main: staleBlank.id }) })
    expect(screen.getAllByText('新会话')).toHaveLength(1)
    b.store.actions.setGroupBy('flat')
    rerender(b, {})
    expect(screen.getAllByText('新会话')).toHaveLength(1)
    // Search excludes blank rows entirely — neither the canonical stored
    // title nor the localized display label participates in matching.
    fireEvent.change(screen.getByPlaceholderText('搜索会话…'), { target: { value: 'new session' } })
    expect(screen.queryByText('新会话')).toBeNull()
    fireEvent.change(screen.getByPlaceholderText('搜索会话…'), { target: { value: '新会话' } })
    expect(screen.queryByText('新会话')).toBeNull()
  })

  it.each(['workspace', 'flat', 'ungrouped'] as const)('keeps a new blank first across %s mode switches and enables drag after the first prompt', (mode) => {
    localStorage.clear()
    const preferences = createWorkspaceViewStore().create()
    preferences.actions.setGroupBy(mode === 'flat' ? 'flat' : 'workspace')
    const account = mode === 'flat' ? FLAT_SESSION_ORDER_KEY : mode === 'ungrouped' ? UNGROUPED_KEY : 'alpha'
    preferences.actions.setGroupExpanded(account, true)
    const groups = (ids: string[]) => hook(workspaceState(mode === 'ungrouped' ? [] : [workspace('alpha', ids)]))
    const b = mount({
      useSessions: hook(sessionState([summary('old', 100), summary('mid', 200)])),
      useWorkspaces: groups(['old', 'mid']),
    })
    const names = () => screen.getAllByRole('treeitem').filter(row => row.getAttribute('aria-expanded') === null)
      .map(row => row.querySelector('[class*="title"]')?.textContent)
    const pick = (name: string) => {
      fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
      fireEvent.click(screen.getByRole('menuitem', { name }))
    }
    pick('手动排序')
    pick('最近更新')
    rerender(b, {
      useSessions: hook(sessionState([
        summary('old', 100), summary('mid', 200), summary('blank', 1, { blank: true }),
      ], { main: sid('blank') })),
      useWorkspaces: groups(['old', 'mid', 'blank']),
    })
    expect(names()).toEqual(['新会话', 'mid', 'old'])
    expect(b.store.getSnapshot().orderBy).toBe('updated')
    pick('手动排序')
    expect(names()).toEqual(['新会话', 'mid', 'old'])
    pick('最近更新')
    const blank = screen.getByText('新会话').closest('[role="treeitem"]') as HTMLElement
    expect(blank.draggable).toBe(false)
    const old = screen.getByText('old').closest('[role="treeitem"]') as HTMLElement
    old.getBoundingClientRect = () => ({
      top: 150, bottom: 184, left: 0, right: 200, width: 200, height: 34, x: 0, y: 150, toJSON: () => ({}),
    })
    fireEvent.dragStart(blank, { dataTransfer: dragData() })
    fireDrag(old, 'drop', 180)
    expect(names()).toEqual(['新会话', 'mid', 'old'])
    b.view.unmount()
    const restored = mount({ useSessions: b.props.useSessions, useWorkspaces: b.props.useWorkspaces })
    expect(names()).toEqual(['新会话', 'mid', 'old'])
    rerender(restored, { useSessions: hook(sessionState([
      summary('old', 100), summary('mid', 200), summary('blank', 300),
    ], { main: sid('blank') })) })
    expect(names()).toEqual(['blank', 'mid', 'old'])
    const ordinaryBlank = screen.getByText('blank').closest('[role="treeitem"]') as HTMLElement
    expect(ordinaryBlank.draggable).toBe(true)
    const restoredOld = screen.getByText('old').closest('[role="treeitem"]') as HTMLElement
    restoredOld.getBoundingClientRect = () => old.getBoundingClientRect()
    fireEvent.dragStart(ordinaryBlank, { dataTransfer: dragData() })
    fireDrag(restoredOld, 'drop', 180)
    expect(names()).toEqual(['mid', 'old', 'blank'])
    rerender(restored, {
      useSessions: hook(sessionState([
        summary('old', 100), summary('mid', 200), summary('blank', 300), summary('new-blank', 1, { blank: true }),
      ], { main: sid('new-blank') })),
      useWorkspaces: groups(['old', 'mid', 'blank', 'new-blank']),
    })
    expect(names()).toEqual(['新会话', 'mid', 'old', 'blank'])
    pick('最近更新')
    expect(names()).toEqual(['新会话', 'blank', 'mid', 'old'])
    pick('手动排序')
    expect(names()).toEqual(['新会话', 'blank', 'mid', 'old'])
  })

  it('shows local metadata matches immediately, then clears back to the grouped tree', async () => {
    vi.useFakeTimers()
    try {
      const sessions = sessionState([
        summary('needle-row', 2, { displayTitle: 'Needle row' }),
        summary('other-row', 1, { displayTitle: 'Other row' }),
      ])
      mount({
        useSessions: hook(sessions),
        useWorkspaces: hook(workspaceState([workspace('alpha', ['needle-row', 'other-row'])])),
      })
      fireEvent.click(screen.getByRole('button', { name: '搜索会话' }))
      const input = screen.getByPlaceholderText<HTMLInputElement>('搜索会话…')
      fireEvent.change(input, { target: { value: 'needle' } })
      const resultTree = screen.getByRole('tree', { name: '搜索结果' })
      const title = screen.getAllByText((_, element) => element?.textContent === 'Needle row').at(-1)!
      expect(title).toBeTruthy()
      expect(screen.queryByText('Other row')).toBeNull()
      const status = screen.getByRole('status')
      expect(status.getAttribute('aria-label')).toBe('正在搜索会话历史…')
      expect(resultTree.contains(status)).toBe(false)

      fireEvent.change(input, { target: { value: 'zzz' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(250) })
      expect(screen.getByText('无匹配会话')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: '清除搜索' }))
      expect(input.value).toBe('')
      expect(screen.getByRole('tree', { name: '会话' })).toBeTruthy()
      // Clicking the field row focuses the input (wide mode).
      fireEvent.click(input.parentElement as HTMLElement)
      expect(document.activeElement).toBe(input)
    } finally {
      vi.useRealTimers()
    }
  })

  it('collapses an empty search on outside click but keeps a non-empty query expanded', () => {
    mount()
    const search = screen.getByRole('button', { name: '搜索会话' })
    fireEvent.click(search)
    expect(search.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(document.body)
    expect(search.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(search)
    const input = screen.getByPlaceholderText<HTMLInputElement>('搜索会话…')
    fireEvent.change(input, { target: { value: '   ' } })
    fireEvent.click(document.body)
    expect(search.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(search)
    fireEvent.change(input, { target: { value: 'kept' } })
    fireEvent.click(document.body)
    expect(search.getAttribute('aria-expanded')).toBe('true')
    expect(input.value).toBe('kept')
  })

  it('opens a Host content hit, exits search, and reveals its hidden grouped row', async () => {
    createWorkspaceViewStore().create().actions.setGroupBy('workspace-tree')
    createWorkspaceViewStore().create().actions.setGroupExpanded('root', false)
    vi.useFakeTimers()
    try {
      const open = vi.fn()
      const searchSessions = vi.fn(pageStream({
        items: [{ sessionId: sid('body-hit'), field: 'response' as const, snippet: '…the waterfall token appears here…', highlights: [] }],
        hasMore: true,
      }))
      const b = mount({
        useSessions: hook(sessionState([
          summary('newest-1', 6),
          summary('newest-2', 5),
          summary('newest-3', 4),
          summary('newest-4', 3),
          summary('newest-5', 2),
          summary('body-hit', 1, { displayTitle: 'Research notes' }),
        ])),
        useWorkspaces: hook(workspaceState([
          { ...workspace('root', []), path: '/projects' },
          workspace('research', [
            'newest-1', 'newest-2', 'newest-3', 'newest-4', 'newest-5', 'body-hit',
          ], 'Research Workspace'),
        ])),
        open,
        searchSessions,
      })
      const input = screen.getByPlaceholderText<HTMLInputElement>('搜索会话…')
      fireEvent.change(input, { target: { value: 'waterfall token' } })
      expect(screen.getByRole('status')).toBeTruthy()
      expect(screen.queryByText('Research notes')).toBeNull()

      await act(async () => { await vi.advanceTimersByTimeAsync(250) })

      expect(searchSessions).toHaveBeenCalledWith({ query: 'waterfall token', archived: 'exclude' }, expect.any(AbortSignal))
      expect(screen.getByText('Research notes')).toBeTruthy()
      // A content match shows its excerpt in place of the Workspace label.
      expect(screen.queryByText('Research Workspace')).toBeNull()
      expect(screen.getAllByText((_, element) => element?.textContent === '…the waterfall token appears here…').length).toBeGreaterThan(0)
      expect(screen.getByRole('button', { name: '展开更多结果' })).toBeTruthy()
      fireEvent.click(screen.getByRole('treeitem'))
      expect(open).toHaveBeenCalledWith(sid('body-hit'))
      expect(input.value).toBe('')
      expect(screen.queryByRole('tree', { name: '搜索结果' })).toBeNull()
      expect(screen.getByRole('tree', { name: '会话' })).toBeTruthy()
      expect(b.store.getSnapshot().groupExpansion).toEqual({ root: true, research: true })
      const targetRow = screen.getByText('Research notes').closest('[role="treeitem"]')
      expect(targetRow).toBeTruthy()
      expect(screen.getByRole('button', { name: '收起' })).toBeTruthy()
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
      expect(scrollIntoView.mock.instances.at(-1)).toBe(targetRow)
    } finally {
      vi.useRealTimers()
    }
  })

  it('waits for authoritative Workspace membership before revealing a grouped search result', async () => {
    const sessions = sessionState([
      summary('newest-1', 6),
      summary('newest-2', 5),
      summary('newest-3', 4),
      summary('newest-4', 3),
      summary('newest-5', 2),
      summary('target', 1, { displayTitle: 'Needle session' }),
    ])
    const pending = { ...workspaceState([]), phase: 'pending' as const, state: 'loading' as const }
    const b = mount({ useSessions: hook(sessions), useWorkspaces: hook(pending) })
    const input = screen.getByPlaceholderText<HTMLInputElement>('搜索会话…')
    fireEvent.change(input, { target: { value: 'needle' } })
    fireEvent.click(screen.getByRole('treeitem'))

    expect(scrollIntoView).not.toHaveBeenCalled()
    expect(b.store.getSnapshot().groupExpansion).toEqual({})

    rerender(b, {
      useWorkspaces: hook(workspaceState([workspace('research', [
        'newest-1', 'newest-2', 'newest-3', 'newest-4', 'newest-5', 'target',
      ])])),
    })
    await waitFor(() => {
      expect(b.store.getSnapshot().groupExpansion).toEqual({ research: true })
      expect(screen.getByText('Needle session')).toBeTruthy()
    })
    const targetRow = screen.getByText('Needle session').closest('[role="treeitem"]')
    expect(scrollIntoView.mock.instances.at(-1)).toBe(targetRow)
    expect(screen.getByRole('button', { name: '收起' })).toBeTruthy()
  })

  it('waits for the reconnect baseline before resolving reveal membership', async () => {
    const sessions = sessionState([
      summary('newest-1', 6),
      summary('newest-2', 5),
      summary('newest-3', 4),
      summary('newest-4', 3),
      summary('newest-5', 2),
      summary('target', 1, { displayTitle: 'Needle session' }),
    ])
    const reconnecting = {
      ...workspaceState([workspace('stale', [...sessions.ids])]),
      state: 'loading' as const,
    }
    const b = mount({ useSessions: hook(sessions), useWorkspaces: hook(reconnecting) })
    const input = screen.getByPlaceholderText<HTMLInputElement>('搜索会话…')
    fireEvent.change(input, { target: { value: 'needle' } })
    fireEvent.click(screen.getByRole('treeitem'))

    expect(b.store.getSnapshot().groupExpansion).toEqual({})
    expect(scrollIntoView).not.toHaveBeenCalled()

    rerender(b, {
      useWorkspaces: hook(workspaceState([workspace('current', [...sessions.ids])])),
    })
    await waitFor(() => {
      expect(b.store.getSnapshot().groupExpansion).toEqual({ current: true })
      expect(screen.getByText('Needle session')).toBeTruthy()
    })
    const targetRow = screen.getByText('Needle session').closest('[role="treeitem"]')
    expect(scrollIntoView.mock.instances.at(-1)).toBe(targetRow)
    expect(b.store.getSnapshot().groupExpansion).not.toHaveProperty('stale')
  })

  it('keeps the bounded group projection when the revealed result is already within it', () => {
    const sessions = sessionState([
      summary('target', 6, { displayTitle: 'Needle session' }),
      summary('second', 5),
      summary('third', 4),
      summary('fourth', 3),
      summary('fifth', 2),
      summary('hidden', 1),
    ])
    mount({
      useSessions: hook(sessions),
      useWorkspaces: hook(workspaceState([workspace('research', [...sessions.ids])])),
    })
    const input = screen.getByPlaceholderText<HTMLInputElement>('搜索会话…')
    fireEvent.change(input, { target: { value: 'needle' } })
    fireEvent.click(screen.getByRole('treeitem'))

    expect(screen.getByText('Needle session')).toBeTruthy()
    expect(screen.queryByText('hidden')).toBeNull()
    expect(screen.getByRole('button', { name: '展开其余 1 个会话' })).toBeTruthy()
    expect(scrollIntoView).toHaveBeenCalledOnce()
  })

  it('cancels a pending row reveal when a new search begins', () => {
    const sessions = sessionState([summary('target', 1, { displayTitle: 'Needle session' })])
    const pending = { ...workspaceState([]), phase: 'pending' as const, state: 'loading' as const }
    const b = mount({ useSessions: hook(sessions), useWorkspaces: hook(pending) })
    const input = screen.getByPlaceholderText<HTMLInputElement>('搜索会话…')
    fireEvent.change(input, { target: { value: 'needle' } })
    fireEvent.click(screen.getByRole('treeitem'))

    fireEvent.change(input, { target: { value: 'another query' } })
    fireEvent.change(input, { target: { value: '' } })
    rerender(b, { useWorkspaces: hook(workspaceState([workspace('research', ['target'])])) })

    expect(b.store.getSnapshot().groupExpansion).toEqual({})
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('returns search navigation to the flat list and scrolls to the selected row', () => {
    const open = vi.fn()
    const b = mount({
      useSessions: hook(sessionState([
        summary('target', 2, { displayTitle: 'Needle session' }),
        summary('other', 1),
      ])),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['target', 'other'])])),
      open,
    })
    fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '单列表' }))
    const input = screen.getByPlaceholderText<HTMLInputElement>('搜索会话…')
    fireEvent.change(input, { target: { value: 'needle' } })
    fireEvent.click(screen.getByRole('treeitem'))

    expect(open).toHaveBeenCalledWith(sid('target'))
    expect(input.value).toBe('')
    expect(screen.queryByRole('tree', { name: '搜索结果' })).toBeNull()
    const targetRow = screen.getByText('Needle session').closest('[role="treeitem"]')
    expect(targetRow).toBeTruthy()
    expect(screen.queryByText('alpha')).toBeNull()
    expect(scrollIntoView.mock.instances.at(-1)).toBe(targetRow)
    expect(b.store.getSnapshot().groupExpansion).toEqual({})
  })

  it('bounds programmatic search input to a schema-valid request without splitting an astral character', async () => {
    vi.useFakeTimers()
    try {
      const searchSessions = vi.fn(pageStream({ items: [], hasMore: false }))
      mount({ searchSessions })
      const input = screen.getByPlaceholderText<HTMLInputElement>('搜索会话…')
      expect(input.maxLength).toBe(500)
      fireEvent.change(input, { target: { value: 'y'.repeat(501) } })
      expect(input.value).toBe('y'.repeat(500))
      const expected = `prefix${'x'.repeat(493)}`
      fireEvent.change(input, {
        target: { value: `prefix\0${'x'.repeat(493)}😀tail` },
      })

      expect(input.value).toBe(expected)
      expect(input.value.length).toBe(499)
      expect(input.value).not.toContain('\0')
      await act(async () => { await vi.advanceTimersByTimeAsync(250) })
      expect(searchSessions).toHaveBeenCalledOnce()
      expect(searchSessions).toHaveBeenCalledWith({ query: expected, archived: 'exclude' }, expect.any(AbortSignal))
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps local matches and reports a failed Host search', async () => {
    vi.useFakeTimers()
    try {
      const searchSessions = vi.fn(failStream(new Error('index unavailable')))
      mount({
        useSessions: hook(sessionState([
          summary('local-hit', 1, { displayTitle: 'Needle title' }),
        ])),
        useWorkspaces: hook(workspaceState([workspace('alpha', ['local-hit'])])),
        searchSessions,
      })
      fireEvent.change(screen.getByPlaceholderText('搜索会话…'), {
        target: { value: 'needle' },
      })
      expect(screen.getAllByText((_, element) => element?.textContent === 'Needle title').at(-1)).toBeTruthy()
      await act(async () => { await vi.advanceTimersByTimeAsync(250) })
      expect(screen.getAllByText((_, element) => element?.textContent === 'Needle title').at(-1)).toBeTruthy()
      expect(screen.getByText('会话搜索失败，请稍后重试。')).toBeTruthy()
      expect(screen.queryByText('无匹配会话')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('aborts a superseded request and ignores its stale result', async () => {
    vi.useFakeTimers()
    try {
      let releaseFirst!: () => void
      const firstOpen = new Promise<void>((resolve) => { releaseFirst = resolve })
      const searchSessions = vi.fn<WorkspaceBrowserProps['searchSessions']>((request, signal) => request.query === 'first'
        ? (async function* () {
          yield { type: 'matches' as const, items: [{ sessionId: sid('first-hit'), field: 'response' as const, snippet: 'stale excerpt', highlights: [] }] }
          await firstOpen
        })()
        : streamPage({ items: [{ sessionId: sid('second-hit'), field: 'response' as const, snippet: 'second excerpt', highlights: [] }], hasMore: false })(request, signal))
      mount({
        useSessions: hook(sessionState([
          summary('first-hit', 2, { displayTitle: 'Old result' }),
          summary('second-hit', 1, { displayTitle: 'Fresh result' }),
        ])),
        searchSessions,
      })
      const input = screen.getByPlaceholderText('搜索会话…')
      fireEvent.change(input, { target: { value: 'first' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(250) })
      const firstSignal = searchSessions.mock.calls[0]?.[1] as AbortSignal
      expect(firstSignal.aborted).toBe(false)

      fireEvent.change(input, { target: { value: 'second' } })
      expect(firstSignal.aborted).toBe(true)
      await act(async () => { await vi.advanceTimersByTimeAsync(250) })
      expect(screen.getByText('Fresh result')).toBeTruthy()

      await act(async () => {
        releaseFirst()
        await Promise.resolve()
      })
      expect(screen.queryByText('Old result')).toBeNull()
      expect(screen.getByText('Fresh result')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('ignores a rejected request after it has been superseded', async () => {
    vi.useFakeTimers()
    try {
      let rejectFirst!: (reason: Error) => void
      const first = new Promise<never>((_resolve, reject) => { rejectFirst = reject })
      const searchSessions = vi.fn((request: { query: string }) => request.query === 'first'
        ? (async function* () { await first })()
        : streamPage({ items: [], hasMore: false })(request, new AbortController().signal))
      mount({ searchSessions })
      const input = screen.getByPlaceholderText('搜索会话…')
      fireEvent.change(input, { target: { value: 'first' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(250) })

      fireEvent.change(input, { target: { value: 'second' } })
      await act(async () => {
        rejectFirst(new Error('stale failure'))
        await Promise.resolve()
      })
      expect(screen.queryByText('会话搜索失败，请稍后重试。')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows the no-sessions empty state in both modes and resolves an empty search', async () => {
    vi.useFakeTimers()
    try {
      const b = mount()
      // The placeholder is a row of the animated list, so it carries a key too.
      expect(screen.getByText('暂无会话').getAttribute('data-row-key')).toBe('empty')
      b.store.actions.setGroupBy('flat')
      rerender(b, {})
      expect(screen.getByText('暂无会话').getAttribute('data-row-key')).toBe('empty')
      fireEvent.change(screen.getByPlaceholderText('搜索会话…'), { target: { value: 'x' } })
      expect(screen.getByRole('status')).toBeTruthy()
      await act(async () => { await vi.advanceTimersByTimeAsync(250) })
      expect(screen.getByText('无匹配会话')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('sends the archived filter choice with each search and shows archived rows grayed with an unarchive control', async () => {
    vi.useFakeTimers()
    try {
      const archivedSummary = summary('arch-1', 1, { displayTitle: 'Archived hit' })
      const searchSessions = vi.fn<WorkspaceBrowserProps['searchSessions']>((request, signal) =>
        request.archived === 'exclude'
          ? streamPage({ items: [], hasMore: false })(request, signal)
          : streamPage({
            items: [{ sessionId: sid('arch-1'), field: 'response' as const, snippet: 'archived excerpt', highlights: [] }],
            hasMore: false,
          })(request, signal))
      const unarchiveSession = vi.fn(async () => {})
      mount({
        useSessions: hook(sessionState([archivedSummary])),
        useWorkspaces: hook({
          ...workspaceState([workspace('alpha', ['arch-1'])]),
          archivedSessionIds: [sid('arch-1')],
        }),
        searchSessions,
        unarchiveSession,
      })
      // The list hides archived rows by default; search excludes them too.
      fireEvent.change(screen.getByPlaceholderText('搜索会话…'), { target: { value: 'archived' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(250) })
      expect(screen.queryByText('Archived hit')).toBeNull()
      expect(searchSessions).toHaveBeenLastCalledWith(
        { query: 'archived', archived: 'exclude' }, expect.any(AbortSignal),
      )

      fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
      fireEvent.click(screen.getByRole('menuitem', { name: '仅看已归档' }))
      await act(async () => { await vi.advanceTimersByTimeAsync(250) })
      // The archived-only list shows the row, grayed, with the restore control.
      const row = screen.getAllByText((_, element) => element?.textContent === 'Archived hit').at(-1)!
        .closest('[role="treeitem"]') as HTMLElement
      expect(row.className).toContain('archived')
      expect(screen.getByRole('button', { name: '取消归档' })).toBeTruthy()
      expect(searchSessions).toHaveBeenLastCalledWith(
        { query: 'archived', archived: 'only' }, expect.any(AbortSignal),
      )
      fireEvent.click(screen.getByRole('button', { name: '取消归档' }))
      expect(unarchiveSession).toHaveBeenCalledWith(sid('arch-1'))
    } finally {
      vi.useRealTimers()
    }
  })

  it('reveals the next bounded page through Show more with seen exclusions and continuation', async () => {
    vi.useFakeTimers()
    try {
      const first = { sessionId: sid('hit-1'), field: 'response' as const, snippet: 'first excerpt', highlights: [] }
      const second = { sessionId: sid('hit-2'), field: 'response' as const, snippet: 'second excerpt', highlights: [] }
      const searchSessions = vi.fn<WorkspaceBrowserProps['searchSessions']>((request) => {
        const items = request.expanded === true ? [second] : [first]
        return (async function* () {
          yield { type: 'matches' as const, items }
          yield { type: 'done' as const, hasMore: request.expanded !== true, available: true, complete: true }
        })()
      })
      mount({
        useSessions: hook(sessionState([summary('hit-1', 2), summary('hit-2', 1)])),
        searchSessions,
      })
      fireEvent.change(screen.getByPlaceholderText('搜索会话…'), { target: { value: 'hit' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(250) })
      expect(screen.getAllByText((_, element) => element?.textContent === 'hit-1').length).toBeGreaterThan(0)

      fireEvent.click(screen.getByRole('button', { name: '展开更多结果' }))
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(searchSessions).toHaveBeenLastCalledWith({
        query: 'hit', archived: 'exclude', expanded: true, seen: [sid('hit-1')], continuation: true,
      }, expect.any(AbortSignal))
      expect(screen.getAllByText((_, element) => element?.textContent === 'hit-2').length).toBeGreaterThan(0)
      // The window is settled: no More remains and no skeleton pulses.
      expect(screen.queryByRole('button', { name: '展开更多结果' })).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('repeats an incomplete search on the synced pause and settles when the index catches up', async () => {
    vi.useFakeTimers()
    try {
      const hit = { sessionId: sid('late-hit'), field: 'response' as const, snippet: 'late excerpt', highlights: [] }
      let attempt = 0
      const searchSessions = vi.fn((_request: unknown, signal: AbortSignal) => (async function* () {
        attempt += 1
        if (attempt === 1) {
          yield { type: 'done' as const, hasMore: false, available: true, complete: false,
            progress: { state: 'indexing' as const } }
          // Stalling keeps the retry machinery in charge; abort ends it.
          await new Promise<void>((resolve) => {
            signal.addEventListener('abort', () => { resolve() })
          })
          return
        }
        yield { type: 'matches' as const, items: [hit] }
        yield { type: 'done' as const, hasMore: false, available: true, complete: true }
      })())
      mount({
        useSessions: hook(sessionState([summary('late-hit', 1)])),
        searchSessions,
      })
      fireEvent.change(screen.getByPlaceholderText('搜索会话…'), { target: { value: 'late' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(250) })
      // First pass reports incomplete coverage; the skeleton keeps pulsing.
      expect(screen.getByRole('status')).toBeTruthy()
      expect(searchSessions).toHaveBeenCalledOnce()
      expect((searchSessions.mock.calls[0]?.[0] as { continuation?: boolean } | undefined)?.continuation).toBeUndefined()

      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(searchSessions).toHaveBeenCalledTimes(2)
      expect((searchSessions.mock.calls[1]?.[0] as { continuation?: boolean } | undefined)?.continuation).toBe(true)
      expect(screen.getAllByText((_, element) => element?.textContent === 'late-hit').length).toBeGreaterThan(0)
      expect(screen.queryByRole('status')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('rail state renders no region control and expands on the search request', () => {
    vi.useFakeTimers()
    try {
      const expandSidebar = vi.fn()
      const b = mount({ wide: false, expandSidebar })
      // Neither the wide chrome nor a rail control: the collapsed column
      // carries no region icon of its own.
      expect(screen.queryByText('工作区')).toBeNull()
      expect(screen.queryByPlaceholderText('搜索会话…')).toBeNull()
      expect(screen.queryByRole('button', { name: '搜索会话' })).toBeNull()
      expect(screen.queryByRole('button', { name: '添加工作区' })).toBeNull()
      // The command expands the column; the wide flip mounts the input and
      // focuses it after the slide.
      act(() => { b.props.requestSearch() })
      expect(expandSidebar).toHaveBeenCalledTimes(1)
      rerender(b, { wide: true })
      const input = screen.getByPlaceholderText('搜索会话…')
      act(() => { vi.advanceTimersByTime(300) })
      expect(document.activeElement).toBe(input)
      // Wide search button is decorative (tabIndex -1, no expand call).
      fireEvent.click(screen.getByRole('button', { name: '搜索会话' }))
      expect(expandSidebar).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the requested search open across a document click while the expand settles', () => {
    vi.useFakeTimers()
    try {
      const b = mount({ wide: false })
      act(() => { b.props.requestSearch() })
      rerender(b, { wide: true })
      // The outside-click listener mounts on the wide flip, while the request
      // that opened the search is still waiting out the slide: a click landing
      // in that window must not dismiss the search it just opened.
      fireEvent.click(document.body)
      expect(screen.getByRole('button', { name: '搜索会话' }).getAttribute('aria-expanded')).toBe('true')
      act(() => { vi.advanceTimersByTime(300) })
      expect(document.activeElement).toBe(screen.getByPlaceholderText('搜索会话…'))
      // The gesture has settled: outside clicks dismiss the search again.
      fireEvent.click(document.body)
      expect(screen.getByRole('button', { name: '搜索会话' }).getAttribute('aria-expanded')).toBe('false')
    } finally {
      vi.useRealTimers()
    }
  })

  it('rail add request expands, then raises the directory flow once the button mounts', () => {
    vi.useFakeTimers()
    try {
      const expandSidebar = vi.fn()
      const b = mount({ wide: false, expandSidebar, useWorkspaces: hook(workspaceState([workspace('alpha', [])])) })
      act(() => { b.props.requestAddWorkspace() })
      expect(expandSidebar).toHaveBeenCalledTimes(1)
      // The picker waits for the slide: its anchor button is wide-only, and an
      // early open would place the menu from a missing anchor rect.
      expect(screen.queryByTestId('directory-flow')).toBeNull()
      rerender(b, { wide: true })
      act(() => { vi.advanceTimersByTime(300) })
      // Adding is the header's only action, so the gesture IS that action: no
      // one-row popover, and existing workspaces stay in the tree below.
      expect(screen.queryByRole('menu')).toBeNull()
      expect(screen.queryByRole('menuitem', { name: 'alpha' })).toBeNull()
      expect(screen.getByTestId('directory-flow')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('hides the add button when no directory-flow occupant is composed', () => {
    mount({
      useWorkspaces: hook(workspaceState([workspace('alpha', [])])),
      useDirectoryFlow: bindSnapshotSelector({ getSnapshot: () => false, subscribe: () => () => {} }),
    })
    // Nothing to add with, so the header offers no dead button.
    expect(screen.queryByRole('button', { name: '添加工作区' })).toBeNull()
    expect(screen.getByText('alpha')).toBeTruthy()
  })

  it('uses the full expanded Workspace section when resolving a Workspace drop half', () => {
    const insertWorkspaceBefore = vi.fn(async () => {})
    const sessions = sessionState(Array.from({ length: 5 }, (_, index) => summary(`beta-${index}`, index)))
    mount({
      useSessions: hook(sessions),
      useWorkspaces: hook(workspaceState([
        workspace('alpha', []),
        workspace('beta', sessions.ids),
        workspace('tail', []),
      ])),
      insertWorkspaceBefore,
    })
    fireEvent.click(screen.getByText('beta'))
    const source = screen.getByText('tail').closest('[role="treeitem"]') as HTMLElement
    let targetSection = screen.getByText('beta').closest('[role="treeitem"]')?.parentElement as HTMLElement
    while (targetSection.parentElement?.getAttribute('role') !== 'tree') {
      targetSection = targetSection.parentElement as HTMLElement
    }
    targetSection.getBoundingClientRect = () => ({
      top: 100, bottom: 300, left: 0, right: 200, width: 200, height: 200, x: 0, y: 100, toJSON: () => ({}),
    })
    fireEvent.dragStart(source, { dataTransfer: dragData() })
    // y=190 is below the header row but still in the top half of the whole
    // expanded section, so the target is before beta rather than after it.
    fireDrag(targetSection, 'drop', 190)
    expect(insertWorkspaceBefore).toHaveBeenCalledWith(wid('tail'), wid('beta'))
  })

  it('draws the first Workspace insertion boundary on the scroll container', () => {
    mount({
      useWorkspaces: hook(workspaceState([
        workspace('alpha', []),
        workspace('beta', []),
      ])),
    })
    const source = screen.getByText('beta').closest('[role="treeitem"]') as HTMLElement
    let firstSection = screen.getByText('alpha').closest('[role="treeitem"]')?.parentElement as HTMLElement
    while (firstSection.parentElement?.getAttribute('role') !== 'tree') {
      firstSection = firstSection.parentElement as HTMLElement
    }
    firstSection.getBoundingClientRect = () => ({
      top: 100, bottom: 134, left: 0, right: 200, width: 200, height: 34, x: 0, y: 100, toJSON: () => ({}),
    })
    fireEvent.dragStart(source, { dataTransfer: dragData() })
    fireDrag(firstSection, 'dragOver', 105)
    expect(firstSection.parentElement?.className).toContain('listTopDropActive')
    const marker = firstSection.parentElement?.previousElementSibling
    expect(marker?.className).toContain('listTopDropIndicator')
  })

  it('accepts a document-level drop and commits the last Workspace marker on drag end', () => {
    const insertWorkspaceBefore = vi.fn(async () => {})
    mount({
      useWorkspaces: hook(workspaceState([
        workspace('alpha', []),
        workspace('beta', []),
        workspace('tail', []),
      ])),
      insertWorkspaceBefore,
    })
    const source = screen.getByText('tail').closest('[role="treeitem"]') as HTMLElement
    let target = screen.getByText('beta').closest('[role="treeitem"]')?.parentElement as HTMLElement
    while (target.parentElement?.getAttribute('role') !== 'tree') {
      target = target.parentElement as HTMLElement
    }
    target.getBoundingClientRect = () => ({
      top: 100, bottom: 134, left: 0, right: 200, width: 200, height: 34, x: 0, y: 100, toJSON: () => ({}),
    })
    fireEvent.dragStart(source, { dataTransfer: dragData() })
    fireDrag(target, 'dragOver', 105)
    const outsideDrop = createEvent.drop(document.body)
    Object.defineProperty(outsideDrop, 'dataTransfer', { value: dragData() })
    fireEvent(document.body, outsideDrop)
    expect(outsideDrop.defaultPrevented).toBe(true)
    fireEvent.dragEnd(source)
    expect(insertWorkspaceBefore).toHaveBeenCalledWith(wid('tail'), wid('beta'))
  })

  it('persists a grouped drag locally and skips no-op drops', () => {
    const sessions = sessionState([summary('one', 3), summary('two', 2), summary('three', 1)])
    const b = mount({
      useSessions: hook(sessions),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['one', 'two', 'three'])])),
    })
    fireEvent.click(screen.getByText('alpha'))
    const rows = screen.getAllByRole('treeitem').slice(1) // drop the group header
    const [one, , three] = rows as [HTMLElement, HTMLElement, HTMLElement]
    three.getBoundingClientRect = () => ({
      top: 200, bottom: 234, left: 0, right: 200, width: 200, height: 34, x: 0, y: 200, toJSON: () => ({}),
    })
    const dataTransfer = dragData()
    fireEvent.dragStart(one, { dataTransfer })
    // Drop on the top half of "three": insert one before three.
    fireDrag(three, 'dragOver', 205)
    fireDrag(three, 'drop', 205)
    expect(b.store.getSnapshot().sessionOrderByAccount.alpha).toEqual(['two', 'one', 'three'])

    // Dropping right back onto its own position is a no-op — top half
    // (anchor = itself) and bottom half (anchor = the next root) alike.
    fireEvent.dragStart(one, { dataTransfer })
    one.getBoundingClientRect = () => ({
      top: 100, bottom: 134, left: 0, right: 200, width: 200, height: 34, x: 0, y: 100, toJSON: () => ({}),
    })
    fireDrag(one, 'dragOver', 105)
    fireDrag(one, 'drop', 105)
    expect(b.store.getSnapshot().sessionOrderByAccount.alpha).toEqual(['two', 'one', 'three'])
    fireEvent.dragStart(one, { dataTransfer })
    fireDrag(one, 'drop', 130)
    expect(b.store.getSnapshot().sessionOrderByAccount.alpha).toEqual(['two', 'one', 'three'])
  })

  it('persists Ungrouped drag order in both modes', async () => {
    const sessions = sessionState([summary('one', 3), summary('two', 2), summary('three', 1)])
    const b = mount({
      useSessions: hook(sessions),
      useWorkspaces: hook(workspaceState([])),
    })
    fireEvent.click(screen.getByText('未分组'))

    const dragAfter = (sourceTitle: string, targetTitle: string): void => {
      const source = screen.getByText(sourceTitle).closest('[role="treeitem"]') as HTMLElement
      const target = screen.getByText(targetTitle).closest('[role="treeitem"]') as HTMLElement
      target.getBoundingClientRect = () => ({
        top: 150, bottom: 184, left: 0, right: 200, width: 200, height: 34, x: 0, y: 150, toJSON: () => ({}),
      })
      fireEvent.dragStart(source, { dataTransfer: dragData() })
      fireDrag(target, 'drop', 180)
    }

    dragAfter('one', 'three')
    expect(b.store.getSnapshot().sessionOrderByAccount[UNGROUPED_KEY]).toEqual(['two', 'three', 'one'])
    dragAfter('two', 'one')
    expect(b.store.getSnapshot().sessionOrderByAccount[UNGROUPED_KEY]).toEqual(['three', 'one', 'two'])

    fireEvent.click(screen.getByRole('button', { name: '视图选项' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '最近更新' }))
    await waitFor(() => {
      expect(screen.getAllByRole('treeitem').slice(1).map(row => row.textContent)).toEqual([
        expect.stringContaining('one'), expect.stringContaining('two'), expect.stringContaining('three'),
      ])
      expect(b.store.getSnapshot().sessionOrderByAccount).toEqual({})
    })
    dragAfter('one', 'three')
    expect(b.store.getSnapshot().sessionOrderByAccount[UNGROUPED_KEY]).toEqual(['two', 'three', 'one'])

    b.view.unmount()
    const restored = mount({
      useSessions: hook(sessions),
      useWorkspaces: hook(workspaceState([])),
    })
    expect(restored.store.getSnapshot().sessionOrderByAccount[UNGROUPED_KEY]).toEqual(['two', 'three', 'one'])
    expect(screen.getAllByRole('treeitem').slice(1).map(row => row.textContent)).toEqual([
      expect.stringContaining('two'),
      expect.stringContaining('three'),
      expect.stringContaining('one'),
    ])
  })

  it('ignores a drag whose source left the group in flight', () => {
    const sessions = sessionState([summary('one', 2), summary('two', 1)])
    const b = mount({
      useSessions: hook(sessions),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['one', 'two'])])),
    })
    fireEvent.click(screen.getByText('alpha'))
    const one = screen.getByText('one').closest('[role="treeitem"]') as HTMLElement
    fireEvent.dragStart(one, { dataTransfer: dragData() })
    // The host dropped "one" from the workspace account while the drag is in
    // flight: the source index is gone but the drop still resolves its anchor.
    rerender(b, { useWorkspaces: hook(workspaceState([workspace('alpha', ['two'])])) })
    const two = screen.getByText('two').closest('[role="treeitem"]') as HTMLElement
    two.getBoundingClientRect = () => ({
      top: 150, bottom: 184, left: 0, right: 200, width: 200, height: 34, x: 0, y: 150, toJSON: () => ({}),
    })
    fireDrag(two, 'drop', 155)
    expect(b.store.getSnapshot().sessionOrderByAccount.alpha).toEqual(['two'])
  })

  it('drag end without a drop clears markers; bottom-half drop appends past the last row', () => {
    const sessions = sessionState([summary('one', 2), summary('two', 1)])
    const b = mount({
      useSessions: hook(sessions),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['one', 'two'])])),
    })
    fireEvent.click(screen.getByText('alpha'))
    const [one, two] = screen.getAllByRole('treeitem').slice(1) as [HTMLElement, HTMLElement]
    two.getBoundingClientRect = () => ({
      top: 150, bottom: 184, left: 0, right: 200, width: 200, height: 34, x: 0, y: 150, toJSON: () => ({}),
    })
    const dataTransfer = dragData()
    fireEvent.dragStart(one, { dataTransfer })
    fireEvent.dragEnd(one)
    // The drag ended: rows no longer accept drops.
    fireDrag(two, 'drop', 180)
    expect(b.store.getSnapshot().sessionOrderByAccount.alpha).toEqual(['one', 'two'])

    // Bottom half of the last row: append (anchor omitted).
    fireEvent.dragStart(one, { dataTransfer })
    fireDrag(two, 'dragOver', 180)
    fireDrag(two, 'drop', 180)
    expect(b.store.getSnapshot().sessionOrderByAccount.alpha).toEqual(['two', 'one'])
  })

  it('accepts a document-level drop and commits the last Session marker on drag end', () => {
    const b = mount({
      useSessions: hook(sessionState([summary('one', 2), summary('two', 1)])),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['one', 'two'])])),
    })
    fireEvent.click(screen.getByText('alpha'))
    const [one, two] = screen.getAllByRole('treeitem').slice(1) as [HTMLElement, HTMLElement]
    two.getBoundingClientRect = () => ({
      top: 150, bottom: 184, left: 0, right: 200, width: 200, height: 34, x: 0, y: 150, toJSON: () => ({}),
    })
    fireEvent.dragStart(one, { dataTransfer: dragData() })
    fireDrag(two, 'dragOver', 180)
    const outsideDrop = createEvent.drop(document.body)
    Object.defineProperty(outsideDrop, 'dataTransfer', { value: dragData() })
    fireEvent(document.body, outsideDrop)
    expect(outsideDrop.defaultPrevented).toBe(true)
    fireEvent.dragEnd(one)
    expect(b.store.getSnapshot().sessionOrderByAccount.alpha).toEqual(['two', 'one'])
  })

  it('workspace group menu offers the Edit workspace entry and the danger delete row', () => {
    const onRequestEdit = vi.fn()
    mount({
      useWorkspaces: hook(workspaceState([workspace('alpha', [], 'Alpha'), workspace('beta', [], 'Beta')])),
      requestProjectEdit: onRequestEdit,
    })
    fireEvent.click(screen.getByRole('button', { name: '工作区“Alpha”的操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '编辑工作区…' }))
    expect(onRequestEdit).toHaveBeenCalledWith(wid('alpha'))
  })

  it('pins and unpins a Workspace from its menu and logs rejected calls', async () => {
    const pinWorkspace = vi.fn(async () => {})
    const unpinWorkspace = vi.fn(async () => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const browser = mount({
        useWorkspaces: hook(workspaceState([workspace('alpha', [], 'Alpha')])),
        pinWorkspace, unpinWorkspace,
      })
      fireEvent.click(screen.getByRole('button', { name: '工作区“Alpha”的操作' }))
      fireEvent.click(screen.getByRole('menuitem', { name: '置顶工作区' }))
      expect(pinWorkspace).toHaveBeenCalledWith(wid('alpha'))
      rerender(browser, {
        useWorkspaces: hook(workspaceState([{ ...workspace('alpha', [], 'Alpha'), pinned: true, pinnedAt: '2026-01-02T00:00:00.000Z' }])),
      })
      const pin = screen.getByRole('button', { name: '取消置顶工作区' })
      fireEvent.click(pin)
      expect(unpinWorkspace).toHaveBeenCalledWith(wid('alpha'))
      fireEvent.click(screen.getByRole('button', { name: '工作区“Alpha”的操作' }))
      fireEvent.click(screen.getByRole('menuitem', { name: '取消置顶工作区' }))
      expect(unpinWorkspace).toHaveBeenCalledTimes(2)
      unpinWorkspace.mockRejectedValueOnce(new Error('unpin denied'))
      fireEvent.click(screen.getByRole('button', { name: '工作区“Alpha”的操作' }))
      fireEvent.click(screen.getByRole('menuitem', { name: '取消置顶工作区' }))
      await waitFor(() => { expect(warn).toHaveBeenCalledWith('workspace unpin rejected:', expect.any(Error)) })
      rerender(browser, {
        useWorkspaces: hook(workspaceState([workspace('alpha', [], 'Alpha')])),
      })
      pinWorkspace.mockRejectedValueOnce(new Error('pin denied'))
      fireEvent.click(screen.getByRole('button', { name: '工作区“Alpha”的操作' }))
      fireEvent.click(screen.getByRole('menuitem', { name: '置顶工作区' }))
      await waitFor(() => { expect(warn).toHaveBeenCalledWith('workspace pin rejected:', expect.any(Error)) })
    } finally { warn.mockRestore() }
  })

  it('confirms Workspace deletion, explains retention, and blocks duplicate submission', async () => {
    let resolveDelete!: () => void
    const deleteWorkspace = vi.fn(() => new Promise<void>((resolve) => { resolveDelete = resolve }))
    const browser = mount({
      useWorkspaces: hook(workspaceState([workspace('alpha', ['session'], 'Alpha')])),
      deleteWorkspace,
    })
    fireEvent.click(screen.getByRole('button', { name: '工作区“Alpha”的操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '删除工作区' }))
    const dialog = screen.getByRole('dialog', { name: '删除工作区' })
    expect(dialog.textContent).toContain('将把“Alpha”从工作区列表中移除')
    expect(dialog.textContent).toContain('文件夹与会话记录会保留')
    expect(dialog.textContent).toContain('其会话将显示在“未分组”下')

    const confirm = screen.getByRole<HTMLButtonElement>('button', { name: '删除工作区' })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    expect(deleteWorkspace).toHaveBeenCalledOnce()
    expect(deleteWorkspace).toHaveBeenCalledWith(wid('alpha'))
    expect(confirm.disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '取消' }).disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toBe('正在删除工作区…')
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    expect(screen.getByRole('dialog', { name: '删除工作区' })).toBeTruthy()
    await act(async () => { resolveDelete() })
    // RPC success alone does not close: the component waits until its
    // useWorkspaces projection has committed the removal, preventing a stale
    // Workspace frame from leaking into the next gesture.
    expect(screen.getByRole('dialog', { name: '删除工作区' })).toBeTruthy()
    rerender(browser, { useWorkspaces: hook(workspaceState([])) })
    expect(screen.queryByRole('dialog', { name: '删除工作区' })).toBeNull()
  })

  it('keeps the delete dialog open on failure and allows retry or cancellation', async () => {
    const deleteWorkspace = vi.fn()
      .mockRejectedValueOnce(new Error('storage unavailable'))
      .mockRejectedValueOnce('denied')
    mount({
      useWorkspaces: hook(workspaceState([workspace('alpha', [], 'Alpha')])),
      deleteWorkspace,
    })
    fireEvent.click(screen.getByRole('button', { name: '工作区“Alpha”的操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '删除工作区' }))
    fireEvent.click(screen.getByRole('button', { name: '删除工作区' }))
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe('storage unavailable') })
    expect(screen.getByRole('dialog', { name: '删除工作区' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '删除工作区' }))
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe('denied') })
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('dialog', { name: '删除工作区' })).toBeNull()
  })

  it('Cancel, Escape, and Close dismiss deletion without calling the action', () => {
    const deleteWorkspace = vi.fn(async () => {})
    mount({
      useWorkspaces: hook(workspaceState([workspace('alpha', [], 'Alpha')])),
      deleteWorkspace,
    })
    const open = () => {
      fireEvent.click(screen.getByRole('button', { name: '工作区“Alpha”的操作' }))
      fireEvent.click(screen.getByRole('menuitem', { name: '删除工作区' }))
    }
    open()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    open()
    fireEvent.keyDown(document, { key: 'Escape' })
    open()
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    expect(deleteWorkspace).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: '删除工作区' })).toBeNull()
  })

  it('search hides drag affordances (rows are not draggable during search)', () => {
    const sessions = sessionState([summary('needle-a', 2, { displayTitle: 'Needle A' })])
    mount({
      useSessions: hook(sessions),
      useWorkspaces: hook(workspaceState([workspace('alpha', ['needle-a'])])),
    })
    fireEvent.change(screen.getByPlaceholderText('搜索会话…'), { target: { value: 'needle' } })
    const row = screen.getAllByText((_, element) => element?.textContent === 'Needle A').at(-1)!.closest('[role="treeitem"]') as HTMLElement
    expect(row.hasAttribute('draggable')).toBe(false)
  })
})


describe('Workspace tree grouping', () => {
  beforeEach(() => {
    createWorkspaceViewStore().create().actions.setGroupBy('workspace-tree')
  })
  const root = { ...workspace('root', ['root-session'], 'Projects'), path: '/projects' }
  const team = workspace('team', ['team-session'], 'Team')
  const child = { ...workspace('child', ['child-session'], 'Child'), path: '/projects/team/child' }
  const section = (title: string) => screen.getByText(title).closest<HTMLElement>('[class*="groupSection"]')!

  it('adopts a parent directory and opens its Session without confirmation', async () => {
    const b = mount({
      useWorkspaces: hook(workspaceState([child])),
      createWorkspace: vi.fn(async () => root),
      renderSlot: ((_name: string, owner: DirectoryFlowOwnerProps) => owner.open
        ? <button onClick={() => { owner.onPicked('/projects') }}>Pick directory</button> : null) as WorkspaceBrowserProps['renderSlot'],
    })
    fireEvent.click(screen.getByRole('button', { name: '添加工作区' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pick directory' }))
    await waitFor(() => { expect(b.props.startSession).toHaveBeenCalledWith(wid('root')) })
    expect(b.props.createWorkspace).toHaveBeenCalledWith({ path: '/projects' })
    expect(screen.queryByRole('dialog')).toBeNull()
    rerender(b, { useWorkspaces: hook(workspaceState([child, root])) })
    expect(within(section('Projects')).getByText('Child')).toBeTruthy()
  })

  it('nests newly registered ancestors and children while retaining each Workspace session', () => {
    const b = mount({
      useSessions: hook(sessionState([summary('root-session', 1), summary('team-session', 2), summary('child-session', 3)])),
      useWorkspaces: hook(workspaceState([child, root])),
    })
    expect(within(section('Projects')).getByText('Child')).toBeTruthy()
    rerender(b, { useWorkspaces: hook(workspaceState([child, team, root])) })
    expect(within(section('Projects')).getByText('Team')).toBeTruthy()
    expect(within(section('Team')).getByText('Child')).toBeTruthy()
    expect(within(section('Team')).queryByText('root-session')).toBeNull()
    expect(within(section('Projects')).getByText('root-session')).toBeTruthy()
    expect(within(section('Team')).getByText('team-session')).toBeTruthy()
    expect(screen.getAllByText('Child')).toHaveLength(1)
    fireEvent.click(screen.getByText('Child'))
    expect(within(section('Child')).getByText('child-session')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '在“Projects”中新建会话' }))
    expect(b.props.startSession).toHaveBeenCalledWith(root.workspaceId)
    rerender(b, { useWorkspaces: hook(workspaceState([child, root])) })
    expect(screen.queryByText('Team')).toBeNull()
    expect(within(section('Projects')).getByText('Child')).toBeTruthy()
  })

  it('restores collapsed ancestors and keeps the flat view independent', () => {
    const b = mount({ useWorkspaces: hook(workspaceState([root, team, child])) })
    fireEvent.click(screen.getByText('Projects'))
    expect(screen.queryByText('Team')).toBeNull()
    b.view.unmount()
    const restored = mount({ useWorkspaces: b.props.useWorkspaces })
    expect(screen.queryByText('Child')).toBeNull()
    fireEvent.click(screen.getByText('Projects'))
    expect(screen.getByText('Child')).toBeTruthy()
    act(() => { restored.store.actions.setGroupBy('flat') })
    expect(screen.queryByText('Projects')).toBeNull()
    act(() => { restored.store.actions.setGroupBy('workspace-tree') })
    expect(screen.getByText('Child')).toBeTruthy()
  })

  it('drops after an expanded parent through its last descendant', () => {
    const outside = { ...workspace('outside', []), path: '/outside' }
    const tail = { ...workspace('tail', []), path: '/tail' }
    const b = mount({ useWorkspaces: hook(workspaceState([outside, root, team, child, tail])) })
    section('Projects').getBoundingClientRect = () => ({
      top: 0, bottom: 200, left: 0, right: 200, width: 200, height: 200,
      x: 0, y: 0, toJSON: () => ({}),
    })
    const source = screen.getByText('outside').closest('[role="treeitem"]')!
    fireEvent.dragStart(source, { dataTransfer: dragData() })
    fireDrag(section('Child'), 'dragOver', 190)
    fireDrag(section('Child'), 'drop', 190)
    fireEvent.dragEnd(source)
    expect(b.props.insertWorkspaceBefore).toHaveBeenCalledExactlyOnceWith(wid('outside'), wid('tail'))
  })

  it('avoids a Host reorder when only descendants separate adjacent siblings', () => {
    const outside = { ...workspace('outside', []), path: '/outside' }
    const b = mount({ useWorkspaces: hook(workspaceState([root, child, outside])) })
    section('outside').getBoundingClientRect = () => ({
      top: 0, bottom: 200, left: 0, right: 200, width: 200, height: 200,
      x: 0, y: 0, toJSON: () => ({}),
    })
    const source = screen.getByText('Projects').closest('[role="treeitem"]')!
    fireEvent.dragStart(source, { dataTransfer: dragData() })
    fireDrag(section('outside'), 'drop', 10)
    fireEvent.dragEnd(source)
    expect(b.props.insertWorkspaceBefore).not.toHaveBeenCalled()
  })

  it('moves a parent with its descendants while preserving their order', () => {
    const outside = { ...workspace('outside', []), path: '/outside' }
    const other = workspace('other', [])
    const b = mount({ useWorkspaces: hook(workspaceState([root, team, child, other, outside])) })
    const source = screen.getByText('Projects').closest('[role="treeitem"]')!
    fireEvent.dragStart(source, { dataTransfer: dragData() })
    fireDrag(section('outside'), 'drop', 100)
    fireEvent.dragEnd(source)
    expect(b.props.insertWorkspaceBefore).toHaveBeenCalledExactlyOnceWith(root.workspaceId, undefined)
    rerender(b, { useWorkspaces: hook(workspaceState([team, child, other, outside, root])) })
    const badge = t('badge.ordinary')
    expect(screen.getAllByRole('treeitem').map(row => row.textContent)).toEqual([
      `${badge}outside`, `${badge}Projects`, `${badge}Team`, `${badge}Child`, `${badge}other`,
    ])
    expect(within(section('Team')).getByText('Child')).toBeTruthy()
  })

  it('keeps a saved ancestor collapse and highlights the current descendant', () => {
    const b = mount({ useWorkspaces: hook(workspaceState([root, team, child])) })
    fireEvent.click(screen.getByText('Projects'))
    rerender(b, {
      useSessions: hook(sessionState([summary('child-session', 1)], { main: sid('child-session') })),
    })
    expect(screen.queryByText('Child')).toBeNull()
    expect(b.store.getSnapshot().groupExpansion.root).toBe(false)
    expect(section('Projects').querySelector('[class*="folderActive"]')).not.toBeNull()
  })

  it('reveals a search hit without persisting default-expanded ancestors', () => {
    const b = mount({
      useWorkspaces: hook(workspaceState([root, team, child])),
      useSessions: hook(sessionState([summary('child-session', 1)])),
    })
    fireEvent.change(screen.getByPlaceholderText('搜索会话…'), { target: { value: 'child-session' } })
    fireEvent.click(screen.getByRole('treeitem'))
    expect(b.store.getSnapshot().groupExpansion).toEqual({ child: true })
    expect(screen.getByText('child-session')).toBeTruthy()
  })

  it('keeps Workspace drag within its parent and uses the next displayed sibling as anchor', () => {
    const b = mount({ useWorkspaces: hook(workspaceState([
      workspace('alpha', []), { ...workspace('outside', []), path: '/elsewhere/outside' },
      workspace('beta', []), workspace('gamma', []), root,
    ])) })
    const alpha = screen.getByText('alpha').closest('[role="treeitem"]') as HTMLElement
    const beta = screen.getByText('beta').closest('[role="treeitem"]') as HTMLElement
    const outside = screen.getByText('outside').closest('[role="treeitem"]') as HTMLElement
    fireEvent.dragStart(alpha, { dataTransfer: dragData() })
    fireDrag(beta.parentElement as HTMLElement, 'dragOver', 100)
    fireDrag(outside.parentElement as HTMLElement, 'dragOver', 100)
    fireDrag(outside.parentElement as HTMLElement, 'drop', 100)
    fireEvent.dragEnd(alpha)
    expect(b.props.insertWorkspaceBefore).not.toHaveBeenCalled()
    fireEvent.dragStart(beta, { dataTransfer: dragData() })
    fireDrag(alpha.parentElement as HTMLElement, 'drop', 100)
    fireEvent.dragEnd(beta)
    expect(b.props.insertWorkspaceBefore).not.toHaveBeenCalled()
    fireEvent.dragStart(alpha, { dataTransfer: dragData() })
    fireDrag(beta.parentElement as HTMLElement, 'drop', 100)
    fireEvent.dragEnd(alpha)
    expect(b.props.insertWorkspaceBefore).toHaveBeenCalledOnce()
    expect(b.props.insertWorkspaceBefore).toHaveBeenCalledWith(wid('alpha'), wid('gamma'))
  })
})

describe('Sidebar header actions', () => {
  const header = (): HTMLElement => document.querySelector<HTMLElement>('[class*="sectionHeader"]')!
  const cluster = (): HTMLElement => screen.getByRole('button', { name: '视图选项' }).closest<HTMLElement>('[class*="headerActions"]')!
  const tags = (): string[] => [...header().children].map(child => child.tagName.toLowerCase())
  const buttons = (): string[] => [...header().querySelectorAll('button')].map(button => button.getAttribute('aria-label') ?? button.textContent ?? '')
  /** The header's markup without the ids React generates for each mount. */
  const markup = (): string => header().outerHTML.replace(/:r[0-9a-z:]+:/gu, ':r:')

  /**
   * The slots as a composition with one header action renders them: the action is a button that adds a fixed
   * directory, and the directory flow shows a way to pick and a way to fail while it is open.
   */
  function withAction() {
    const owners: WorkspaceHeaderActionOwnerProps[] = []
    const outcomes: boolean[] = []
    const rendered: string[] = []
    const renderSlot = ((name: string, owner: object) => {
      rendered.push(name)
      if (name === 'sidebar.workspaces.header.action') {
        const action = owner as WorkspaceHeaderActionOwnerProps
        owners.push(action)
        return (
          <button
            type="button"
            aria-label="Add from elsewhere"
            disabled={action.busy}
            onClick={() => { void action.addWorkspace('/elsewhere/project').then((added) => { outcomes.push(added) }) }}
          />
        )
      }
      const flow = owner as DirectoryFlowOwnerProps
      if (name !== 'sidebar.workspaces.directoryFlow' || !flow.open) return null
      return (
        <div data-testid="directory-flow">
          <button onClick={() => { flow.onPicked('/projects/picked') }}>Pick directory</button>
          <button onClick={() => { flow.onError('the chooser is missing') }}>Fail flow</button>
        </div>
      )
    }) as WorkspaceBrowserProps['renderSlot']
    return { owners, outcomes, rendered, renderSlot, action: () => screen.getByRole<HTMLButtonElement>('button', { name: 'Add from elsewhere' }) }
  }
  const counted = (count: number): WorkspaceBrowserProps['useHeaderActionCount'] => select => select(count)

  it('leaves the header as it is while no action is registered: the list is not rendered and nothing makes room for it', () => {
    const slots = withAction()
    mount({ renderSlot: slots.renderSlot })
    expect(slots.rendered).not.toContain('sidebar.workspaces.header.action')
    // The label, the search seat, and the cluster of the two buttons the header always had.
    expect(tags()).toEqual(['span', 'div', 'div', 'span'])
    expect(buttons()).toEqual(['搜索会话', '视图选项', '添加工作区'])
    expect(cluster().childElementCount).toBe(2)
    expect(header().querySelector('[style*="workspace-header-action-count"]')).toBeNull()
    // An entry that registers adds one element to the header; when it unregisters, the header is as it was.
    const before = markup()
    cleanup()
    const b = mount({ renderSlot: slots.renderSlot, useHeaderActionCount: counted(1) })
    expect(tags()).toEqual(['span', 'div', 'div', 'div', 'span'])
    rerender(b, { useHeaderActionCount: counted(0) })
    expect(markup()).toBe(before)
  })

  it('renders the actions immediately after the add button, and makes room for each in the cluster', () => {
    const slots = withAction()
    mount({ renderSlot: slots.renderSlot, useHeaderActionCount: counted(2) })
    // The actions follow the add button in the layout and in the focus order.
    expect(buttons()).toEqual(['搜索会话', '视图选项', '添加工作区', 'Add from elsewhere'])
    // They have a cluster of their own, the element after the one that ends with the add button, which is told
    // how many buttons it holds.
    const list = slots.action().parentElement!
    expect(list.previousElementSibling).toBe(cluster())
    expect(cluster().lastElementChild).toBe(screen.getByRole('button', { name: '添加工作区' }))
    expect(list.style.getPropertyValue('--workspace-header-action-count')).toBe('2')
    expect(slots.owners.at(-1)).toMatchObject({ busy: false })
  })

  it('adds a workspace for the directory an action obtained, as for a picked one', async () => {
    const created = workspace('elsewhere', [], 'Elsewhere')
    const slots = withAction()
    const b = mount({
      renderSlot: slots.renderSlot, useHeaderActionCount: counted(1),
      createWorkspace: vi.fn(async () => created),
    })
    fireEvent.click(slots.action())
    expect(b.props.createWorkspace).toHaveBeenCalledWith({ path: '/elsewhere/project' })
    await waitFor(() => { expect(slots.outcomes).toEqual([true]) })
    // The Workspace opens with a new Session, as after a picked directory.
    expect(b.props.startSession).toHaveBeenCalledWith(created.workspaceId)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('refuses a request while the directory flow is open, and leaves the flow open', async () => {
    const slots = withAction()
    const b = mount({ renderSlot: slots.renderSlot, useHeaderActionCount: counted(1) })
    fireEvent.click(screen.getByRole('button', { name: '添加工作区' }))
    expect(screen.getByTestId('directory-flow')).toBeTruthy()
    let outcome!: Promise<boolean>
    act(() => { outcome = slots.owners.at(-1)!.addWorkspace('/elsewhere/project') })
    await expect(outcome).resolves.toBe(false)
    expect(b.props.createWorkspace).not.toHaveBeenCalled()
    expect(b.props.startSession).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
    // The flow is still open, and its own pick is adopted.
    fireEvent.click(within(screen.getByTestId('directory-flow')).getByRole('button', { name: 'Pick directory' }))
    await waitFor(() => { expect(b.props.startSession).toHaveBeenCalledWith(wid('created')) })
    expect(b.props.createWorkspace).toHaveBeenCalledWith({ path: '/projects/picked' })
  })

  it('shows an action failure in the folder-error dialog without the retry, which only the directory flow can serve', async () => {
    const slots = withAction()
    const b = mount({
      renderSlot: slots.renderSlot, useHeaderActionCount: counted(1),
      createWorkspace: vi.fn(async () => { throw new Error('the directory is gone') }),
    })
    fireEvent.click(slots.action())
    await waitFor(() => { expect(slots.outcomes).toEqual([false]) })
    const dialog = screen.getByRole('dialog', { name: '无法打开文件夹' })
    expect(within(dialog).getByRole('alert').textContent).toBe('the directory is gone')
    expect(within(dialog).queryByRole('button', { name: '重新选择' })).toBeNull()
    expect(b.props.startSession).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    // A failure of the directory flow still offers the retry.
    fireEvent.click(screen.getByRole('button', { name: '添加工作区' }))
    fireEvent.click(screen.getByRole('button', { name: 'Fail flow' }))
    expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toBe('the chooser is missing')
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: '重新选择' })).toBeTruthy()
  })

  it('asks before an action adds a workspace inside the installation directory, and reports the answer as the outcome', async () => {
    const slots = withAction()
    const refusal = Object.assign(new Error('withheld'), {
      name: 'WorkspaceCreateError',
      rpcError: { code: 'workspace/installation-directory', message: 'withheld', details: { path: '/elsewhere/project' } },
    })
    const createWorkspace = vi.fn(async (input: { acceptInstallationDirectory?: boolean }) => {
      if (input.acceptInstallationDirectory !== true) throw refusal
      return workspace('created', [])
    })
    const b = mount({ renderSlot: slots.renderSlot, useHeaderActionCount: counted(1), createWorkspace })
    fireEvent.click(slots.action())
    // No directory flow picked this directory, so the dialog offers Cancel where the flow's retry would be.
    const dialog = await screen.findByRole('dialog', { name: '建议在其他位置添加工作区' })
    expect(within(dialog).queryByRole('button', { name: '重新选择' })).toBeNull()
    expect(slots.outcomes).toEqual([])
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: '取消' })) })
    await waitFor(() => { expect(slots.outcomes).toEqual([false]) })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(b.props.startSession).not.toHaveBeenCalled()

    fireEvent.click(slots.action())
    const proceed = await screen.findByRole('button', { name: '仍要添加' })
    await act(async () => { fireEvent.click(proceed) })
    await waitFor(() => { expect(slots.outcomes).toEqual([false, true]) })
    expect(createWorkspace).toHaveBeenLastCalledWith({ path: '/elsewhere/project', acceptInstallationDirectory: true })
    expect(b.props.startSession).toHaveBeenCalledWith(wid('created'))

    // A region that goes away under the open dialog still answers the action.
    createWorkspace.mockRejectedValueOnce(refusal)
    fireEvent.click(slots.action())
    await screen.findByRole('dialog', { name: '建议在其他位置添加工作区' })
    b.view.unmount()
    await waitFor(() => { expect(slots.outcomes).toEqual([false, true, false]) })
  })

  it('keeps an action where the page has no directory flow, so the header offers it alone', async () => {
    const slots = withAction()
    const b = mount({
      renderSlot: slots.renderSlot, useHeaderActionCount: counted(1),
      useDirectoryFlow: bindSnapshotSelector({ getSnapshot: () => false, subscribe: () => () => {} }),
    })
    expect(buttons()).toEqual(['搜索会话', '视图选项', 'Add from elsewhere'])
    fireEvent.click(slots.action())
    await waitFor(() => { expect(slots.outcomes).toEqual([true]) })
    expect(b.props.startSession).toHaveBeenCalledWith(wid('created'))
  })

  it('adds nothing for an action that answers after the region is gone', async () => {
    const slots = withAction()
    const b = mount({ renderSlot: slots.renderSlot, useHeaderActionCount: counted(1) })
    const { addWorkspace } = slots.owners.at(-1)!
    b.view.unmount()
    await expect(addWorkspace('/elsewhere/project')).resolves.toBe(false)
    expect(b.props.createWorkspace).not.toHaveBeenCalled()
  })

  it('renders no action in the collapsed rail, whose header carries no wide chrome', () => {
    const slots = withAction()
    mount({ renderSlot: slots.renderSlot, wide: false, useHeaderActionCount: counted(1) })
    expect(slots.rendered).not.toContain('sidebar.workspaces.header.action')
  })
})
