// @vitest-environment jsdom
/** Context View presentation: sections, empty states, browser controls, and timeline modes. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

const RICH_EVENTS = fixture<TrajectorySnapshot['eventNodes']>([
  { kind: 'context', seq: 1, time: 100, content: [{ type: 'text', text: 'injected ctx' }], source: null, producer: { role: 'inject', label: 'runtime' }, form: 'snapshot' },
  { kind: 'assistant', seq: 2, time: 1200, turn: 1, step: 1, messageId: 'a1', blocks: [{ kind: 'text', text: 'answer one' }, { kind: 'tool-call', callId: 'c1', name: 'bash', argsRaw: '{"command":"npm test"}' }], timing: { stepStartTime: 100, firstTokenTime: 300, completedTime: 1200 } },
  { kind: 'tool-result', seq: 3, time: 1100, callId: 'c1', name: 'bash', args: {}, call: { name: 'bash', argsRaw: '{"command":"npm test","description":"Run tests"}' }, callTime: 200, content: [{ type: 'text', text: 'ok\n[exit code: 1]' }], isError: false, subCalls: [] },
  { kind: 'tool-result', seq: 4, time: 1150, callId: 'r1', name: 'read', args: {}, call: { name: 'read', argsRaw: '{"file_path":"src/a.ts"}' }, callTime: 1100, meta: { path: 'src/a.ts', lines: [{ number: 1, text: 'a' }, { number: 2, text: 'b' }, { number: 3, text: 'c' }], totalLines: 3 }, content: [{ type: 'text', text: 'a\nb\nc' }], isError: false, subCalls: [] },
  { kind: 'tool-result', seq: 5, time: 1180, callId: 'w1', name: 'write', args: {}, call: { name: 'write', argsRaw: '{"file_path":"src/b.ts","content":"a b"}' }, callTime: 1150, meta: { path: 'src/b.ts', operation: 'update', diffs: [{ path: 'src/b.ts', oldText: 'a', newText: 'a\nb' }] }, content: [], isError: false, subCalls: [] },
  { kind: 'tool-result', seq: 6, time: 1190, callId: 'g1', name: 'grep', args: {}, call: { name: 'grep', argsRaw: '{"pattern":"a"}' }, callTime: 1180, meta: { shape: 'matches', files: [{ path: 'src/a.ts', matches: [{ lineNumber: 1, line: 'a' }] }], truncated: false, total: 1 }, content: [], isError: false, subCalls: [] },
  { kind: 'assistant', seq: 7, time: 1700, turn: 2, step: 1, messageId: 'a2', blocks: [{ kind: 'text', text: 'answer two' }], timing: { stepStartTime: 1500, firstTokenTime: 1550, completedTime: 1700 } },
  { kind: 'assistant', seq: 8, time: 1900, turn: 2, step: 2, messageId: 'a3', blocks: [{ kind: 'text', text: 'answer three' }], timing: { stepStartTime: 1800, firstTokenTime: 1850, completedTime: 1900 } },
  { kind: 'tool-result', seq: 9, time: 2050, callId: 'c2', name: 'bash', args: {}, call: { name: 'bash', argsRaw: '{"command":"npm test","description":"Run tests again","run_in_background":true}' }, callTime: 2000, content: [{ type: 'text', text: 'started background job job-1' }], isError: false, subCalls: [] },
  { kind: 'tool-result', seq: 10, time: 2200, callId: 'c3', name: 'bash', args: {}, call: { name: 'bash', argsRaw: '{"command":"echo hi"}' }, callTime: 2100, content: [{ type: 'text', text: 'hi' }], isError: false, subCalls: [] },
  { kind: 'compaction', seq: 11, time: 2300, summary: 'sum', summaryEventSeq: null, shadowedItemCount: 2, shadowedTokenCount: 30 },
])
const RICH_PROMPT = {
  config: { provider: 'p', model: 'm1', reasoningEffort: 'high' },
  system: 'system prompt',
  tools: [{ name: 'bash', description: 'Run', parameters: {} }],
}
const RICH_REQUESTS = [
  request({ startSeq: 2, resultSeq: 2, startedAt: 100, completedAt: 1200, turn: 1, step: 1, prompt: RICH_PROMPT }),
  request({ startSeq: 7, resultSeq: 7, startedAt: 1500, completedAt: 1700, turn: 2, step: 1, prompt: { ...RICH_PROMPT, config: { provider: 'p', model: 'm2' } }, requestConfig: { provider: 'p', model: 'm2' } }),
  request({ startSeq: 8, resultSeq: 8, startedAt: 1800, completedAt: 1900, turn: 2, step: 2, prompt: { ...RICH_PROMPT, config: { provider: 'p', model: 'm2' } }, requestConfig: { provider: 'p', model: 'm2' } }),
]
const RICH_SNAPSHOT = fixture<TrajectorySnapshot>({
  eventNodes: RICH_EVENTS,
  requests: RICH_REQUESTS,
  pruneEvents: [{ seq: 12, time: 2350, shadowedSeqs: [4], shadowedTokenCount: 20 }],
  callSchemas: new Map(), partial: null, runningCalls: [],
})

describe('ContextView records panels', () => {
  it('renders context events, file activity, and command execution sections', () => {
    render(<ContextView {...props(RICH_SNAPSHOT)} />)
    for (const title of [en['events.title'], en['files.title'], en['commands.title']]) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeTruthy()
    }
    expect(screen.getAllByText('runtime').length).toBeGreaterThan(0)
    expect(screen.getByText('Pruned read result')).toBeTruthy()
    expect(screen.getByText('src/b.ts')).toBeTruthy()
    expect(screen.getByText('Run tests')).toBeTruthy()
    expect(screen.getByText(en['commands.failedNote'].replace('{count}', '1'))).toBeTruthy()
    expect(screen.getByText(en['commands.backgroundNote'].replace('{count}', '1'))).toBeTruthy()
  })

  it('filters context events by family', () => {
    render(<ContextView {...props(RICH_SNAPSHOT)} />)
    const events = screen.getByRole('region', { name: en['events.title'] })
    fireEvent.click(within(events).getByRole('button', { name: new RegExp(en['events.kind.prune']) }))
    expect(within(events).getByText('Pruned read result')).toBeTruthy()
    expect(within(events).queryByText(en['events.compactionLabel'])).toBeNull()
    fireEvent.click(within(events).getByRole('button', { name: new RegExp(en['events.filter.all']) }))
    expect(within(events).getByText(en['events.compactionLabel'])).toBeTruthy()
  })

  it('filters files by kind and path and changes sort order', () => {
    render(<ContextView {...props(RICH_SNAPSHOT)} />)
    const files = screen.getByRole('region', { name: en['files.title'] })
    expect(within(files).getByText('src/a.ts')).toBeTruthy()
    expect(within(files).getByText('src/b.ts')).toBeTruthy()
    fireEvent.click(within(files).getByRole('button', { name: new RegExp(en['files.write']) }))
    expect(within(files).getByText('src/b.ts')).toBeTruthy()
    expect(within(files).queryByText('src/a.ts')).toBeNull()
    fireEvent.click(within(files).getByRole('button', { name: new RegExp(en['files.all']) }))
    const search = within(files).getByRole('searchbox', { name: en['files.pathFilterAria'] })
    fireEvent.change(search, { target: { value: 'src/a' } })
    expect(within(files).getByText('src/a.ts')).toBeTruthy()
    expect(within(files).queryByText('src/b.ts')).toBeNull()
    fireEvent.change(search, { target: { value: 'missing' } })
    expect(within(files).getByText(en['files.emptyFiltered'])).toBeTruthy()
    fireEvent.change(search, { target: { value: '' } })
    const sort = within(files).getByRole('combobox', { name: en['files.sortAria'] })
    fireEvent.change(sort, { target: { value: 'name' } })
    expect((sort as HTMLSelectElement).value).toBe('name')
    const rows = within(files).getAllByRole('listitem')
    expect(rows[0]?.textContent).toContain('src/a.ts')
  })

  it('filters commands by program and toggles chronological order', () => {
    render(<ContextView {...props(RICH_SNAPSHOT)} />)
    const commands = screen.getByRole('region', { name: en['commands.title'] })
    expect(within(commands).getByText('Run tests')).toBeTruthy()
    expect(within(commands).getByText(en['commands.repeatedNote'].replace('{command}', 'npm test').replace('{count}', '2'))).toBeTruthy()
    expect(within(commands).getByText(en['commands.slowest'].replace('{command}', 'npm test').replace('{duration}', '900ms'))).toBeTruthy()
    fireEvent.click(within(commands).getByRole('button', { name: /^npm/ }))
    expect(within(commands).queryByText('echo hi')).toBeNull()
    expect(within(commands).getByText('Run tests again')).toBeTruthy()
    const sort = within(commands).getByRole('button', { name: en['commands.sort.oldest'] })
    fireEvent.click(sort)
    expect(sort.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(commands).getByRole('button', { name: /^All programs/ }))
    expect(within(commands).getByText('echo hi')).toBeTruthy()
  })
})

describe('ContextView advanced controls', () => {
  it('switches browser comparison modes and DNA expansion', () => {
    render(<ContextView {...props(RICH_SNAPSHOT)} />)
    const browser = screen.getByRole('region', { name: en['browser.title'] })
    const all = within(browser).getByRole('button', { name: en['browser.mode.all'] })
    fireEvent.click(all)
    expect(all.getAttribute('aria-pressed')).toBe('true')
    expect(within(browser).getByRole('img', { name: en['browser.stackAria'] })).toBeTruthy()
    const previousStep = within(browser).getByRole('button', { name: en['browser.mode.previousStep'] })
    fireEvent.click(previousStep)
    expect(previousStep.getAttribute('aria-pressed')).toBe('true')
    expect(within(browser).queryAllByRole('button', { expanded: true })).toHaveLength(0)
    const dna = within(browser).getByRole('button', { name: en['dna.mode'] })
    fireEvent.click(dna)
    expect(dna.getAttribute('aria-pressed')).toBe('true')
    expect(within(browser).queryAllByRole('button', { expanded: true }).length).toBeGreaterThan(0)
    const delta = within(browser).getByRole('button', { name: en['browser.mode.delta'] })
    fireEvent.click(delta)
    expect(delta.getAttribute('aria-pressed')).toBe('true')
  })

  it('applies timeline scope, fit, range, DNA, and activity selection', () => {
    render(<ContextView {...props(RICH_SNAPSHOT)} />)
    const timeline = screen.getByRole('region', { name: en['timeline.title'] })
    const chart = () => within(timeline).getByRole('group', { name: en['timeline.aria'] })
    expect(chart().querySelectorAll('[data-start-seq]').length).toBe(3)
    fireEvent.click(within(timeline).getByRole('button', { name: en['timeline.scope.turn'] }))
    expect(chart().querySelectorAll('[data-start-seq]').length).toBe(2)
    fireEvent.click(within(timeline).getByRole('button', { name: en['timeline.scope.step'] }))
    expect(chart().querySelectorAll('[data-start-seq]').length).toBe(3)
    fireEvent.click(within(timeline).getByRole('button', { name: en['timeline.scope.all'] }))
    const fit = within(timeline).getByRole('button', { name: en['timeline.fit.overview'] })
    fireEvent.click(fit)
    expect(fit.getAttribute('aria-pressed')).toBe('true')
    const range = within(timeline).getByRole('combobox', { name: en['timeline.rangeAria'] })
    fireEvent.change(range, { target: { value: '1h' } })
    expect((range as HTMLSelectElement).value).toBe('1h')
    const dna = within(timeline).getByRole('button', { name: en['dna.mode'] })
    fireEvent.click(dna)
    expect(dna.getAttribute('aria-pressed')).toBe('true')
    expect(within(timeline).getByRole('list', { name: en['timeline.markersAria'] })).toBeTruthy()
    const tokensStrip = screen.getByRole('group', { name: en['tokens.activityAria'] })
    const points = within(tokensStrip).getAllByRole('button')
    expect(points.length).toBe(3)
    fireEvent.click(points[0] as HTMLElement)
    expect(screen.getByText('Request 1 / 3')).toBeTruthy()
    expect(screen.getByRole('group', { name: en['timing.activityAria'] })).toBeTruthy()
  })
})
