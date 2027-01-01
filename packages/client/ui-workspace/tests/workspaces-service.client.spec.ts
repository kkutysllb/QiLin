import { Context } from '@qilin-agent/kylin'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  ISessions, SessionListState, SessionReference, SessionSummary,
} from '@qilin-agent/api-session-controller/client'
import type { SubagentAddress } from '@qilin-agent/subagent/client'
import type {
  IWorkspaces, WorkspaceId, WorkspaceSnapshot, WorkspaceView,
} from '@qilin-agent/api-workspace-controller/client'
import type { ClientRemote, DirectoryListing } from '@qilin-agent/api-remotes/client'
import { RemoteError } from '@qilin-agent/client-test-runtime'
import type { RemoteResult } from '@qilin-agent/api-remotes/client'
import { SessionId } from '@qilin-agent/session/types'
import { LayoutController } from '@qilin-agent/client-ui-layout/client'
import type { MainPanelId } from '@qilin-agent/client-ui-layout/client'
import { DirectoryBrowseError, UiWorkspaceService } from '../src/client/navigation.ts'
import { createWorkspaceViewStore, FLAT_SESSION_ORDER_KEY } from '../src/client/stores.ts'

const sid = (id: string): SessionId => SessionId(id)
const wid = (id: string): WorkspaceId => id as WorkspaceId

const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function persistSelection(selection: {
  readonly sessionId?: SessionId
  readonly subagentAddress?: SubagentAddress
}): Map<string, string> {
  const backing = new Map([['qilin.sessions.current', JSON.stringify(selection)]])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => backing.get(key) ?? null,
    setItem: (key: string, value: string) => { backing.set(key, value) },
    removeItem: (key: string) => { backing.delete(key) },
  })
  return backing
}

function workspace(
  id: string,
  sessionIds: readonly SessionId[] = [],
  createdAt = '2026-01-01T00:00:00.000Z',
): WorkspaceView {
  return {
    workspaceId: wid(id),
    defaultEnvironmentId: `env-${id}` as WorkspaceView['defaultEnvironmentId'],
    path: `/w/${id}`,
    kind: 'directory',
    title: id,
    sessionIds,
    pinned: false,
    createdAt,
    updatedAt: createdAt,
  }
}

function summary(id: string, overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: sid(id),
    displayTitle: id,
    running: false,
    blank: false,
    updatedAt: 0,
    ...overrides,
    retainedBy: overrides.retainedBy ?? {},
  }
}

function sessionState(
  summaries: readonly SessionSummary[] = [],
  phase: SessionListState['phase'] = 'ready',
): SessionListState {
  return {
    ids: summaries.map(item => item.id),
    byId: Object.fromEntries(summaries.map(item => [item.id, item])),
    phase,
    projectionsBySession: {},
  }
}

function workspaceState(
  items: WorkspaceSnapshot['items'] = [],
  archivedSessionIds: readonly SessionId[] = [],
  pinnedSessionIds: readonly SessionId[] = [],
  phase: WorkspaceSnapshot['phase'] = 'ready',
): WorkspaceSnapshot {
  return {
    items,
    archivedSessionIds,
    pinnedSessionIds,
    deletingSessionIds: [],
    capabilities: { sessionDelete: true },
    phase,
    state: phase === 'ready' ? 'idle' : 'loading',
    error: null,
  }
}

class MutableSource<T> {
  private readonly listeners = new Set<() => void>()

  constructor(private value: T) {}

  getSnapshot(): T {
    return this.value
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  set(value: T): void {
    this.value = value
    for (const listener of [...this.listeners]) listener()
  }

  update(update: (value: T) => T): void {
    this.set(update(this.value))
  }

  listenersSnapshot(): readonly (() => void)[] {
    return [...this.listeners]
  }
}

interface RetainedSession {
  readonly reference: SessionReference
  readonly release: ReturnType<typeof vi.fn<() => void>>
}

class FakeSessions implements ISessions {
  readonly list: MutableSource<SessionListState>
  readonly create: ReturnType<typeof vi.fn<ISessions['create']>>
  readonly fork = vi.fn<ISessions['fork']>(async () => sid('forked'))
  readonly retained: RetainedSession[] = []
  readonly refreshProjections = vi.fn<ISessions['refreshProjections']>(() => Promise.resolve())
  readonly retain = vi.fn<ISessions['retain']>((target) => {
    const release = vi.fn<() => void>()
    const sessionId = typeof target === 'string' ? target : target.childSessionId
    const binding = { sessionId } as SessionReference['binding']
    const reference: SessionReference = {
      sessionId,
      binding,
      ready: Promise.resolve(binding),
      release,
      [Symbol.dispose]: release,
    }
    this.retained.push({ reference, release })
    return reference
  })
  readonly subagentAddress = vi.fn<ISessions['subagentAddress']>()
  declare readonly using: ISessions['using']
  declare readonly retainInfo: ISessions['retainInfo']
  declare readonly searchResultLimit: ISessions['searchResultLimit']
  readonly refresh = vi.fn<ISessions['refresh']>(() => Promise.resolve())
  declare readonly searchStream: ISessions['searchStream']
  declare readonly scope: ISessions['scope']
  declare readonly scopeOf: ISessions['scopeOf']
  declare readonly sessionOf: ISessions['sessionOf']
  readonly binding = vi.fn<ISessions['binding']>(() => undefined)

  constructor(initial: SessionListState) {
    this.list = new MutableSource(initial)
    this.create = vi.fn<ISessions['create']>(async options =>
      options?.sessionId ?? sid(`created-${String(options?.workspaceId ?? 'none')}`))
  }
}

class FakeWorkspaces implements IWorkspaces {
  readonly list: MutableSource<WorkspaceSnapshot>
  readonly environments = {
    getSnapshot: () => [] as IWorkspaces['environments']['getSnapshot'] extends () => infer R ? R : never,
    subscribe: (_listener: () => void) => () => {},
  }
  readonly unavailableDirectories = {
    getSnapshot: () => new Set<string>(),
    subscribe: (_listener: () => void) => () => {},
  }
  updateEnvironment: IWorkspaces['updateEnvironment'] = async () => {
    throw new Error('unused')
  }

  checkResources: IWorkspaces['checkResources'] = async () => false
  insideInstallationDirectory: IWorkspaces['insideInstallationDirectory'] = async () => false
  readonly archiveCalls: SessionId[] = []
  readonly unarchiveCalls: SessionId[] = []
  /** Delete requests recorded by the face. */
  readonly deleteCalls: SessionId[] = []
  onArchive: IWorkspaces['archiveSession'] = async (sessionId) => {
    this.list.update(state => ({
      ...state,
      archivedSessionIds: [...state.archivedSessionIds, sessionId],
    }))
  }

  onUnarchive: IWorkspaces['unarchiveSession'] = async (sessionId) => {
    this.list.update(state => ({
      ...state,
      archivedSessionIds: state.archivedSessionIds.filter(id => id !== sessionId),
    }))
  }

  /** Delete records the id and drops it from the archive set. */
  onDelete: IWorkspaces['deleteSession'] = async (sessionId) => {
    this.list.update(state => ({
      ...state,
      archivedSessionIds: state.archivedSessionIds.filter(id => id !== sessionId),
    }))
    return [sessionId]
  }

  declare readonly create: IWorkspaces['create']
  declare readonly rename: IWorkspaces['rename']
  declare readonly delete: IWorkspaces['delete']
  declare readonly insertBefore: IWorkspaces['insertBefore']
  declare readonly insertSessionBefore: IWorkspaces['insertSessionBefore']
  readonly pinCalls: SessionId[] = []
  readonly unpinCalls: SessionId[] = []
  readonly setPinnedCalls: Array<{ workspaceId: WorkspaceId; pinned: boolean }> = []
  onPin: IWorkspaces['pinSession'] = async (sessionId) => {
    this.list.update(state => ({
      ...state,
      pinnedSessionIds: [sessionId, ...state.pinnedSessionIds.filter(id => id !== sessionId)],
    }))
  }

  onUnpin: IWorkspaces['unpinSession'] = async (sessionId) => {
    this.list.update(state => ({
      ...state,
      pinnedSessionIds: state.pinnedSessionIds.filter(id => id !== sessionId),
    }))
  }

  constructor(initial: WorkspaceSnapshot) {
    this.list = new MutableSource(initial)
  }

  archiveSession(sessionId: SessionId): Promise<void> {
    this.archiveCalls.push(sessionId)
    return this.onArchive(sessionId)
  }

  unarchiveSession(sessionId: SessionId): Promise<void> {
    this.unarchiveCalls.push(sessionId)
    return this.onUnarchive(sessionId)
  }

  deleteSession(sessionId: SessionId): Promise<readonly SessionId[]> {
    this.deleteCalls.push(sessionId)
    return this.onDelete(sessionId)
  }

  pinSession(sessionId: SessionId): Promise<void> {
    this.pinCalls.push(sessionId)
    return this.onPin(sessionId)
  }

  unpinSession(sessionId: SessionId): Promise<void> {
    this.unpinCalls.push(sessionId)
    return this.onUnpin(sessionId)
  }

  setPinned(workspaceId: WorkspaceId, pinned: boolean): Promise<WorkspaceView> {
    this.setPinnedCalls.push({ workspaceId, pinned })
    const current = this.list.getSnapshot().items.find(item => item.workspaceId === workspaceId)
    if (current === undefined) return Promise.reject(new Error(`TestWorkspaces.setPinned: unknown workspace ${workspaceId}`))
    const next: WorkspaceView = { ...current, pinned, pinnedAt: pinned ? '2026-01-02T00:00:00.000Z' : undefined }
    this.list.update(state => ({
      ...state,
      items: state.items.map(item => item.workspaceId === workspaceId ? next : item),
    }))
    return Promise.resolve(next)
  }
}

const listing: DirectoryListing = {
  path: '/home/u',
  home: '/home/u',
  crumbs: [{ name: '/', path: '/', hidden: false }],
  entries: [{ name: 'project', path: '/home/u/project', hidden: false }],
  truncated: false,
}

/** The directory-picking Remote namespace, recorded and scripted per case. */
class FakeDirectoryPicker {
  readonly calls: { method: string; payload: unknown }[] = []

  onPick: () => Promise<RemoteResult<string | null>> = () => Promise.resolve({ ok: true, value: null })
  onList: () => Promise<RemoteResult<DirectoryListing>> = () => Promise.resolve({ ok: true, value: listing })
  onCreateDirectory: () => Promise<RemoteResult<string>> =
    () => Promise.resolve({ ok: true, value: '/home/u/new' })

  readonly remote: ClientRemote['directoryPicker'] = {
    pick: () => this.record('pick', {}, this.onPick()),
    list: (path?: string) => this.record('list', { path }, this.onList()),
    createDirectory: (path: string, name: string) =>
      this.record('createDirectory', { path, name }, this.onCreateDirectory()),
  }

  callsOf(method: string): unknown[] {
    return this.calls.filter(call => call.method === method).map(call => call.payload)
  }

  private record<T>(method: string, payload: unknown, result: Promise<T>): Promise<T> {
    this.calls.push({ method, payload })
    return result
  }
}

interface BenchOptions {
  readonly workspaces?: WorkspaceSnapshot
  readonly sessions?: SessionListState
  readonly configureSessions?: (sessions: FakeSessions) => void
  readonly notify?: ConstructorParameters<typeof UiWorkspaceService>[5]
  readonly recentViewLimit?: number
}

function bench(options: BenchOptions = {}) {
  const status = {
    getSnapshot: () => new Map(),
    subscribe: () => () => {},
  }
  const recentViewLimit = {
    getSnapshot: () => options.recentViewLimit,
    subscribe: () => () => {},
  }
  const ctx = new Context()
  contexts.push(ctx)
  ctx.provide('uiSession:sessionStatus', status as never)
  const layout = new LayoutController({
    selectPanel: vi.fn(), retainMainPanels: vi.fn(),
    setSidebar: vi.fn(), toggleSidebar: vi.fn(), setViewportWidth: vi.fn(),
    setRightbar: vi.fn(), openRightbar: vi.fn(), closeRightbar: vi.fn(),
  }, () => true, { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} })
  const selectPanel = vi.spyOn(layout, 'selectPanel')
  ctx.provide('layout', layout)
  ctx.effect(() => () => { layout.dispose() })
  const directoryPicker = new FakeDirectoryPicker()
  const workspaces = new FakeWorkspaces(options.workspaces ?? workspaceState([], [], [], 'pending'))
  const sessions = new FakeSessions(options.sessions ?? sessionState([], 'pending'))
  options.configureSessions?.(sessions)
  const views = createWorkspaceViewStore().create()
  const notify = options.notify ?? ((): void => {})
  const uiWorkspace = new UiWorkspaceService(
    ctx,
    directoryPicker.remote,
    workspaces,
    sessions,
    views.actions,
    notify,
    recentViewLimit,
    () => {},
  )
  return { ctx, directoryPicker, sessions, uiWorkspace, workspaces, layout, selectPanel, store: views, notify, status, recentViewLimit }
}

describe('UiWorkspaceService', () => {
  it('retains an explicit main target before revealing its Conversation', () => {
    const b = bench()
    b.uiWorkspace.openSession(sid('target'))
    expect(b.selectPanel).toHaveBeenCalledWith(null)
    expect(b.sessions.retain).toHaveBeenCalledWith(sid('target'), { source: 'mainView' })
    expect(b.sessions.refreshProjections).toHaveBeenCalledWith(sid('target'))
  })

  it('keeps the current panel when retaining the target fails', () => {
    const b = bench()
    b.sessions.retain.mockImplementationOnce(() => { throw new Error('open failed') })
    expect(() => { b.uiWorkspace.openSession(sid('target')) }).toThrow('open failed')
    expect(b.selectPanel).not.toHaveBeenCalled()
  })

  it('releases a newly retained target when Workspace preparation throws', async () => {
    const b = bench({
      workspaces: workspaceState([workspace('a')]),
      sessions: sessionState([], 'pending'),
    })
    b.uiWorkspace.openSession(sid('current'))
    const failure = new Error('preparation failed')

    await expect(b.uiWorkspace.openWorkspace(wid('a'), () => { throw failure })).rejects.toBe(failure)

    expect(b.sessions.retained.map(item => item.reference.sessionId)).toEqual([sid('current'), sid('created-a')])
    expect(b.sessions.retained[0]!.release).not.toHaveBeenCalled()
    expect(b.sessions.retained[1]!.release).toHaveBeenCalledOnce()
  })

  it('opens only the latest Workspace when creation finishes out of order', async () => {
    const b = bench({ workspaces: workspaceState([workspace('a'), workspace('b')]) })
    const first = Promise.withResolvers<SessionId>()
    const second = Promise.withResolvers<SessionId>()
    b.sessions.create.mockImplementation(options => options?.workspaceId === wid('a') ? first.promise : second.promise)
    const prepareA = vi.fn()
    const prepareB = vi.fn()
    const openingA = b.uiWorkspace.openWorkspace(wid('a'), prepareA)
    const openingB = b.uiWorkspace.openWorkspace(wid('b'), prepareB)
    second.resolve(sid('newer'))
    await openingB
    first.resolve(sid('older'))
    await openingA
    expect(b.sessions.retain).toHaveBeenCalledExactlyOnceWith(sid('newer'), { source: 'mainView' })
    expect(prepareB).toHaveBeenCalledExactlyOnceWith(sid('newer'))
    expect(prepareA).not.toHaveBeenCalled()
  })

  it('does not reopen a Workspace after a later panel or Session navigation', async () => {
    for (const panel of [true, false]) {
      const b = bench({ workspaces: workspaceState([workspace('a')]) })
      const created = Promise.withResolvers<SessionId>()
      b.sessions.create.mockReturnValueOnce(created.promise)
      const opening = b.uiWorkspace.openWorkspace(wid('a'))
      if (panel) b.layout.selectPanel('other-panel' as MainPanelId)
      else b.uiWorkspace.openSession(sid('chosen'))
      created.resolve(sid('late'))
      await opening
      expect(b.sessions.retain.mock.calls.map(args => args[0])).toEqual(panel ? [] : [sid('chosen')])
    }
  })

  it('does not deliver pending Workspace and fork targets after disposal', async () => {
    for (const kind of ['workspace', 'fork'] as const) {
      const b = bench({ workspaces: workspaceState([workspace('a')]) })
      const created = Promise.withResolvers<SessionId>()
      b.sessions.create.mockReturnValueOnce(created.promise)
      b.sessions.fork.mockReturnValueOnce(created.promise)
      const pending = kind === 'workspace' ? b.uiWorkspace.openWorkspace(wid('a')) : b.uiWorkspace.forkSession(sid('source'))
      await b.ctx.fiber.dispose()
      created.resolve(sid('late'))
      await pending
      expect(b.sessions.retain).not.toHaveBeenCalled()
    }
  })

  it('ignores a rejected startup selection and stale catalog callbacks after disposal', async () => {
    const created = Promise.withResolvers<SessionId>()
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const b = bench({
      workspaces: workspaceState([workspace('a')], [], [], 'ready'),
      sessions: sessionState([], 'pending'),
      configureSessions: (sessions) => { sessions.create.mockReturnValue(created.promise) },
    })
    const staleReconcile = b.sessions.list.listenersSnapshot()[0]!
    b.sessions.list.set(sessionState())
    await b.ctx.fiber.dispose()
    staleReconcile()
    created.reject(new Error('late failure'))
    await Promise.resolve()

    expect(warning).not.toHaveBeenCalled()
  })

  it('does not run startup selection after a main Session was chosen while catalogs loaded', () => {
    const b = bench()
    b.uiWorkspace.openSession(sid('chosen'))

    b.workspaces.list.set(workspaceState([workspace('a')]))
    b.sessions.list.set(sessionState())

    expect(b.sessions.retain).toHaveBeenCalledExactlyOnceWith(sid('chosen'), { source: 'mainView' })
    expect(b.sessions.create).not.toHaveBeenCalled()
  })

  it('forwards fork policy and rejects a failed fork', async () => {
    const b = bench()
    await b.uiWorkspace.forkSession(sid('source'))
    expect(b.sessions.fork).toHaveBeenCalledWith({ sessionId: sid('source'), increaseTitle: true })
    expect(b.sessions.retain).toHaveBeenCalledWith(sid('forked'), { source: 'mainView' })
    b.sessions.fork.mockRejectedValueOnce(new Error('fork failed'))
    await expect(b.uiWorkspace.forkSession(sid('source'))).rejects.toThrow('fork failed')
  })

  it('reuses only an unarchived member blank and coalesces concurrent creation', async () => {
    const b = bench({
      sessions: sessionState([
        summary('stray', { blank: true, cwd: '/w/a' }),
        summary('blank', { blank: true, cwd: '/w/a' }),
        summary('archived', { blank: true, cwd: '/w/b' }),
      ]),
      workspaces: workspaceState([workspace('a', [sid('blank')]), workspace('b', [sid('archived')])], [sid('archived')]),
    })
    await expect(b.uiWorkspace.connectWorkspace(wid('a'))).resolves.toBe(sid('blank'))
    expect(b.sessions.create).toHaveBeenCalledExactlyOnceWith({ workspaceId: wid('a'), sessionId: sid('blank') })
    b.sessions.create.mockClear()
    b.sessions.retain.mockClear()
    const created = Promise.withResolvers<SessionId>()
    b.sessions.create.mockReturnValue(created.promise)
    const first = b.uiWorkspace.connectWorkspace(wid('b'))
    const second = b.uiWorkspace.connectWorkspace(wid('b'))
    expect(b.sessions.create).toHaveBeenCalledOnce()
    created.resolve(sid('new'))
    await expect(Promise.all([first, second])).resolves.toEqual([sid('new'), sid('new')])
    await expect(b.uiWorkspace.connectWorkspace(wid('missing'))).rejects.toThrow('unknown workspace')
    expect(b.sessions.retain).not.toHaveBeenCalled()
  })

  it('creates a new session without naming a preset', async () => {
    const b = bench({ workspaces: workspaceState([workspace('b', [])]) })
    await expect(b.uiWorkspace.connectWorkspace(wid('b'))).resolves.toBe(sid('created-b'))
    // One shipped preset: a new task leaves the composition to the Host's
    // roster default instead of naming one from a selection surface.
    expect(b.sessions.create).toHaveBeenCalledWith({ workspaceId: wid('b') })
  })

  it('skips blanks that list another preset only when a preset is requested', async () => {
    const b = bench({
      sessions: sessionState([
        summary('creator', { blank: true, cwd: '/w/a', projectionValues: { agentPreset: 'custom' } }),
        summary('plain', { blank: true, cwd: '/w/a', projectionValues: { agentPreset: 'standard' } }),
      ], 'pending'),
      workspaces: workspaceState([workspace('a', [sid('creator'), sid('plain')])]),
    })
    await expect(b.uiWorkspace.connectWorkspace(wid('a'))).resolves.toBe(sid('creator'))
    await expect(b.uiWorkspace.connectWorkspace(wid('a'), { agentPreset: 'standard' })).resolves.toBe(sid('plain'))
    await expect(b.uiWorkspace.connectWorkspace(wid('a'), { agentPreset: 'coding' })).resolves.toBe(sid('created-a'))
    expect(b.sessions.create.mock.calls).toEqual([
      [{ workspaceId: wid('a'), sessionId: sid('creator') }],
      [{ workspaceId: wid('a'), sessionId: sid('plain'), agentPreset: 'standard' }],
      [{ workspaceId: wid('a'), agentPreset: 'coding' }],
    ])
  })

  it('reuses the workspace\'s own unarchived blank session', async () => {
    const b = bench({
      // Sessions stay pending so the boot reconcile cannot run its own
      // connect: this test drives the reuse path explicitly.
      sessions: sessionState([
        summary('blank', { blank: true, cwd: '/w/a', projectionValues: { agentPreset: 'coding' } }),
      ], 'pending'),
      workspaces: workspaceState([workspace('a', [sid('blank')])]),
    })
    await expect(b.uiWorkspace.connectWorkspace(wid('a'))).resolves.toBe(sid('blank'))
    expect(b.sessions.create).toHaveBeenCalledExactlyOnceWith({ workspaceId: wid('a'), sessionId: sid('blank') })
  })

  it('uses only an explicit Workspace or the recent-Workspace policy for new Sessions', async () => {
    const current = summary('current', { cwd: '/w/current-home', updatedAt: 1 })
    const recent = summary('recent', { cwd: '/w/recent-home', updatedAt: 2 })
    const b = bench({
      sessions: sessionState([current, recent]),
      workspaces: workspaceState([
        workspace('old'),
        workspace('current-home', [current.id]),
        workspace('recent-home', [recent.id]),
      ]),
    })
    b.uiWorkspace.startSession(wid('old'))
    await vi.waitFor(() => {
      expect(b.sessions.retain).toHaveBeenLastCalledWith(sid('created-old'), { source: 'mainView' })
    })
    b.uiWorkspace.openSession(current.id)
    b.uiWorkspace.startSession()
    await vi.waitFor(() => {
      expect(b.sessions.retain).toHaveBeenCalledWith(sid('created-current-home'), { source: 'mainView' })
    })
    const recentOnly = bench({
      sessions: sessionState([current, recent]),
      workspaces: workspaceState([
        workspace('current-home', [current.id]),
        workspace('recent-home', [recent.id]),
      ]),
    })
    recentOnly.uiWorkspace.startSession()
    await vi.waitFor(() => {
      expect(recentOnly.sessions.retain).toHaveBeenCalledWith(sid('created-recent-home'), { source: 'mainView' })
    })
    b.sessions.create.mockRejectedValueOnce(new Error('create failed'))
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    b.uiWorkspace.startSession(wid('recent-home'))
    await vi.waitFor(() => { expect(warning).toHaveBeenCalledWith('new session failed:', expect.any(Error)) })
    const empty = bench()
    empty.uiWorkspace.startSession()
    expect(empty.selectPanel).toHaveBeenCalledWith(null)

    const missingMember = bench({
      sessions: sessionState(),
      workspaces: workspaceState([
        workspace('older', [sid('missing')], '2026-01-01T00:00:00.000Z'),
        workspace('newer', [], '2026-02-01T00:00:00.000Z'),
      ]),
    })
    missingMember.uiWorkspace.startSession()
    await vi.waitFor(() => {
      expect(missingMember.sessions.create).toHaveBeenCalledWith({ workspaceId: wid('newer') })
    })
  })

  it('releases a prepared Workspace target when synchronous preparation supersedes it', async () => {
    const b = bench({ workspaces: workspaceState([workspace('a')]) })

    await b.uiWorkspace.openWorkspace(wid('a'), () => {
      b.uiWorkspace.openSession(sid('override'))
    })

    expect(b.sessions.retained.map(item => item.reference.sessionId)).toEqual([
      sid('created-a'), sid('override'),
    ])
    expect(b.sessions.retained[0]!.release).toHaveBeenCalledOnce()
    expect(b.sessions.retained[1]!.release).not.toHaveBeenCalled()
  })

  it('opens the most recent Workspace after both startup catalogs become ready', async () => {
    const b = bench()
    b.workspaces.list.set(workspaceState([
      workspace('newest', [], '2026-03-01T00:00:00.000Z'),
      workspace('same-time', [], '2026-03-01T00:00:00.000Z'),
      workspace('older', [], '2026-01-01T00:00:00.000Z'),
    ]))
    b.sessions.list.set(sessionState())
    await vi.waitFor(() => {
      expect(b.sessions.retain).toHaveBeenCalledWith(sid('created-newest'), { source: 'mainView' })
    })
  })

  it('does not let a pending startup Workspace replace a manual Session selection', async () => {
    const created = Promise.withResolvers<SessionId>()
    const b = bench({
      workspaces: workspaceState([workspace('a')]),
      sessions: sessionState(),
      configureSessions: (sessions) => { sessions.create.mockReturnValue(created.promise) },
    })
    b.uiWorkspace.openSession(sid('chosen'))

    created.resolve(sid('automatic'))
    await b.uiWorkspace.connectWorkspace(wid('a'))

    expect(b.sessions.retain.mock.calls.map(([target]) => target)).toEqual([sid('chosen')])
  })

  it('restores a persisted subagent address without a parent catalog', () => {
    const address: SubagentAddress = {
      parentSessionId: sid('parent'),
      childSessionId: sid('child'),
      mode: 'continuable',
    }
    persistSelection({ sessionId: address.childSessionId, subagentAddress: address })

    const b = bench({
      workspaces: workspaceState(),
      sessions: sessionState(),
    })

    expect(b.sessions.retain).toHaveBeenCalledExactlyOnceWith(address, { source: 'mainView' })
    expect(b.sessions.refreshProjections.mock.calls).toEqual([
      [address.parentSessionId],
      [address.childSessionId],
    ])
  })

  it('persists a catalog-resolved address after string subagent navigation', () => {
    const address: SubagentAddress = {
      parentSessionId: sid('parent'),
      childSessionId: sid('child'),
      mode: 'continuable',
    }
    const backing = persistSelection({})
    const b = bench({
      configureSessions: (sessions) => { sessions.subagentAddress.mockReturnValue(address) },
    })

    b.uiWorkspace.openSession(address.childSessionId)

    expect(JSON.parse(backing.get('qilin.sessions.current')!)).toEqual({
      sessionId: address.childSessionId,
      subagentAddress: address,
    })
  })

  it('reports and retries a failed persisted Session restoration', () => {
    const failure = new Error('restore failed')
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const sessions = sessionState([summary('saved')])
    persistSelection({ sessionId: sid('saved') })
    const b = bench({
      workspaces: workspaceState(),
      sessions,
      configureSessions: (face) => {
        face.retain.mockImplementationOnce(() => { throw failure })
      },
    })

    expect(warning).toHaveBeenCalledWith('initial Session restoration failed:', failure)
    b.sessions.list.set(sessions)

    expect(b.sessions.retain).toHaveBeenCalledTimes(2)
    expect(b.sessions.retained).toHaveLength(1)
    expect(b.sessions.retained[0]!.reference.sessionId).toBe(sid('saved'))
  })

  it('clears a selected Session when an external archive snapshot arrives', () => {
    const b = bench()
    b.uiWorkspace.openSession(sid('current'))

    b.workspaces.list.set(workspaceState([], [sid('current')]))

    expect(b.sessions.retained[0]!.release).toHaveBeenCalledOnce()
    expect(b.selectPanel).toHaveBeenCalledTimes(2)
  })

  it('clears a selected Session after archiving it without an intervening snapshot', async () => {
    const b = bench()
    b.workspaces.onArchive = async () => {}
    b.uiWorkspace.openSession(sid('current'))

    await b.uiWorkspace.archiveSession(sid('current'))

    expect(b.sessions.retained[0]!.release).toHaveBeenCalledOnce()
    expect(b.selectPanel).toHaveBeenCalledTimes(2)
  })

  it('forwards archive commands and preserves failures', async () => {
    const idle = sid('idle')
    const b = bench()

    await b.uiWorkspace.archiveSession(idle)
    expect(b.workspaces.archiveCalls).toEqual([idle])

    b.workspaces.onArchive = () => Promise.reject(new Error('archive rejected'))
    await expect(b.uiWorkspace.archiveSession(idle)).rejects.toThrow('archive rejected')
    expect(b.workspaces.archiveCalls).toEqual([idle, idle])
  })

  it('forwards unarchive commands and preserves failures', async () => {
    const idle = sid('idle')
    const b = bench()

    await b.uiWorkspace.unarchiveSession(idle)
    expect(b.workspaces.unarchiveCalls).toEqual([idle])

    b.workspaces.onUnarchive = () => Promise.reject(new Error('unarchive rejected'))
    await expect(b.uiWorkspace.unarchiveSession(idle)).rejects.toThrow('unarchive rejected')
    expect(b.workspaces.unarchiveCalls).toEqual([idle, idle])
  })

  it('deletes an archived session, re-pulls the Host list, and preserves failures', async () => {
    const archived = sid('archived')
    const b = bench()

    await b.uiWorkspace.deleteSession(archived)
    expect(b.workspaces.deleteCalls).toEqual([archived])
    // No live Session reports a cold-log deletion, so the client re-pulls.
    expect(b.sessions.refresh).toHaveBeenCalledOnce()

    b.workspaces.onDelete = () => Promise.reject(new Error('delete rejected'))
    await expect(b.uiWorkspace.deleteSession(archived)).rejects.toThrow('delete rejected')
    expect(b.workspaces.deleteCalls).toEqual([archived, archived])
    // A refusal changes nothing on screen: no extra pull runs.
    expect(b.sessions.refresh).toHaveBeenCalledOnce()
  })

  it('passes directory operations to the Host and preserves structured browse failures', async () => {
    const b = bench()
    b.directoryPicker.onPick = () => Promise.resolve({ ok: true, value: '/w/alpha' })
    await expect(b.uiWorkspace.pickDirectory()).resolves.toBe('/w/alpha')
    b.directoryPicker.onPick = () => Promise.resolve({ ok: true, value: null })
    await expect(b.uiWorkspace.pickDirectory()).resolves.toBeNull()
    expect(b.directoryPicker.callsOf('pick')).toEqual([{}, {}])

    await expect(b.uiWorkspace.listDirectory()).resolves.toEqual(listing)
    await expect(b.uiWorkspace.listDirectory('/home/u')).resolves.toEqual(listing)
    expect(b.directoryPicker.callsOf('list')).toEqual([{ path: undefined }, { path: '/home/u' }])
    await expect(b.uiWorkspace.createDirectory('/home/u', 'new')).resolves.toBe('/home/u/new')
    expect(b.directoryPicker.callsOf('createDirectory')).toEqual([{ path: '/home/u', name: 'new' }])
    b.directoryPicker.onPick = () => Promise.resolve({
      ok: false, error: new RemoteError('gateway/internal', 'no chooser', {}),
    })
    await expect(b.uiWorkspace.pickDirectory()).rejects.toThrow('directory picker failed: no chooser')
    b.directoryPicker.onList = () => Promise.resolve({
      ok: false, error: new RemoteError('directory-picker/unreadable', 'denied', { path: '/private' }),
    })
    const listFailure = b.uiWorkspace.listDirectory('/private')
    await expect(listFailure).rejects.toBeInstanceOf(DirectoryBrowseError)
    await expect(listFailure).rejects.toMatchObject({ rpcError: { code: 'directory-picker/unreadable' } })
    b.directoryPicker.onCreateDirectory = () => Promise.resolve({
      ok: false, error: new RemoteError('directory-picker/exists', 'taken', { path: '/home/u/new' }),
    })
    await expect(b.uiWorkspace.createDirectory('/home/u', 'new')).rejects.toMatchObject({
      rpcError: { code: 'directory-picker/exists' },
    })
  })

  it('forwards Workspace pin and unpin commands and preserves failures', async () => {
    const b = bench({ workspaces: workspaceState([workspace('first', [])]) })
    await b.uiWorkspace.pinWorkspace(wid('first'))
    expect(b.workspaces.setPinnedCalls).toEqual([{ workspaceId: wid('first'), pinned: true }])
    expect(b.workspaces.list.getSnapshot().items[0]).toMatchObject({ pinned: true })
    await b.uiWorkspace.unpinWorkspace(wid('first'))
    expect(b.workspaces.setPinnedCalls).toEqual([
      { workspaceId: wid('first'), pinned: true }, { workspaceId: wid('first'), pinned: false },
    ])
    vi.spyOn(b.workspaces, 'setPinned').mockRejectedValueOnce(new Error('pin workspace failed'))
    await expect(b.uiWorkspace.pinWorkspace(wid('first'))).rejects.toThrow('pin workspace failed')
    vi.spyOn(b.workspaces, 'setPinned').mockRejectedValueOnce(new Error('unpin workspace failed'))
    await expect(b.uiWorkspace.unpinWorkspace(wid('first'))).rejects.toThrow('unpin workspace failed')
  })

  it('forwards pin commands, fronts the pinned Session in its accounts, and preserves failures', async () => {
    const pinned = sid('pinned')
    const other = sid('other')
    const loose = sid('loose')
    const b = bench({
      workspaces: workspaceState([workspace('first', [pinned, other])]),
      sessions: sessionState([
        { id: pinned, displayTitle: 'pinned', running: false, blank: false, updatedAt: 3, retainedBy: {} },
        { id: other, displayTitle: 'other', running: false, blank: false, updatedAt: 2, retainedBy: {} },
        { id: loose, displayTitle: 'loose', running: false, blank: false, updatedAt: 1, retainedBy: {} },
      ]),
    })
    b.store.actions.setSessionOrder('first', [other, pinned], {})
    b.store.actions.setSessionOrder('', [loose], {})

    await b.uiWorkspace.pinSession(pinned)
    expect(b.workspaces.pinCalls).toEqual([pinned])
    const orders = b.store.getSnapshot().sessionOrderByAccount
    expect(orders.first).toEqual([pinned, other])
    // Accounts that do not own the Session keep their saved positions.
    expect(orders['']).toEqual([loose])
    // The flat account is reconciled from membership and fronts the pin too.
    expect(orders[FLAT_SESSION_ORDER_KEY]?.[0]).toBe(pinned)

    b.workspaces.onPin = () => Promise.reject(new Error('pin rejected'))
    await expect(b.uiWorkspace.pinSession(pinned)).rejects.toThrow('pin rejected')

    await b.uiWorkspace.unpinSession(pinned)
    expect(b.workspaces.unpinCalls).toEqual([pinned])
    // Unpin never rewrites saved order: the position the pin fronted stays.
    expect(b.store.getSnapshot().sessionOrderByAccount.first).toEqual([pinned, other])
    b.workspaces.onUnpin = () => Promise.reject(new Error('unpin rejected'))
    await expect(b.uiWorkspace.unpinSession(pinned)).rejects.toThrow('unpin rejected')
  })
})

describe('UiWorkspaceService draft initialization', () => {
  /** The service reports notices through its constructor channel, not a ctx service. */
  function draftBench(options: BenchOptions = {}) {
    const b = bench(options)
    // The service localizes its draft failures through the Workspace dictionary.
    b.ctx.provide('locale', { bind: () => (key: string) => key } as never)
    return b
  }

  it('refuses a draft start that names no Workspace target', () => {
    const notices: unknown[] = []
    const b = draftBench({
      notify: (toast) => { notices.push(toast) },
      workspaces: workspaceState([], [], [], 'ready'),
      sessions: sessionState([], 'ready'),
    })
    b.uiWorkspace.startSession(undefined, { prompt: 'hello' })
    expect(notices).toEqual([{ kind: 'createFailed', message: 'draft.workspaceRequired' }])
    expect(b.selectPanel).not.toHaveBeenCalled()
  })

  it('clears the main view for a keep-only draft with no Workspace target', () => {
    const b = draftBench({
      workspaces: workspaceState([], [], [], 'ready'),
      sessions: sessionState([], 'ready'),
    })
    b.uiWorkspace.startSession(undefined, { whenDraftExists: 'keep' })
    expect(b.selectPanel).toHaveBeenCalledWith(null)
  })

  it('treats clearPreviousDraft as a replace request without a Workspace target', () => {
    const notices: unknown[] = []
    const b = draftBench({
      notify: (toast) => { notices.push(toast) },
      workspaces: workspaceState([], [], [], 'ready'),
      sessions: sessionState([], 'ready'),
    })
    b.uiWorkspace.startSession(undefined, { clearPreviousDraft: true })
    expect(notices).toEqual([{ kind: 'createFailed', message: 'draft.workspaceRequired' }])
  })

  it('prepares the requested draft on the Session the Workspace created', async () => {
    const b = draftBench({ workspaces: workspaceState([workspace('a')]) })
    const binding = { sessionId: sid('created-a') }
    b.sessions.binding.mockReturnValue(binding as never)
    const requestDraftInitialization = vi.fn(() => 'started' as const)
    b.ctx.provide('conversation', { input: { requestDraftInitialization } } as never)

    b.uiWorkspace.startSession(wid('a'), { prompt: 'hello', whenDraftExists: 'replace' })
    await vi.waitFor(() => {
      expect(requestDraftInitialization).toHaveBeenCalledWith(binding, { prompt: 'hello', whenDraftExists: 'replace' })
    })
  })

  it('passes the requested preset to the Workspace open', async () => {
    const b = draftBench({ workspaces: workspaceState([workspace('a')]) })
    const openWorkspace = vi.spyOn(b.uiWorkspace, 'openWorkspace')

    b.uiWorkspace.startSession(wid('a'), { agentPreset: 'coding' })
    expect(openWorkspace).toHaveBeenCalledWith(wid('a'), undefined, { agentPreset: 'coding' })
  })

  it('fails the draft when the created Session has no binding', async () => {
    const notices: unknown[] = []
    const b = draftBench({ notify: (toast) => { notices.push(toast) }, workspaces: workspaceState([workspace('a')]) })
    b.sessions.binding.mockReturnValue(undefined)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    b.uiWorkspace.startSession(wid('a'), { prompt: 'hello' })
    await vi.waitFor(() => {
      expect(notices).toEqual([{ kind: 'createFailed', message: 'draft.initializationFailed' }])
    })
    expect(warn).toHaveBeenCalledWith('new session failed:', expect.any(Error))
  })

  it('fails the draft when no Conversation service is available', async () => {
    const notices: unknown[] = []
    const b = draftBench({ notify: (toast) => { notices.push(toast) }, workspaces: workspaceState([workspace('a')]) })
    b.sessions.binding.mockReturnValue({ sessionId: sid('created-a') } as never)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    b.uiWorkspace.startSession(wid('a'), { prompt: 'hello' })
    await vi.waitFor(() => {
      expect(notices).toEqual([{ kind: 'createFailed', message: 'draft.initializationFailed' }])
    })
  })

  it('fails the draft when the Conversation input refuses it', async () => {
    const notices: unknown[] = []
    const b = draftBench({ notify: (toast) => { notices.push(toast) }, workspaces: workspaceState([workspace('a')]) })
    b.sessions.binding.mockReturnValue({ sessionId: sid('created-a') } as never)
    b.ctx.provide('conversation', { input: { requestDraftInitialization: vi.fn(() => 'blocked' as const) } } as never)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    b.uiWorkspace.startSession(wid('a'), { prompt: 'hello' })
    await vi.waitFor(() => {
      expect(notices).toEqual([{ kind: 'createFailed', message: 'draft.initializationFailed' }])
    })
  })
})
