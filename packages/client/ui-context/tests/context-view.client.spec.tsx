// @vitest-environment jsdom
/** Context View presentation: sections, empty states, browser controls, and timeline modes. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@qilin-agent/client-test-runtime'
import type { SessionId } from '@qilin-agent/session/types'
import type { TrajectorySnapshot } from '@qilin-agent/client-ui-trajectory/client'
import type { RequestView } from '@qilin-agent/client-ui-conversation/client'
import type { ContextPressureProjection } from '@qilin-agent/token-meter/client'
import { ContextView, type ContextViewProps } from '../src/client/ContextView.tsx'
import { en } from '../src/client/locales.ts'

/** Fixtures deliberately omit fields the subject never reads; cast once at this named point. */
function fixture<T extends object>(value: object): T { return value as T }

const EVENTS = fixture<TrajectorySnapshot['eventNodes']>([
  { kind: 'user', seq: 1, time: 100, content: [{ type: 'text', text: 'hello world' }], source: null },
  { kind: 'context', seq: 2, time: 200, content: [{ type: 'text', text: 'ctx' }], source: null, producer: { role: 'inject', label: 'runtime-context' }, form: 'snapshot' },
  { kind: 'assistant', seq: 3, time: 2500, turn: 1, step: 1, messageId: 'a1', blocks: [{ kind: 'reasoning', text: 'think' }, { kind: 'text', text: 'answer' }, { kind: 'tool-call', callId: 'c1', name: 'bash', argsRaw: '{"command":"npm test"}' }], timing: { stepStartTime: 1000, firstTokenTime: 1500, completedTime: 2500 } },
  { kind: 'tool-result', seq: 4, time: 4000, callId: 'c1', name: 'bash', args: {}, call: { name: 'bash', argsRaw: '{"command":"npm test"}' }, callTime: 3000, content: [{ type: 'text', text: 'ok' }], isError: false, subCalls: [] },
  { kind: 'tool-result', seq: 5, time: 6000, callId: 'c2', name: 'skill', args: {}, call: { name: 'skill', argsRaw: '{}' }, callTime: 5000, content: [{ type: 'text', text: '<skill_content name="demo">body</skill_content>' }], isError: false, subCalls: [] },
  { kind: 'assistant', seq: 6, time: 8000, turn: 1, step: 2, messageId: 'a2', blocks: [{ kind: 'reasoning', text: 'more' }, { kind: 'text', text: 'done' }], timing: { stepStartTime: 7000, firstTokenTime: 7200, completedTime: 8000 } },
  { kind: 'compaction', seq: 7, time: 8500, summary: 'summary text', summaryEventSeq: null, shadowedItemCount: 2, shadowedTokenCount: 30 },
])

const prompt = {
  config: { provider: 'p', model: 'm', reasoningEffort: 'high' },
  system: 'system prompt',
  tools: [{ name: 'bash', description: 'Run', parameters: {} }],
}
const request = (overrides: Record<string, unknown>): RequestView => (fixture<RequestView>({
  purpose: 'assistant', startSeq: 3, startedAt: 1000, completedAt: 2500, status: 'complete',
  turn: 1, step: 1, prompt, resultSeq: 3, requestConfig: prompt.config,
  usage: { inputTokens: 100, cacheReadTokens: 300, cacheWriteTokens: 50, outputTokens: 40, reasoningTokens: 20 },
  ...overrides,
}))

const SNAPSHOT = fixture<TrajectorySnapshot>({
  eventNodes: EVENTS,
  requests: [
    request({ startSeq: 3, resultSeq: 3 }),
    request({
      startSeq: 7, startedAt: 7000, completedAt: 8000, step: 2, resultSeq: 6,
      usage: { inputTokens: 200, cacheReadTokens: 600, outputTokens: 10, reasoningTokens: 4 },
    }),
    request({ purpose: 'compaction', startSeq: 8, startedAt: 9000, completedAt: 9500, turn: null, step: 0, usage: { inputTokens: 50, outputTokens: 5 } }),
  ],
  callSchemas: new Map(),
  partial: null,
  runningCalls: [],
})

function props(snapshot: TrajectorySnapshot | null, pressure?: ContextPressureProjection): ContextViewProps {
  return fixture<ContextViewProps>({
    sessionId: 's1' as SessionId,
    useTrajectory: (selector: (value: TrajectorySnapshot | undefined) => unknown) => selector(snapshot ?? undefined),
    useProjection: (key: string) => key === 'contextPressure' ? pressure : undefined,
    t: makeTranslate(en),
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ContextView', () => {
  it('renders the page title and an empty state without session data', () => {
    render(<ContextView {...props(null)} />)
    expect(screen.getByRole('heading', { level: 1, name: en['view.context'] })).toBeTruthy()
    expect(screen.getByText(en['stats.empty'])).toBeTruthy()
    expect(screen.getByText(en.estimateNote)).toBeTruthy()
  })

  it('renders stats, token, timing, current, timeline, and browser sections', () => {
    render(<ContextView {...props(SNAPSHOT, { projectedTokens: 900, contextWindow: 1000 })} />)
    for (const title of [en['stats.title'], en['tokens.title'], en['timing.title'], en['current.title'], en['timeline.title'], en['browser.title']]) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeTruthy()
    }
    expect(screen.getByText('1.4K')).toBeTruthy()
    expect(screen.getByRole('img', { name: en['tokens.aria'] })).toBeTruthy()
    expect(screen.getAllByRole('img', { name: en['timing.aria'] }).length).toBeGreaterThan(0)
    expect(screen.getByRole('img', { name: en['current.aria'] })).toBeTruthy()
    expect(screen.getByText('p · m (high)')).toBeTruthy()
    expect(screen.getByRole('button', { name: en['browser.previous'] })).toBeTruthy()
    expect(screen.getByText('Request 3 / 3')).toBeTruthy()
    expect(screen.getByText(en['browser.compactionBadge'])).toBeTruthy()
  })

  it('steps through requests in the browser and expands a group', () => {
    render(<ContextView {...props(SNAPSHOT)} />)
    fireEvent.click(screen.getByRole('button', { name: en['browser.previous'] }))
    expect(screen.getByText('Request 2 / 3')).toBeTruthy()
    const system = screen.getByRole('button', { name: new RegExp(en['token.system']) })
    fireEvent.click(system)
    expect(system.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('system prompt')).toBeTruthy()
    fireEvent.click(system)
    expect(system.getAttribute('aria-expanded')).toBe('false')
    const tools = screen.getByRole('button', { name: new RegExp(en['token.tools']) })
    fireEvent.click(tools)
    expect(screen.getAllByText('bash').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: en['browser.current'] }))
    expect(screen.getByText('Request 3 / 3')).toBeTruthy()
    expect(screen.getByRole('button', { name: en['browser.next'] }).hasAttribute('disabled')).toBe(true)
  })

  it('applies a one-shot focus request from the Session panel', async () => {
    const completeViewRequest = vi.fn()
    render(<ContextView
      {...props(SNAPSHOT, { projectedTokens: 900, contextWindow: 1000 })}
      viewRequest={{ view: 'context', focus: 'timeline' }}
      completeViewRequest={completeViewRequest}
    />)
    await waitFor(() => { expect(completeViewRequest).toHaveBeenCalledTimes(1) })
    expect(screen.getByRole('button', { name: en['timeline.delta'] }).getAttribute('aria-pressed')).toBe('true')
  })
  it('switches the timeline to delta mode and selects a request from a column', () => {
    render(<ContextView {...props(SNAPSHOT)} />)
    const delta = screen.getByRole('button', { name: en['timeline.delta'] })
    fireEvent.click(delta)
    expect(delta.getAttribute('aria-pressed')).toBe('true')
    const absolute = screen.getByRole('button', { name: en['timeline.absolute'] })
    expect(absolute.getAttribute('aria-pressed')).toBe('false')
    const chart = screen.getByRole('group', { name: en['timeline.aria'] })
    const column = chart.querySelector('[data-start-seq="3"]')
    expect(column).toBeTruthy()
    fireEvent.mouseEnter(column as Element)
    fireEvent.click(column as Element)
    expect(screen.getByText('Request 1 / 3')).toBeTruthy()
    fireEvent.mouseLeave(column as Element)
    fireEvent.click(absolute)
    expect(absolute.getAttribute('aria-pressed')).toBe('true')
  })

  it('renders events without usage as empty tokens, timeline, and browser states', () => {
    const snapshot = fixture<TrajectorySnapshot>({ ...SNAPSHOT, requests: [] })
    render(<ContextView {...props(snapshot)} />)
    expect(screen.getByText(en['tokens.empty'])).toBeTruthy()
    expect(screen.getByText(en['timeline.empty'])).toBeTruthy()
    expect(screen.getByText(en['browser.empty'])).toBeTruthy()
  })
})

describe('ContextView additional states', () => {
  it('shows missing-usage note, hides cache-hit/model chrome, and renders single-point timeline', () => {
    const snapshot = fixture<TrajectorySnapshot>({
      eventNodes: [{ kind: 'user', seq: 1, time: 50, content: [{ type: 'text', text: 'hi' }], source: null }],
      requests: [{ purpose: 'assistant', startSeq: 2, startedAt: 100, completedAt: 300, status: 'complete', turn: 1, step: 1, usage: { outputTokens: 8 } }],
      callSchemas: new Map(), partial: null, runningCalls: [],
    })
    render(<ContextView {...props(snapshot)} />)
    expect(screen.getByText(en['tokens.missingUsage'].replace('{count}', '1'))).toBeTruthy()
    expect(screen.getAllByText(en['current.figuresNoWindow'].replace('{used}', '9')).length).toBeGreaterThan(0)
    expect(screen.queryByText('p · m (high)')).toBeNull()
    expect(screen.getByRole('group', { name: en['timeline.aria'] })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en['timeline.delta'] }))
    expect(screen.getByRole('button', { name: en['timeline.delta'] }).getAttribute('aria-pressed')).toBe('true')
  })

  it('folds excess tools and commands into the Other chip', () => {
    const tools = [
      ...Array.from({ length: 8 }, (_, index) => ({
        kind: 'tool-result', seq: 10 + index, time: 500 + index, callId: `t${index}`, name: `tool${index}`, args: {},
        call: { name: `tool${index}`, argsRaw: '{}' }, callTime: 490 + index, content: [], isError: false, subCalls: [],
      })),
      ...Array.from({ length: 8 }, (_, index) => ({
        kind: 'tool-result', seq: 20 + index, time: 520 + index, callId: `c${index}`, name: 'bash', args: {},
        call: { name: 'bash', argsRaw: JSON.stringify({ command: `cmd${index}` }) }, callTime: 510 + index,
        content: [], isError: false, subCalls: [],
      })),
    ]
    const snapshot = fixture<TrajectorySnapshot>({
      eventNodes: tools,
      requests: [{ purpose: 'assistant', startSeq: 40, startedAt: 100, completedAt: 300, status: 'complete', turn: 1, step: 1, usage: { inputTokens: 10, outputTokens: 2 } }],
      callSchemas: new Map(), partial: null, runningCalls: [],
    })
    render(<ContextView {...props(snapshot)} />)
    expect(screen.getAllByText(en['stats.other']).length).toBe(2)
  })

  it('renders timing and current empty states for events without requests', () => {
    const snapshot = fixture<TrajectorySnapshot>({
      eventNodes: [{ kind: 'user', seq: 1, time: 50, content: [{ type: 'text', text: 'hi' }], source: null }],
      requests: [], callSchemas: new Map(), partial: null, runningCalls: [],
    })
    render(<ContextView {...props(snapshot)} />)
    expect(screen.getByText(en['timing.empty'])).toBeTruthy()
    expect(screen.getByText(en['current.empty'])).toBeTruthy()
    expect(screen.getByText(en['tokens.empty'])).toBeTruthy()
  })

  it('expands a user-message group and steps forward in the browser', () => {
    render(<ContextView {...props(SNAPSHOT)} />)
    fireEvent.click(screen.getByRole('button', { name: en['browser.previous'] }))
    expect(screen.getByText('Request 2 / 3')).toBeTruthy()
    const userGroup = screen.getByRole('button', { name: new RegExp(en['token.user']) })
    fireEvent.click(userGroup)
    expect(screen.getByText('hello world')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en['browser.next'] }))
    expect(screen.getByText('Request 3 / 3')).toBeTruthy()
  })
})
