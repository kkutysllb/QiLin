/** Pure Context model acceptance over a synthetic Trajectory snapshot. */
import { describe, expect, it } from 'vitest'
import type { TrajectorySnapshot } from '@qilin-agent/client-ui-trajectory/client'
import type { RequestView } from '@qilin-agent/client-ui-conversation/client'
import { buildContextModel } from '../src/client/context-model.ts'

/** Fixtures deliberately omit fields the subject never reads; cast once at this named point. */
function fixture<T extends object>(value: object): T { return value as T }

const prompt = {
  config: { provider: 'p', model: 'm', reasoningEffort: 'high' },
  system: 'system prompt',
  tools: [{ name: 'bash', description: 'Run a shell command', parameters: {} }],
}

const EVENTS = fixture<TrajectorySnapshot['eventNodes']>([
  { kind: 'user', seq: 1, time: 100, content: [{ type: 'text', text: 'hello world' }], source: null },
  {
    kind: 'context', seq: 2, time: 200, content: [{ type: 'text', text: 'ctx' }], source: null,
    producer: { role: 'inject', label: 'runtime-context' }, form: 'snapshot',
  },
  {
    kind: 'assistant', seq: 3, time: 2500, turn: 1, step: 1, messageId: 'a1',
    blocks: [
      { kind: 'reasoning', text: 'think' },
      { kind: 'text', text: 'answer' },
      { kind: 'tool-call', callId: 'c1', name: 'bash', argsRaw: '{"command":"npm test"}' },
    ],
    timing: { stepStartTime: 1000, firstTokenTime: 1500, completedTime: 2500 },
  },
  {
    kind: 'tool-result', seq: 4, time: 4000, callId: 'c1', name: 'bash',
    args: { raw: '{}' }, call: { name: 'bash', argsRaw: '{"command":"npm test"}' }, callTime: 3000,
    content: [{ type: 'text', text: 'ok' }], isError: false,
    subCalls: [
      { phase: 'start', callId: 'c1-1', name: 'bash', turn: 1, step: 1, time: 3100, args: { raw: '{}' }, argsRaw: '{"command":"echo hi"}', subCalls: [] },
    ],
  },
  {
    kind: 'tool-result', seq: 5, time: 6000, callId: 'c2', name: 'skill',
    args: { raw: '{}' }, call: { name: 'skill', argsRaw: '{"name":"demo"}' }, callTime: 5000,
    content: [{ type: 'text', text: '<skill_content name="demo">body</skill_content>' }], isError: false, subCalls: [],
  },
  {
    kind: 'assistant', seq: 6, time: 8000, turn: 1, step: 2, messageId: 'a2',
    blocks: [{ kind: 'reasoning', text: 'more' }, { kind: 'text', text: 'done' }],
    timing: { stepStartTime: 7000, firstTokenTime: 7200, completedTime: 8000 },
  },
  {
    kind: 'compaction', seq: 7, time: 8500, summary: 'summary text', summaryEventSeq: null,
    shadowedItemCount: 2, shadowedTokenCount: 30,
  },
])

const REQUEST_1 = fixture<RequestView>({
  purpose: 'assistant', startSeq: 3, startedAt: 1000, completedAt: 2500, status: 'complete',
  turn: 1, step: 1, prompt, resultSeq: 3,
  requestConfig: { provider: 'p', model: 'm', reasoningEffort: 'high' },
  usage: { inputTokens: 100, cacheReadTokens: 300, cacheWriteTokens: 50, outputTokens: 40, reasoningTokens: 20 },
})

const REQUEST_2 = fixture<RequestView>({
  purpose: 'assistant', startSeq: 7, startedAt: 7000, completedAt: 8000, status: 'complete',
  turn: 1, step: 2, prompt, resultSeq: 6,
  requestConfig: { provider: 'p', model: 'm', reasoningEffort: 'high' },
  usage: { inputTokens: 200, cacheReadTokens: 600, cacheWriteTokens: 0, outputTokens: 10, reasoningTokens: 4 },
})

const COMPACTION_REQUEST = fixture<RequestView>({
  purpose: 'compaction', startSeq: 8, startedAt: 9000, completedAt: 9500, status: 'complete',
  turn: null, step: 0,
  usage: { inputTokens: 50, outputTokens: 5 },
})

const SNAPSHOT = fixture<TrajectorySnapshot>({
  eventNodes: EVENTS,
  requests: [REQUEST_2, REQUEST_1, COMPACTION_REQUEST],
  callSchemas: new Map(),
  partial: null,
  runningCalls: [],
})

describe('buildContextModel', () => {
  it('returns an empty model without snapshot data', () => {
    expect(buildContextModel(null).hasData).toBe(false)
    expect(buildContextModel(undefined).hasData).toBe(false)
    expect(buildContextModel({ ...SNAPSHOT, eventNodes: [], requests: [] }).hasData).toBe(false)
  })

  it('counts session activity, tool names, and shell commands including subcalls', () => {
    const model = buildContextModel(SNAPSHOT)
    expect(model.counts).toMatchObject({
      turns: 1, steps: 2, skillLoads: 1, modelReplies: 2, userMessages: 1, reads: 0, writes: 0,
      injections: 1, compactions: 1, toolCalls: 2, commandCalls: 2,
    })
    expect(model.counts.toolCounts).toEqual([{ name: 'bash', count: 1 }, { name: 'skill', count: 1 }])
    expect(model.counts.commandCounts).toEqual([{ name: 'echo', count: 1 }, { name: 'npm', count: 1 }])
  })

  it('attributes provider-anchored tokens and cache hits across requests', () => {
    const model = buildContextModel(SNAPSHOT)
    expect(model.tokens).toMatchObject({ total: 1355, input: 1300, output: 55, cacheRead: 900, requests: 3 })
    expect(model.tokens.cacheHitRate).toBeCloseTo(900 / 1300)
    expect(model.tokens.buckets.reduce((sum, bucket) => sum + bucket.tokens, 0)).toBe(1355)
    const byCategory = Object.fromEntries(model.tokens.buckets.map(bucket => [bucket.category, bucket.tokens]))
    expect(byCategory.reasoning).toBeGreaterThanOrEqual(24)
    expect(byCategory.reply).toBeGreaterThan(0)
    expect(byCategory.toolCalls).toBeGreaterThan(0)
    expect(byCategory.system).toBeGreaterThan(0)
    expect(byCategory.tools).toBeGreaterThan(0)
    expect(byCategory.user).toBeGreaterThan(0)
    expect(byCategory.injected).toBeGreaterThan(0)
    expect(byCategory.skill).toBeGreaterThan(0)
  })

  it('attributes waiting, generation, tool execution, and per-turn overhead', () => {
    const model = buildContextModel(SNAPSHOT)
    const ms = Object.fromEntries(model.timing.buckets.map(bucket => [bucket.category, bucket.ms]))
    expect(model.timing.totalMs).toBe(7000)
    expect(ms.modelWait).toBe(700)
    expect(ms.toolExecution).toBe(2000)
    expect(model.timing.buckets.reduce((sum, bucket) => sum + bucket.ms, 0)).toBe(7000)
    expect(model.timing.outputSpeed).toBeCloseTo(50 / 1.8)
  })

  it('builds a per-request timeline with deltas and compaction output', () => {
    const model = buildContextModel(SNAPSHOT)
    expect(model.timeline.map(point => ({ startSeq: point.startSeq, inputTokens: point.inputTokens, delta: point.delta })))
      .toEqual([
        { startSeq: 3, inputTokens: 450, delta: 450 },
        { startSeq: 7, inputTokens: 800, delta: 350 },
        { startSeq: 8, inputTokens: 50, delta: -750 },
      ])
    expect(model.timeline[0]?.model).toBe('m')
    expect(model.timeline[2]?.purpose).toBe('compaction')
  })

  it('anchors the current context to the pressure projection and normalizes buckets', () => {
    const model = buildContextModel(SNAPSHOT, { projectedTokens: 900, contextWindow: 1000 })
    expect(model.current).not.toBeNull()
    expect(model.current).toMatchObject({ tokens: 900, window: 1000, percent: 90, model: 'p · m (high)' })
    expect(model.current?.composition.buckets.reduce((sum, bucket) => sum + bucket.tokens, 0)).toBe(900)
    expect(model.current?.composition.groups.map(group => group.key)).toEqual([
      'system', 'tools', 'user', 'injected', 'skill', 'assistant', 'toolResult',
    ])
  })

  it('browses each request composition with seven groups and expandable items', () => {
    const model = buildContextModel(SNAPSHOT)
    expect(model.browser.map(request => request.purpose)).toEqual(['assistant', 'assistant', 'compaction'])
    const second = model.browser[1]!
    expect(second.inputTokens).toBe(800)
    expect(second.composition.total).toBe(800)
    const groups = Object.fromEntries(second.composition.groups.map(group => [group.key, group]))
    expect(groups.user?.count).toBe(1)
    expect(groups.context ?? groups.injected?.items[0]?.label).toBe('runtime-context')
    expect(groups.skill?.items[0]?.label).toBe('demo')
    expect(groups.toolResult?.items[0]?.label).toBe('bash')
    expect(groups.assistant?.count).toBe(2)
    expect(groups.system?.items[0]?.preview).toBe('system prompt')
    expect(groups.tools?.items[0]?.preview).toBe('bash')
    expect(second.composition.buckets.reduce((sum, bucket) => sum + bucket.tokens, 0)).toBe(800)
  })

  it('keeps missing-usage requests browsable and handles optional usage fields', () => {
    const request = fixture<RequestView>({ ...REQUEST_1, usage: undefined })
    const model = buildContextModel({ ...SNAPSHOT, requests: [request] })
    expect(model.tokens.total).toBe(0)
    expect(model.browser).toHaveLength(1)
    expect(model.browser[0]?.inputTokens).toBe(0)
    expect(model.browser[0]?.composition.total).toBeGreaterThan(0)
    expect(model.current).not.toBeNull()
    expect(model.current?.window).toBeNull()
    expect(model.current?.percent).toBeNull()
  })

  it('normalizes a no-usage snapshot with events but no requests', () => {
    const model = buildContextModel({ ...SNAPSHOT, requests: [] })
    expect(model.hasData).toBe(true)
    expect(model.tokens.requests).toBe(0)
    expect(model.timing.totalMs).toBeGreaterThan(0)
    expect(model.current).toBeNull()
  })

  it('folds tail tool counts into Other and tolerates malformed usage or args', () => {
    const tools = Array.from({ length: 8 }, (_, index) => ({
      kind: 'tool-result', seq: 20 + index, time: 5000 + index, callId: `x${index}`, name: `tool${index}`,
      args: {}, call: { name: `tool${index}`, argsRaw: '{not-json' }, callTime: null,
      content: [], isError: false, subCalls: [],
    }))
    const events = fixture<TrajectorySnapshot['eventNodes']>([...EVENTS, ...tools])
    const request = fixture<RequestView>({
      purpose: 'assistant', startSeq: 99, startedAt: 1000, completedAt: 2000, status: 'complete',
      turn: 1, step: 1, prompt, usage: 'broken-input',
    })
    const model = buildContextModel({ ...SNAPSHOT, eventNodes: events, requests: [request] })
    expect(model.counts.toolCounts).toHaveLength(7)
    expect(model.counts.toolCounts.at(-1)?.name).toBe('other')
    expect(model.tokens.requests).toBe(0)
  })
})

describe('buildContextModel edge branches', () => {
  const richEvents = fixture<TrajectorySnapshot['eventNodes']>([
    {
      kind: 'user', seq: 1, time: 100, source: null,
      content: [
        { type: 'text', text: 'x'.repeat(220) },
        { type: 'reasoning', text: 'r' },
        { type: 'tool-call', id: 'tc', name: 'foo', arguments: '{"a":1}' },
        { type: 'image', attachment: { id: 'img' } },
      ],
    },
    { kind: 'context', seq: 2, time: 200, content: [{ type: 'text', text: 'c' }], source: null, producer: { role: 'inject', label: null }, form: null },
    {
      kind: 'assistant', seq: 3, time: 3000, turn: 1, step: 1, messageId: 'a1',
      blocks: [
        { kind: 'other', block: { unknown: 1 } },
        { kind: 'reasoning', text: 'think' },
        { kind: 'tool-call', callId: 'x', name: 'run', argsRaw: '{}' },
      ],
    },
    { kind: 'assistant', seq: 4, time: 3500, turn: 1, step: 2, messageId: 'a2', blocks: [{ kind: 'tool-call', callId: 'x2', name: 'only', argsRaw: '{}' }] },
    { kind: 'assistant', seq: 5, time: 3600, turn: 1, step: 3, messageId: 'a3', blocks: [] },
    { kind: 'assistant', seq: 6, time: 3700, turn: 2, step: 1, messageId: 'a4', blocks: [{ kind: 'text', text: 't' }], timing: { stepStartTime: 3600, firstTokenTime: null, completedTime: 3700 } },
    { kind: 'assistant', seq: 7, time: 3800, turn: 3, step: 1, messageId: 'a5', blocks: [{ kind: 'text', text: 't' }], timing: { stepStartTime: 3700, firstTokenTime: 3650, completedTime: 3800 } },
    { kind: 'tool-result', seq: 8, time: 1000, callId: 'r1', name: 'read', args: {}, call: { name: 'read', argsRaw: '{}' }, callTime: 900, content: [], isError: false, subCalls: [] },
    { kind: 'tool-result', seq: 9, time: 1100, callId: 'r2', name: 'write', args: {}, call: { name: 'write', argsRaw: '{}' }, callTime: 1050, content: [], isError: false, subCalls: [] },
    { kind: 'tool-result', seq: 10, time: 1200, callId: 'r3', name: 'skill', args: {}, call: { name: 'skill', argsRaw: '{}' }, callTime: 1150, content: [{ type: 'text', text: 'no tag' }], isError: false, subCalls: [] },
    { kind: 'tool-result', seq: 11, time: 1300, callId: 'r4', name: '', args: {}, call: null, callTime: 1250, content: [], isError: false, subCalls: [] },
    { kind: 'tool-result', seq: 12, time: 1400, callId: 'r5', name: 'bash', args: {}, call: { name: 'bash', argsRaw: undefined }, callTime: 1350, content: [], isError: false, subCalls: [] },
    { kind: 'tool-result', seq: 13, time: 1500, callId: 'r6', name: 'bash', args: {}, call: { name: 'bash', argsRaw: '{"command":"   "}' }, callTime: 1450, content: [], isError: false, subCalls: [] },
    { kind: 'tool-result', seq: 14, time: 1600, callId: 'r7', name: 'bash', args: {}, call: { name: 'bash', argsRaw: '{"command":"cd /tmp"}' }, callTime: 1550, content: [], isError: false, subCalls: [] },
    { kind: 'tool-result', seq: 15, time: 1700, callId: 'r8', name: 'bash', args: {}, call: { name: 'bash', argsRaw: '{"command":"NODE_ENV=test npm test"}' }, callTime: 1650, content: [], isError: false, subCalls: [] },
    { kind: 'tool-result', seq: 16, time: 1800, callId: 'r9', name: 'bash', args: {}, call: { name: 'bash', argsRaw: '[]' }, callTime: 1750, content: [], isError: false, subCalls: [] },
    { kind: 'tool-result', seq: 17, time: 1900, callId: 'r10', name: 'bash', args: {}, call: { name: 'bash', argsRaw: '{"command":42}' }, callTime: 1850, content: [], isError: false, subCalls: [] },
    { kind: 'tool-result', seq: 18, time: 2000, callId: 'r11', name: 'pwsh', args: {}, call: { name: 'pwsh', argsRaw: '{"command":"Get-ChildItem"}' }, callTime: 1950, content: [], isError: false, subCalls: [] },
    {
      kind: 'tool-result', seq: 19, time: 2100, callId: 'r12', name: 'bash', args: {},
      call: { name: 'bash', argsRaw: '{"command":"outer"}' }, callTime: 2050, content: [], isError: false,
      subCalls: [
        { phase: 'preparing', callId: 'p1', name: 'bash', turn: 1, step: 1, time: 2060, args: {}, subCalls: [] },
        {
          kind: 'tool-result', seq: 19.1, time: 2090, callId: 'c1', parentCallId: 'r12', name: '',
          call: { name: 'bash', argsRaw: '{"command":"echo nested"}' }, callTime: 2070,
          content: [], isError: false,
          subCalls: [{ phase: 'start', callId: 'c2', name: 'bash', turn: 1, step: 1, time: 2075, args: {}, argsRaw: '{"command":"inner"}', subCalls: [] }],
        },
        { phase: 'start', callId: 'c3', name: 'bash', turn: 1, step: 1, time: 2080, args: {}, argsRaw: '{"command":"outer2"}', subCalls: [] },
      ],
    },
    { kind: 'tool-result', seq: 20, time: 2200, callId: 'r13', parentCallId: 'r12', name: 'bash', args: {}, call: { name: 'bash', argsRaw: '{"command":"skip"}' }, callTime: null, content: [], isError: false, subCalls: [] },
    { kind: 'compaction', seq: 21, time: 2300, summary: null, summaryEventSeq: null, shadowedItemCount: 0, shadowedTokenCount: 0 },
  ])

  const richRequests = fixture<RequestView[]>([
    {
      purpose: 'assistant', startSeq: 8, startedAt: 1000, completedAt: null, status: 'running', turn: 1, step: 1,
      prompt: { config: { provider: 'pv', model: 'mv', thinking: 'low' }, system: '', tools: [] },
      usage: { inputTokens: 10, outputTokens: 4 },
    },
    {
      purpose: 'assistant', startSeq: 9, startedAt: 1000, completedAt: 3000, status: 'complete', turn: 2, step: 1,
      prompt: { config: { provider: 'pv', model: 'mv' }, system: 's', tools: [] }, resultSeq: 6,
      requestConfig: { provider: 'pv', model: 'mv', reasoningEffort: 'off' },
      usage: { inputTokens: 0, cacheReadTokens: 5, outputTokens: 8 },
    },
    {
      purpose: 'assistant', startSeq: 10, startedAt: 3000, completedAt: 3800, status: 'complete', turn: 3, step: 1,
      prompt: { config: { provider: 'pv', model: 'mv', reasoningEffort: '' }, system: 's', tools: [] }, resultSeq: 7,
      requestConfig: { provider: 'pv', model: 'mv', reasoningEffort: '' },
      usage: { inputTokens: 20, outputTokens: 6, reasoningTokens: 2 },
    },
    {
      purpose: 'assistant', startSeq: 11, startedAt: 4000, completedAt: 4500, status: 'complete', turn: 4, step: 1,
      prompt: { config: { provider: 'pv', model: 'mv' }, system: '', tools: [] }, resultSeq: 999,
      usage: { inputTokens: 30, outputTokens: 5, reasoningTokens: 3 },
    },
    {
      purpose: 'assistant', startSeq: 12, startedAt: 5000, completedAt: 5500, status: 'complete', turn: 5, step: 1,
      prompt: { config: { provider: 'pv', model: 'mv' }, system: '', tools: [] }, resultSeq: 3,
      usage: { inputTokens: 40, outputTokens: 5, reasoningTokens: 2 },
    },
    {
      purpose: 'compaction', startSeq: 0, startedAt: 6000, completedAt: 6500, status: 'complete', turn: null, step: 0,
      providerMetadata: { provider: 'p', model: 'cm' },
      usage: { inputTokens: 12, outputTokens: 3 },
    },
    {
      purpose: 'assistant', startSeq: 13, startedAt: 7000, completedAt: 7500, status: 'complete', turn: 6, step: 1,
      usage: { inputTokens: 15, outputTokens: 0 },
    },
  ])

  it('prices every content block shape and exercises tool, command, and subcall variants', () => {
    const model = buildContextModel({
      ...SNAPSHOT, eventNodes: richEvents, requests: richRequests, callSchemas: new Map(), partial: null, runningCalls: [],
    })
    expect(model.counts.reads).toBe(1)
    expect(model.counts.writes).toBe(1)
    expect(model.counts.skillLoads).toBe(1)
    expect(model.counts.toolCalls).toBe(13)
    const commands = Object.fromEntries(model.counts.commandCounts.map(entry => [entry.name, entry.count]))
    expect(commands.cd).toBe(1)
    expect(commands.npm).toBe(1)
    expect(commands['Get-ChildItem']).toBe(1)
    expect(commands.outer).toBe(1)
    expect(commands.other).toBe(2)
    expect(commands['echo']).toBe(1)
    expect(commands.inner).toBe(1)
    expect(model.timing.buckets.reduce((sum, bucket) => sum + bucket.ms, 0)).toBe(model.timing.totalMs)
  })

  it('covers request model fallbacks and pressure anchor variants', () => {
    const snapshot = fixture<TrajectorySnapshot>({
      ...SNAPSHOT, eventNodes: richEvents, requests: richRequests, callSchemas: new Map(), partial: null, runningCalls: [],
    })
    expect(buildContextModel(snapshot, { pressureTokens: 100 }).current?.tokens).toBe(100)
    expect(buildContextModel(snapshot, { contextWindow: 0 }).current?.percent).toBeNull()
    expect(buildContextModel(snapshot).current?.model).toBeNull()
    const timelines = buildContextModel(snapshot).timeline
    expect(timelines.some(point => point.model === 'cm')).toBe(true)
    expect(timelines.some(point => point.model === null)).toBe(true)
  })

  it('handles non-finite timestamps without throwing', () => {
    const events = fixture<TrajectorySnapshot['eventNodes']>([
      { kind: 'assistant', seq: 1, time: 1000, turn: 1, step: 1, messageId: 'n1', blocks: [], timing: { stepStartTime: 500, firstTokenTime: 600, completedTime: 1000 } },
    ])
    const requests = fixture<RequestView[]>([
      { purpose: 'assistant', startSeq: 5, startedAt: Number.NaN, completedAt: 2000, status: 'complete', turn: 1, step: 1, usage: { inputTokens: 5, outputTokens: 1 } },
    ])
    const model = buildContextModel({
      ...SNAPSHOT, eventNodes: events, requests, callSchemas: new Map(), partial: null, runningCalls: [],
    })
    expect(model.timing.totalMs).toBeGreaterThanOrEqual(0)
  })
})


describe('buildContextModel remaining fallbacks', () => {
  it('reads alternate usage member names and ignores empty usage objects', () => {
    const events = [{ kind: 'user', seq: 1, time: 10, content: [{ type: 'text', text: 'hi' }], source: null }]
    const request = (usage: unknown) => ({
      purpose: 'assistant', startSeq: 5, startedAt: 100, completedAt: 300, status: 'complete', turn: 1, step: 1,
      prompt: { config: { provider: 'p', model: 'm' }, system: '', tools: [] }, usage,
    })
    const snapshot = (usage: unknown) => fixture<TrajectorySnapshot>(({
      eventNodes: events, requests: [request(usage)], callSchemas: new Map(), partial: null, runningCalls: [],
    }))
    const alternate = buildContextModel(snapshot({ input: 5, cacheRead: 1, cacheWrite: 2, output: 3, reasoning: 1 }))
    expect(alternate.tokens).toMatchObject({ input: 8, output: 3, cacheRead: 1, requests: 1 })
    expect(buildContextModel(snapshot({})).tokens.requests).toBe(0)
    expect(buildContextModel(snapshot([])).tokens.requests).toBe(0)
    expect(buildContextModel(snapshot({ outputTokens: 5 })).tokens.output).toBe(5)
    expect(buildContextModel(snapshot({ output: 6 })).tokens.output).toBe(6)
    expect(buildContextModel(snapshot({ inputTokens: 7 })).tokens.input).toBe(7)
    expect(buildContextModel(snapshot({ input: 8 })).tokens.input).toBe(8)
  })

  it('covers malformed bash arguments, unknown event kinds, and model effort variants', () => {
    const events = fixture<TrajectorySnapshot['eventNodes']>([
      { kind: 'tool-result', seq: 1, time: 100, callId: 'b1', name: 'bash', args: {}, call: { name: 'bash', argsRaw: '{bad' }, callTime: 90, content: [], isError: false, subCalls: [] },
      { kind: 'unknown', seq: 2, time: 200, type: 'x', data: null },
    ])
    const cases = [
      [{ provider: 'p', model: 'm', thinking: 'low' }, 'p · m (low)'],
      [{ provider: 'p', model: 'm', reasoningEffort: '' }, 'p · m'],
      [{ provider: 'p', model: 'm', reasoningEffort: 'off' }, 'p · m'],
      [{ provider: 'p', model: 'm', reasoningEffort: 'high' }, 'p · m (high)'],
      [{ provider: 'p', model: 'm' }, 'p · m'],
    ] as const
    for (const [config, expected] of cases) {
      const request = fixture<RequestView>({
        purpose: 'assistant', startSeq: 5, startedAt: 100, completedAt: 300, status: 'complete', turn: 1, step: 1,
        prompt: { config, system: '', tools: [] }, requestConfig: config,
        usage: { inputTokens: 10, outputTokens: 2 },
      })
      const model = buildContextModel({
        eventNodes: events, requests: [request], eventLocations: new Map(), callSchemas: new Map(), partial: null, runningCalls: [],
      })
      expect(model.current?.model).toBe(expected)
    }
  })
})
