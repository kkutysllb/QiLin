/**
 * Active-bucket prompt-context additions for fleet timelines.
 * @module @qilin-agent/token-meter/activity-projection
 */
import { lastAssistantStreamChunk } from '@qilin-agent/llm'
import type { SessionEvent } from '@qilin-agent/session'
import type { ProjectionDefinition } from '@qilin-agent/session-projection'
import { z } from 'zod'
import type { ContextActivityBucket, ContextActivityProjection } from './projection.ts'

const BASE_BUCKET_MS = 60_000
const MAX_BUCKETS = 720

const activityBucketSchema = z.object({
  start: z.number().int().nonnegative(),
  addedTokens: z.number().int().nonnegative(),
}).strict()

const contextActivityViewSchema: z.ZodType<ContextActivityProjection> = z.object({
  bucketMs: z.number().int().min(BASE_BUCKET_MS),
  buckets: z.array(activityBucketSchema).max(MAX_BUCKETS),
}).strict()

interface ContextActivityState {
  readonly bucketMs: number
  readonly buckets: readonly ContextActivityBucket[]
  readonly lastPromptTokens: number | null
}

const contextActivityStateSchema: z.ZodType<ContextActivityState> = z.object({
  bucketMs: z.number().int().min(BASE_BUCKET_MS),
  buckets: z.array(activityBucketSchema).max(MAX_BUCKETS),
  lastPromptTokens: z.number().int().nonnegative().nullable(),
}).strict()

const INITIAL: ContextActivityState = {
  bucketMs: BASE_BUCKET_MS,
  buckets: [],
  lastPromptTokens: null,
}

function markActive(event: SessionEvent): boolean {
  switch (event.type) {
    case 'turn/start':
    case 'step/start':
    case 'step/end':
    case 'turn/end':
    case 'assistant/message':
    case 'tool/call':
    case 'tool/result':
    case 'user/message':
      return true
    default:
      return false
  }
}

function promptTokensOf(event: SessionEvent): number | undefined {
  if (event.type !== 'assistant/message') return undefined
  const usage = event.data.usage ?? lastAssistantStreamChunk(event.data.stream ?? [], 'usage')?.usage
  if (usage === undefined) return undefined
  return usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
}

function sortedBuckets(buckets: readonly ContextActivityBucket[]): readonly ContextActivityBucket[] {
  return [...buckets].sort((left, right) => left.start - right.start)
}

function coarsenIfNeeded(state: ContextActivityState): ContextActivityState {
  if (state.buckets.length <= MAX_BUCKETS) return state
  let bucketMs = state.bucketMs
  let buckets = state.buckets
  while (buckets.length > MAX_BUCKETS) {
    bucketMs *= 2
    const merged = new Map<number, number>()
    for (const bucket of buckets) {
      const start = Math.floor(bucket.start / bucketMs) * bucketMs
      merged.set(start, (merged.get(start) ?? 0) + bucket.addedTokens)
    }
    buckets = [...merged.entries()]
      .sort((left, right) => left[0] - right[0])
      .map(([start, addedTokens]) => ({ start, addedTokens }))
  }
  return { ...state, bucketMs, buckets }
}

function addToBucket(state: ContextActivityState, time: number, addedTokens: number): ContextActivityState {
  if (!Number.isFinite(time)) return state
  const start = Math.floor(time / state.bucketMs) * state.bucketMs
  const last = state.buckets.at(-1)
  if (last !== undefined && last.start === start) {
    if (addedTokens === 0) return state
    return {
      ...state,
      buckets: [...state.buckets.slice(0, -1), { start, addedTokens: last.addedTokens + addedTokens }],
    }
  }
  const existing = state.buckets.findIndex(bucket => bucket.start === start)
  if (existing >= 0) {
    if (addedTokens === 0) return state
    const next = [...state.buckets]
    const current = next[existing]
    if (current !== undefined) next[existing] = { start, addedTokens: current.addedTokens + addedTokens }
    return { ...state, buckets: next }
  }
  const next = [...state.buckets, { start, addedTokens }]
  const buckets = last === undefined || start > last.start ? next : sortedBuckets(next)
  return coarsenIfNeeded({ ...state, buckets })
}

/** The contextActivity projection unit registered on ctx.sessionProjections. */
export const contextActivityProjectionDefinition = {
  key: 'contextActivity',
  stateVersion: 1,
  stateSchema: contextActivityStateSchema,
  init: () => INITIAL,
  apply: (state: ContextActivityState, event: SessionEvent): ContextActivityState => {
    let next = state
    if (markActive(event)) next = addToBucket(next, event.time, 0)
    const promptTokens = promptTokensOf(event)
    if (promptTokens !== undefined) {
      const previous = next.lastPromptTokens
      const added = previous === null ? promptTokens : Math.max(0, promptTokens - previous)
      next = addToBucket(next, event.time, added)
      next = { ...next, lastPromptTokens: promptTokens }
    }
    return next
  },
  wire: {
    viewSchema: contextActivityViewSchema,
    view: (state: ContextActivityState): ContextActivityProjection => ({
      bucketMs: state.bucketMs,
      buckets: state.buckets,
    }),
  },
} satisfies ProjectionDefinition<'contextActivity', ContextActivityState>
