/**
 * Pure Context dashboard model: money-free token attribution, timing
 * estimates, current composition, timeline, and per-request browser groups.
 * Every figure is derived from the loaded Trajectory snapshot and the
 * token-meter's context pressure projection; nothing here sends a request or
 * mutates session state.
 */
import type {
  AssistantMessageNode, ConversationNode, RequestView, ToolCallBlock, ToolResultNode,
} from '@qilin-agent/client-ui-conversation/client'
import type { TrajectorySnapshot } from '@qilin-agent/client-ui-trajectory/client'
import type { ContentBlock } from '@qilin-agent/llm/types'
import type { ContextPressureProjection } from '@qilin-agent/token-meter/client'

/** Token attribution buckets shown in the Token stats legend and timeline. */
export const CONTEXT_TOKEN_CATEGORIES = [
  'system', 'tools', 'user', 'injected', 'skill', 'toolCalls', 'assistant', 'reasoning', 'reply',
] as const

/** One attribution bucket of the Token stats ring. */
export type ContextTokenCategory = (typeof CONTEXT_TOKEN_CATEGORIES)[number]

/** Surface groups listed in the Context browser. */
export const CONTEXT_BROWSER_GROUPS = [
  'system', 'tools', 'user', 'injected', 'skill', 'assistant', 'toolResult',
] as const

/** One browser group identity. */
export type ContextBrowserGroupKey = (typeof CONTEXT_BROWSER_GROUPS)[number]

/** Timing buckets shown in the Timing stats ring. */
export const CONTEXT_TIMING_CATEGORIES = [
  'modelWait', 'modelThinking', 'modelReply', 'toolArgs', 'toolExecution', 'overhead',
] as const

/** One timing bucket identity. */
export type ContextTimingCategory = (typeof CONTEXT_TIMING_CATEGORIES)[number]

/** One token bucket with a non-negative integer count. */
export interface ContextTokenBucket {
  readonly category: ContextTokenCategory
  readonly tokens: number
}

/** One timing bucket with a non-negative millisecond duration. */
export interface ContextTimingBucket {
  readonly category: ContextTimingCategory
  readonly ms: number
}

/** One named count in a tool or command breakdown. */
export interface ContextNamedCount {
  readonly name: string
  readonly count: number
}

/** Session-wide activity counts. */
export interface ContextCounts {
  readonly turns: number
  readonly steps: number
  readonly skillLoads: number
  readonly modelReplies: number
  readonly userMessages: number
  readonly reads: number
  readonly writes: number
  readonly injections: number
  readonly compactions: number
  readonly toolCalls: number
  readonly toolCounts: readonly ContextNamedCount[]
  readonly commandCalls: number
  readonly commandCounts: readonly ContextNamedCount[]
}

/** Session-wide billed token attribution. */
export interface ContextTokenStats {
  readonly total: number
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheHitRate: number | null
  readonly buckets: readonly ContextTokenBucket[]
  /** Provider-anchored request count that carried usage. */
  readonly requests: number
}

/** Session-wide timing attribution in milliseconds. */
export interface ContextTimingStats {
  readonly totalMs: number
  readonly buckets: readonly ContextTimingBucket[]
  /** Output tokens per second over the attributed model-generation span. */
  readonly outputSpeed: number | null
}

/** One expandable item inside a browser group. */
export interface ContextBrowserItem {
  readonly id: string
  readonly label: string | null
  readonly preview: string
  readonly tokens: number
}

/** One browser group for one request. */
export interface ContextBrowserGroup {
  readonly key: ContextBrowserGroupKey
  readonly count: number
  readonly tokens: number
  readonly items: readonly ContextBrowserItem[]
}

/** The attributed input composition of one request. */
export interface ContextComposition {
  readonly total: number
  readonly buckets: readonly ContextTokenBucket[]
  readonly groups: readonly ContextBrowserGroup[]
}

/** One request's browser entry. */
export interface ContextBrowserRequest {
  readonly startSeq: number
  readonly turn: number | null
  readonly step: number
  readonly purpose: 'assistant' | 'compaction'
  readonly startedAt: number
  readonly status: 'running' | 'complete' | 'error'
  readonly inputTokens: number
  readonly outputTokens: number
  readonly composition: ContextComposition
}

/** One point in the per-request context timeline. */
export interface ContextTimelinePoint {
  readonly startSeq: number
  readonly turn: number | null
  readonly step: number
  readonly purpose: 'assistant' | 'compaction'
  readonly startedAt: number
  readonly inputTokens: number
  readonly outputTokens: number
  readonly delta: number
  readonly buckets: readonly ContextTokenBucket[]
  readonly model: string | null
}

/** Current context occupancy and its composition. */
export interface ContextCurrent {
  readonly tokens: number
  readonly window: number | null
  readonly percent: number | null
  readonly model: string | null
  readonly composition: ContextComposition
}

/** Complete Context dashboard model for one Session snapshot. */
export interface ContextModel {
  readonly hasData: boolean
  readonly counts: ContextCounts
  readonly tokens: ContextTokenStats
  readonly timing: ContextTimingStats
  readonly current: ContextCurrent | null
  readonly timeline: readonly ContextTimelinePoint[]
  readonly browser: readonly ContextBrowserRequest[]
}

const EMPTY_COUNTS: ContextCounts = {
  turns: 0, steps: 0, skillLoads: 0, modelReplies: 0, userMessages: 0, reads: 0, writes: 0,
  injections: 0, compactions: 0, toolCalls: 0, toolCounts: [], commandCalls: 0, commandCounts: [],
}

const EMPTY_TOKENS: ContextTokenStats = {
  total: 0, input: 0, output: 0, cacheRead: 0, cacheHitRate: null, buckets: [], requests: 0,
}

const EMPTY_TIMING: ContextTimingStats = { totalMs: 0, buckets: [], outputSpeed: null }

const EMPTY_MODEL: ContextModel = {
  hasData: false, counts: EMPTY_COUNTS, tokens: EMPTY_TOKENS, timing: EMPTY_TIMING,
  current: null, timeline: [], browser: [],
}

const CHARS_PER_TOKEN = 4
const BLOCK_OVERHEAD = 4
const ROLE_OVERHEAD = 4
const TOP_BREAKDOWN = 6
const READ_TOOLS: ReadonlySet<string> = new Set(['read', 'read_image'])
const WRITE_TOOLS: ReadonlySet<string> = new Set(['write', 'edit', 'apply_patch', 'str_replace_editor'])

type CategoryRecord = Record<ContextTokenCategory, number>

function emptyCategoryRecord(): CategoryRecord {
  return {
    system: 0, tools: 0, user: 0, injected: 0, skill: 0, toolCalls: 0, assistant: 0, reasoning: 0, reply: 0,
  }
}

function emptyTimingRecord(): Record<ContextTimingCategory, number> {
  return { modelWait: 0, modelThinking: 0, modelReply: 0, toolArgs: 0, toolExecution: 0, overhead: 0 }
}

function positive(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function round(value: number): number {
  return Math.max(0, Math.round(Number.isFinite(value) ? value : 0))
}

/** Fixed-density text price, matching token-meter's estimator for comparable figures. */
function priceText(text: string): number {
  return text.length === 0 ? 0 : Math.ceil(text.length / CHARS_PER_TOKEN) + BLOCK_OVERHEAD
}

/** Fixed-density content-block price for non-assistant messages. */
function priceContent(blocks: readonly ContentBlock[]): number {
  let tokens = 0
  for (const block of blocks) {
    if (block.type === 'text' || block.type === 'reasoning') {
      tokens += Math.ceil(block.text.length / CHARS_PER_TOKEN) + BLOCK_OVERHEAD
    } else if (block.type === 'tool-call') {
      tokens += Math.ceil(block.name.length / CHARS_PER_TOKEN) + Math.ceil(block.arguments.length / CHARS_PER_TOKEN) + BLOCK_OVERHEAD
    } else {
      tokens += BLOCK_OVERHEAD + Math.ceil(JSON.stringify(block).length / CHARS_PER_TOKEN)
    }
  }
  return tokens
}

function contentText(blocks: readonly ContentBlock[]): string {
  const parts: string[] = []
  for (const block of blocks) {
    if (block.type === 'text') parts.push(block.text)
  }
  return parts.join('\n')
}

function preview(text: string, limit = 180): string {
  const compact = text.replace(/\s+/g, ' ').trim()
  return compact.length <= limit ? compact : compact.slice(0, limit) + '…'
}

function safeJsonObject(raw: string | undefined): Record<string, unknown> | undefined {
  if (raw === undefined || raw.trim() === '') return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined
  } catch {
    // A partial or truncated captured argument is not JSON; callers fall back to the tool name.
    return undefined
  }
}

function firstCommandName(command: string): string | undefined {
  const trimmed = command.trim()
  if (trimmed === '') return undefined
  const segments = trimmed.split(/&&|;|\n/).map(part => part.trim()).filter(part => part !== '' && !part.startsWith('cd '))
  const first = segments[0] ?? trimmed
  const words = first.split(/\s+/).filter(word => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word))
  return words[0]
}

interface UsageNumbers {
  readonly input: number
  readonly cacheRead: number
  readonly cacheWrite: number
  readonly output: number
  readonly reasoning: number | undefined
}

function readUsage(usage: unknown): UsageNumbers | undefined {
  if (typeof usage !== 'object' || usage === null || Array.isArray(usage)) return undefined
  const record = usage as Record<string, unknown>
  const input = positive(record.inputTokens) ?? positive(record.input)
  const cacheRead = positive(record.cacheReadTokens) ?? positive(record.cacheRead)
  const cacheWrite = positive(record.cacheWriteTokens) ?? positive(record.cacheWrite)
  const output = positive(record.outputTokens) ?? positive(record.output)
  const reasoning = positive(record.reasoningTokens) ?? positive(record.reasoning)
  if (input === undefined && cacheRead === undefined && cacheWrite === undefined
    && output === undefined && reasoning === undefined) return undefined
  return { input: input ?? 0, cacheRead: cacheRead ?? 0, cacheWrite: cacheWrite ?? 0, output: output ?? 0, reasoning }
}

interface AssistantBreakdown {
  readonly tokens: number
  readonly reasoning: number
  readonly text: number
  readonly toolCalls: number
}

function priceAssistantBlocks(blocks: AssistantMessageNode['blocks']): AssistantBreakdown {
  let reasoning = 0
  let text = 0
  let toolCalls = 0
  for (const block of blocks) {
    if (block.kind === 'reasoning') reasoning += priceText(block.text)
    else if (block.kind === 'text') text += priceText(block.text)
    else if (block.kind === 'tool-call') {
      toolCalls += Math.ceil(block.name.length / CHARS_PER_TOKEN) + Math.ceil(block.argsRaw.length / CHARS_PER_TOKEN) + BLOCK_OVERHEAD
    } else {
      toolCalls += BLOCK_OVERHEAD + Math.ceil(JSON.stringify(block).length / CHARS_PER_TOKEN)
    }
  }
  return { tokens: reasoning + text + toolCalls + ROLE_OVERHEAD, reasoning, text, toolCalls }
}

function assistantPreview(node: AssistantMessageNode): string {
  for (const block of node.blocks) {
    if (block.kind === 'text' && block.text.trim() !== '') return preview(block.text)
  }
  for (const block of node.blocks) {
    if (block.kind === 'reasoning' && block.text.trim() !== '') return preview(block.text)
  }
  const calls = node.blocks.filter(block => block.kind === 'tool-call').map(block => block.name)
  return calls.length > 0 ? calls.join(', ') : ''
}

interface SurfaceEntry {
  readonly id: string
  readonly seq: number
  readonly group: ContextBrowserGroupKey
  readonly rawTokens: number
  readonly buckets: Partial<Record<ContextTokenCategory, number>>
  readonly label: string | null
  readonly previewText: string
}

function toolNameOf(node: ToolResultNode): string {
  return node.name !== '' ? node.name : node.call?.name ?? ''
}

function toolResultPreview(node: ToolResultNode): string {
  const text = contentText(node.content)
  return preview(text)
}

function buildSurfaceEntries(events: readonly ConversationNode[]): SurfaceEntry[] {
  const entries: SurfaceEntry[] = []
  for (const node of events) {
    if (node.kind === 'user' || node.kind === 'steering') {
      const tokens = priceContent(node.content) + ROLE_OVERHEAD
      entries.push({
        id: `${node.kind}:${node.seq}`, seq: node.seq, group: 'user', rawTokens: tokens,
        buckets: { user: tokens }, label: null, previewText: preview(contentText(node.content)),
      })
    } else if (node.kind === 'context') {
      const tokens = priceContent(node.content) + ROLE_OVERHEAD
      entries.push({
        id: `context:${node.seq}`, seq: node.seq, group: 'injected', rawTokens: tokens,
        buckets: { injected: tokens }, label: node.producer.label, previewText: preview(contentText(node.content)),
      })
    } else if (node.kind === 'assistant') {
      const breakdown = priceAssistantBlocks(node.blocks)
      entries.push({
        id: `assistant:${node.seq}`, seq: node.seq, group: 'assistant', rawTokens: breakdown.tokens,
        buckets: { reasoning: breakdown.reasoning, assistant: breakdown.text, toolCalls: breakdown.toolCalls },
        label: null, previewText: assistantPreview(node),
      })
    } else if (node.kind === 'tool-result') {
      const name = toolNameOf(node)
      const tokens = priceContent(node.content) + ROLE_OVERHEAD
      if (name === 'skill') {
        const match = /<skill_content\s+name="([^"]+)"/u.exec(contentText(node.content))
        entries.push({
          id: `tool:${node.seq}`, seq: node.seq, group: 'skill', rawTokens: tokens,
          buckets: { skill: tokens }, label: match?.[1] ?? name, previewText: toolResultPreview(node),
        })
      } else {
        entries.push({
          id: `tool:${node.seq}`, seq: node.seq, group: 'toolResult', rawTokens: tokens,
          buckets: { toolCalls: tokens }, label: name === '' ? null : name, previewText: toolResultPreview(node),
        })
      }
    } else if (node.kind === 'compaction') {
      const tokens = priceText(node.summary ?? '')
      entries.push({
        id: `compaction:${node.seq}`, seq: node.seq, group: 'injected', rawTokens: tokens,
        buckets: { injected: tokens }, label: 'compaction', previewText: preview(node.summary ?? ''),
      })
    }
  }
  return entries
}

interface RawRequest {
  readonly systemTokens: number
  readonly toolsTokens: number
  readonly systemText: string
  readonly toolNames: string
  readonly entries: readonly SurfaceEntry[]
  readonly rawInput: number
}

function rawRequestParts(request: RequestView, entries: readonly SurfaceEntry[]): RawRequest {
  const prompt = request.purpose === 'assistant' ? request.prompt : undefined
  const systemText = prompt?.system ?? ''
  const tools = prompt?.tools ?? []
  const systemTokens = priceText(systemText)
  const toolsTokens = tools.length === 0 ? 0 : Math.ceil(JSON.stringify(tools).length / CHARS_PER_TOKEN) + BLOCK_OVERHEAD
  const inputEntries = entries.filter(entry => entry.seq < request.startSeq)
  const rawInput = systemTokens + toolsTokens + inputEntries.reduce((sum, entry) => sum + entry.rawTokens, 0)
  return { systemTokens, toolsTokens, systemText, toolNames: tools.map(tool => tool.name).join(', '), entries: inputEntries, rawInput }
}

interface OutputSplit {
  readonly reasoning: number
  readonly toolArgs: number
  readonly reply: number
  readonly total: number
}

function outputSplit(request: RequestView, events: readonly ConversationNode[], usage: UsageNumbers | undefined): OutputSplit {
  const outputTotal = usage?.output ?? 0
  if (request.purpose !== 'assistant') return { reasoning: 0, toolArgs: 0, reply: outputTotal, total: outputTotal }
  const assistant = events.find(node => node.kind === 'assistant'
    && (node.seq === request.resultSeq || (node.turn === request.turn && node.step === request.step))) as AssistantMessageNode | undefined
  const raw = assistant === undefined
    ? { reasoning: 0, text: 0, toolCalls: 0 }
    : priceAssistantBlocks(assistant.blocks)
  const reportedReasoning = usage?.reasoning
  if (reportedReasoning !== undefined) {
    const reasoning = Math.min(outputTotal, reportedReasoning)
    const remaining = Math.max(0, outputTotal - reasoning)
    const rawRest = raw.text + raw.toolCalls
    if (rawRest > 0) {
      return {
        reasoning, toolArgs: remaining * raw.toolCalls / rawRest, reply: remaining * raw.text / rawRest, total: outputTotal,
      }
    }
    return { reasoning, toolArgs: 0, reply: remaining, total: outputTotal }
  }
  const rawTotal = raw.reasoning + raw.text + raw.toolCalls
  if (rawTotal > 0) {
    return {
      reasoning: outputTotal * raw.reasoning / rawTotal,
      toolArgs: outputTotal * raw.toolCalls / rawTotal,
      reply: outputTotal * raw.text / rawTotal,
      total: outputTotal,
    }
  }
  return { reasoning: 0, toolArgs: 0, reply: outputTotal, total: outputTotal }
}

function scaleBuckets(raw: CategoryRecord, scale: number): CategoryRecord {
  const buckets = emptyCategoryRecord()
  for (const category of CONTEXT_TOKEN_CATEGORIES) buckets[category] = raw[category] * scale
  return buckets
}

function inputRawBuckets(parts: RawRequest): CategoryRecord {
  const buckets = emptyCategoryRecord()
  buckets.system = parts.systemTokens
  buckets.tools = parts.toolsTokens
  for (const entry of parts.entries) {
    for (const category of CONTEXT_TOKEN_CATEGORIES) buckets[category] += entry.buckets[category] ?? 0
  }
  return buckets
}

function finalBuckets(totals: CategoryRecord, target: number): ContextTokenBucket[] {
  const entries = CONTEXT_TOKEN_CATEGORIES.map(category => ({ category, tokens: round(totals[category]) }))
  const sum = entries.reduce((total, entry) => total + entry.tokens, 0)
  const difference = round(target) - sum
  if (difference !== 0) {
    let largest = 0
    let largestTokens = 0
    for (const [index, entry] of entries.entries()) {
      if (entry.tokens > largestTokens) {
        largest = index
        largestTokens = entry.tokens
      }
    }
    const adjusted = entries[largest]
    /* v8 ignore next -- the category list is non-empty */
    if (adjusted !== undefined) {
      entries[largest] = { category: adjusted.category, tokens: Math.max(0, adjusted.tokens + difference) }
    }
  }
  return entries.filter(entry => entry.tokens > 0)
}

function buildComposition(parts: RawRequest, request: RequestView, total: number): ContextComposition {
  const scale = parts.rawInput > 0 ? total / parts.rawInput : 0
  const rawBuckets = inputRawBuckets(parts)
  const buckets = finalBuckets(scaleBuckets(rawBuckets, scale), total)
  const groups: ContextBrowserGroup[] = []
  const makeGroup = (key: ContextBrowserGroupKey, items: ContextBrowserItem[]): void => {
    groups.push({
      key, count: items.length,
      tokens: items.reduce((sum, item) => sum + item.tokens, 0), items,
    })
  }
  makeGroup('system', parts.systemTokens === 0 ? [] : [{
    id: `system:${request.startSeq}`, label: null, preview: preview(parts.systemText),
    tokens: round(parts.systemTokens * scale),
  }])
  makeGroup('tools', parts.toolsTokens === 0 ? [] : [{
    id: `tools:${request.startSeq}`, label: null,
    preview: preview(parts.toolNames),
    tokens: round(parts.toolsTokens * scale),
  }])
  for (const key of CONTEXT_BROWSER_GROUPS) {
    if (key === 'system' || key === 'tools') continue
    const items = parts.entries.filter(entry => entry.group === key).map(entry => ({
      id: entry.id, label: entry.label, preview: entry.previewText, tokens: round(entry.rawTokens * scale),
    }))
    makeGroup(key, items)
  }
  return { total, buckets, groups }
}

function countNamed(counts: Map<string, number>): ContextNamedCount[] {
  const sorted = [...counts.entries()]
    .filter(([, count]) => count > 0)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
  if (sorted.length <= TOP_BREAKDOWN) return sorted.map(([name, count]) => ({ name, count }))
  const top = sorted.slice(0, TOP_BREAKDOWN).map(([name, count]) => ({ name, count }))
  const other = sorted.slice(TOP_BREAKDOWN).reduce((sum, [, count]) => sum + count, 0)
  return [...top, { name: 'other', count: other }]
}

function collectCommands(node: ToolResultNode, commands: Map<string, number>): void {
  const consider = (name: string, argsRaw: string | undefined): void => {
    if (name !== 'bash' && name !== 'pwsh') return
    const args = safeJsonObject(argsRaw)
    const command = typeof args?.command === 'string' ? args.command : undefined
    const commandName = command === undefined ? undefined : firstCommandName(command)
    if (commandName !== undefined) commands.set(commandName, (commands.get(commandName) ?? 0) + 1)
  }
  consider(toolNameOf(node), node.call?.argsRaw)
  for (const child of node.subCalls) walkSubCall(child, commands, consider)
}

function walkSubCall(
  call: ToolCallBlock,
  commands: Map<string, number>,
  consider: (name: string, argsRaw: string | undefined) => void,
): void {
  if ('phase' in call) {
    consider(call.name, call.phase === 'start' ? call.argsRaw : undefined)
    return
  }
  consider(toolNameOf(call), call.call?.argsRaw)
  for (const child of call.subCalls) walkSubCall(child, commands, consider)
}

/**
 * Build the complete Context dashboard model from the loaded Session snapshot.
 * @param snapshot - loaded Session trajectory snapshot, or null/undefined before one loads.
 * @param pressure - optional current context pressure projection.
 * @returns the dashboard model, or the empty model when the snapshot has no events or requests.
 */
export function buildContextModel(
  snapshot: TrajectorySnapshot | null | undefined,
  pressure?: ContextPressureProjection,
): ContextModel {
  if (snapshot === null || snapshot === undefined) return EMPTY_MODEL
  const events = [...snapshot.eventNodes].sort((left, right) => left.seq - right.seq)
  const requests = [...snapshot.requests].sort((left, right) => left.startSeq - right.startSeq)
  if (events.length === 0 && requests.length === 0) return EMPTY_MODEL

  const entries = buildSurfaceEntries(events)
  const assistantNodes = events.filter((node): node is AssistantMessageNode => node.kind === 'assistant')
  const toolNodes = events.filter((node): node is ToolResultNode => node.kind === 'tool-result')

  const turns = new Set<number>()
  const steps = new Set<string>()
  for (const request of requests) {
    if (request.purpose !== 'assistant') continue
    turns.add(request.turn)
    steps.add(`${request.turn}:${request.step}`)
  }
  for (const node of assistantNodes) {
    turns.add(node.turn)
    steps.add(`${node.turn}:${node.step}`)
  }
  const toolCounts = new Map<string, number>()
  const commands = new Map<string, number>()
  let reads = 0
  let writes = 0
  for (const node of toolNodes) {
    const name = toolNameOf(node)
    if (name !== '') toolCounts.set(name, (toolCounts.get(name) ?? 0) + 1)
    if (READ_TOOLS.has(name)) reads++
    if (WRITE_TOOLS.has(name)) writes++
    collectCommands(node, commands)
  }
  const compactionNodes = events.filter(node => node.kind === 'compaction').length
  const compactionRequests = requests.filter(request => request.purpose === 'compaction').length
  const counts: ContextCounts = {
    turns: turns.size,
    steps: steps.size,
    skillLoads: entries.filter(entry => entry.group === 'skill').length,
    modelReplies: assistantNodes.length,
    userMessages: events.filter(node => node.kind === 'user').length,
    reads,
    writes,
    injections: events.filter(node => node.kind === 'context').length,
    compactions: compactionNodes > 0 ? compactionNodes : compactionRequests,
    toolCalls: toolNodes.length,
    toolCounts: countNamed(toolCounts),
    commandCalls: [...commands.values()].reduce((sum, count) => sum + count, 0),
    commandCounts: countNamed(commands),
  }

  const categoryTotals = emptyCategoryRecord()
  const timingTotals = emptyTimingRecord()
  const browser: ContextBrowserRequest[] = []
  const timeline: ContextTimelinePoint[] = []
  let totalInput = 0
  let totalOutput = 0
  let totalCacheRead = 0
  let usageRequests = 0
  let outputTokensForSpeed = 0
  let generationMsForSpeed = 0
  let previousInput: number | null = null
  let latestAssistant: { request: Extract<RequestView, { purpose: 'assistant' }>; composition: ContextComposition; model: string | null } | null = null

  for (const request of requests) {
    const usage = readUsage(request.usage)
    const parts = rawRequestParts(request, entries)
    const inputTotal = usage === undefined ? 0 : usage.input + usage.cacheRead + usage.cacheWrite
    const outputTotal = usage?.output ?? 0
    const compositionTotal = inputTotal > 0 ? inputTotal : round(parts.rawInput)
    const composition = buildComposition(parts, request, compositionTotal)
    const model = request.purpose === 'assistant'
      ? request.requestConfig?.model ?? request.prompt?.config.model ?? request.providerMetadata?.model ?? null
      : request.providerMetadata?.model ?? null
    const nextBrowser: ContextBrowserRequest = {
      startSeq: request.startSeq,
      turn: request.purpose === 'assistant' ? request.turn : null,
      step: request.step,
      purpose: request.purpose,
      startedAt: request.startedAt,
      status: request.status,
      inputTokens: inputTotal,
      outputTokens: outputTotal,
      composition,
    }
    browser.push(nextBrowser)
    if (usage !== undefined) {
      usageRequests++
      totalInput += inputTotal
      totalOutput += outputTotal
      totalCacheRead += usage.cacheRead
      const scale = parts.rawInput > 0 ? inputTotal / parts.rawInput : 0
      const rawBuckets = inputRawBuckets(parts)
      for (const category of CONTEXT_TOKEN_CATEGORIES) categoryTotals[category] += rawBuckets[category] * scale
      const split = outputSplit(request, events, usage)
      categoryTotals.reasoning += split.reasoning
      categoryTotals.toolCalls += split.toolArgs
      categoryTotals.reply += split.reply
      // Timeline bars stack the same scaled buckets the denominator uses, so
      // a request without reported prompt usage still plots its estimated size
      // instead of pairing a zero total with sizable category segments.
      const timelineTotal = composition.total
      timeline.push({
        startSeq: request.startSeq,
        turn: request.purpose === 'assistant' ? request.turn : null,
        step: request.step,
        purpose: request.purpose,
        startedAt: request.startedAt,
        inputTokens: timelineTotal,
        outputTokens: outputTotal,
        delta: previousInput === null ? timelineTotal : timelineTotal - previousInput,
        buckets: composition.buckets,
        model,
      })
      previousInput = timelineTotal
    }
    if (request.purpose === 'assistant' && request.completedAt !== null) {
      const matching = assistantNodes.find(node => node.seq === request.resultSeq
        || (node.turn === request.turn && node.step === request.step))
      const end = request.completedAt
      const start = request.startedAt
      const first = matching?.timing?.firstTokenTime
      const firstToken = first !== undefined && first !== null && first >= start && first <= end ? first : undefined
      const waitMs = firstToken === undefined ? 0 : Math.max(0, firstToken - start)
      const generationMs = Math.max(0, end - start - waitMs)
      const split = outputSplit(request, events, usage)
      outputTokensForSpeed += outputTotal
      generationMsForSpeed += generationMs
      if (split.total > 0) {
        timingTotals.modelThinking += generationMs * split.reasoning / split.total
        timingTotals.modelReply += generationMs * split.reply / split.total
        timingTotals.toolArgs += generationMs * split.toolArgs / split.total
      } else {
        timingTotals.modelReply += generationMs
      }
      timingTotals.modelWait += waitMs
    }
    if (request.purpose === 'assistant') latestAssistant = { request, composition, model }
  }
  for (const node of toolNodes) {
    if (node.parentCallId !== undefined) continue
    if (node.callTime === null) continue
    timingTotals.toolExecution += Math.max(0, node.time - node.callTime)
  }

  // Active span per turn: from the earliest request or tool call of that turn
  // to its latest completion, so idle gaps between turns never become "overhead".
  const spans = new Map<number, { start: number; end: number }>()
  const extend = (turn: number, time: number): void => {
    if (!Number.isFinite(time)) return
    const span = spans.get(turn)
    if (span === undefined) spans.set(turn, { start: time, end: time })
    else {
      span.start = Math.min(span.start, time)
      span.end = Math.max(span.end, time)
    }
  }
  for (const request of requests) {
    if (request.purpose !== 'assistant') continue
    extend(request.turn, request.startedAt)
    extend(request.turn, request.completedAt ?? request.startedAt)
  }
  for (const node of assistantNodes) {
    extend(node.turn, node.timing?.stepStartTime ?? node.time)
    extend(node.turn, node.timing?.completedTime ?? node.time)
  }
  let totalActiveMs = 0
  for (const span of spans.values()) totalActiveMs += Math.max(0, span.end - span.start)
  const attributed = timingTotals.modelWait + timingTotals.modelThinking + timingTotals.modelReply
    + timingTotals.toolArgs + timingTotals.toolExecution
  timingTotals.overhead = Math.max(0, totalActiveMs - attributed)
  const roundedTiming = emptyTimingRecord()
  let roundedTotal = 0
  for (const category of CONTEXT_TIMING_CATEGORIES) {
    roundedTiming[category] = round(timingTotals[category])
    roundedTotal += roundedTiming[category]
  }
  const timingStats: ContextTimingStats = {
    totalMs: roundedTotal,
    buckets: CONTEXT_TIMING_CATEGORIES.map(category => ({ category, ms: roundedTiming[category] })),
    outputSpeed: generationMsForSpeed > 0 ? outputTokensForSpeed / (generationMsForSpeed / 1000) : null,
  }

  const totalTokens = totalInput + totalOutput
  const tokens: ContextTokenStats = {
    total: round(totalTokens),
    input: round(totalInput),
    output: round(totalOutput),
    cacheRead: round(totalCacheRead),
    cacheHitRate: totalInput > 0 ? totalCacheRead / totalInput : null,
    buckets: totalTokens > 0 ? finalBuckets(categoryTotals, totalTokens) : [],
    requests: usageRequests,
  }

  let current: ContextCurrent | null = null
  if (latestAssistant !== null) {
    const anchored = pressure?.projectedTokens ?? pressure?.pressureTokens ?? latestAssistant.composition.total
    let composition = latestAssistant.composition
    if (anchored !== composition.total && composition.total > 0) {
      const ratio = anchored / composition.total
      const scaledGroups = composition.groups.map((group) => {
        const items = group.items.map(item => ({ ...item, tokens: round(item.tokens * ratio) }))
        return { ...group, items, tokens: items.reduce((sum, item) => sum + item.tokens, 0) }
      })
      const scaledRaw = emptyCategoryRecord()
      for (const bucket of composition.buckets) scaledRaw[bucket.category] = bucket.tokens * ratio
      composition = {
        total: round(anchored),
        buckets: finalBuckets(scaledRaw, round(anchored)),
        groups: scaledGroups,
      }
    }
    const window = pressure?.contextWindow ?? null
    current = {
      tokens: composition.total,
      window,
      percent: window !== null && window > 0 ? Math.min(100, composition.total / window * 100) : null,
      model: modelLabel(latestAssistant.request) ?? latestAssistant.model,
      composition,
    }
  }

  return {
    hasData: true,
    counts,
    tokens,
    timing: timingStats,
    current,
    timeline,
    browser,
  }
}

function modelLabel(request: Extract<RequestView, { purpose: 'assistant' }>): string | null {
  const config = request.requestConfig ?? request.prompt?.config
  if (config === undefined) return null
  const effort = config.reasoningEffort ?? config.thinking
  return `${config.provider} · ${config.model}${effort === undefined || effort === '' || effort === 'off' ? '' : ` (${effort})`}`
}
