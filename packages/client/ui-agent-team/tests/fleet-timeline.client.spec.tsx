// @vitest-environment jsdom
/** Fleet timeline: additions chart, ledger switching, pinning, waves, and agent selection. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@qilin-agent/client-test-runtime'
import type { SessionId } from '@qilin-agent/session/types'
import { FleetTimeline } from '../src/client/FleetTimeline.tsx'
import type { CollaborationEvent, SquadAgent } from '../src/client/squad-model.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
const t = makeTranslate(en)

const LEAD = 'lead' as SessionId
const A = 'a' as SessionId
const B = 'b' as SessionId

function agent(id: SessionId, label: string, extra: Partial<SquadAgent> = {}): SquadAgent {
  return {
    id, label, depth: 1, family: 1, ordinal: 1, activity: 'idle',
    isCurrent: false, isLead: false, ...extra,
  }
}

function activity(buckets: readonly [number, number][]) {
  return { bucketMs: 60_000, buckets: buckets.map(([start, addedTokens]) => ({ start, addedTokens })) }
}

function agents(): SquadAgent[] {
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

function eventTargets(list: readonly SquadAgent[]): CollaborationEvent[] {
  return [
    { id: 'delegation:a', time: 10_000, kind: 'delegation', senderLabel: 'lead', target: list[1]! },
    { id: 'delegation:b', time: 130_000, kind: 'delegation', senderLabel: 'lead', target: list[2]! },
  ]
}

function props(overrides: Partial<Parameters<typeof FleetTimeline>[0]> = {}): Parameters<typeof FleetTimeline>[0] {
  const list = agents()
  return {
    agents: list,
    events: eventTargets(list),
    selectedAgentId: null,
    onSelectAgent: vi.fn(),
    t,
    ...overrides,
  }
}

function mockPlot() {
  const plot = screen.getByRole('group', { name: en['fleet.increment.chartAria'] })
  vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 300, bottom: 160, width: 300, height: 160, toJSON: () => ({}),
  } as DOMRect)
  return plot
}

describe('FleetTimeline', () => {
  it('renders the titled band, chart summaries, and cumulative ledger', () => {
    render(<FleetTimeline {...props()} />)
    expect(screen.getByRole('heading', { level: 3, name: en['fleet.increment.title'] })).toBeTruthy()
    expect(screen.getByText('+150')).toBeTruthy()
    expect(screen.getByText('+140')).toBeTruthy()
    expect(screen.getByText('3 steps · peak 100')).toBeTruthy()
    expect(screen.getByText('2 agents · 7 steps')).toBeTruthy()
    expect(screen.getByText('3 agents · 10 steps')).toBeTruthy()
    expect(screen.getByText(en['fleet.increment.ledgerFull'])).toBeTruthy()
    expect(screen.getByText(en['fleet.increment.tagTotal'])).toBeTruthy()
    expect(screen.getByText(en['fleet.increment.captionFull'])).toBeTruthy()
    expect(screen.getByText('750')).toBeTruthy()
    const rows = Array.from(document.querySelectorAll('[data-fleet-ledger-row]'))
    expect(rows.map(row => row.getAttribute('data-fleet-ledger-row'))).toEqual([LEAD, A, B])
    expect(rows[0]?.textContent).toContain('Current agent')
    expect(rows[0]?.textContent).toContain('500')
    expect(rows[1]?.textContent).toContain('alpha')
    expect(rows[1]?.textContent).toContain('200')
    expect(rows[2]?.textContent).toContain('50')
    expect(document.querySelector('[data-fleet-row-current]')?.getAttribute('data-fleet-ledger-row')).toBe(LEAD)
  })

  it('switches the ledger on hover and pins a bucket until Escape', () => {
    render(<FleetTimeline {...props()} />)
    const plot = mockPlot()
    fireEvent.pointerMove(plot, { clientX: 150 })
    expect(screen.getByText(en['fleet.increment.ledgerMinute'])).toBeTruthy()
    expect(screen.getByText(en['fleet.increment.tagMinute'])).toBeTruthy()
    expect(screen.getByText(en['fleet.increment.captionMinute'])).toBeTruthy()
    expect(screen.getByText('120')).toBeTruthy()
    const rows = Array.from(document.querySelectorAll('[data-fleet-ledger-row]'))
    expect(rows.map(row => row.getAttribute('data-fleet-ledger-row'))).toEqual([A, LEAD, B])
    expect(rows[0]?.textContent).toContain('70')
    expect(rows[1]?.textContent).toContain('50')
    fireEvent.pointerLeave(plot)
    expect(screen.getByText(en['fleet.increment.ledgerFull'])).toBeTruthy()
    fireEvent.click(plot, { clientX: 150 })
    expect(screen.getByText(en['fleet.increment.pinned'])).toBeTruthy()
    fireEvent.pointerLeave(plot)
    expect(screen.getByText(en['fleet.increment.ledgerMinute'])).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByText(en['fleet.increment.ledgerFull'])).toBeTruthy()
    fireEvent.pointerMove(plot, { clientX: 150 })
    fireEvent.click(plot, { clientX: 150 })
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(screen.getByText(en['fleet.increment.ledgerMinute'])).toBeTruthy()
    fireEvent.click(plot, { clientX: 150 })
    fireEvent.pointerLeave(plot)
    expect(screen.getByText(en['fleet.increment.ledgerFull'])).toBeTruthy()
  })

  it('renders delegation flags and selects waves and ledger agents', () => {
    const onSelectAgent = vi.fn()
    render(<FleetTimeline {...props({ onSelectAgent })} />)
    expect(document.querySelectorAll('[data-fleet-flag]').length).toBe(2)
    const wave = screen.getByRole('button', { name: 'Wave 01' })
    fireEvent.click(wave)
    expect(wave.getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[data-fleet-ledger-row="a"]')?.hasAttribute('data-fleet-row-wave')).toBe(true)
    expect(document.querySelector('[data-fleet-ledger-row="b"]')?.hasAttribute('data-fleet-row-wave')).toBe(false)
    fireEvent.click(wave)
    expect(wave.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(document.querySelector('[data-fleet-ledger-row="a"]') as HTMLElement)
    expect(onSelectAgent).toHaveBeenCalledWith(A)
    fireEvent.click(document.querySelector('[data-fleet-ledger-row="lead"]') as HTMLElement)
    expect(onSelectAgent).toHaveBeenLastCalledWith(LEAD)
  })

  it('honours the selected agent and shows an empty state without activity', () => {
    const selected = props({ selectedAgentId: A })
    render(<FleetTimeline {...selected} />)
    expect(document.querySelector('[data-fleet-ledger-row="a"]')?.getAttribute('aria-pressed')).toBe('true')
    cleanup()
    const list = agents().map((item) => {
      const { contextActivity, ...rest } = item
      void contextActivity
      return rest
    })
    render(<FleetTimeline {...props({ agents: list, events: [] })} />)
    expect(screen.getByText(en['fleet.increment.empty'])).toBeTruthy()
  })

  it('ignores pointer positions outside a measurable plot', () => {
    render(<FleetTimeline {...props()} />)
    const plot = screen.getByRole('group', { name: en['fleet.increment.chartAria'] })
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}),
    } as DOMRect)
    fireEvent.pointerMove(plot, { clientX: 100 })
    fireEvent.click(plot, { clientX: 100 })
    expect(screen.getByText(en['fleet.increment.ledgerFull'])).toBeTruthy()
  })
})
