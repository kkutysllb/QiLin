// @vitest-environment jsdom
/**
 * The Team page over a real store instance and a scripted writer: the roster,
 * the board, the forms, and every outcome the write face records.
 */
import { useSyncExternalStore } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { RenderResult } from '@testing-library/react'
import type { SessionId } from '@qilin-agent/session/types'
import type {
  TeamMemberProjection, TeamProjection, TeamTaskId, TeamTaskView as TeamTask,
} from '@qilin-agent/agent-team/client'
import { RemoteError } from '@qilin-agent/typert-protocol'
import type { RemoteResult } from '@qilin-agent/typert-protocol'
import type { SessionListState, SessionSnapshot, SessionSummary } from '@qilin-agent/api-session-controller/client'
import type { SessionStatusSnapshot } from '@qilin-agent/client-ui-session-status/client'
import { createSnapshotStore } from '@qilin-agent/client-store'
import { bindSnapshotSelector, makeTranslate } from '@qilin-agent/client-test-runtime'
import { zh as commonZh } from '@qilin-agent/client-locale/src/locales/zh.ts'
import { teamWritesFace } from '../src/client/team-writes.ts'
import { TeamBody } from '../src/client/TeamBody.tsx'
import type { TeamBodyProps } from '../src/client/TeamBody.tsx'
import type { TeamWriter } from '../src/client/team-writes.ts'
import { createTeamPageStore } from '../src/client/team-page-store.ts'
import { zh } from '../src/client/locales.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const SESSION = 'lead' as SessionId
const WORKER = 'worker-id' as SessionId
const OTHER = 'other' as SessionId
const TASK_1 = 'task-1' as TeamTaskId
const TASK_2 = 'task-2' as TeamTaskId

const TASK_1_VIEW: TeamTask = {
  id: TASK_1,
  revision: 4,
  subject: 'Implement runtime',
  description: 'Build the Team runtime',
  status: 'in_progress',
  ownerName: 'lead',
  blockedBy: [TASK_2],
  writeScopes: ['src'],
  ready: false,
  writeScopeWarnings: ['write scopes overlap with task-2'],
}
const TASK_2_VIEW: TeamTask = {
  id: TASK_2,
  revision: 2,
  subject: 'Write tests',
  description: 'Cover the task graph',
  status: 'completed',
  blockedBy: [],
  writeScopes: [],
  ready: true,
  writeScopeWarnings: [],
}
const LEAD_MEMBER: TeamMemberProjection = { id: SESSION, name: 'lead', role: 'lead', phase: 'active' }
const WORKER_MEMBER: TeamMemberProjection = { id: WORKER, name: 'worker', role: 'teammate', phase: 'active' }
const FULL_TEAM: TeamProjection = { mode: 'on', members: [LEAD_MEMBER, WORKER_MEMBER], tasks: [TASK_1_VIEW, TASK_2_VIEW] }

/** One scripted wire answer, held back as a pending promise while a write flies. */
type Answer = RemoteResult<TeamTask> | Promise<RemoteResult<TeamTask>>

/** What a spec holds after mounting: the page, the store, and the wire record. */
interface Mounted {
  readonly view: RenderResult
  readonly instance: ReturnType<ReturnType<typeof createTeamPageStore>['create']>
  readonly sessions: ReturnType<typeof createSnapshotStore<SessionListState>>
  readonly statuses: ReturnType<typeof createSnapshotStore<SessionStatusSnapshot>>
  readonly calls: Array<{ readonly method: 'createTask' | 'updateTask'; readonly agent: SessionId; readonly request: unknown }>
  readonly refreshes: SessionId[]
  readonly opened: unknown[]
  /** Queue the next wire answer, failing by default. */
  readonly answer: (value: Answer) => void
  readonly rerender: (options?: BenchOptions) => void
}

interface BenchOptions {
  readonly sessionId?: SessionId
  readonly team?: TeamProjection
  readonly memberValues?: Record<string, Record<string, unknown>>
  readonly running?: Record<string, boolean>
  readonly dropTeam?: boolean
  readonly listing?: boolean
  readonly parentSessionId?: SessionId
  readonly openState?: SessionSnapshot['openState']
  /** Treat the worker row as delegated by the lead, so the timeline has a row. */
  readonly parented?: boolean
}

function summary(id: SessionId): SessionSummary {
  return { id, displayTitle: id, running: false, retainedBy: {}, blank: false, updatedAt: 0 }
}

function hookOf<T>(inst: { subscribe: (fn: () => void) => () => void; getSnapshot: () => T }) {
  return function useSelector<S>(sel: (s: T) => S): S {
    return sel(useSyncExternalStore(inst.subscribe, inst.getSnapshot))
  }
}

/** The board's own scope: the compact fleet summary repeats the same subjects. */
function boardScope(): HTMLElement {
  return document.querySelector('[data-team-tasks]') as HTMLElement
}

/** Drain the face's fire-and-forget promise chain. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => { setTimeout(resolve, 0) })
  })
}

async function bodyBench(options: BenchOptions = {}): Promise<Mounted> {
  const instance = createTeamPageStore().create()
  const calls: Mounted['calls'] = []
  const refreshes: SessionId[] = []
  const opened: unknown[] = []
  let answer: Awaited<Answer> | Answer = { ok: true, value: TASK_1_VIEW }
  const writer: TeamWriter = {
    createTask: async (agent: SessionId, request: Parameters<TeamWriter['createTask']>[1]) => {
      calls.push({ method: 'createTask', agent, request })
      return answer
    },
    updateTask: async (agent: SessionId, request: Parameters<TeamWriter['updateTask']>[1]) => {
      calls.push({ method: 'updateTask', agent, request })
      return answer
    },
  }
  const projectionValues = options.dropTeam === true
    ? {}
    : { agentTeam: options.team ?? FULL_TEAM, ...options.memberValues?.[SESSION] }
  const byIdEntries: Record<SessionId, SessionSummary> = Object.fromEntries(
    [SESSION, WORKER, OTHER].map(id => [id, summary(id)]),
  )
  if (options.parented === true) byIdEntries[WORKER] = { ...byIdEntries[WORKER]!, parentId: SESSION, origin: 'subagent' }
  const sessions = createSnapshotStore<SessionListState>({
    ids: [SESSION, WORKER, OTHER].map(id => summary(id).id),
    byId: byIdEntries,
    phase: options.listing === true ? 'pending' : 'ready',
    projectionsBySession: {
      ...Object.fromEntries(Object.entries(options.memberValues ?? {}).map(([id, values]) => [id, {
        state: 'ready', error: null, values,
      }])),
      ...(options.dropTeam === true ? {} : {
        [SESSION]: { state: 'ready', error: null, values: projectionValues },
      }),
    },
  })
  const statusMap: SessionStatusSnapshot = new Map(Object.entries(options.running ?? {}).map(([id, isRunning]) => [
    id as SessionId, { running: isRunning, pendingInteraction: undefined, completionUnread: false, completionFailed: false },
  ]))
  const statuses = createSnapshotStore<SessionStatusSnapshot>(statusMap)
  const session = createSnapshotStore<SessionSnapshot>({
    sessionId: SESSION,
    inbox: { queue: [], admitting: [], steering: [], latestLocalChat: null, steeringId: null, hasUnsettled: false },
    running: false,
    subagent: options.parentSessionId === undefined
      ? null
      : { address: { parentSessionId: options.parentSessionId, childSessionId: SESSION, mode: 'continuable' } },
    removed: false,
    openState: options.openState ?? 'open',
    openError: null,
    hasMore: false,

    historyWasPartial: false,

    historyLoadStatus: 'idle',

    loadingOlder: false,
    promptError: null,
    blank: false,
    lastAgentError: null,
    promptAttempted: false,
    awaitingFirstTurn: false,
  })
  const useSessions = bindSnapshotSelector(sessions)
  const face = teamWritesFace({
    writer,
    refreshProjections: async (id: SessionId) => { refreshes.push(id) },
    leadSessionId: id => id,
    mainViewCount: () => 1,
    openSession: (target) => { opened.push(target) },
  })(SESSION, instance.actions)
  const props: Partial<TeamBodyProps> = {
    sessionId: options.sessionId ?? SESSION,
    useSession: bindSnapshotSelector(session),
    useSessions,
    useSessionStatus: bindSnapshotSelector(statuses),
    useStore: hookOf(instance),
    actions: instance.actions,
    ...face,
    t: makeTranslate(zh, commonZh),
  }
  const view = render(<TeamBody {...(props as TeamBodyProps)} />)
  return {
    view,
    instance,
    sessions,
    statuses,
    calls,
    refreshes,
    opened,
    answer: (value) => { answer = value },
    rerender(next: BenchOptions = {}) {
      const merged: BenchOptions = { ...options, ...next }
      const nextSessionId = merged.sessionId ?? SESSION
      const nextValues = merged.dropTeam === true
        ? {}
        : { agentTeam: merged.team ?? FULL_TEAM, ...merged.memberValues?.[SESSION] }
      const nextMemberEntries = Object.fromEntries(Object.entries(merged.memberValues ?? {}).map(([id, values]) => [id, {
        state: 'ready', error: null, values,
      }]))
      act(() => {
        const current = sessions.getSnapshot()
        view.rerender(<TeamBody {...({ ...props, sessionId: nextSessionId } as TeamBodyProps)} />)
        sessions.set({
          ...current,
          phase: merged.listing === true ? 'pending' : 'ready',
          projectionsBySession: {
            ...nextMemberEntries,
            ...(merged.dropTeam === true ? {} : {
              [SESSION]: { state: 'ready', error: null, values: nextValues },
            }),
          } as SessionListState['projectionsBySession'],
        })
      })
    },
  }
}

describe('TeamBody formation', () => {
  it('draws the formation and lights the board rows a hovered card owns', async () => {
    await bodyBench()
    const card = document.querySelector('[data-squad-agent="lead"]') as HTMLElement
    expect(card).not.toBeNull()
    fireEvent.mouseEnter(card)
    expect(document.querySelector('[data-team-task="task-1"]')?.getAttribute('data-team-task-linked')).toBe('')
    expect(document.querySelector('[data-team-task="task-2"]')?.getAttribute('data-team-task-linked')).toBeNull()
    fireEvent.mouseLeave(card)
    expect(document.querySelector('[data-team-task="task-1"]')?.getAttribute('data-team-task-linked')).toBeNull()
  })

  it('keeps the owning card lit while a board row is hovered', async () => {
    await bodyBench()
    const task = document.querySelector('[data-team-task="task-2"]') as HTMLElement
    fireEvent.mouseEnter(task)
    expect(document.querySelector('[data-squad-agent="lead"]')?.getAttribute('data-squad-dim')).toBeNull()
    fireEvent.mouseLeave(task)
    fireEvent.mouseEnter(document.querySelector('[data-team-task="task-1"]') as HTMLElement)
    expect(document.querySelector('[data-squad-agent="lead"]')?.getAttribute('data-squad-dim')).toBeNull()
  })

  it('summarizes the collaboration tasks beside the graph', async () => {
    await bodyBench()
    const rows = document.querySelector('[data-squad-tasks]') as HTMLElement
    expect(rows).not.toBeNull()
    expect(rows.textContent).toContain('Implement runtime')
    expect(rows.textContent).toContain('lead')
    expect(rows.querySelector('[data-state="ongoing"]')).not.toBeNull()
  })

  it('states each collaboration task\'s description under its subject', async () => {
    await bodyBench()
    const row = document.querySelector('[data-squad-task="task-1"]') as HTMLElement
    const description = row.querySelector('[title="Build the Team runtime"]') as HTMLElement | null
    expect(description).not.toBeNull()
    // The full text stays reachable through the title attribute even where the
    // compact line truncates it.
    expect(description?.textContent).toBe('Build the Team runtime')
    expect(row.textContent).toContain('Implement runtime')
  })

  it('drops the description line for a task that records none', async () => {
    const bare: TeamTask = { ...TASK_2_VIEW, description: '' }
    await bodyBench({ team: { mode: 'on', members: [LEAD_MEMBER], tasks: [bare] } })
    const row = document.querySelector('[data-squad-task="task-2"]') as HTMLElement
    expect(row.querySelector('[class*="compactDescription"]')).toBeNull()
    expect(row.textContent).toContain('Write tests')
  })

  it('rows the delegation and its token count in the collaboration timeline', async () => {
    await bodyBench({
      parented: true,
      memberValues: {
        [WORKER]: {
          turnStats: { turns: 1, steps: 7 },
          tokenUsage: { uncachedInputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0 },
        },
      },
    })
    expect(screen.getByText('跨 Agent 协作')).toBeDefined()
    const lane = document.querySelector('[data-squad-lane="worker-id"]') as HTMLElement
    expect(lane).not.toBeNull()
    expect(lane.textContent).toContain('1.5k Token')
    expect(lane.textContent).toContain('0 个任务 · 1 个事件')
    const point = document.querySelector('[data-squad-target="worker-id"][data-record="delegation"]') as HTMLElement
    expect(point).not.toBeNull()
    expect(point.getAttribute('aria-label')).toContain('lead 委派 worker-id')
  })

  it('opens an agent conversation from its own formation card', async () => {
    const b = await bodyBench()
    fireEvent.click(document.querySelector('[data-squad-agent="lead"]') as HTMLElement)
    expect(b.opened).toEqual([SESSION])
  })

  it('renders the Fleet timeline from the family context-activity projections', async () => {
    await bodyBench({
      parented: true,
      memberValues: {
        [SESSION]: {
          tokenUsage: { uncachedInputTokens: 500, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 },
          turnStats: { turns: 1, steps: 3 },
          contextActivity: { bucketMs: 60_000, buckets: [{ start: 0, addedTokens: 120 }] },
        },
        [WORKER]: {
          tokenUsage: { uncachedInputTokens: 200, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 },
          turnStats: { turns: 1, steps: 2 },
          contextActivity: { bucketMs: 60_000, buckets: [{ start: 0, addedTokens: 80 }] },
        },
      },
    })
    const card = document.querySelector('[data-fleet-timeline]') as HTMLElement
    expect(card).not.toBeNull()
    expect(card.textContent).toContain('Fleet 时间线')
    expect(card.textContent).toContain('当前 Agent')
    expect(card.textContent).toContain('850')
    expect(card.textContent).toContain('+120')
    expect(card.querySelectorAll('[data-fleet-ledger-row]').length).toBeGreaterThanOrEqual(2)
  })
})

describe('TeamBody board', () => {
  it('renders the roster with live status and the board with status, meta, and warnings', async () => {
    const b = await bodyBench()
    expect(screen.getByText('成员')).toBeDefined()
    expect(screen.getAllByText('lead').length).toBeGreaterThan(0)
    expect(screen.getAllByText('worker').length).toBeGreaterThan(0)
    expect(screen.getAllByText('未运行').length).toBe(2)
    expect(within(boardScope()).getByText('Implement runtime')).toBeDefined()
    expect(screen.getByText('进行中')).toBeDefined()
    expect(screen.getByText('task-1')).toBeDefined()
    expect(screen.getAllByText(/task-2/).length).toBeGreaterThan(0)
    expect(screen.getByText('写入范围: src')).toBeDefined()
    expect(screen.getByText('write scopes overlap with task-2')).toBeDefined()
    expect(within(boardScope()).getByText('Write tests')).toBeDefined()
    expect(within(boardScope()).getByText('已完成')).toBeDefined()
    expect(b.opened).toEqual([])
  })

  it('shows the unavailable notice when the projection is missing and the loading one while listing', async () => {
    const b = await bodyBench({ dropTeam: true })
    expect(screen.getByText('Team 暂不可用')).toBeDefined()
    b.rerender({ dropTeam: true, listing: true })
    expect(screen.getByText('正在加载团队…')).toBeDefined()
  })

  it('renders the empty board without task cards', async () => {
    await bodyBench({ team: { mode: 'on', members: [LEAD_MEMBER], tasks: [] } })
    expect(screen.getByText('暂无共享任务，可以通过对话创建')).toBeDefined()
    expect(screen.queryByText('Implement runtime')).toBeNull()
  })

  it('renders a failed persisted record with its diagnostic', async () => {
    const failed: TeamProjection = { mode: 'on', members: [], tasks: [], failure: 'generation gap' }
    await bodyBench({ team: failed })
    expect(screen.getByText('团队持久记录无效：generation gap')).toBeDefined()
  })

  it('marks the current conversation roster row disabled and others openable', async () => {
    const b = await bodyBench()
    const roster = within(document.querySelector('[data-team-roster]') as HTMLElement)
    const leadRow = roster.getByRole('button', { name: /lead/u })
    const workerRow = roster.getByRole('button', { name: /worker/u })
    expect((leadRow as HTMLButtonElement).disabled).toBe(true)
    expect((workerRow as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(workerRow)
    expect(b.opened).toEqual([{ parentSessionId: SESSION, childSessionId: WORKER, mode: 'continuable' }])
  })

  it('refreshes the viewed conversation from the toolbar button', async () => {
    const b = await bodyBench()
    fireEvent.click(screen.getByRole('button', { name: /刷新/u }))
    await settle()
    expect(b.refreshes).toEqual([SESSION])
  })

  it('marks running, provisioning, and failed roster rows with their model and diagnostic', async () => {
    const provisioning = { id: OTHER, name: 'prep', role: 'teammate', phase: 'provisioning' } as TeamMemberProjection
    const failed: TeamMemberProjection = {
      id: 'failed-id' as SessionId, name: 'broken', role: 'teammate', phase: 'failed', error: 'spawn failed',
    }
    await bodyBench({
      team: { mode: 'on', members: [LEAD_MEMBER, WORKER_MEMBER, provisioning, failed], tasks: [] },
      running: { [WORKER]: true },
      memberValues: { [WORKER]: { modelSelection: { next: { model: 'deepseek-chat' } } } },
    })
    const roster = within(document.querySelector('[data-team-roster]') as HTMLElement)
    expect(roster.getByText('运行中')).toBeDefined()
    expect(roster.getByText(/模型: deepseek-chat/u)).toBeDefined()
    expect(screen.getByText('准备中')).toBeDefined()
    expect(screen.getByText('失败')).toBeDefined()
    expect(screen.getByText('spawn failed')).toBeDefined()
    const prepRow = roster.getByRole('button', { name: /prep/u }) as HTMLButtonElement
    const brokenRow = roster.getByRole('button', { name: /broken/u }) as HTMLButtonElement
    expect(prepRow.disabled).toBe(true)
    expect(brokenRow.disabled).toBe(true)
  })

  it('shows ready and blocked copy on pending tasks', async () => {
    await bodyBench({ team: { mode: 'on', members: [LEAD_MEMBER], tasks: [
      { ...TASK_1_VIEW, id: 'task-p1' as TeamTaskId, status: 'pending', ready: true, blockedBy: [], writeScopeWarnings: [] },
      {
        ...TASK_1_VIEW, id: 'task-p2' as TeamTaskId, status: 'pending', ready: false,
        blockedBy: ['task-p1' as TeamTaskId], writeScopes: [], writeScopeWarnings: [],
      },
    ] } })
    expect(screen.getByText('可开始')).toBeDefined()
    expect(screen.getByText('被依赖阻塞')).toBeDefined()
    expect(screen.getByText('依赖: task-p1')).toBeDefined()
  })

  it('reads a teammate conversation roster through its Lead', async () => {
    await bodyBench({ parentSessionId: SESSION })
    expect(within(boardScope()).getByText('Implement runtime')).toBeDefined()
  })
})

describe('TeamBody transitions', () => {
  it('offers complete on in-progress tasks and reopen on completed ones', async () => {
    const b = await bodyBench()
    fireEvent.click(screen.getByRole('button', { name: '完成' }))
    await settle()
    expect(b.calls[0]).toMatchObject({ method: 'updateTask', agent: SESSION, request: {
      taskId: TASK_1, expectedRevision: 4, action: 'complete',
    } })
    const reopen = screen.getByRole('button', { name: '重新打开' })
    fireEvent.click(reopen)
    await settle()
    expect(b.calls[1]?.request).toMatchObject({ taskId: TASK_2, action: 'reopen' })
  })

  it('arms delete behind a confirmation step', async () => {
    const b = await bodyBench()
    const card = within(boardScope()).getByText('Implement runtime').closest('article') as HTMLElement
    const arm = [...card.querySelectorAll('button')].find(button => button.textContent?.includes('删除'))
    expect(arm).toBeDefined()
    fireEvent.click(arm!)
    expect(screen.getByRole('button', { name: /确认删除/u })).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: /确认删除/u }))
    await settle()
    expect(b.calls[0]?.request).toMatchObject({ taskId: TASK_1, action: 'delete' })
  })

  it('reassigns through the owner select and releases with the unowned option', async () => {
    const b = await bodyBench()
    const card = within(boardScope()).getByText('Implement runtime').closest('article') as HTMLElement
    const select = card.querySelector('select') as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'worker' } })
    await settle()
    expect(b.calls[0]?.request).toMatchObject({ taskId: TASK_1, action: 'reassign', owner: 'worker' })
    fireEvent.change(select, { target: { value: '' } })
    await settle()
    expect(b.calls[1]?.request).toMatchObject({ taskId: TASK_1, action: 'reassign' })
    expect(b.calls[1]?.request).not.toHaveProperty('owner')
  })
})

describe('TeamBody forms', () => {
  it('creates a task from the form and closes it when the write commits', async () => {
    const b = await bodyBench()
    fireEvent.click(screen.getByRole('button', { name: /新建任务/u }))
    expect(screen.getByLabelText('主题')).toBeDefined()
    fireEvent.change(screen.getByLabelText('主题'), { target: { value: ' Ship docs ' } })
    fireEvent.change(screen.getByLabelText('描述'), { target: { value: 'Write the guide' } })
    fireEvent.change(screen.getByLabelText('依赖'), { target: { value: 'task-1, task-1, ' } })
    fireEvent.change(screen.getByLabelText('写入范围'), { target: { value: 'docs' } })
    const commit = screen.getByRole('button', { name: '提交' })
    fireEvent.click(commit)
    await settle()
    expect(b.calls[0]).toMatchObject({ method: 'createTask', agent: SESSION, request: {
      subject: 'Ship docs',
      description: 'Write the guide',
      blockedBy: ['task-1'],
      writeScopes: ['docs'],
    } })
    expect(screen.queryByLabelText('主题')).toBeNull()
  })

  it('keeps the create form open with the rejection diagnostic and dismisses it', async () => {
    const b = await bodyBench()
    b.answer({ ok: false, error: new RemoteError('agent-team/rejected', 'subject must be non-empty', { code: 'X' }) })
    fireEvent.click(screen.getByRole('button', { name: /新建任务/u }))
    fireEvent.change(screen.getByLabelText('主题'), { target: { value: 'Ship docs' } })
    fireEvent.change(screen.getByLabelText('描述'), { target: { value: 'Write the guide' } })
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    await settle()
    expect(screen.getByLabelText('主题')).toBeDefined()
    expect(screen.getByText('操作被拒绝：subject must be non-empty')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    expect(b.instance.getSnapshot().notice).toBeUndefined()
  })

  it('requires a subject and a description before the commit unlocks', async () => {
    await bodyBench()
    fireEvent.click(screen.getByRole('button', { name: /新建任务/u }))
    const commit = screen.getByRole('button', { name: '提交' }) as HTMLButtonElement
    expect(commit.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('主题'), { target: { value: 'Ship docs' } })
    expect(commit.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('描述'), { target: { value: 'Write the guide' } })
    expect(commit.disabled).toBe(false)
  })

  it('ignores the form submit event and closes the create form when the toggle repeats', async () => {
    const submit = vi.fn()
    await bodyBench()
    fireEvent.click(screen.getByRole('button', { name: /新建任务/u }))
    const form = screen.getByLabelText('主题').closest('form') as HTMLFormElement
    form.addEventListener('submit', submit)
    fireEvent.submit(form)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('主题')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: /新建任务/u }))
    expect(screen.queryByLabelText('主题')).toBeNull()
  })

  it('cancels the create form', async () => {
    await bodyBench()
    fireEvent.click(screen.getByRole('button', { name: /新建任务/u }))
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.queryByLabelText('主题')).toBeNull()
  })

  it('pre-fills the edit form and commits a text-only edit', async () => {
    const b = await bodyBench()
    const card = within(boardScope()).getByText('Implement runtime').closest('article') as HTMLElement
    fireEvent.click([...card.querySelectorAll('button')].find(button => button.textContent === '编辑')!)
    expect(screen.getByLabelText<HTMLInputElement>('主题').value).toBe('Implement runtime')
    expect(screen.getByLabelText<HTMLInputElement>('依赖').value).toBe('task-2')
    expect(screen.getByLabelText<HTMLInputElement>('写入范围').value).toBe('src')
    fireEvent.change(screen.getByLabelText('主题'), { target: { value: 'Implement the runtime' } })
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    await settle()
    expect(b.calls[0]).toMatchObject({ method: 'updateTask', request: {
      taskId: TASK_1, expectedRevision: 4, action: 'edit',
      subject: 'Implement the runtime', description: 'Build the Team runtime',
    } })
    expect(b.calls).toHaveLength(1)
    expect(screen.queryByLabelText('主题')).toBeNull()
  })

  it('keeps the edit form open beside the conflict notice and refreshes the board', async () => {
    const b = await bodyBench()
    b.answer({ ok: false, error: new RemoteError('agent-team/stale-revision', 'stale', {}) })
    const card = within(boardScope()).getByText('Implement runtime').closest('article') as HTMLElement
    fireEvent.click([...card.querySelectorAll('button')].find(button => button.textContent === '编辑')!)
    fireEvent.change(screen.getByLabelText('主题'), { target: { value: 'Implement the runtime' } })
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    await settle()
    expect(b.refreshes).toEqual([SESSION])
    expect(screen.getByText('任务已被他人更新，看板已刷新，请重试')).toBeDefined()
    expect(screen.getByLabelText('主题')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
  })

  it('resets the open form when the conversation switches', async () => {
    const b = await bodyBench()
    fireEvent.click(screen.getByRole('button', { name: /新建任务/u }))
    expect(screen.getByLabelText('主题')).toBeDefined()
    b.rerender({ sessionId: OTHER })
    expect(screen.queryByLabelText('主题')).toBeNull()
  })
})

describe('TeamBody busy state', () => {
  it('disables the controls and shows the busy notice while one write flies', async () => {
    let release: (value: RemoteResult<TeamTask>) => void = () => {}
    const b = await bodyBench()
    b.answer(new Promise<RemoteResult<TeamTask>>((resolve) => { release = resolve }))
    fireEvent.click(screen.getByRole('button', { name: '完成' }))
    await act(async () => { await Promise.resolve() })
    expect(screen.getByText('正在提交…')).toBeDefined()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /新建任务/u }).disabled).toBe(true)
    await act(async () => { release({ ok: true, value: TASK_1_VIEW }) })
    await settle()
    expect(screen.queryByText('正在提交…')).toBeNull()
  })
})

describe('TeamBody pulse interactions', () => {
  it('filters tasks by an agent chosen from the lanes and clears the filter chip', async () => {
    const team: TeamProjection = {
      mode: 'on',
      members: [LEAD_MEMBER, WORKER_MEMBER],
      tasks: [TASK_1_VIEW, { ...TASK_2_VIEW, ownerName: 'worker-id' }],
    }
    await bodyBench({ parented: true, team })
    fireEvent.click(document.querySelector('[data-squad-lane="lead"]') as HTMLElement)
    expect(document.querySelector('[data-team-task="task-1"]')).not.toBeNull()
    expect(document.querySelector('[data-team-task="task-2"]')).toBeNull()
    const chips = screen.getAllByRole('button', { name: '清除 lead 筛选' })
    fireEvent.click(chips[0] as HTMLElement)
    expect(document.querySelector('[data-team-task="task-2"]')).not.toBeNull()
    expect(screen.queryAllByRole('button', { name: '清除 lead 筛选' })).toHaveLength(0)
  })

  it('focuses a task from its lane chip, resets filters, and lights its dependency chain', async () => {
    await bodyBench({ parented: true })
    fireEvent.click(screen.getByRole('button', { name: '已完成 1' }))
    expect(document.querySelector('[data-team-task="task-1"]')).toBeNull()
    expect(document.querySelector('[data-team-task="task-2"]')).not.toBeNull()
    const chip = document.querySelector('[data-squad-task-strip] [data-task-chip="task-1"]') as HTMLElement
    fireEvent.click(chip)
    expect(screen.getByRole('button', { name: '全部 2' })).toBeTruthy()
    expect(document.querySelector('[data-team-task="task-1"]')?.className).toContain('taskFocused')
    expect(document.querySelector('[data-team-task="task-2"]')?.className).toContain('taskInChain')
    expect(document.querySelector('[data-team-task="task-1"]')?.className).not.toContain('taskInChain')
    fireEvent.click(chip)
    expect(document.querySelector('[data-team-task="task-1"]')?.className).not.toContain('taskFocused')
  })

  it('searches work items, filters by status, and groups by owner activity', async () => {
    const team: TeamProjection = {
      mode: 'on',
      members: [LEAD_MEMBER, WORKER_MEMBER],
      tasks: [
        TASK_1_VIEW,
        { ...TASK_2_VIEW, ownerName: 'worker-id' },
        { ...TASK_2_VIEW, id: 'task-3' as TeamTaskId, subject: 'Ghost task', ownerName: 'ghost', status: 'pending' },
        { ...TASK_2_VIEW, id: 'task-4' as TeamTaskId, subject: 'Unowned task', status: 'pending' },
      ],
    }
    await bodyBench({ parented: true, team, running: { [WORKER]: true } })
    const groupNames = Array.from(document.querySelectorAll('[data-task-group]')).map(node => node.getAttribute('data-task-group'))
    expect(groupNames).toEqual(['lead', 'worker-id', 'ghost', 'unowned'])
    const leadGroup = document.querySelector('[data-task-group="lead"]') as HTMLElement
    expect(leadGroup.textContent).toContain('空闲')
    const workerGroup = document.querySelector('[data-task-group="worker-id"]') as HTMLElement
    expect(workerGroup.textContent).toContain('运行中')
    const ghostGroup = document.querySelector('[data-task-group="ghost"]') as HTMLElement
    expect(ghostGroup.textContent).toContain('G')
    const unownedGroup = document.querySelector('[data-task-group="unowned"]') as HTMLElement
    expect(unownedGroup.textContent).toContain('–')
    fireEvent.click(screen.getByRole('button', { name: '待处理 2' }))
    expect(document.querySelectorAll('[data-team-task]')).toHaveLength(2)
    const search = screen.getByRole('searchbox', { name: '搜索工作项…' })
    fireEvent.change(search, { target: { value: 'ghost' } })
    expect(document.querySelectorAll('[data-team-task]')).toHaveLength(1)
    fireEvent.change(search, { target: { value: 'zzz' } })
    expect(screen.getByText('没有匹配的工作项')).toBeTruthy()
    fireEvent.change(search, { target: { value: 'unowned' } })
    expect(document.querySelectorAll('[data-team-task]')).toHaveLength(1)
    fireEvent.change(search, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: '全部 4' }))
    expect(document.querySelectorAll('[data-team-task]')).toHaveLength(4)
  })

  it('opens an event from a lane point, filters by its agent, and opens the conversation', async () => {
    const b = await bodyBench({ parented: true })
    const point = document.querySelector('[data-squad-target="worker-id"][data-record="delegation"]') as HTMLElement
    expect(point).not.toBeNull()
    fireEvent.click(point)
    const detail = document.querySelector('[data-pulse-event-detail]') as HTMLElement
    expect(detail).not.toBeNull()
    expect(detail.textContent).toContain('lead 委派 worker-id')
    fireEvent.click(screen.getByRole('button', { name: '筛选 worker-id' }))
    expect(screen.getAllByRole('button', { name: '清除 worker-id 筛选' }).length).toBeGreaterThanOrEqual(1)
    fireEvent.click(screen.getByRole('button', { name: '打开会话' }))
    expect(b.opened).toEqual([{ parentSessionId: SESSION, childSessionId: WORKER, mode: 'continuable' }])
  })

  it('jumps from a lane node to its row in the event inspector after clearing a hiding filter', async () => {
    const scrollIntoView = vi.fn()
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, writable: true, value: scrollIntoView })
    try {
      await bodyBench({ parented: true })
      const inspector = document.querySelector('[data-pulse-events]') as HTMLElement
      fireEvent.click(within(inspector).getByRole('button', { name: '消息 0' }))
      expect(document.querySelector('[data-pulse-event="delegation:worker-id"]')).toBeNull()
      const point = document.querySelector('[data-squad-target="worker-id"][data-record="delegation"]') as HTMLElement
      fireEvent.click(point)
      const row = document.querySelector('[data-pulse-event="delegation:worker-id"]') as HTMLElement
      expect(row).not.toBeNull()
      expect(row.getAttribute('aria-pressed')).toBe('true')
      expect(within(inspector).getByRole('button', { name: '全部 1' }).getAttribute('aria-pressed')).toBe('true')
      expect(document.querySelector('[data-pulse-event-detail]')).not.toBeNull()
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' })
      expect(scrollIntoView.mock.instances.at(-1)).toBe(row)
    } finally {
      if (descriptor === undefined) Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
      else Object.defineProperty(Element.prototype, 'scrollIntoView', descriptor)
    }
  })

  it('opens the lead conversation from a message detail and closes events', async () => {
    const b = await bodyBench({
      parented: true,
      memberValues: {
        [SESSION]: {
          agentMessages: {
            messages: [{ id: 'm1', time: 9, kind: 'team-message', senderId: WORKER, senderName: 'worker-id', text: 'status ping' }],
          },
        },
      },
    })
    const point = document.querySelector('[data-squad-target="lead"][data-record="message"]') as HTMLElement
    expect(point).not.toBeNull()
    fireEvent.click(point)
    const detail = document.querySelector('[data-pulse-event-detail]') as HTMLElement
    expect(detail).not.toBeNull()
    expect(detail.textContent).toContain('status ping')
    fireEvent.click(screen.getByRole('button', { name: '关闭事件详情' }))
    expect(document.querySelector('[data-pulse-event-detail]')).toBeNull()
    fireEvent.click(point)
    fireEvent.click(screen.getByRole('button', { name: '打开会话' }))
    expect(b.opened).toEqual([SESSION])
  })

  it('clears the agent filter from the event inspector and resets pulses when switching sessions', async () => {
    await bodyBench({ parented: true, team: { mode: 'on', members: [LEAD_MEMBER, WORKER_MEMBER], tasks: [TASK_1_VIEW] } })
    fireEvent.click(document.querySelector('[data-squad-lane="worker-id"]') as HTMLElement)
    expect(screen.getAllByRole('button', { name: '清除 worker-id 筛选' }).length).toBeGreaterThanOrEqual(1)
    const inspector = document.querySelector('[data-pulse-events]') as HTMLElement
    const clearButtons = within(inspector).getAllByRole('button', { name: '清除 worker-id 筛选' })
    fireEvent.click(clearButtons[0] as HTMLElement)
    expect(screen.queryByRole('button', { name: '清除 worker-id 筛选' })).toBeNull()
    const lane = document.querySelector('[data-squad-lane="worker-id"]') as HTMLElement
    fireEvent.click(lane)
    expect(screen.getAllByRole('button', { name: '清除 worker-id 筛选' }).length).toBeGreaterThanOrEqual(1)
    fireEvent.click(document.querySelector('[data-squad-lane="worker-id"]') as HTMLElement)
    expect(screen.queryByRole('button', { name: '清除 worker-id 筛选' })).toBeNull()
  })

  it('marks a completed child owner group as latest turn complete', async () => {
    const team: TeamProjection = {
      mode: 'on',
      members: [LEAD_MEMBER, WORKER_MEMBER],
      tasks: [{ ...TASK_2_VIEW, ownerName: 'worker-id' }],
    }
    await bodyBench({
      parented: true,
      team,
      memberValues: { [WORKER]: { subagentTiming: { settledMs: 0, lastTurnCompleted: true } } },
    })
    const workerGroup = document.querySelector('[data-task-group="worker-id"]') as HTMLElement
    expect(workerGroup.textContent).toContain('最近回合完成')
  })
})
