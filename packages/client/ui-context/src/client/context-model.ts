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

/** One request's attributed token activity for the token strip. */
export interface ContextTokenActivityPoint {
  readonly startSeq: number
  readonly turn: number | null
  readonly step: number
  readonly purpose: 'assistant' | 'compaction'
  readonly total: number
  readonly buckets: readonly ContextTokenBucket[]
}

/** One timing bucket with a non-negative millisecond duration. */
export interface ContextTimingBucket {
  readonly category: ContextTimingCategory
  readonly ms: number
}

/** One request's attributed timing activity for the timing strip. */
export interface ContextTimingActivityPoint {
  readonly startSeq: number
  readonly turn: number | null
  readonly step: number
  readonly purpose: 'assistant' | 'compaction'
  readonly totalMs: number
  readonly buckets: readonly ContextTimingBucket[]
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
  /** Per-request attributed usage, ordered by request sequence. */
  readonly activity: readonly ContextTokenActivityPoint[]
  /** Provider-anchored request count that carried usage. */
  readonly requests: number
}

/** Session-wide timing attribution in milliseconds. */
export interface ContextTimingStats {
  readonly totalMs: number
  readonly buckets: readonly ContextTimingBucket[]
  /** Per-request model and tool timing, ordered by request sequence. */
  readonly activity: readonly ContextTimingActivityPoint[]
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
  /** Character-density estimate of this request's input, before scaling to reported usage. */
  readonly estimatedTokens: number
  readonly model: string | null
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

/** Context-event families surfaced in the event list filters. */
export const CONTEXT_EVENT_KINDS = ['injection', 'compaction', 'prune', 'modelSwitch'] as const

/** One context-event identity. */
export type ContextEventKind = (typeof CONTEXT_EVENT_KINDS)[number]

/** One recorded or derived event in the Context event list. */
export interface ContextEventItem {
  readonly id: string
  readonly seq: number
  readonly time: number
  readonly kind: ContextEventKind
  readonly label: string | null
  readonly detail: string
  readonly turn: number | null
  readonly step: number | null
  /** Positive or negative token estimate; null when the log cannot establish it. */
  readonly tokenDelta: number | null
  readonly shadowedItems: number | null
  readonly shadowedTokens: number | null
  readonly from: string | null
  readonly to: string | null
}

/** One file's accumulated read, write, search, and image activity. */
export interface ContextFileEntry {
  readonly path: string
  readonly count: number
  readonly reads: number
  readonly writes: number
  readonly searches: number
  readonly images: number
  readonly added: number
  readonly deleted: number
  /** Read lines, changed lines, and search match lines combined. */
  readonly lines: number
  readonly lastTime: number
}

/** Session-wide file activity totals and file rows. */
export interface ContextFileActivity {
  readonly total: number
  readonly files: number
  readonly reads: number
  readonly writes: number
  readonly searches: number
  readonly images: number
  readonly entries: readonly ContextFileEntry[]
}

/** One completed shell command launch recorded by a tool result. */
export interface ContextCommand {
  readonly id: string
  readonly seq: number
  readonly callId: string
  readonly tool: string
  readonly command: string
  readonly description: string | null
  readonly program: string
  readonly startedAt: number | null
  readonly completedAt: number
  readonly durationMs: number | null
  readonly status: 'success' | 'error' | 'background'
  readonly background: boolean
  readonly isError: boolean
  readonly exitCode: number | null
  readonly signal: string | null
  readonly timedOut: boolean
  readonly outputLines: number
  readonly output: string
  readonly workdir: string | null
}

/** Session-wide command totals, notes, program breakdown, and command rows. */
export interface ContextCommandStats {
  readonly total: number
  readonly totalMs: number
  readonly failures: number
  readonly background: number
  readonly slowest: ContextCommand | null
  readonly repeated: readonly { readonly command: string; readonly count: number }[]
  readonly programs: readonly ContextNamedCount[]
  readonly commands: readonly ContextCommand[]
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
  readonly events: readonly ContextEventItem[]
  readonly files: ContextFileActivity
  readonly commands: ContextCommandStats
}

const EMPTY_COUNTS: ContextCounts = {
  turns: 0, steps: 0, skillLoads: 0, modelReplies: 0, userMessages: 0, reads: 0, writes: 0,
  injections: 0, compactions: 0, toolCalls: 0, toolCounts: [], commandCalls: 0, commandCounts: [],
}

const EMPTY_TOKENS: ContextTokenStats = {
  total: 0, input: 0, output: 0, cacheRead: 0, cacheHitRate: null, buckets: [], activity: [], requests: 0,
}

const EMPTY_TIMING: ContextTimingStats = { totalMs: 0, buckets: [], activity: [], outputSpeed: null }

const EMPTY_FILES: ContextFileActivity = {
  total: 0, files: 0, reads: 0, writes: 0, searches: 0, images: 0, entries: [],
}

const EMPTY_COMMANDS: ContextCommandStats = {
  total: 0, totalMs: 0, failures: 0, background: 0, slowest: null, repeated: [], programs: [], commands: [],
}

const EMPTY_MODEL: ContextModel = {
  hasData: false, counts: EMPTY_COUNTS, tokens: EMPTY_TOKENS, timing: EMPTY_TIMING,
  current: null, timeline: [], browser: [], events: [], files: EMPTY_FILES, commands: EMPTY_COMMANDS,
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

const TOOL_RESULT_PRUNE_MARKER = '[... tool result middle pruned ...]'
const SHELL_TOOLS: ReadonlySet<string> = new Set(['bash', 'pwsh'])
const SEARCH_TOOLS: ReadonlySet<string> = new Set(['glob', 'grep'])
const IMAGE_TOOLS: ReadonlySet<string> = new Set(['read_image'])

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function metaString(meta: unknown, key: string): string | undefined {
  const value = asRecord(meta)?.[key]
  return typeof value === 'string' && value !== '' ? value : undefined
}

function nodeArgsObject(node: ToolResultNode): Record<string, unknown> | undefined {
  return safeJsonObject(node.call?.argsRaw)
}

function nodeArg(node: ToolResultNode, key: string): unknown {
  const parsed = nodeArgsObject(node)
  if (parsed !== undefined && key in parsed) return parsed[key]
  const args: unknown = node.args
  if (typeof args === 'object' && args !== null && 'value' in args) {
    const reader = args as { value?: (key: string) => unknown }
    if (typeof reader.value === 'function') return reader.value(key)
  }
  return undefined
}

function nodeArgString(node: ToolResultNode, key: string): string | undefined {
  const value = nodeArg(node, key)
  return typeof value === 'string' ? value : undefined
}

function nodeArgBoolean(node: ToolResultNode, key: string): boolean | undefined {
  const value = nodeArg(node, key)
  return typeof value === 'boolean' ? value : undefined
}

function splitTextLines(text: string): string[] {
  const normalized = text.replace(/\r\n?/gu, '\n')
  if (normalized === '') return []
  const lines = normalized.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines
}

function textLineCount(text: string | null | undefined): number {
  return text === null || text === undefined || text === '' ? 0 : splitTextLines(text).length
}

/** Line additions and deletions between two text windows, keeping LCS bounded for large rewrites. */
function lineDelta(oldText: string | null, newText: string): { added: number; deleted: number } {
  if (oldText === null || oldText === '') return { added: splitTextLines(newText).length, deleted: 0 }
  if (newText === '') return { added: 0, deleted: splitTextLines(oldText).length }
  const oldLines = splitTextLines(oldText)
  const newLines = splitTextLines(newText)
  let prefix = 0
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix++
  let suffix = 0
  while (suffix < oldLines.length - prefix && suffix < newLines.length - prefix
    && oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]) suffix++
  const oldMid = oldLines.slice(prefix, oldLines.length - suffix)
  const newMid = newLines.slice(prefix, newLines.length - suffix)
  if (oldMid.length === 0) return { added: newMid.length, deleted: 0 }
  if (newMid.length === 0) return { added: 0, deleted: oldMid.length }
  if (oldMid.length * newMid.length > 200_000) return { added: newMid.length, deleted: oldMid.length }
  let previous = new Array<number>(newMid.length + 1).fill(0)
  for (let left = 1; left <= oldMid.length; left++) {
    const current = new Array<number>(newMid.length + 1).fill(0)
    for (let right = 1; right <= newMid.length; right++) {
      current[right] = oldMid[left - 1] === newMid[right - 1]
        ? (previous[right - 1] ?? 0) + 1
        : Math.max(previous[right] ?? 0, current[right - 1] ?? 0)
    }
    previous = current
  }
  const common = previous[newMid.length] ?? 0
  return { added: newMid.length - common, deleted: oldMid.length - common }
}

interface RawDiff { readonly path: string; readonly oldText: string | null; readonly newText: string }

function metaDiffs(meta: unknown): RawDiff[] {
  const diffs = asRecord(meta)?.diffs
  if (!Array.isArray(diffs)) return []
  const result: RawDiff[] = []
  for (const raw of diffs) {
    const item = asRecord(raw)
    if (item === undefined) continue
    const path = typeof item.path === 'string' ? item.path : undefined
    const oldText = item.oldText === null || typeof item.oldText === 'string' ? item.oldText : undefined
    const newText = typeof item.newText === 'string' ? item.newText : undefined
    if (path === undefined || oldText === undefined || newText === undefined) continue
    result.push({ path, oldText, newText })
  }
  return result
}

function parsePatchDiffs(input: string): RawDiff[] {
  const diffs: RawDiff[] = []
  let current: { path: string; oldLines: string[]; newLines: string[]; oldIsNull: boolean } | null = null
  const finish = (): void => {
    if (current === null) return
    diffs.push({
      path: current.path,
      oldText: current.oldIsNull ? null : current.oldLines.join('\n'),
      newText: current.newLines.join('\n'),
    })
    current = null
  }
  for (const line of input.split(/\r?\n/u)) {
    if (line.startsWith('*** Add File: ')) {
      finish()
      current = { path: line.slice('*** Add File: '.length).trim(), oldLines: [], newLines: [], oldIsNull: true }
    } else if (line.startsWith('*** Update File: ')) {
      finish()
      current = { path: line.slice('*** Update File: '.length).trim(), oldLines: [], newLines: [], oldIsNull: false }
    } else if (line.startsWith('*** Delete File: ')) {
      finish()
      current = { path: line.slice('*** Delete File: '.length).trim(), oldLines: [], newLines: [], oldIsNull: false }
    } else if (line.startsWith('*** Move to: ')) {
      if (current !== null) current.path = line.slice('*** Move to: '.length).trim()
    } else if (line.startsWith('*** End Patch') || line === '*** End of File') {
      finish()
    } else if (current !== null) {
      if (line.startsWith('@@')) continue
      if (line.startsWith('+')) current.newLines.push(line.slice(1))
      else if (line.startsWith('-')) current.oldLines.push(line.slice(1))
      else if (line.startsWith(' ')) {
        current.oldLines.push(line.slice(1))
        current.newLines.push(line.slice(1))
      }
    }
  }
  finish()
  return diffs
}

type FileFactKind = 'read' | 'write' | 'search' | 'image'

interface FileFact {
  readonly kind: FileFactKind
  readonly lines?: number
  readonly added?: number
  readonly deleted?: number
}

interface FileEntryBuilder {
  readonly path: string
  reads: number
  writes: number
  searches: number
  images: number
  added: number
  deleted: number
  lines: number
  lastTime: number
}

function recordFileFact(
  files: Map<string, FileEntryBuilder>,
  rawPath: string | undefined,
  time: number,
  fact: FileFact,
): void {
  const path = rawPath?.trim() ?? ''
  if (path === '') return
  let entry = files.get(path)
  if (entry === undefined) {
    entry = { path, reads: 0, writes: 0, searches: 0, images: 0, added: 0, deleted: 0, lines: 0, lastTime: 0 }
    files.set(path, entry)
  }
  if (fact.kind === 'read') entry.reads += 1
  else if (fact.kind === 'write') entry.writes += 1
  else if (fact.kind === 'search') entry.searches += 1
  else entry.images += 1
  const added = fact.added ?? 0
  const deleted = fact.deleted ?? 0
  entry.added += added
  entry.deleted += deleted
  entry.lines += (fact.lines ?? 0) + added + deleted
  if (Number.isFinite(time)) entry.lastTime = Math.max(entry.lastTime, Math.max(0, time))
}

function recordWriteDiffs(files: Map<string, FileEntryBuilder>, node: ToolResultNode, diffs: readonly RawDiff[]): void {
  const perPath = new Map<string, { added: number; deleted: number }>()
  for (const diff of diffs) {
    const delta = lineDelta(diff.oldText, diff.newText)
    const total = perPath.get(diff.path) ?? { added: 0, deleted: 0 }
    total.added += delta.added
    total.deleted += delta.deleted
    perPath.set(diff.path, total)
  }
  for (const [path, delta] of perPath) {
    recordFileFact(files, path, node.time, { kind: 'write', added: delta.added, deleted: delta.deleted })
  }
}

function buildFileActivity(toolNodes: readonly ToolResultNode[]): ContextFileActivity {
  const files = new Map<string, FileEntryBuilder>()
  for (const node of toolNodes) {
    const name = toolNameOf(node)
    const meta = asRecord(node.meta)
    const metaPath = metaString(node.meta, 'path')
    if (name === 'read') {
      const path = metaPath ?? nodeArgString(node, 'file_path') ?? nodeArgString(node, 'path')
      const metaLines = Array.isArray(meta?.lines) ? meta.lines.length : 0
      const lines = metaLines > 0 ? metaLines : textLineCount(contentText(node.content))
      recordFileFact(files, path, node.time, { kind: 'read', lines })
    } else if (IMAGE_TOOLS.has(name)) {
      const path = metaPath ?? nodeArgString(node, 'file_path') ?? nodeArgString(node, 'path')
      recordFileFact(files, path, node.time, { kind: 'image' })
    } else if (name === 'str_replace_editor') {
      const path = metaPath ?? nodeArgString(node, 'path') ?? nodeArgString(node, 'file_path')
      const command = nodeArgString(node, 'command')
      if (command === 'view') {
        recordFileFact(files, path, node.time, { kind: 'read', lines: textLineCount(contentText(node.content)) })
      } else if (command === 'create') {
        const content = nodeArgString(node, 'file_text')
        recordFileFact(files, path, node.time, {
          kind: 'write', added: textLineCount(content), deleted: 0,
        })
      } else if (command === 'str_replace') {
        const delta = lineDelta(nodeArgString(node, 'old_str') ?? null, nodeArgString(node, 'new_str') ?? '')
        recordFileFact(files, path, node.time, { kind: 'write', ...delta })
      } else if (command === 'insert') {
        recordFileFact(files, path, node.time, {
          kind: 'write', added: textLineCount(nodeArgString(node, 'new_str')), deleted: 0,
        })
      }
    } else if (WRITE_TOOLS.has(name)) {
      const diffs = metaDiffs(node.meta)
      if (diffs.length > 0) {
        recordWriteDiffs(files, node, diffs)
      } else if (name === 'apply_patch') {
        const input = nodeArgString(node, 'input') ?? nodeArgString(node, 'patch')
        if (input !== undefined) recordWriteDiffs(files, node, parsePatchDiffs(input))
      } else if (name === 'write') {
        if (meta?.operation !== 'update') {
          const path = metaPath ?? nodeArgString(node, 'file_path')
          const content = nodeArgString(node, 'content')
          recordFileFact(files, path, node.time, {
            kind: 'write', added: textLineCount(content), deleted: 0,
          })
        }
      } else if (name === 'edit') {
        const path = metaPath ?? nodeArgString(node, 'file_path')
        const delta = lineDelta(nodeArgString(node, 'old_string') ?? null, nodeArgString(node, 'new_string') ?? '')
        recordFileFact(files, path, node.time, { kind: 'write', ...delta })
      }
    } else if (SEARCH_TOOLS.has(name)) {
      if (name === 'grep') {
        const shape = meta?.shape
        const groups = meta?.files
        let recorded = false
        if (shape === 'matches' && Array.isArray(groups)) {
          for (const raw of groups) {
            const group = asRecord(raw)
            if (group === undefined) continue
            const path = typeof group.path === 'string' ? group.path : undefined
            const matches = Array.isArray(group.matches) ? group.matches.length : 0
            recordFileFact(files, path, node.time, { kind: 'search', lines: matches })
            recorded = true
          }
        }
        if (!recorded) {
          recordFileFact(files, nodeArgString(node, 'path') ?? '.', node.time, { kind: 'search' })
        }
      } else {
        const shape = meta?.shape
        const paths = meta?.paths
        let recorded = false
        if (shape === 'paths' && Array.isArray(paths)) {
          for (const raw of paths) {
            if (typeof raw !== 'string') continue
            recordFileFact(files, raw, node.time, { kind: 'search' })
            recorded = true
          }
        }
        if (!recorded) {
          recordFileFact(files, nodeArgString(node, 'path') ?? '.', node.time, { kind: 'search' })
        }
      }
    }
  }
  const entries: ContextFileEntry[] = [...files.values()]
    .map(entry => ({
      ...entry,
      count: entry.reads + entry.writes + entry.searches + entry.images,
      lastTime: Number.isFinite(entry.lastTime) ? entry.lastTime : 0,
    }))
    .sort((left, right) => right.lastTime - left.lastTime || left.path.localeCompare(right.path))
  return {
    total: entries.reduce((sum, entry) => sum + entry.count, 0),
    files: entries.length,
    reads: entries.reduce((sum, entry) => sum + entry.reads, 0),
    writes: entries.reduce((sum, entry) => sum + entry.writes, 0),
    searches: entries.reduce((sum, entry) => sum + entry.searches, 0),
    images: entries.reduce((sum, entry) => sum + entry.images, 0),
    entries,
  }
}

interface ShellOutcome {
  readonly body: string
  readonly exitCode: number | null
  readonly signal: string | null
  readonly timedOut: boolean
}

function parseShellOutcome(raw: string): ShellOutcome {
  let body = raw
  let signal: string | null = null
  let exitCode: number | null = null
  const signalMatch = /\n\[killed by signal: ([^\]\n]+)\]$/u.exec(body)
  if (signalMatch?.[1] !== undefined && signalMatch.index !== undefined) {
    signal = signalMatch[1]
    body = body.slice(0, signalMatch.index)
  }
  const exitMatch = /\n\[exit code: (\d+)\]$/u.exec(body)
  if (exitMatch?.[1] !== undefined && exitMatch.index !== undefined) {
    exitCode = Number(exitMatch[1])
    body = body.slice(0, exitMatch.index)
  } else {
    const bareExit = /^\[exit code: (\d+)\]$/u.exec(body.trim())
    if (bareExit?.[1] !== undefined) {
      exitCode = Number(bareExit[1])
      body = ''
    }
  }
  return { body, exitCode, signal, timedOut: /\[timed out after \d+ms\]/u.test(body) }
}

function commandFromNode(node: ToolResultNode, name: string): ContextCommand | undefined {
  const command = nodeArgString(node, 'command')
  if (command === undefined || command.trim() === '') return undefined
  const raw = contentText(node.content)
  const outcome = parseShellOutcome(raw)
  const background = nodeArgBoolean(node, 'run_in_background') === true
    || /^started background job /u.test(raw.trim())
    || /\[still running after \d+ms; moved to background job /u.test(raw)
  const failed = node.isError
    || outcome.signal !== null
    || outcome.timedOut
    || (outcome.exitCode !== null && outcome.exitCode !== 0)
  const status: ContextCommand['status'] = failed ? 'error' : background ? 'background' : 'success'
  const durationMs = node.callTime !== null && Number.isFinite(node.callTime) && Number.isFinite(node.time)
    ? Math.max(0, node.time - node.callTime)
    : null
  const output = outcome.body.trim()
  const outputLines = output === '' || output === '(no output)' ? 0 : splitTextLines(output).length
  const callId = node.callId !== '' ? node.callId : `seq:${node.seq}`
  return {
    id: `command:${callId}:${node.seq}`,
    seq: node.seq,
    callId,
    tool: name,
    command,
    description: nodeArgString(node, 'description') ?? null,
    program: firstCommandName(command) ?? name,
    startedAt: node.callTime !== null && Number.isFinite(node.callTime) ? node.callTime : null,
    completedAt: node.time,
    durationMs,
    status,
    background,
    isError: node.isError,
    exitCode: outcome.exitCode,
    signal: outcome.signal,
    timedOut: outcome.timedOut,
    outputLines,
    output: preview(output, 220),
    workdir: nodeArgString(node, 'workdir') ?? null,
  }
}

function collectCommandNodes(
  node: ToolResultNode,
  commands: ContextCommand[],
  seen: Set<string>,
): void {
  const name = toolNameOf(node)
  if (SHELL_TOOLS.has(name)) {
    const command = commandFromNode(node, name)
    if (command !== undefined && !seen.has(command.callId)) {
      seen.add(command.callId)
      commands.push(command)
    }
  }
  for (const child of node.subCalls) {
    if ('kind' in child) collectCommandNodes(child, commands, seen)
  }
}

function buildCommandStats(toolNodes: readonly ToolResultNode[]): ContextCommandStats {
  const commands: ContextCommand[] = []
  const seen = new Set<string>()
  for (const node of toolNodes) collectCommandNodes(node, commands, seen)
  const programCounts = new Map<string, number>()
  const repeatedCounts = new Map<string, number>()
  let totalMs = 0
  let failures = 0
  let background = 0
  let slowest: ContextCommand | null = null
  for (const command of commands) {
    programCounts.set(command.program, (programCounts.get(command.program) ?? 0) + 1)
    const key = command.command.trim()
    repeatedCounts.set(key, (repeatedCounts.get(key) ?? 0) + 1)
    totalMs += command.durationMs ?? 0
    if (command.status === 'error') failures += 1
    if (command.background) background += 1
    if (command.durationMs !== null
      && (slowest === null || (slowest.durationMs ?? 0) < command.durationMs)) slowest = command
  }
  const repeated = [...repeatedCounts.entries()]
    .filter(([, count]) => count > 1)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, TOP_BREAKDOWN)
    .map(([command, count]) => ({ command, count }))
  const programs = [...programCounts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([name, count]) => ({ name, count }))
  return { total: commands.length, totalMs, failures, background, slowest, repeated, programs, commands }
}

interface EventLocation { readonly turn: number | null; readonly step: number | null }

function locationAtSeq(
  snapshot: TrajectorySnapshot,
  requests: readonly RequestView[],
  seq: number,
): EventLocation {
  const location = snapshot.eventLocations?.get(seq)
  if (location !== undefined) {
    if (location.kind === 'step') return { turn: location.turn.turn, step: location.step.step }
    if (location.kind === 'turn') return { turn: location.turn.turn, step: null }
  }
  let best: RequestView | undefined
  for (const request of requests) {
    if (request.startSeq <= seq && (best === undefined || request.startSeq > best.startSeq)) best = request
  }
  if (best === undefined) return { turn: null, step: null }
  return { turn: best.turn, step: best.purpose === 'compaction' ? null : best.step }
}

function buildContextEvents(
  snapshot: TrajectorySnapshot,
  events: readonly ConversationNode[],
  requests: readonly RequestView[],
): ContextEventItem[] {
  const items: ContextEventItem[] = []
  const pruneEvents = snapshot.pruneEvents ?? []
  for (const node of events) {
    if (node.kind === 'context') {
      const location = locationAtSeq(snapshot, requests, node.seq)
      items.push({
        id: `injection:${node.seq}`,
        seq: node.seq,
        time: node.time,
        kind: 'injection',
        label: node.producer.label,
        detail: preview(contentText(node.content)),
        turn: location.turn,
        step: location.step,
        tokenDelta: round(priceContent(node.content) + ROLE_OVERHEAD),
        shadowedItems: null,
        shadowedTokens: null,
        from: null,
        to: null,
      })
    } else if (node.kind === 'compaction') {
      const location = locationAtSeq(snapshot, requests, node.seq)
      const summaryTokens = node.summary === null ? 0 : priceText(node.summary)
      const delta = node.shadowedTokenCount === null
        ? node.summary === null ? null : Math.round(summaryTokens)
        : Math.round(summaryTokens - node.shadowedTokenCount)
      items.push({
        id: `compaction:${node.seq}`,
        seq: node.seq,
        time: node.time,
        kind: 'compaction',
        label: null,
        detail: preview(node.summary ?? ''),
        turn: location.turn,
        step: location.step,
        tokenDelta: delta,
        shadowedItems: node.shadowedItemCount,
        shadowedTokens: node.shadowedTokenCount,
        from: null,
        to: null,
      })
    } else if (node.kind === 'tool-result' && pruneEvents.length === 0
      && contentText(node.content).includes(TOOL_RESULT_PRUNE_MARKER)) {
      const location = locationAtSeq(snapshot, requests, node.seq)
      items.push({
        id: `prune:${node.seq}`,
        seq: node.seq,
        time: node.time,
        kind: 'prune',
        label: toolNameOf(node) || null,
        detail: preview(contentText(node.content)),
        turn: location.turn,
        step: location.step,
        tokenDelta: null,
        shadowedItems: null,
        shadowedTokens: null,
        from: null,
        to: null,
      })
    }
  }
  for (const prune of pruneEvents) {
    const location = locationAtSeq(snapshot, requests, prune.seq)
    let label: string | null = null
    for (const node of events) {
      if (node.kind !== 'tool-result' || !prune.shadowedSeqs.includes(node.seq)) continue
      label = toolNameOf(node) || null
      break
    }
    items.push({
      id: `prune:${prune.seq}`,
      seq: prune.seq,
      time: prune.time,
      kind: 'prune',
      label,
      detail: '',
      turn: location.turn,
      step: location.step,
      tokenDelta: -round(prune.shadowedTokenCount),
      shadowedItems: prune.shadowedSeqs.length,
      shadowedTokens: prune.shadowedTokenCount,
      from: null,
      to: null,
    })
  }
  let previousModel: { key: string; label: string } | undefined
  for (const request of requests) {
    if (request.purpose !== 'assistant') continue
    const config = request.requestConfig ?? request.prompt?.config
    const provider = config?.provider ?? request.providerMetadata?.provider
    const model = config?.model ?? request.providerMetadata?.model
    if (provider === undefined || provider === '' || model === undefined || model === '') continue
    const effort = config?.reasoningEffort ?? config?.thinking
    const suffix = effort === undefined || effort === '' || effort === 'off' ? '' : ` (${effort})`
    const label = `${provider} · ${model}${suffix}`
    const key = `${provider}\u0000${model}\u0000${effort ?? ''}`
    if (previousModel !== undefined && previousModel.key !== key) {
      items.push({
        id: `model:${request.startSeq}`,
        seq: request.startSeq,
        time: request.startedAt,
        kind: 'modelSwitch',
        label,
        detail: previousModel.label,
        turn: request.turn,
        step: request.step,
        tokenDelta: null,
        shadowedItems: null,
        shadowedTokens: null,
        from: previousModel.label,
        to: label,
      })
    }
    previousModel = { key, label }
  }
  return items.sort((left, right) => left.seq - right.seq || left.time - right.time)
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
  const tokenActivity: ContextTokenActivityPoint[] = []
  const timingActivityRecords: {
    readonly startSeq: number
    readonly turn: number
    readonly step: number
    readonly values: Record<ContextTimingCategory, number>
  }[] = []
  const timingActivityByStart = new Map<number, number>()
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
    const split = outputSplit(request, events, usage)
    const nextBrowser: ContextBrowserRequest = {
      startSeq: request.startSeq,
      turn: request.purpose === 'assistant' ? request.turn : null,
      step: request.step,
      purpose: request.purpose,
      startedAt: request.startedAt,
      status: request.status,
      inputTokens: inputTotal,
      outputTokens: outputTotal,
      estimatedTokens: round(parts.rawInput),
      model,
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
      const activityRaw = scaleBuckets(rawBuckets, scale)
      activityRaw.reasoning += split.reasoning
      activityRaw.toolCalls += split.toolArgs
      activityRaw.reply += split.reply
      const activityTotal = inputTotal + outputTotal
      tokenActivity.push({
        startSeq: request.startSeq,
        turn: request.purpose === 'assistant' ? request.turn : null,
        step: request.step,
        purpose: request.purpose,
        total: round(activityTotal),
        buckets: activityTotal > 0 ? finalBuckets(activityRaw, activityTotal) : [],
      })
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
      const timingValues = emptyTimingRecord()
      outputTokensForSpeed += outputTotal
      generationMsForSpeed += generationMs
      if (split.total > 0) {
        timingTotals.modelThinking += generationMs * split.reasoning / split.total
        timingTotals.modelReply += generationMs * split.reply / split.total
        timingTotals.toolArgs += generationMs * split.toolArgs / split.total
        timingValues.modelThinking += generationMs * split.reasoning / split.total
        timingValues.modelReply += generationMs * split.reply / split.total
        timingValues.toolArgs += generationMs * split.toolArgs / split.total
      } else {
        timingTotals.modelReply += generationMs
        timingValues.modelReply += generationMs
      }
      timingTotals.modelWait += waitMs
      timingValues.modelWait += waitMs
      timingActivityByStart.set(request.startSeq, timingActivityRecords.length)
      timingActivityRecords.push({
        startSeq: request.startSeq,
        turn: request.turn,
        step: request.step,
        values: timingValues,
      })
    }
    if (request.purpose === 'assistant') latestAssistant = { request, composition, model }
  }
  for (const node of toolNodes) {
    if (node.parentCallId !== undefined) continue
    if (node.callTime === null) continue
    const duration = Math.max(0, node.time - node.callTime)
    timingTotals.toolExecution += duration
    let target: RequestView | undefined
    for (const request of requests) {
      if (request.purpose !== 'assistant' || request.startSeq >= node.seq) continue
      if (target === undefined || request.startSeq > target.startSeq) target = request
    }
    const activityIndex = target === undefined ? undefined : timingActivityByStart.get(target.startSeq)
    const activityRecord = activityIndex === undefined ? undefined : timingActivityRecords[activityIndex]
    if (activityRecord !== undefined) activityRecord.values.toolExecution += duration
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
    activity: timingActivityRecords.map((record) => {
      const buckets = CONTEXT_TIMING_CATEGORIES.map(category => ({
        category,
        ms: round(record.values[category]),
      }))
      return {
        startSeq: record.startSeq,
        turn: record.turn,
        step: record.step,
        purpose: 'assistant' as const,
        totalMs: buckets.reduce((sum, bucket) => sum + bucket.ms, 0),
        buckets,
      }
    }),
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
    activity: tokenActivity,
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

  const contextEvents = buildContextEvents(snapshot, events, requests)
  const files = buildFileActivity(toolNodes)
  const commandStats = buildCommandStats(toolNodes)

  return {
    hasData: true,
    counts,
    tokens,
    timing: timingStats,
    current,
    timeline,
    browser,
    events: contextEvents,
    files,
    commands: commandStats,
  }
}

function modelLabel(request: Extract<RequestView, { purpose: 'assistant' }>): string | null {
  const config = request.requestConfig ?? request.prompt?.config
  if (config === undefined) return null
  const effort = config.reasoningEffort ?? config.thinking
  return `${config.provider} · ${config.model}${effort === undefined || effort === '' || effort === 'off' ? '' : ` (${effort})`}`
}
