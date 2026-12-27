/** Pure Fleet timeline model acceptance: active buckets, waves, ticks, and ledger ordering. */
import { describe, expect, it } from 'vitest'
import type { SessionId } from '@qilin-agent/session/types'
import type { CollaborationEvent, SquadAgent } from '../src/client/squad-model.ts'
import {
  buildFleetTimeline, fleetAxisTicks, fleetBucketIndex, fleetLedgerRows,
} from '../src/client/fleet-model.ts'

const LEAD = 'lead' as SessionId
const A = 'a' as SessionId
const B = 'b' as SessionId

function agent(id: SessionId, label: string, extra: Partial<SquadAgent> = {}): SquadAgent {
  return {
    id, label, depth: 1, family: 1, ordinal: 1, activity: 'idle',
    isCurrent: false, isLead: false, ...extra,
  }
}

function activity(buckets: readonly [number, number][], bucketMs = 60_000) {
  return { bucketMs, buckets: buckets.map(([start, addedTokens]) => ({ start, addedTokens })) }
}

function fixture(): SquadAgent[] {
  return [
    agent(LEAD, 'lead', {
      isLead: true, isCurrent: true, family: -1, ordinal: 0, depth: 0,
      tokens: 500, totals: { turns: 1, steps: 3 } as never,
      contextActivity: activity([[0, 100], [60_000, 50]]),
    }),
    agent(A, 'alpha', {
      parentId: LEAD, tokens: 200, totals: { turns: 1, steps: 5 } as never,
      contextActivity: activity([[0, 30], [60_000, 70]]),
    }),
    agent(B, 'beta', {
      parentId: LEAD, tokens: 50, totals: { turns: 1, steps: 2 } as never,
      contextActivity: activity([[120_000, 40]]),
    }),
  ]
}

function events(agents: readonly SquadAgent[]): CollaborationEvent[] {
  return [
    { id: 'delegation:a', time: 10_000, kind: 'delegation', senderLabel: 'lead', target: agents[1]! },
    { id: 'delegation:b', time: 130_000, kind: 'delegation', senderLabel: 'lead', target: agents[2]! },
  ]
}

describe('buildFleetTimeline', () => {
  it('merges per-agent active buckets into shared additions and totals', () => {
    const agents = fixture()
    const model = buildFleetTimeline(agents, events(agents))
    expect(model).not.toBeNull()
    expect(model).toMatchObject({
      bucketMs: 60_000,
      bucketCount: 3,
      starts: [0, 60_000, 120_000],
      currentTotal: 150,
      otherTotal: 140,
      peak: 100,
      totalTokens: 750,
      totalSteps: 10,
      currentSteps: 3,
      otherSteps: 7,
      activeDurationMs: 180_000,
    })
    expect(model?.current.id).toBe(LEAD)
    expect(model?.buckets).toEqual([
      { index: 0, start: 0, current: 100, other: 30, total: 130 },
      { index: 1, start: 60_000, current: 50, other: 70, total: 120 },
      { index: 2, start: 120_000, current: 0, other: 40, total: 40 },
    ])
    expect(model?.waves.map(wave => ({
      index: wave.index, start: wave.startIdx, end: wave.endIdx, agents: wave.agentIds,
    }))).toEqual([
      { index: 1, start: 0, end: 1, agents: [A] },
      { index: 2, start: 2, end: 2, agents: [B] },
    ])
  })

  it('returns null without agents or activity buckets', () => {
    expect(buildFleetTimeline([], [])).toBeNull()
    expect(buildFleetTimeline([agent(LEAD, 'lead', { isCurrent: true })], [])).toBeNull()
  })

  it('uses the coarsest agent bucket interval for the shared axis', () => {
    const lead = agent(LEAD, 'lead', {
      isCurrent: true, contextActivity: activity([[0, 10], [120_000, 20]], 120_000),
    })
    const child = agent(A, 'alpha', { parentId: LEAD, contextActivity: activity([[0, 5], [60_000, 5]]) })
    const model = buildFleetTimeline([lead, child], [])
    expect(model?.bucketMs).toBe(120_000)
    expect(model?.starts).toEqual([0, 120_000])
    expect(model?.currentSeries.values).toEqual([10, 20])
  })

  it('builds delegations waves only when there are multiple groups', () => {
    const agents = fixture()
    const single = buildFleetTimeline(agents, [events(agents)[0]!])
    expect(single?.waves.map(wave => wave.agentIds)).toEqual([[A], [B]])
    const noDelegation = buildFleetTimeline(agents, [])
    expect(noDelegation?.waves.map(wave => wave.agentIds)).toEqual([[A], [B]])
    const solo = buildFleetTimeline([agents[0]!, agents[2]!], [])
    expect(solo?.waves).toEqual([])
  })
})

describe('fleet helpers', () => {
  it('maps timestamps onto active buckets', () => {
    const agents = fixture()
    const model = buildFleetTimeline(agents, events(agents))!
    expect(fleetBucketIndex(model, 0)).toBe(0)
    expect(fleetBucketIndex(model, 61_000)).toBe(1)
    expect(fleetBucketIndex(model, 300_000)).toBe(2)
    expect(fleetBucketIndex(model, Number.NaN)).toBeNull()
    expect(fleetBucketIndex(model, -1)).toBeNull()
  })

  it('orders ledger rows for cumulative usage and one selected bucket', () => {
    const agents = fixture()
    const model = buildFleetTimeline(agents, events(agents))!
    const cumulative = fleetLedgerRows(model, null)
    expect(cumulative.map(row => [row.agent.id, row.value, row.isCurrent])).toEqual([
      [LEAD, 500, true], [A, 200, false], [B, 50, false],
    ])
    expect(cumulative[0]?.share).toBe(1)
    expect(cumulative[1]?.share).toBeCloseTo(0.4)
    const minute = fleetLedgerRows(model, 1)
    expect(minute.map(row => [row.agent.id, row.value])).toEqual([[A, 70], [LEAD, 50], [B, 0]])
    expect(minute[0]?.share).toBe(1)
  })

  it('derives active-time axis ticks', () => {
    const agents = fixture()
    const model = buildFleetTimeline(agents, events(agents))!
    expect(fleetAxisTicks(model).map(tick => tick.label)).toEqual(['0:00', '0:01', '0:02', '0:03'])
    expect(fleetAxisTicks(model).at(-1)?.fraction).toBe(1)
    expect(fleetAxisTicks({
      ...model, bucketCount: 0,
    })).toEqual([])
  })
})
