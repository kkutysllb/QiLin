// @vitest-environment jsdom
/** Chart primitives: rings, bars, and the stacked-bar timeline in absolute and delta modes. */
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
  it('draws stacked columns with bounded heights and reports hover and selection', () => {
    const second = point({ startSeq: 2, turn: 1, step: 2, inputTokens: 150, delta: 50, buckets: [{ category: 'system', tokens: 60 }, { category: 'injected', tokens: 90 }] })
    const onSelect = vi.fn()
    const { container } = render(<TimelineChart points={[point(), second]} mode="absolute" t={t} selectedSeq={2} onSelect={onSelect} />)
    expect(screen.getByRole('group', { name: en['timeline.aria'] })).toBeTruthy()
    expect(screen.getByText('Turn 1 · Step 2')).toBeTruthy()
    const columns = container.querySelectorAll('button[data-start-seq]')
    expect(columns).toHaveLength(2)
    for (const column of columns) {
      const stack = column.querySelector('span[style]') as HTMLElement
      expect(Number.parseFloat(stack.style.height)).toBeLessThanOrEqual(100)
    }
    const column = container.querySelector('button[data-start-seq="1"]') as Element
    fireEvent.mouseEnter(column)
    expect(screen.getByText('Turn 1 · Step 1')).toBeTruthy()
    fireEvent.focus(column)
    fireEvent.click(column)
    fireEvent.mouseLeave(column)
    fireEvent.blur(column)
    expect(onSelect).toHaveBeenCalledWith(1)
  })

  it('keeps a request whose estimated buckets dwarf its reported input inside the plot', () => {
    const huge = point({
      startSeq: 2, turn: 1, step: 2, inputTokens: 1, delta: 1,
      buckets: [{ category: 'system', tokens: 500_000 }, { category: 'toolCalls', tokens: 120_000 }],
    })
    const { container } = render(<TimelineChart points={[point(), huge]} mode="absolute" t={t} selectedSeq={2} />)
    for (const stack of container.querySelectorAll('span[class*="barStack"]')) {
      expect(Number.parseFloat((stack as HTMLElement).style.height)).toBeLessThanOrEqual(100)
    }
    expect(container.querySelectorAll('button[data-start-seq]')).toHaveLength(2)
  })

  it('renders a single point and clamps a mismatched selection', () => {
    const { container } = render(<TimelineChart points={[point()]} mode="absolute" t={t} selectedSeq={999} />)
    expect(container.querySelectorAll('button[data-start-seq]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-category]').length).toBe(2)
    expect(screen.getByText('Turn 1 · Step 1')).toBeTruthy()
  })

  it('labels compaction and turn-less points and handles no selection', () => {
    const compaction = point({ startSeq: 1, purpose: 'compaction', turn: null, step: 0, delta: 0 })
    const anonymous = point({ startSeq: 2, turn: null, step: 0, inputTokens: 120, delta: 120 })
    const { rerender } = render(<TimelineChart points={[compaction, anonymous]} mode="delta" t={t} selectedSeq={1} />)
    expect(screen.getAllByText(en['timeline.compaction']).length).toBeGreaterThanOrEqual(1)
    rerender(<TimelineChart points={[compaction, anonymous]} mode="delta" t={t} selectedSeq={2} />)
    expect(screen.getByText('Request 2')).toBeTruthy()
    rerender(<TimelineChart points={[compaction]} mode="delta" t={t} selectedSeq={null} />)
    expect(screen.getAllByText(en['timeline.compaction']).length).toBeGreaterThanOrEqual(1)
  })

  it('draws positive, negative, and zero delta columns with turn labels', () => {
    const points = [
      point({ startSeq: 1, turn: 1, step: 1, delta: 0, buckets: [{ category: 'system', tokens: 100 }] }),
      point({ startSeq: 2, turn: 1, step: 2, delta: 80, inputTokens: 180, buckets: [{ category: 'system', tokens: 100 }, { category: 'injected', tokens: 80 }] }),
      point({ startSeq: 3, turn: 1, step: 3, delta: -30, inputTokens: 150, buckets: [{ category: 'system', tokens: 70 }, { category: 'injected', tokens: 80 }] }),
      point({ startSeq: 4, turn: 2, step: 1, delta: 40, inputTokens: 190, buckets: [{ category: 'system', tokens: 70 }, { category: 'injected', tokens: 80 }, { category: 'user', tokens: 40 }] }),
    ]
    const { container, rerender } = render(<TimelineChart points={points} mode="delta" t={t} selectedSeq={2} />)
    expect(screen.getByText('Turn 1')).toBeTruthy()
    expect(screen.getByTitle('Turn 1 · 3 steps')).toBeTruthy()
    expect(screen.getByText('#2')).toBeTruthy()
    expect(container.querySelectorAll('[data-category]').length).toBeGreaterThanOrEqual(2)
    const upStack = container.querySelector('span[class*="barStackUp"]') as HTMLElement
    expect(Number.parseFloat(upStack.style.height)).toBeLessThanOrEqual(50)
    rerender(<TimelineChart points={[point({ delta: 40 })]} mode="delta" t={t} selectedSeq={1} />)
    expect(container.querySelectorAll('button[data-start-seq]')).toHaveLength(1)
  })
})
