// @vitest-environment jsdom
/** Session-panel Context card: compact occupancy, delta bars, counts, fold, and focus links. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@qilin-agent/client-test-runtime'
import type { SessionId } from '@qilin-agent/session/types'
import type { TrajectorySnapshot } from '@qilin-agent/client-ui-trajectory/client'
import type { RequestView } from '@qilin-agent/client-ui-conversation/client'
import type { ContextPressureProjection } from '@qilin-agent/token-meter/client'
import { ContextPanelCard, type ContextPanelCardProps } from '../src/client/ContextPanelCard.tsx'
import { zh } from '../src/client/locales.ts'

/** Fixtures deliberately omit fields the subject never reads; cast once at this named point. */
function fixture<T extends object>(value: object): T { return value as T }

const SESSION = 'context-card-session' as SessionId
const EVENTS = fixture<TrajectorySnapshot['eventNodes']>([
  { kind: 'user', seq: 1, time: 100, content: [{ type: 'text', text: 'hello' }], source: null },
  { kind: 'assistant', seq: 2, time: 2500, turn: 1, step: 1, messageId: 'a1', blocks: [{ kind: 'text', text: 'answer' }, { kind: 'tool-call', callId: 'c1', name: 'bash', argsRaw: '{"command":"npm test"}' }], timing: { stepStartTime: 1000, firstTokenTime: 1500, completedTime: 2500 } },
  { kind: 'tool-result', seq: 3, time: 4000, callId: 'c1', name: 'bash', args: {}, call: { name: 'bash', argsRaw: '{"command":"npm test"}' }, callTime: 3000, content: [{ type: 'text', text: 'ok' }], isError: false, subCalls: [] },
  { kind: 'tool-result', seq: 4, time: 6000, callId: 'c2', name: 'skill', args: {}, call: { name: 'skill', argsRaw: '{}' }, callTime: 5000, content: [{ type: 'text', text: '<skill_content name="demo">body</skill_content>' }], isError: false, subCalls: [] },
])

const prompt = { config: { provider: 'p', model: 'm' }, system: 'system', tools: [{ name: 'bash', description: 'Run', parameters: {} }] }
const request = (overrides: Record<string, unknown>): RequestView => (fixture<RequestView>({
  purpose: 'assistant', startSeq: 2, startedAt: 1000, completedAt: 2500, status: 'complete',
  turn: 1, step: 1, prompt, resultSeq: 2, requestConfig: prompt.config,
  usage: { inputTokens: 100, cacheReadTokens: 300, cacheWriteTokens: 50, outputTokens: 40, reasoningTokens: 10 },
  ...overrides,
}))
const SNAPSHOT = fixture<TrajectorySnapshot>({
  eventNodes: EVENTS,
  requests: [
    request({ startSeq: 2, resultSeq: 2 }),
    request({ startSeq: 5, resultSeq: 6, step: 2, startedAt: 5000, completedAt: 6000, prompt: { ...prompt, system: 'system plus more' }, usage: { inputTokens: 240, cacheReadTokens: 500, outputTokens: 20 } }),
  ],
  callSchemas: new Map(), partial: null, runningCalls: [],
})

function props(
  overrides: Partial<ContextPanelCardProps> = {},
  pressure?: ContextPressureProjection,
  snapshot: TrajectorySnapshot = SNAPSHOT,
): ContextPanelCardProps {
  const openContext = vi.fn()
  const dismissOverlay = vi.fn()
  const completeViewRequest = vi.fn()
  const value = {
    sessionId: SESSION,
    presentation: 'docked',
    dismissOverlay,
    openContext,
    viewRequest: null,
    completeViewRequest,
    useTrajectory: (selector: (value: TrajectorySnapshot) => unknown) => selector(snapshot),
    useProjection: (key: string) => key === 'contextPressure' ? (pressure ?? { projectedTokens: 900, contextWindow: 1000 }) : undefined,
    useSessions: (selector: (state: { byId: Record<string, { parentId?: string }> }) => unknown) => selector({
      byId: { [SESSION]: {}, child1: { parentId: SESSION }, child2: { parentId: SESSION } },
    }),
    t: makeTranslate(zh),
    ...overrides,
  }
  return fixture<ContextPanelCardProps>(value)
}

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('ContextPanelCard', () => {
  it('renders current occupancy, composition, delta chart, and activity counts', () => {
    const p = props()
    const { container } = render(<ContextPanelCard {...p} />)
    expect(container.textContent).toContain('900')
    expect(container.textContent).toContain('1K')
    expect(container.querySelector('[role="img"]')).not.toBeNull()
    expect(container.querySelectorAll('[data-context-bar]')).toHaveLength(2)
    expect(container.textContent).toContain(`2${zh['panel.tools']}`)
    expect(container.textContent).toContain(`1${zh['panel.commands']}`)
    expect(container.textContent).toContain(`1${zh['panel.skills']}`)
    expect(container.textContent).toContain(`2${zh['panel.subagents']}`)
  })

  it('routes every focus link to the Context View and closes an overlay', () => {
    const p = props()
    render(<ContextPanelCard {...p} />)
    fireEvent.click(screen.getByRole('button', { name: zh['panel.openCurrent'] }))
    expect(p.openContext).toHaveBeenLastCalledWith('current')
    expect(p.dismissOverlay).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: zh['panel.openTimeline'] }))
    expect(p.openContext).toHaveBeenLastCalledWith('timeline')
    fireEvent.click(screen.getByRole('button', { name: zh['panel.openTools'] }))
    expect(p.openContext).toHaveBeenLastCalledWith('tools')
  })

  it('folds and reopens the details while retaining the summary row', () => {
    const p = props()
    render(<ContextPanelCard {...p} />)
    const fold = screen.getByRole('button', { name: zh['panel.collapse'] })
    expect(fold.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(fold)
    expect(screen.getByRole('button', { name: zh['panel.expand'] }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.queryByText(new RegExp(zh['panel.tools']))).toBeNull()
    expect(screen.getByRole('button', { name: zh['panel.openCurrent'] })).toBeTruthy()
  })

  it('renders nothing without a current context', () => {
    const empty = fixture<TrajectorySnapshot>({ ...SNAPSHOT, requests: [], eventNodes: [] })
    const p = props({}, {}, empty)
    const { container } = render(<ContextPanelCard {...p} />)
    expect(container.textContent).toBe('')
  })
})
