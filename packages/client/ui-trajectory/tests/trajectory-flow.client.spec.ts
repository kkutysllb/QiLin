/** Pure timing helpers: recorded bounds, handoff delays, flow links, and rail positioning. */
import { describe, expect, it } from 'vitest'
import type { TrajectoryGraph, TrajectoryGraphEdge, TrajectoryGraphNode } from '../src/client/trajectory-graph.ts'
import {
  flowSpanOf, handoffMsOf, incomingFlowOf, nodeOffsetPercent, outgoingFlowOf, recordedDurationOf,
} from '../src/client/trajectory-flow.ts'
import { clockLabel, durationLabel, offsetLabel } from '../src/client/trajectory-format.ts'
import { t } from './locale.client.ts'

function node(id: string, time: number, extra: Partial<TrajectoryGraphNode> = {}): TrajectoryGraphNode {
  return {
    id, kind: 'tool', lane: 'tool', status: 'complete', seq: 1, time, turn: 1, step: 1,
    label: id, live: false, ...extra,
  }
}

function graph(nodes: readonly TrajectoryGraphNode[], edges: readonly TrajectoryGraphEdge[] = []): TrajectoryGraph {
  return {
    nodes, edges, bands: [], timeline: [],
    stats: { nodes: nodes.length, edges: edges.length, turns: 0, tools: 0, running: 0, errors: 0, models: 0, tokens: {} },
    live: false,
  }
}

const edge = (id: string, from: string, to: string, kind: TrajectoryGraphEdge['kind'] = 'result'): TrajectoryGraphEdge =>
  ({ id, from, to, kind, live: false })

describe('flowSpanOf', () => {
  it('bounds only positively timed records', () => {
    expect(flowSpanOf([node('a', 0), node('b', 2000), node('c', 5000), node('d', 0)])).toEqual({
      start: 2000, end: 5000, span: 3000, count: 2,
    })
    expect(flowSpanOf([node('a', 0)])).toBeNull()
    expect(flowSpanOf([])).toBeNull()
    expect(flowSpanOf([node('a', 1000)])).toEqual({ start: 1000, end: 1000, span: 0, count: 1 })
  })
})

describe('handoffMsOf', () => {
  it('measures the gap after the source duration and clamps negative gaps', () => {
    const source = node('s', 1000, { durationMs: 500 })
    expect(handoffMsOf(source, node('t', 1800))).toBe(300)
    expect(handoffMsOf(node('s', 1000), node('t', 1500))).toBe(500)
    expect(handoffMsOf(node('s', 1000, { durationMs: 0 }), node('t', 1400))).toBe(400)
    expect(handoffMsOf(node('s', 2000), node('t', 1500))).toBe(0)
  })

  it('returns undefined when either timestamp is unrecorded', () => {
    expect(handoffMsOf(node('s', 0), node('t', 1500))).toBeUndefined()
    expect(handoffMsOf(node('s', 1000), node('t', 0))).toBeUndefined()
    expect(handoffMsOf(node('s', 0, { durationMs: 50 }), node('t', 0))).toBeUndefined()
  })
})

describe('recordedDurationOf', () => {
  it('keeps only positive wall times', () => {
    expect(recordedDurationOf(node('a', 0, { durationMs: 250 }))).toBe(250)
    expect(recordedDurationOf(node('a', 0, { durationMs: 0 }))).toBeUndefined()
    expect(recordedDurationOf(node('a', 0))).toBeUndefined()
  })
})

describe('flow links', () => {
  const a = node('a', 1000, { kind: 'request', lane: 'model', durationMs: 500 })
  const b = node('b', 1800, { label: 'answer' })
  const c = node('c', 2200, { label: 'next' })
  const g = graph([a, b, c], [
    edge('e1', 'a', 'b', 'result'),
    edge('e2', 'missing', 'b'),
    edge('e3', 'b', 'c', 'loop'),
    edge('e4', 'b', 'ghost'),
    edge('e5', 'b', 'a', 'subcall'),
  ])

  it('reads incoming links in edge order with handoff delays', () => {
    const links = incomingFlowOf(g, 'b')
    expect(links.map(link => [link.edge.id, link.other.id, link.handoffMs])).toEqual([
      ['e1', 'a', 300],
    ])
    expect(incomingFlowOf(g, 'unknown')).toEqual([])
  })

  it('reads outgoing links, including backwards targets, and tolerates missing endpoints', () => {
    const links = outgoingFlowOf(g, 'b')
    expect(links.map(link => [link.edge.id, link.other.id, link.handoffMs])).toEqual([
      ['e3', 'c', 400],
      ['e5', 'a', 0],
    ])
    expect(outgoingFlowOf(g, 'ghost')).toEqual([])
    // A link into a target without a recorded time keeps the link but no delay.
    const untimed = graph([node('x', 1000), node('y', 0)], [edge('e', 'x', 'y')])
    expect(incomingFlowOf(untimed, 'y')).toEqual([{ edge: edge('e', 'x', 'y'), other: untimed.nodes[0] }])
    expect(outgoingFlowOf(untimed, 'x')).toEqual([{ edge: edge('e', 'x', 'y'), other: untimed.nodes[1] }])
  })
})

describe('nodeOffsetPercent', () => {
  const span = { start: 1000, end: 5000, span: 4000, count: 2 }
  it('places start, middle, and end along the 0..100 axis', () => {
    expect(nodeOffsetPercent(1000, span)).toBe(0)
    expect(nodeOffsetPercent(3000, span)).toBe(50)
    expect(nodeOffsetPercent(5000, span)).toBe(100)
  })

  it('clamps outside the bounds and collapses a zero span to the left edge', () => {
    expect(nodeOffsetPercent(0, span)).toBe(0)
    expect(nodeOffsetPercent(9000, span)).toBe(100)
    expect(nodeOffsetPercent(3000, { start: 1000, end: 1000, span: 0, count: 1 })).toBe(0)
  })
})

describe('trajectory formatting', () => {
  const at = new Date(2026, 0, 2, 3, 4, 5).getTime()
  it('formats local clocks with zero-padded fields', () => {
    expect(clockLabel(at)).toBe('03:04:05')
  })

  it('labels durations in ms below one second and seconds above', () => {
    expect(durationLabel(500, t)).toBe('500 ms')
    expect(durationLabel(1400, t)).toBe('1.4 s')
    expect(offsetLabel(0, t)).toBe('+0 ms')
    expect(offsetLabel(1520, t)).toBe('+1.5 s')
    expect(offsetLabel(-4, t)).toBe('+0 ms')
  })
})
