/** Pure Fleet timeline model: active-bucket prompt additions, wave markers, and ledger values. */
import type { SessionId } from '@qilin-agent/session/types'
import type { CollaborationEvent, SquadAgent } from './squad-model.ts'
import { agentHueOf } from './pulse-model.ts'

/** One agent's series over the shared active buckets. */
export interface FleetAgentSeries {
  readonly agent: SquadAgent
  readonly values: readonly number[]
  readonly total: number
  readonly peak: number
  readonly firstIdx: number | null
  readonly lastIdx: number | null
}

/** One delegation wave over the shared active buckets. */
export interface FleetWave {
  readonly id: string
  readonly index: number
  readonly startIdx: number
  readonly endIdx: number
  readonly agentIds: readonly SessionId[]
  readonly hue: string
}

/** One shared active bucket of the Fleet timeline. */
export interface FleetTimelineBucket {
  readonly index: number
  readonly start: number
  readonly current: number
  readonly other: number
  readonly total: number
}

/** The full data a Fleet timeline renders. */
export interface FleetTimelineModel {
  readonly bucketMs: number
  readonly bucketCount: number
  readonly starts: readonly number[]
  readonly current: SquadAgent
  readonly currentSeries: FleetAgentSeries
  readonly others: readonly FleetAgentSeries[]
  readonly buckets: readonly FleetTimelineBucket[]
  readonly currentTotal: number
  readonly otherTotal: number
  readonly peak: number
  readonly totalTokens: number
  readonly totalSteps: number
  readonly currentSteps: number
  readonly otherSteps: number
  readonly activeDurationMs: number
  readonly waves: readonly FleetWave[]
}

/** One ledger row, either the cumulative total or the selected bucket's addition. */
export interface FleetLedgerRow {
  readonly agent: SquadAgent
  readonly value: number
  readonly share: number
  readonly isCurrent: boolean
  readonly hue: string
}

/**
 * Build the shared Fleet timeline from the family's activity projections.
 * @param agents - the drawn agent family.
 * @param events - the family's collaboration events for delegation waves.
 * @returns the timeline model, or null when no agent has activity buckets.
 */
export function buildFleetTimeline(
  agents: readonly SquadAgent[],
  events: readonly CollaborationEvent[],
): FleetTimelineModel | null {
  if (agents.length === 0) return null
  const activeAgents = agents.filter(agent => (agent.contextActivity?.buckets.length ?? 0) > 0)
  if (activeAgents.length === 0) return null
  const bucketMs = Math.max(60_000, ...activeAgents.map(agent => agent.contextActivity?.bucketMs ?? 60_000))
  const starts = new Set<number>()
  for (const agent of activeAgents) {
    for (const bucket of agent.contextActivity?.buckets ?? []) {
      starts.add(Math.floor(bucket.start / bucketMs) * bucketMs)
    }
  }
  const sortedStarts = [...starts].sort((left, right) => left - right)
  if (sortedStarts.length === 0) return null
  const indexOfStart = new Map(sortedStarts.map((start, index) => [start, index]))
  const seriesOf = (agent: SquadAgent): FleetAgentSeries => {
    const values = Array.from({ length: sortedStarts.length }, () => 0)
    let total = 0
    let peak = 0
    let firstIdx: number | null = null
    let lastIdx: number | null = null
    for (const bucket of agent.contextActivity?.buckets ?? []) {
      const index = indexOfStart.get(Math.floor(bucket.start / bucketMs) * bucketMs)
      if (index === undefined) continue
      values[index] = (values[index] ?? 0) + bucket.addedTokens
      total += bucket.addedTokens
      peak = Math.max(peak, values[index] ?? 0)
      firstIdx = firstIdx === null ? index : Math.min(firstIdx, index)
      lastIdx = lastIdx === null ? index : Math.max(lastIdx, index)
    }
    return { agent, values, total, peak, firstIdx, lastIdx }
  }
  const current = agents.find(agent => agent.isCurrent) ?? agents.find(agent => agent.isLead) ?? agents[0]
  /* v8 ignore next -- the family is non-empty */
  if (current === undefined) return null
  const currentSeries = seriesOf(current)
  const others = agents.filter(agent => agent.id !== current.id).map(seriesOf)
  const buckets: FleetTimelineBucket[] = sortedStarts.map((start, index) => {
    const currentValue = currentSeries.values[index] ?? 0
    const other = others.reduce((sum, series) => sum + (series.values[index] ?? 0), 0)
    return { index, start, current: currentValue, other, total: currentValue + other }
  })
  const currentTotal = currentSeries.total
  const otherTotal = others.reduce((sum, series) => sum + series.total, 0)
  const totalTokens = agents.reduce((sum, agent) => sum + (agent.tokens ?? 0), 0)
  const totalSteps = agents.reduce((sum, agent) => sum + (agent.totals?.steps ?? 0), 0)
  const currentSteps = current.totals?.steps ?? 0
  const partial: FleetTimelineModel = {
    bucketMs,
    bucketCount: sortedStarts.length,
    starts: sortedStarts,
    current,
    currentSeries,
    others,
    buckets,
    currentTotal,
    otherTotal,
    peak: currentSeries.peak,
    totalTokens,
    totalSteps,
    currentSteps,
    otherSteps: totalSteps - currentSteps,
    activeDurationMs: sortedStarts.length * bucketMs,
    waves: [],
  }
  return { ...partial, waves: wavesOf(partial, events) }
}

/**
 * Map a timestamp to the active bucket index containing or preceding it.
 * @param model - the Fleet timeline model.
 * @param time - Unix epoch milliseconds.
 * @returns the active bucket index, or null when the time precedes the window.
 */
export function fleetBucketIndex(model: FleetTimelineModel, time: number): number | null {
  if (!Number.isFinite(time)) return null
  const start = Math.floor(time / model.bucketMs) * model.bucketMs
  let low = 0
  let high = model.starts.length - 1
  let found = -1
  while (low <= high) {
    const middle = (low + high) >> 1
    const candidate = model.starts[middle]
    if (candidate === undefined) break
    if (candidate <= start) {
      found = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  if (found >= 0) return found
  const last = model.starts.at(-1)
  return last !== undefined && start >= last ? model.bucketCount - 1 : null
}

function wavesOf(model: FleetTimelineModel, events: readonly CollaborationEvent[]): readonly FleetWave[] {
  const others = model.others.filter(series => series.agent.id !== model.current.id)
  if (others.length === 0) return []
  const delegationBucket = new Map<SessionId, number>()
  for (const event of events) {
    if (event.kind !== 'delegation') continue
    if (!others.some(series => series.agent.id === event.target.id)) continue
    const index = fleetBucketIndex(model, event.time) ?? 0
    const existing = delegationBucket.get(event.target.id)
    if (existing === undefined || index < existing) delegationBucket.set(event.target.id, index)
  }
  const groups = new Map<string, { agents: SquadAgent[]; startIdx: number; endIdx: number }>()
  for (const series of others) {
    const delegatedAt = delegationBucket.get(series.agent.id)
    const startIdx = series.firstIdx ?? delegatedAt ?? null
    if (startIdx === null) continue
    const key = delegatedAt === undefined ? `a:${startIdx}` : `d:${delegatedAt}`
    const endIdx = series.lastIdx ?? startIdx
    const group = groups.get(key)
    if (group === undefined) {
      groups.set(key, { agents: [series.agent], startIdx: Math.min(startIdx, delegatedAt ?? startIdx), endIdx })
    } else {
      group.agents.push(series.agent)
      group.startIdx = Math.min(group.startIdx, startIdx, delegatedAt ?? startIdx)
      group.endIdx = Math.max(group.endIdx, endIdx)
    }
  }
  if (groups.size < 2) return []
  return [...groups.entries()]
    .map(([, group]) => group)
    .sort((left, right) => left.startIdx - right.startIdx)
    .map((group, index) => ({
      id: `wave:${index + 1}`,
      index: index + 1,
      startIdx: group.startIdx,
      endIdx: group.endIdx,
      agentIds: group.agents.map(agent => agent.id),
      hue: agentHueOf(group.agents[0] ?? model.current),
    }))
}

/**
 * Ledger rows sorted by the cumulative token total or one selected bucket.
 * @param model - the Fleet timeline model.
 * @param bucket - selected bucket index, or null for cumulative totals.
 * @returns rows in descending value order with a relative bar share.
 */
export function fleetLedgerRows(model: FleetTimelineModel, bucket: number | null): readonly FleetLedgerRow[] {
  const series = [model.currentSeries, ...model.others]
  const rows = series.map((entry) => {
    const value = bucket === null
      ? entry.agent.tokens ?? 0
      : entry.values[bucket] ?? 0
    return {
      agent: entry.agent,
      value,
      share: 0,
      isCurrent: entry.agent.id === model.current.id,
      hue: agentHueOf(entry.agent),
    }
  })
  const maximum = Math.max(0, ...rows.map(row => row.value))
  return rows
    .map(row => ({ ...row, share: maximum > 0 ? row.value / maximum : 0 }))
    .sort((left, right) => right.value - left.value || left.agent.label.localeCompare(right.agent.label))
}

/**
 * Active-time axis labels, using the elapsed hour:minute format.
 * @param model - the Fleet timeline model.
 * @returns tick positions as fractions of the axis plus formatted labels.
 */
export function fleetAxisTicks(model: FleetTimelineModel): readonly { readonly fraction: number; readonly label: string }[] {
  const count = model.bucketCount
  if (count <= 0) return []
  const step = Math.max(1, Math.ceil(count / 6))
  const indices: number[] = []
  for (let index = 0; index < count; index += step) indices.push(index)
  if (indices.at(-1) !== count) indices.push(count)
  return indices.map((index) => {
    const elapsedMinutes = Math.floor(index * model.bucketMs / 60_000)
    const hours = Math.floor(elapsedMinutes / 60)
    const minutes = elapsedMinutes % 60
    return {
      fraction: index / count,
      label: `${hours}:${String(minutes).padStart(2, '0')}`,
    }
  })
}
