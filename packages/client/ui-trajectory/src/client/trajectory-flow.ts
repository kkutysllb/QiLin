/**
 * Pure timing facts for the trajectory graph: recorded bounds, span bars, edge
 * handoff delays, and the incoming/outgoing links of one record. The module
 * carries no React and no DOM.
 */
import type { TrajectoryGraph, TrajectoryGraphEdge, TrajectoryGraphNode } from './trajectory-graph.ts'

/** Recorded time bounds of the windowed graph. */
export interface FlowSpan {
  readonly start: number
  readonly end: number
  readonly span: number
  /** Timed records inside the bounds. */
  readonly count: number
}

/** One edge read from either endpoint, with its handoff delay when recorded. */
export interface FlowLink {
  readonly edge: TrajectoryGraphEdge
  readonly other: TrajectoryGraphNode
  readonly handoffMs?: number
}

/**
 * Recorded bounds over nodes with a positive timestamp.
 * @param nodes - windowed records in ledger order.
 * @returns the earliest/latest recorded time and their span, or null without timed records.
 */
export function flowSpanOf(nodes: readonly TrajectoryGraphNode[]): FlowSpan | null {
  let start = Number.POSITIVE_INFINITY
  let end = Number.NEGATIVE_INFINITY
  let count = 0
  for (const node of nodes) {
    if (node.time <= 0) continue
    start = Math.min(start, node.time)
    end = Math.max(end, node.time)
    count += 1
  }
  if (count === 0) return null
  return { start, end, span: Math.max(0, end - start), count }
}

/**
 * Recorded wall time of one record, when it took measurable time.
 * @param node - one graph record.
 * @returns milliseconds, or undefined for an instantaneous or unrecorded record.
 */
export function recordedDurationOf(node: TrajectoryGraphNode): number | undefined {
  return node.durationMs !== undefined && node.durationMs > 0 ? node.durationMs : undefined
}

/**
 * Delay between the source finishing and the target arriving.
 * @param source - the record that hands data over.
 * @param target - the record that receives it.
 * @returns non-negative milliseconds, or undefined when either timestamp is unrecorded.
 */
export function handoffMsOf(
  source: TrajectoryGraphNode,
  target: TrajectoryGraphNode,
): number | undefined {
  if (source.time <= 0 || target.time <= 0) return undefined
  const sourceEnd = source.time + (recordedDurationOf(source) ?? 0)
  return Math.max(0, target.time - sourceEnd)
}

/**
 * Incoming chain-of-data edges of one record.
 * @param graph - the windowed graph.
 * @param nodeId - the receiving record id.
 * @returns incoming links in graph edge order.
 */
export function incomingFlowOf(graph: TrajectoryGraph, nodeId: string): readonly FlowLink[] {
  const byId = new Map(graph.nodes.map(node => [node.id, node]))
  const target = byId.get(nodeId)
  if (target === undefined) return []
  const links: FlowLink[] = []
  for (const edge of graph.edges) {
    if (edge.to !== nodeId) continue
    const other = byId.get(edge.from)
    if (other === undefined) continue
    const handoffMs = handoffMsOf(other, target)
    links.push(handoffMs === undefined ? { edge, other } : { edge, other, handoffMs })
  }
  return links
}

/**
 * Outgoing chain-of-data edges of one record.
 * @param graph - the windowed graph.
 * @param nodeId - the source record id.
 * @returns outgoing links in graph edge order.
 */
export function outgoingFlowOf(graph: TrajectoryGraph, nodeId: string): readonly FlowLink[] {
  const byId = new Map(graph.nodes.map(node => [node.id, node]))
  const source = byId.get(nodeId)
  if (source === undefined) return []
  const links: FlowLink[] = []
  for (const edge of graph.edges) {
    if (edge.from !== nodeId) continue
    const other = byId.get(edge.to)
    if (other === undefined) continue
    const handoffMs = handoffMsOf(source, other)
    links.push(handoffMs === undefined ? { edge, other } : { edge, other, handoffMs })
  }
  return links
}

/**
 * Position of one timestamp inside the recorded bounds, as a 0..100 percentage.
 * @param time - epoch milliseconds.
 * @param span - recorded bounds.
 * @returns the clamped percentage along the rail.
 */
export function nodeOffsetPercent(time: number, span: FlowSpan): number {
  if (span.span <= 0) return 0
  const raw = ((time - span.start) / span.span) * 100
  return Math.min(100, Math.max(0, raw))
}
