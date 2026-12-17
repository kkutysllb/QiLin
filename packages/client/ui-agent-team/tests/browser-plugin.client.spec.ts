import { Context, Service } from '@qilin-agent/kylin'
import type { TypertRemoteContribution } from '@qilin-agent/typert-protocol'
import { describe, expect, it, vi } from 'vitest'
import type { SessionId } from '@qilin-agent/session/types'
import type { TeamProjection, TeamTaskId, TeamTaskView as TeamTask } from '@qilin-agent/agent-team/client'
import type { RemoteResult } from '@qilin-agent/typert-protocol'
import { LocaleRuntime } from '@qilin-agent/client-locale/client'
import { SlotRegistry } from '@qilin-agent/client-ui-renderer/client'
import { resolveSlotLabel } from '@qilin-agent/client-ui-slots'
import { createTeamPageStore } from '../src/client/team-page-store.ts'
import type { TeamPageInjected } from '../src/client/team-writes.ts'
import type { SessionPanelActivities } from '@qilin-agent/client-ui-session-panel/client'
import { mountAgentTeamUi } from '../src/client/mount.ts'
import { TeamRowActions, type TeamRowActionsInjected, TeamTaskContent } from '../src/client/TeamBoard.tsx'
import { TeamBody } from '../src/client/TeamBody.tsx'
import { TeamModePane, TeamModeToggle, type TeamModePaneInjected } from '../src/client/TeamModeToggle.tsx'
import { TeamDisableConfirmation, type TeamDisableConfirmationInjected } from '../src/client/TeamDisableConfirmation.tsx'
import { apply, inject } from '../src/client/index.ts'
import { apply as nodeApply } from '../src/index.ts'

const SESSION = 'team-session' as SessionId
const CHILD = 'team-child' as SessionId
const TASK = 'task-1' as TeamTaskId

function okTask(): RemoteResult<TeamTask> {
  return {
    ok: true,
    value: {
      id: TASK, revision: 1, subject: 's', description: 'd', status: 'pending',
      blockedBy: [], writeScopes: [], ready: true, writeScopeWarnings: [],
    },
  }
}

async function bench(options: { addressed?: boolean; mount?: boolean } = {}) {
  const ctx = new Context()
  const navigation: unknown[] = []
  const mounts: unknown[] = []
  const remoteDisposals: unknown[] = []
  let mainSessionId = options.addressed === true ? CHILD : SESSION
  /** Session projections the shared-tasks activity reads; a test sets the Lead's board. */
  const projectionsBySession: Record<string, { values: { agentTeam?: TeamProjection } }> = {}
  ctx.provide('sessions', {
    list: { getSnapshot: () => ({ projectionsBySession }), subscribe: () => () => {} },
    binding: (id: SessionId) => options.addressed === true && id === CHILD
      ? { session: { getSnapshot: () => ({
        subagent: {
          address: {
            parentSessionId: SESSION,
            childSessionId: CHILD,
            mode: 'continuable' as const,
          },
        },
      }) } }
      : undefined,
    refreshProjections: (id: SessionId) => {
      navigation.push(['refresh', id])
      return Promise.resolve()
    },
    retainInfo: (id: SessionId) => ({
      getSnapshot: () => ({
        referenceCount: id === mainSessionId ? 1 : 0,
        retainedBy: id === mainSessionId ? { mainView: 1 } : {},
      }),
      subscribe: () => () => {},
    }),
  })
  ctx.provide('uiWorkspace', {
    openSession: (target: unknown) => { navigation.push(['open', target]) },
  } as never)
  ctx.provide('uiSession.sessionStatus', { getSnapshot: () => new Map(), subscribe: () => () => {} } as never)
  const openView = vi.fn((sessionId: SessionId, view: string) => {
    navigation.push(['view', sessionId, view])
  })
  ctx.provide('uiConversation', { openView } as never)
  class Remote extends Service {
    constructor() { super(ctx, 'remote') }
    async $mount(contribution: TypertRemoteContribution) {
      mounts.push(contribution)
      return async () => { remoteDisposals.push(contribution) }
    }
  }
  new Remote()
  const setEnabled = vi.fn(async (_sessionId: SessionId, _enabled: boolean) => ({ ok: true as const, value: undefined }))
  ctx.provide('remote.agentTeams', {
    createTask: async () => okTask(),
    updateTask: async () => okTask(),
    setEnabled,
  })
  ctx.provide('conversation', {})
  ctx.provide('locale', new LocaleRuntime(ctx))
  const activityRemoved = vi.fn()
  const registerActivity = vi.fn<SessionPanelActivities['register']>(() => activityRemoved)
  ctx.provide('sessionPanelActivities', { register: registerActivity } as never)
  await ctx.plugin(SlotRegistry).await()
  const collapseHeader = ctx.slots.register({
    name: 'root',
    children: {
      'conversation.session.panel.activity.item.content': { kind: 'keyed', scope: 'session' },
      'conversation.session.panel.activity.item.actions': { kind: 'keyed', scope: 'session', inline: true },
      'conversation.view': { kind: 'list', scope: 'session' },
      'conversation.input.model.options': { kind: 'list', scope: 'session' },
      'conversation.input.model.pane': { kind: 'keyed', scope: 'session' },
      'conversation.input.overlay': { kind: 'list', scope: 'session' },
    },
  } as never, () => null)
  /** The panel slot entries this package registers, found by the component they render. */
  const entryOf = () => ({
    content: () => ctx.slots.entries('conversation.session.panel.activity.item.content')
      .find(candidate => candidate.component === TeamTaskContent),
    actions: () => ctx.slots.entries('conversation.session.panel.activity.item.actions')
      .find(candidate => candidate.component === TeamRowActions),
  })
  if (options.mount === false) {
    return {
      ctx,
      fiber: undefined,
      navigation,
      mounts,
      remoteDisposals,
      projectionsBySession,
      activityRemoved,
      activity: (): SessionPanelActivities['register'] extends (activity: infer A) => unknown ? A : never => {
        throw new Error('the UI is not mounted in this bench')
      },
      rowActions: (): TeamRowActionsInjected => {
        throw new Error('the UI is not mounted in this bench')
      },
      entry: entryOf(),
      setEnabled,
      collapseHeader,
      select: (sessionId: SessionId) => { mainSessionId = sessionId },
    }
  }
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber
  await vi.waitFor(() => { expect(registerActivity).toHaveBeenCalledOnce() })
  const activity = () => registerActivity.mock.calls[0]![0]
  /** The row control's face, resolved from the registered actions entry. */
  const rowActions = (): TeamRowActionsInjected => {
    const face = entryOf().actions()!.inject!() as unknown as TeamRowActionsInjected
    if (typeof face.openTeam !== 'function') throw new Error('The row control lacks its injected callback')
    return face
  }
  return {
    ctx,
    fiber,
    navigation,
    mounts,
    remoteDisposals,
    projectionsBySession,
    activityRemoved,
    activity,
    rowActions,
    entry: entryOf(),
    openView,
    setEnabled,
    collapseHeader,
    select: (sessionId: SessionId) => { mainSessionId = sessionId },
  }
}

/** The Team page's face, resolved from the registered body and a fresh store instance. */
function pageFace(b: Awaited<ReturnType<typeof bench>>, sessionId: SessionId = SESSION) {
  const pageEntry = b.ctx.slots.entries('conversation.view')
    .find(candidate => candidate.component === TeamBody)!
  const instance = createTeamPageStore().create()
  return (pageEntry.inject as unknown as (
    sessionId: SessionId, actions: typeof instance.actions,
  ) => TeamPageInjected)(sessionId, instance.actions)
}

describe('ui-team browser plugin', () => {
  it('mounts the write namespace and registers disposable Team surfaces', async () => {
    const b = await bench()
    // The plugin mounts `agentTeams` itself, so the namespace must not appear
    // here: an entry waiting for a service its own apply creates never
    // activates (see default-product-isolation.e2e.ts).
    expect(inject).toEqual([
      'sessions', 'uiWorkspace', 'slots', 'locale', 'remote', 'uiConversation',
      'uiSession.sessionStatus',
    ])
    expect(b.mounts).toHaveLength(1)
    const t = b.ctx.locale.bind('agent-team')
    expect(t('roster')).toBe('Members')

    expect(b.navigation).toEqual([])

    await b.fiber?.dispose()
    expect(b.entry.content()).toBeUndefined()
    expect(b.entry.actions()).toBeUndefined()
    expect(b.activityRemoved).toHaveBeenCalledOnce()
    expect(b.remoteDisposals).toHaveLength(1)
    expect(t('empty')).toBe('empty')
  })

  it('registers the shared-tasks activity between subagents and background jobs, and opens the Team View', async () => {
    const b = await bench()
    expect(b.activity()).toMatchObject({ id: 'shared-tasks', order: 250, showOnIsland: false })
    expect(b.activity().title()).toBe('Shared tasks')
    expect(b.entry.content()).toMatchObject({ options: { key: 'shared-tasks' }, locale: 'agent-team' })
    b.rowActions().openTeam(SESSION)
    expect(b.openView).toHaveBeenCalledExactlyOnceWith(SESSION, 'agent-team')
    expect(b.navigation).toEqual([['view', SESSION, 'agent-team']])
    await b.fiber?.dispose()
  })

  it("lists the Lead's shared tasks for a teammate's panel and caches until the board or the locale changes", async () => {
    const b = await bench({ addressed: true })
    const team: TeamProjection = {
      mode: 'on',
      members: [],
      tasks: [{
        id: TASK, revision: 1, subject: 'ship it', description: 'the whole thing', status: 'pending',
        blockedBy: [], writeScopes: [], ownerName: 'worker', ready: false, writeScopeWarnings: [],
      }],
    }
    b.projectionsBySession[SESSION as string] = { values: { agentTeam: team } }
    const snapshot = b.activity().observe(CHILD)
    const off = snapshot.subscribe(() => {})
    const rows = snapshot.getSnapshot()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: TASK, status: 'waiting', text: 'ship it', time: null, action: { kind: 'expand' },
      details: { statusText: 'Blocked by dependencies', description: ['Owner: worker', 'the whole thing'] },
    })
    expect(snapshot.getSnapshot()).toBe(rows)
    off()

    // A projected board with no tasks reports no rows.
    b.projectionsBySession[SESSION as string] = { values: { agentTeam: { mode: 'on', members: [], tasks: [] } } }
    expect(b.activity().observe(CHILD).getSnapshot()).toEqual([])
    await b.fiber?.dispose()
  })

  it('registers the model-menu Team row, settings pane, and disable confirmation', async () => {
    const b = await bench()
    const optionsEntry = b.ctx.slots.entries('conversation.input.model.options')
      .find(candidate => candidate.component === TeamModeToggle)
    expect(optionsEntry).toMatchObject({ options: { id: 'agent-team' }, locale: 'agent-team' })
    const paneEntry = b.ctx.slots.entries('conversation.input.model.pane')
      .find(candidate => candidate.component === TeamModePane)
    expect(paneEntry).toMatchObject({ options: { key: 'agent-team' }, locale: 'agent-team' })
    const paneFace = (paneEntry!.inject as unknown as (sessionId: SessionId) => TeamModePaneInjected)(SESSION)
    await paneFace.selectTeamMode(true)
    expect(b.setEnabled).toHaveBeenCalledWith(SESSION, true)
    await paneFace.selectTeamMode(false)
    expect(b.setEnabled).toHaveBeenLastCalledWith(SESSION, false)
    const overlayEntry = b.ctx.slots.entries('conversation.input.overlay')
      .find(candidate => candidate.component === TeamDisableConfirmation)
    expect(overlayEntry).toBeDefined()
    const overlayFace = overlayEntry!.inject!() as unknown as TeamDisableConfirmationInjected
    await overlayFace.disableTeam(SESSION)
    expect(b.setEnabled).toHaveBeenLastCalledWith(SESSION, false)
    await b.fiber?.dispose()
    expect(b.ctx.slots.entries('conversation.input.model.options')).toHaveLength(0)
    expect(b.ctx.slots.entries('conversation.input.model.pane')).toHaveLength(0)
    expect(b.ctx.slots.entries('conversation.input.overlay')).toHaveLength(0)
  })

  it('registers the Team page as the agent-team conversation View', async () => {
    const b = await bench()
    const entry = b.ctx.slots.entries('conversation.view').find(candidate => candidate.component === TeamBody)
    expect(entry).toMatchObject({ options: { id: 'agent-team', order: 20 }, locale: 'agent-team' })
    expect(resolveSlotLabel(entry?.options.label)).toBe('Agent Team')
    await b.fiber?.dispose()
    expect(b.ctx.slots.entries('conversation.view').find(candidate => candidate.component === TeamBody)).toBeUndefined()
  })

  it('routes page-face teammate navigation back through its Lead', async () => {
    const b = await bench({ addressed: true })
    const face = pageFace(b, CHILD)
    face.openTeammate(CHILD, CHILD)
    expect(b.navigation).toEqual([
      ['open', { parentSessionId: SESSION, childSessionId: CHILD, mode: 'continuable' }],
    ])

    face.openTeammate(CHILD, SESSION)
    expect(b.navigation).toEqual([
      ['open', { parentSessionId: SESSION, childSessionId: CHILD, mode: 'continuable' }],
      ['open', SESSION],
    ])
  })

  it('does not open a teammate from a conversation outside the main view', async () => {
    const b = await bench()
    b.select('other-session' as SessionId)
    pageFace(b).openTeammate(SESSION, CHILD)
    expect(b.navigation).toEqual([])
  })

  it('re-registers after the panel slot is collapsed and declared again', async () => {
    const b = await bench()
    expect(b.entry.content()).toBeDefined()
    b.collapseHeader()
    expect(b.entry.content()).toBeUndefined()
    b.ctx.slots.register({
      name: 'root',
      children: { 'conversation.session.panel.activity.item.content': { kind: 'keyed', scope: 'session' } },
    } as never, () => null)
    await Promise.resolve()
    expect(b.entry.content()).toBeDefined()
  })

  it('propagates the mount failure without registering the UI', async () => {
    const b = await bench()
    const contribution = {} as TypertRemoteContribution
    vi.spyOn(b.ctx.remote, '$mount')
      .mockRejectedValueOnce(new Error('namespace unavailable'))
    await expect(mountAgentTeamUi(b.ctx, contribution)).rejects.toThrow('namespace unavailable')
    expect(b.remoteDisposals).toEqual([])
  })

  it('rolls the mounted namespace back when the UI registration fails', async () => {
    const b = await bench({ mount: false })
    const contribution = {} as TypertRemoteContribution
    vi.spyOn(b.ctx.slots, 'inject').mockImplementationOnce(() => { throw new Error('slot failed') })
    await expect(mountAgentTeamUi(b.ctx, contribution)).rejects.toThrow('slot failed')
    expect(b.remoteDisposals).toHaveLength(1)
  })

  it('wires the page face through the mounted services', async () => {
    const b = await bench()
    const face = pageFace(b)
    face.refresh(SESSION)
    face.openAgent({ parentSessionId: SESSION, childSessionId: CHILD, mode: 'continuable' })
    expect(b.navigation).toEqual([
      ['refresh', SESSION],
      ['open', { parentSessionId: SESSION, childSessionId: CHILD, mode: 'continuable' }],
    ])
  })

  it('keeps the node half inert', () => {
    expect(() => { nodeApply() }).not.toThrow()
  })
})
