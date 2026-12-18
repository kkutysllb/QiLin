// @vitest-environment jsdom
/** Chart primitives: rings, bars, timeline absolute/delta modes, and pointer selection. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@qilin-agent/client-test-runtime'
import { DonutChart, StackedBar, TimelineChart } from '../src/client/ContextCharts.tsx'
import type { ContextTimelinePoint } from '../src/client/context-model.ts'
import { en } from '../src/client/locales.ts'

const t = makeTranslate(en)

afterEach(cleanup)

function point(overrides: Partial<ContextTimelinePoint> = {}): ContextTimelinePoint {
  return {
    startSeq: 1, turn: 1, step: 1, purpose: 'assistant', startedAt: 1000,
    inputTokens: 100, outputTokens: 10, delta: 100,
    buckets: [{ category: 'system', tokens: 60 }, { category: 'user', tokens: 40 }],
    model: 'm',
    ...overrides,
  }
}

describe('ring and bar primitives', () => {
  it('renders a donut with positive segments and an empty track without them', () => {
    const { rerender } = render(
      <DonutChart segments={[{ key: 'a', value: 3, tone: undefined }, { key: 'b', value: 1, tone: undefined }]} total={4} centerValue="4" centerLabel="Total" ariaLabel="ring" />,
    )
    expect(screen.getByRole('img', { name: 'ring' })).toBeTruthy()
    rerender(<DonutChart segments={[]} total={0} centerValue="0" centerLabel="Total" ariaLabel="ring" />)
    expect(screen.getByRole('img', { name: 'ring' })).toBeTruthy()
  })

  it('renders stacked bars with and without positive values', () => {
    const { container } = render(<StackedBar segments={[{ key: 'a', value: 2, tone: 'x' }, { key: 'b', value: 0, tone: 'y' }]} ariaLabel="bar" />)
    expect(screen.getByRole('img', { name: 'bar' })).toBeTruthy()
    expect(container.querySelectorAll('[data-category]').length).toBe(1)
    cleanup()
    const empty = render(<StackedBar segments={[{ key: 'a', value: 0, tone: 'x' }]} ariaLabel="bar" />)
    expect(empty.container.querySelectorAll('[data-category]').length).toBe(0)
  })
})

describe('TimelineChart', () => {
  it('draws a multi-point absolute overview and reports hover and selection', () => {
    const second = point({ startSeq: 2, turn: 1, step: 2, inputTokens: 150, delta: 50, buckets: [{ category: 'system', tokens: 60 }, { category: 'injected', tokens: 90 }] })
    const onSelect = vi.fn()
    const { container } = render(<TimelineChart points={[point(), second]} mode="absolute" t={t} selectedSeq={2} onSelect={onSelect} />)
    expect(screen.getByRole('img', { name: en['timeline.aria'] })).toBeTruthy()
    expect(container.querySelectorAll('path[data-category]').length).toBeGreaterThan(0)
    expect(screen.getByText('Turn 1 · Step 2')).toBeTruthy()
    const column = container.querySelector('[data-start-seq="1"]') as Element
    fireEvent.mouseEnter(column)
    expect(screen.getByText('Turn 1 · Step 1')).toBeTruthy()
    fireEvent.click(column)
    fireEvent.mouseLeave(column)
    expect(onSelect).toHaveBeenCalledWith(1)
  })

  it('draws a single-point absolute overview without a selection match', () => {
    const { container } = render(<TimelineChart points={[point()]} mode="absolute" t={t} selectedSeq={999} />)
    expect(container.querySelectorAll('rect[data-category]').length).toBe(2)
    expect(screen.getByText('Turn 1 · Step 1')).toBeTruthy()
  })

  it('labels compaction and turn-less points and handles no selection', () => {
    const compaction = point({ startSeq: 1, purpose: 'compaction', turn: null, step: 0, delta: 0 })
    const anonymous = point({ startSeq: 2, turn: null, step: 0, inputTokens: 120, delta: 120 })
    const { rerender } = render(<TimelineChart points={[compaction, anonymous]} mode="delta" t={t} selectedSeq={1} />)
    expect(screen.getByText(en['timeline.compaction'])).toBeTruthy()
    rerender(<TimelineChart points={[compaction, anonymous]} mode="delta" t={t} selectedSeq={2} />)
    expect(screen.getByText('Request 2')).toBeTruthy()
    rerender(<TimelineChart points={[compaction]} mode="delta" t={t} selectedSeq={null} />)
    expect(screen.getByText(en['timeline.compaction'])).toBeTruthy()
  })

  it('draws positive, negative, and zero delta bars', () => {
    const points = [
      point({ startSeq: 1, delta: 0 }),
      point({ startSeq: 2, delta: 80, inputTokens: 180 }),
      point({ startSeq: 3, delta: -30, inputTokens: 150 }),
    ]
    const { container, rerender } = render(<TimelineChart points={points} mode="delta" t={t} selectedSeq={2} />)
    expect(container.querySelectorAll('[class*="deltaBarPositive"], [class*="deltaBarNegative"]').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByRole('img', { name: en['timeline.aria'] })).toBeTruthy()
    rerender(<TimelineChart points={[point({ delta: 40 })]} mode="delta" t={t} selectedSeq={1} />)
    expect(container.querySelectorAll('[class*="deltaBarPositive"]').length).toBe(1)
  })
})
