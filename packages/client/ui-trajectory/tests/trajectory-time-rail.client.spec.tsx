// @vitest-environment jsdom
/** The record timing overview: bounds, bars/markers, selection state, and jumping. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TrajectoryGraphNode } from '../src/client/trajectory-graph.ts'
import { TrajectoryTimeRail } from '../src/client/TrajectoryTimeRail.tsx'
import { clockLabel } from '../src/client/trajectory-format.ts'
import { t } from './locale.client.ts'

afterEach(cleanup)

function node(id: string, time: number, extra: Partial<TrajectoryGraphNode> = {}): TrajectoryGraphNode {
  return {
    id, kind: 'tool', lane: 'tool', status: 'complete', seq: 1, time, turn: 1, step: 1,
    label: id, live: false, ...extra,
  }
}

describe('TrajectoryTimeRail', () => {
  const nodes = [
    node('u', 10_000, { kind: 'user', lane: 'input', label: 'Ask' }),
    node('r', 10_500, { kind: 'request', lane: 'model', label: 'Model request', durationMs: 2500 }),
    node('t', 13_000, { kind: 'tool', lane: 'tool', label: 'bash', durationMs: 0 }),
    node('x', 0, { label: 'untimed' }),
  ]

  it('renders range, elapsed total, and one control per timed record', () => {
    const { container } = render(<TrajectoryTimeRail nodes={nodes} selectedId="r" onSelect={vi.fn()} t={t} />)
    expect(screen.getByRole('group', { name: t('graph.timing.rail') })).toBeTruthy()
    expect(screen.getByText(t('graph.timing.title'))).toBeTruthy()
    expect(screen.getByText('Record timing')).toBeTruthy()
    expect(screen.getByText('3.0 s elapsed')).toBeTruthy()
    expect(container.querySelectorAll('[data-flow-marker]')).toHaveLength(3)
    expect(container.querySelector('[data-flow-marker="x"]')).toBeNull()
    // Start marker sits at the left edge, the timed request spans a quarter of the axis.
    const ask = container.querySelector('[data-flow-marker="u"]') as HTMLElement
    expect(ask.style.left).toBe('0%')
    expect(ask.getAttribute('data-lane')).toBe('input')
    expect(ask.getAttribute('aria-label')).toBe(`Jump to Ask · ${clockLabel(10_000)}`)
    const request = container.querySelector('[data-flow-marker="r"]') as HTMLElement
    expect(request.style.left).toBe('16.666666666666664%')
    expect(request.style.width).toBe('83.33333333333334%')
    expect(request.getAttribute('aria-pressed')).toBe('true')
    expect(request.getAttribute('aria-label')).toBe(`Jump to Model request · ${clockLabel(10_500)} · 2.5 s`)
    // A zero-duration record is a point marker, not a bar.
    const tool = container.querySelector('[data-flow-marker="t"]') as HTMLElement
    expect(tool.style.width).toBe('')
    expect(tool.getAttribute('data-lane')).toBe('tool')
  })

  it('selects the clicked record', () => {
    const onSelect = vi.fn()
    const { container } = render(<TrajectoryTimeRail nodes={nodes} selectedId={null} onSelect={onSelect} t={t} />)
    fireEvent.click(container.querySelector('[data-flow-marker="t"]') as HTMLElement)
    expect(onSelect).toHaveBeenCalledWith('t')
    expect(container.querySelector('[data-flow-marker="t"]')?.getAttribute('aria-pressed')).toBe('false')
  })

  it('renders nothing without a positive recorded span', () => {
    const empty = render(<TrajectoryTimeRail nodes={[]} selectedId={null} onSelect={vi.fn()} t={t} />)
    expect(empty.container.firstChild).toBeNull()
    cleanup()
    const single = render(<TrajectoryTimeRail nodes={[node('only', 1000)]} selectedId={null} onSelect={vi.fn()} t={t} />)
    expect(single.container.firstChild).toBeNull()
    cleanup()
    const untimed = render(<TrajectoryTimeRail nodes={[node('a', 0)]} selectedId={null} onSelect={vi.fn()} t={t} />)
    expect(untimed.container.firstChild).toBeNull()
  })
})
