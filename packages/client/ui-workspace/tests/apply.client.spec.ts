import { Context } from '@qilin-agent/kylin'
import { describe, expect, it, vi } from 'vitest'
import { SlotRegistry } from '@qilin-agent/client-ui-renderer/client'
import { RemoteError, TestRemote } from '@qilin-agent/client-test-runtime'
import { LocaleRuntime } from '@qilin-agent/client-locale/client'
import { apply, inject } from '@qilin-agent/client-ui-workspace/client'
import type { WorkspaceBrowserInjected, WorkspacePickerInjected } from '@qilin-agent/client-ui-workspace/client'
import type { RowToastInjected } from '../src/client/contract/slots.ts'
import { WorkspaceBrowser } from '../src/client/rows/WorkspaceBrowser.tsx'
import { RowActionToast } from '../src/client/toast/RowActionToast.tsx'
import { EditProjectDialog } from '../src/client/EditProjectDialog.tsx'
import { WorkspacePicker } from '../src/client/WorkspacePicker.tsx'
import { apply as hostApply } from '../src/index.ts'
import type {
  SessionReference, SessionSearchFrame,
} from '@qilin-agent/api-session-controller/client'

async function bench() {
  const ctx = new Context()
  await ctx.use(SlotRegistry)
  const create = vi.fn(async (input: { name: string } | { path: string }) => ({
    workspaceId: 'ws-new' as never,
    path: 'name' in input ? `/projects/${input.name}` : input.path,
    title: 'new', sessionIds: [], createdAt: '0', updatedAt: '0',
  }))
  const rename = vi.fn(async () => ({}))
  const updateEnvironment = vi.fn(async () => ({}))
  const insideInstallationDirectory = vi.fn(async () => true)
  const selectPanel = vi.fn()
  ctx.provide('layout', { selectPanel, beginNavigation: () => new AbortController().signal })
  ctx.provide('remoteAccess', { source: () => ({ getSnapshot: () => true }) } as never)
  ctx.provide('uiSession', { pendingInteractions: { getSnapshot: () => new Map(), subscribe: () => () => {} } } as never)
  ctx.provide('uiSession:sessionStatus', { getSnapshot: () => new Map(), subscribe: () => () => {} } as never)
  const search = vi.fn((request: { query: string }) => (async function* () {
    if (request.query === 'failing') throw new RemoteError('gateway/internal', 'index unavailable', {})
    yield request.query === 'match'
      ? { type: 'matches' as const, items: [{ sessionId: 'session' as never, field: 'response' as const, snippet: 'match', highlights: [] }] }
      : { type: 'matches' as const, items: [] }
    yield { type: 'done' as const, hasMore: false, available: true, complete: true }
  })())
  const renameSession = vi.fn(async (title: string) => ({ ok: true, value: { title, seq: 1 } }))
  const binding = vi.fn((_id: string) => ({ session: { rename: renameSession } }))
  const retain = vi.fn((target: string) => {
    const resolved = binding(target)
    const release = vi.fn()
    return {
      sessionId: target,
      binding: resolved,
      ready: Promise.resolve(resolved),
      release,
      [Symbol.dispose]: release,
    } as unknown as SessionReference
  })
  const using = vi.fn(async (
    target: string,
    _options: unknown,
    operation: (reference: SessionReference) => unknown,
  ) => await operation(retain(target)))
  const fork = vi.fn(async () => 'forked' as never)
  const subscribe = () => () => {}
  ctx.provide('workspaces', {
    list: {
      getSnapshot: () => ({
        items: [], archivedSessionIds: [], pinnedSessionIds: [], deletingSessionIds: [],
        capabilities: { sessionDelete: true },
        state: 'idle', phase: 'ready', error: null,
      }),
      subscribe,
    },
    create,
    rename,
    updateEnvironment,
    insideInstallationDirectory,
    delete: vi.fn(async () => undefined),
    insertBefore: vi.fn(async () => undefined),
    archiveSession: vi.fn(async () => undefined),
    insertSessionBefore: vi.fn(async () => ({})),
  } as never)
  ctx.provide('sessions', {
    list: {
      getSnapshot: () => ({
        ids: [], byId: {}, current: undefined, phase: 'ready',
        projectionsBySession: {}, currentAddress: undefined,
      }),
      subscribe,
    },
    create: vi.fn(async () => 'created' as never),
    retain,
    using,
    searchStream: search,
    searchResultLimit: 20,
    binding,
    subagentAddress: vi.fn(() => undefined),
    refreshProjections: vi.fn(() => Promise.resolve()),
    fork,
  } as never)
  const pickDirectory = vi.fn(() => Promise.resolve({ ok: true as const, value: '/projects/picked' }))
  const directoryPicker = { pick: pickDirectory }
  const agentPresets = {
    select: vi.fn(async () => ({ ok: true as const, value: 'coding' })),
    list: vi.fn(async () => ({ ok: true as const, value: { presets: [], authorable: false } })),
  }
  Object.assign(new TestRemote(ctx), { directoryPicker, agentPresets })
  ctx.provide('remote:directoryPicker', directoryPicker as never)
  ctx.provide('remote:agentPresets', (ctx.remote as { agentPresets: unknown }).agentPresets)
  const registerShortcut = vi.fn(() => () => {})
  ctx.provide('shortcuts', {
    register: registerShortcut,
    registerFixed: registerShortcut,
    observeFixedInput: vi.fn(() => () => {}),
    catalog: { getSnapshot: () => [], subscribe },
  } as never)
  // The shared menu owns the popup; this bench records contributions instead.
  const menus: unknown[] = []
  ctx.provide('contextMenus', {
    active: { getSnapshot: () => null, subscribe },
    register: (contribution: unknown) => { menus.push(contribution); return () => { menus.splice(menus.indexOf(contribution), 1) } },
    open: vi.fn(), close: vi.fn(), resolve: vi.fn(), notify: vi.fn(),
  } as never)
  const locale = new LocaleRuntime(ctx)
  // These specs assert the shipped Chinese copy. There is no jsdom `window`
  // in this lane, so browser-language detection never runs and the locale
  // comes from FALLBACK_LOCALE (en): state the asserted locale explicitly.
  locale.setLocale('zh')
  ctx.provide('locale', locale)
  return {
    ctx, slots: ctx.get('slots') as SlotRegistry, locale, create, rename,
    updateEnvironment, insideInstallationDirectory,
    retain, using, selectPanel, search, renameSession, binding, fork, pickDirectory, registerShortcut, menus,
  }
}

type HoleName = 'sidebar.workspaces' | 'conversation.hero.workspace' | 'conversation.empty.workspace' | 'shell.overlay'

/** Declare any subset of the holes with a single root registration ('root' is a single slot). */
function declare(slots: SlotRegistry, ...names: HoleName[]): () => void {
  const children = Object.fromEntries(names.map(name => [name, { kind: name === 'shell.overlay' ? 'list' : 'single', scope: 'root' }]))
  return slots.register({ name: 'root', children } as never, () => null)
}

describe('ui-workspace apply', () => {
  it('keeps the host Loader entry inert', () => {
    expect(hostApply).not.toThrow()
  })

  it('declares the services it drives', () => {
    expect(inject).toEqual([
      'contextMenus', 'slots', 'sessions', 'workspaces', 'locale', 'remote', 'remote:directoryPicker',
      'layout', 'shortcuts', 'remoteAccess', 'uiSession', 'uiSession:sessionStatus',
    ])
  })

  it('registers browser and pickers for declarations arriving before or after apply', async () => {
    const before = await bench()
    declare(before.slots, 'sidebar.workspaces')
    await before.ctx.use({ inject: [...inject], apply })
    expect(before.slots.entries('sidebar.workspaces')[0]!.component).toBe(WorkspaceBrowser)
    // Copy rides the standard locale seat: the entry declares the namespace
    // and apply registered both dictionaries.
    expect(before.slots.entries('sidebar.workspaces')[0]!.locale).toBe('workspace')
    expect(before.locale.bind('workspace')('session.new')).toBe('新会话')

    const after = await bench()
    await after.ctx.use({ inject: [...inject], apply })
    declare(after.slots, 'conversation.hero.workspace', 'conversation.empty.workspace')
    await Promise.resolve()
    expect(after.slots.entries('conversation.hero.workspace')[0]!.component).toBe(WorkspacePicker)
    // expect(after.slots.entries('conversation.empty.workspace')[0]!.component).toBe(WorkspacePicker)
  })


  it('contributes the Session and Workspace actions to the shared menu, and teardown withdraws them', async () => {
    const b = await bench()
    declare(b.slots, 'sidebar.workspaces')
    const fiber = b.ctx.use({ inject: [...inject], apply })
    await fiber
    const ids = b.menus.map(menu => (menu as { id: string }).id).sort()
    expect(ids).toEqual([
      'workspace.archiveAllSessions', 'workspace.delete', 'workspace.edit', 'workspace.pin',
      'workspace.session.archive', 'workspace.session.delete', 'workspace.session.fork', 'workspace.session.header.id',
      'workspace.session.id', 'workspace.session.pin', 'workspace.session.read', 'workspace.session.rename',
    ])
    // A Session action runs through the same callbacks the row menus use.
    const rename = b.menus.find(menu => (menu as { id: string }).id === 'workspace.session.rename') as {
      resolve: (target: { sessionId: string; displayTitle: string }) => { id: string; run?: () => void }[]
    }
    const browser = (b.slots.entries('sidebar.workspaces')[0]!.inject as () => WorkspaceBrowserInjected)()
    const [action] = rename.resolve({ sessionId: 'session', displayTitle: 'Title' })
    expect(action?.id).toBe('rename')
    action?.run?.()
    expect(browser.hooks.sessionRenameRequest.getSnapshot()).toEqual({ sessionId: 'session', currentTitle: 'Title' })
    browser.settleSessionRename()
    expect(browser.hooks.sessionRenameRequest.getSnapshot()).toBeNull()
    await fiber.dispose()
    expect(b.menus).toEqual([])
  })

  it('routes browser actions and picker creation to the services', async () => {
    const b = await bench()
    declare(b.slots, 'sidebar.workspaces', 'conversation.hero.workspace', 'shell.overlay')
    await b.ctx.use({ inject: [...inject], apply })
    const startSession = vi.spyOn(b.ctx.uiWorkspace, 'startSession').mockImplementation(() => undefined)

    const browser = (b.slots.entries('sidebar.workspaces')[0]!.inject as () => WorkspaceBrowserInjected)()
    // Both arms delegate to the shared Session navigation action.
    browser.startSession('ws' as never)
    expect(startSession).toHaveBeenCalledWith('ws')
    browser.startSession()
    expect(startSession).toHaveBeenLastCalledWith(undefined)
    browser.open('session' as never)
    expect(b.retain).toHaveBeenCalledWith('session', { source: 'mainView' })
    const signal = new AbortController().signal
    const frames: SessionSearchFrame[] = []
    for await (const frame of browser.searchSessions({ query: 'match' }, signal)) frames.push(frame)
    expect(frames).toEqual([
      { type: 'matches', items: [{ sessionId: 'session', field: 'response', snippet: 'match', highlights: [] }] },
      { type: 'done', hasMore: false, available: true, complete: true },
    ])
    expect(b.search).toHaveBeenCalledWith({ query: 'match' }, signal)
    expect(browser.searchResultLimit).toBe(20)
    await browser.renameSession('session' as never, 'renamed session')
    expect(b.using).toHaveBeenCalledWith(
      'session', { source: 'workspaceOperation' }, expect.any(Function),
    )
    expect(b.renameSession).toHaveBeenCalledWith('renamed session')
    browser.forkSession('session' as never)
    await vi.waitFor(() => {
      expect(b.retain).toHaveBeenCalledWith('forked', { source: 'mainView' })
    })
    expect(b.fork).toHaveBeenCalledWith({ sessionId: 'session', increaseTitle: true })
    // Pin rides the injected callback into the same service the store writes through.
    const pin = vi.spyOn(b.ctx.uiWorkspace, 'pinSession').mockResolvedValue()
    const unpin = vi.spyOn(b.ctx.uiWorkspace, 'unpinSession').mockResolvedValue()
    await browser.pinSession('session' as never)
    expect(pin).toHaveBeenCalledWith('session')
    await browser.unpinSession('session' as never)
    expect(unpin).toHaveBeenCalledWith('session')
    const pinWorkspace = vi.spyOn(b.ctx.uiWorkspace, 'pinWorkspace').mockResolvedValue()
    const unpinWorkspace = vi.spyOn(b.ctx.uiWorkspace, 'unpinWorkspace').mockResolvedValue()
    await browser.pinWorkspace('ws' as never)
    expect(pinWorkspace).toHaveBeenCalledWith('ws')
    await browser.unpinWorkspace('ws' as never)
    expect(unpinWorkspace).toHaveBeenCalledWith('ws')
    const limit = Object.assign(new Error('limit reached'), {
      name: 'WorkspaceCommandError',
      rpcError: { code: 'workspace/pin-limit', message: 'limit reached', details: { limit: 5 } },
    })
    pinWorkspace.mockRejectedValueOnce(limit)
    await expect(browser.pinWorkspace('ws' as never)).rejects.toBe(limit)
    expect(b.ctx.contextMenus.notify).toHaveBeenCalledWith('最多只能置顶 5 个工作区', false)
    pinWorkspace.mockRejectedValueOnce(new Error('pin failed'))
    await expect(browser.pinWorkspace('ws' as never)).rejects.toThrow('pin failed')
    expect(b.ctx.contextMenus.notify).toHaveBeenCalledWith('无法置顶工作区', false)
    unpinWorkspace.mockRejectedValueOnce(new Error('unpin failed'))
    await expect(browser.unpinWorkspace('ws' as never)).rejects.toThrow('unpin failed')
    expect(b.ctx.contextMenus.notify).toHaveBeenCalledWith('无法取消置顶工作区', false)
    await browser.requestProjectEdit('ws' as never)
    // The dialog entry receives the pending request; the browser's own hooks do not.
    const editEntry = b.slots.entries('shell.overlay').find(entry => entry.component === EditProjectDialog)
    const editInjected = (editEntry!.inject as () => { hooks: { editProjectRequest: { getSnapshot: () => unknown } } } )()
    expect(editInjected.hooks.editProjectRequest.getSnapshot()).toBe('ws')
    await browser.createWorkspace({ path: '/tmp/browser-project' })
    expect(b.create).toHaveBeenCalledWith({ path: '/tmp/browser-project' })

    const picker = (b.slots.entries('conversation.hero.workspace')[0]!.inject as () => WorkspacePickerInjected)()
    await picker.createWorkspace({ path: '/tmp/project' })
    expect(b.create).toHaveBeenCalledWith({ path: '/tmp/project' })
  })

  it('forwards the dialog\'s installation-directory question and the person\'s acceptance to the Controller', async () => {
    const b = await bench()
    declare(b.slots, 'sidebar.workspaces', 'shell.overlay')
    await b.ctx.use({ inject: [...inject], apply })
    const editEntry = b.slots.entries('shell.overlay').find(entry => entry.component === EditProjectDialog)
    const editInjected = (editEntry!.inject as () => {
      insideInstallationDirectory: (path: string) => Promise<boolean>
      saveProject: (project: unknown, change: unknown) => Promise<void>
    })()
    await expect(editInjected.insideInstallationDirectory('/installed/data')).resolves.toBe(true)
    expect(b.insideInstallationDirectory).toHaveBeenCalledExactlyOnceWith('/installed/data')
    const project = { workspaceId: 'ws', defaultEnvironmentId: 'env' }
    const resources = [{ kind: 'dir', path: '/projects/alpha' }, { kind: 'dir', path: '/installed/data' }]
    await editInjected.saveProject(project, { resources, acceptInstallationDirectory: true })
    expect(b.updateEnvironment.mock.calls).toStrictEqual([['env', resources, { acceptInstallationDirectory: true }]])
  })

  it('declares the two directory-flow holes and reports their occupancy per surface', async () => {
    const b = await bench()
    declare(b.slots, 'sidebar.workspaces', 'conversation.hero.workspace')
    await b.ctx.use({ inject: [...inject], apply })
    // Registration declared the child holes (declaration = render authorization).
    expect(b.slots.spec('sidebar.workspaces.directoryFlow')).toMatchObject({ kind: 'single' })
    expect(b.slots.spec('conversation.hero.workspace.directoryFlow')).toMatchObject({ kind: 'single' })

    const browser = (b.slots.entries('sidebar.workspaces')[0]!.inject as () => WorkspaceBrowserInjected)()
    const picker = (b.slots.entries('conversation.hero.workspace')[0]!.inject as () => WorkspacePickerInjected)()
    expect(browser.hooks.directoryFlow.getSnapshot()).toBe(false)
    expect(browser.hooks.hostInfo.getSnapshot()).toMatchObject({ home: undefined })
    expect(picker.hooks.directoryFlow.getSnapshot()).toBe(false)
    // A flow occupant flips exactly its own surface, and the source notifies.
    const notified = vi.fn()
    const unsubscribe = browser.hooks.directoryFlow.subscribe(notified)
    const dispose = b.slots.register({ name: 'sidebar.workspaces.directoryFlow' } as never, () => null)
    expect(browser.hooks.directoryFlow.getSnapshot()).toBe(true)
    expect(picker.hooks.directoryFlow.getSnapshot()).toBe(false)
    await Promise.resolve()
    expect(notified).toHaveBeenCalled()
    dispose()
    expect(browser.hooks.directoryFlow.getSnapshot()).toBe(false)
    unsubscribe()
  })

  it('declares the header action list, counts its entries for the header, and drops an entry with its plugin', async () => {
    const b = await bench()
    declare(b.slots, 'sidebar.workspaces')
    const fiber = b.ctx.use({ inject: [...inject], apply })
    await fiber
    expect(b.slots.spec('sidebar.workspaces.header.action')).toEqual({ kind: 'list', scope: 'root' })
    const browser = (b.slots.entries('sidebar.workspaces')[0]!.inject as () => WorkspaceBrowserInjected)()
    const count = browser.hooks.headerActionCount
    expect(count.getSnapshot()).toBe(0)
    const notified = vi.fn()
    const unsubscribe = count.subscribe(notified)

    // An action registered from a plugin of its own, as a feature package registers one.
    const occupant = b.ctx.use({
      inject: ['slots'],
      apply: (ctx: Context) => {
        ctx.slots.inject('sidebar.workspaces.header.action', () => ctx.slots.register(
          { name: 'sidebar.workspaces.header.action', id: 'probe' }, () => null,
        ))
      },
    })
    await occupant
    expect(b.slots.entries('sidebar.workspaces.header.action').map(row => row.options.id)).toEqual(['probe'])
    expect(count.getSnapshot()).toBe(1)
    await Promise.resolve()
    expect(notified).toHaveBeenCalled()

    // Unloading the plugin withdraws its action, and the header hears of it.
    notified.mockClear()
    await occupant.dispose()
    expect(b.slots.entries('sidebar.workspaces.header.action')).toEqual([])
    expect(count.getSnapshot()).toBe(0)
    await Promise.resolve()
    expect(notified).toHaveBeenCalled()
    unsubscribe()

    // The list goes with the browser that declares it.
    await fiber.dispose()
    expect(b.slots.spec('sidebar.workspaces.header.action')).toBeUndefined()
  })

  it('surfaces a Session Controller stream failure to the browser search callback', async () => {
    const b = await bench()
    declare(b.slots, 'sidebar.workspaces')
    await b.ctx.use({ inject: [...inject], apply })
    const browser = (b.slots.entries('sidebar.workspaces')[0]!.inject as () => WorkspaceBrowserInjected)()
    await expect(async () => {
      for await (const _frame of browser.searchSessions({ query: 'failing' }, new AbortController().signal)) {
        // The first frame never arrives; the stream fails instead.
      }
    }).rejects.toThrow('index unavailable')
  })

  it('registers the row-notice overlay and routes Session id copies through it', async () => {
    const b = await bench()
    declare(b.slots, 'sidebar.workspaces', 'shell.overlay')
    await b.ctx.use({ inject: [...inject], apply })
    const overlay = b.slots.entries('shell.overlay').find(entry => entry.options.id === 'workspace.row-toast')
    expect(overlay?.component).toBe(RowActionToast)
    // The keyed notice slot is declared by the dispatcher that renders it.
    expect(overlay?.children).toMatchObject({ 'workspace.toast': { kind: 'keyed', scope: 'root' } })
    const injected = (overlay!.inject as () => RowToastInjected & Record<string, unknown>)()
    expect(injected.hooks.toast.getSnapshot()).toBeNull()

    const browser = (b.slots.entries('sidebar.workspaces')[0]!.inject as () => WorkspaceBrowserInjected)()
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    try {
      await browser.copySessionId('session' as never)
      expect(writeText).toHaveBeenCalledWith('session')
      expect(injected.hooks.toast.getSnapshot()).toMatchObject({ kind: 'sessionIdCopied', seq: 1 })
      // A rejected host write reports the failure notice instead of claiming success.
      writeText.mockRejectedValueOnce(new Error('denied'))
      await browser.copySessionId('session-2' as never)
      expect(injected.hooks.toast.getSnapshot()).toMatchObject({ kind: 'sessionIdCopyFailed', seq: 2 })
      injected.dismissToast()
      expect(injected.hooks.toast.getSnapshot()).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('unregisters every entry on teardown', async () => {
    const b = await bench()
    declare(b.slots, 'sidebar.workspaces', 'conversation.hero.workspace', 'conversation.empty.workspace')
    const fiber = b.ctx.use({ inject: [...inject], apply })
    await fiber
    await fiber.dispose()
    expect(b.slots.entries('sidebar.workspaces')).toHaveLength(0)
    expect(b.slots.entries('conversation.hero.workspace')).toHaveLength(0)
    // expect(b.slots.entries('conversation.empty.workspace')).toHaveLength(0)
  })
})
