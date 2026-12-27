// @vitest-environment jsdom
/** Event Inspection: counters, kind tabs, search, agent filter, rows, and the detail panel actions. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@qilin-agent/client-test-runtime'
import type { SessionId } from '@qilin-agent/session/types'
import { PulseEvents } from '../src/client/PulseEvents.tsx'
import type { CollaborationEvent, SquadAgent } from '../src/client/squad-model.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)
const t = makeTranslate(en)

const SESSION = 'lead' as SessionId
const A = 'a' as SessionId
const B = 'b' as SessionId

function agent(id: SessionId, label: string, extra: Partial<SquadAgent> = {}): SquadAgent {
  return { id, label, depth: 1, family: 1, ordinal: 1, activity: 'idle', isCurrent: false, isLead: false, ...extra }
}

const LEAD_AGENT = agent(SESSION, 'lead', { isLead: true, depth: 0, family: -1, ordinal: 0, activity: 'running', isCurrent: true })
const A_AGENT = agent(A, 'alpha', { parentId: SESSION, ordinal: 1, activity: 'running', family: 1 })
const B_AGENT = agent(B, 'beta', { parentId: SESSION, ordinal: 2, activity: 'done', family: 2 })
const AGENTS = [LEAD_AGENT, A_AGENT, B_AGENT] as const

const EVENTS: CollaborationEvent[] = [
  { id: 'delegation:a', time: 1_000, kind: 'delegation', senderLabel: 'lead', target: A_AGENT },
  { id: 'delegation:b', time: 1_500, kind: 'delegation', senderLabel: 'lead', target: B_AGENT },
  { id: 'message:m1', time: 2_000, kind: 'message', senderLabel: 'alpha', target: LEAD_AGENT, text: 'review done', messageKind: 'team-message' },
  { id: 'message:m2', time: 3_000, kind: 'message', senderLabel: 'ghost', target: B_AGENT, text: 'hello there', messageKind: 'agent-message' },
]

function props(overrides: Partial<Parameters<typeof PulseEvents>[0]> = {}): Parameters<typeof PulseEvents>[0] {
  return {
    sessionId: SESSION,
    agents: AGENTS,
    events: EVENTS,
    selectedAgentId: null,
    onSelectAgent: vi.fn(),
    selectedEventId: null,
    onSelectEvent: vi.fn(),
    openAgent: vi.fn(),
    openTeammate: vi.fn(),
    t,
    ...overrides,
  }
}

function eventRow(id: string): HTMLElement {
  return document.querySelector(`[data-pulse-event="${id}"]`) as HTMLElement
}

describe('PulseEvents', () => {
  it('shows counters, tabs, and every event row', () => {
    render(<PulseEvents {...props()} />)
    expect(screen.getByRole('heading', { name: en['squad.events.title'] })).toBeTruthy()
    expect(screen.getByText('Showing 4 / 4')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'All 4' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Messages 1' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Team messages 1' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Delegations 2' })).toBeTruthy()
    expect(document.querySelectorAll('[data-pulse-event]')).toHaveLength(4)
    expect(eventRow('message:m1').textContent).toContain('review done')
    expect(eventRow('delegation:a').textContent).toContain('lead delegated to alpha')
  })

  it('filters by kind tab, search text, and selected agent', () => {
    const { rerender } = render(<PulseEvents {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Delegations 2' }))
    expect(document.querySelectorAll('[data-pulse-event]')).toHaveLength(2)
    expect(screen.getByText('Showing 2 / 4')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Messages 1' }))
    expect(Array.from(document.querySelectorAll('[data-pulse-event]')).map(node => node.getAttribute('data-pulse-event'))).toEqual(['message:m2'])
    fireEvent.click(screen.getByRole('button', { name: 'All 4' }))
    fireEvent.click(screen.getByRole('button', { name: 'Team messages 1' }))
    expect(Array.from(document.querySelectorAll('[data-pulse-event]')).map(node => node.getAttribute('data-pulse-event'))).toEqual(['message:m1'])
    fireEvent.click(screen.getByRole('button', { name: 'All 4' }))
    fireEvent.change(screen.getByRole('searchbox', { name: en['squad.events.search'] }), { target: { value: 'hello' } })
    expect(Array.from(document.querySelectorAll('[data-pulse-event]')).map(node => node.getAttribute('data-pulse-event'))).toEqual(['message:m2'])
    fireEvent.change(screen.getByRole('searchbox', { name: en['squad.events.search'] }), { target: { value: 'zzz' } })
    expect(screen.getByText(en['squad.events.noMatch'])).toBeTruthy()
    expect(rerender).toBeDefined()
    cleanup()
    render(<PulseEvents {...props({ selectedAgentId: B })} />)
    expect(screen.getByText('Showing 2 / 4')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Clear the beta filter' })).toBeTruthy()
  })

  it('clears the selected agent filter and shows the empty timeline copy without events', () => {
    const onSelectAgent = vi.fn()
    const { rerender } = render(<PulseEvents {...props({ selectedAgentId: B, onSelectAgent })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Clear the beta filter' }))
    expect(onSelectAgent).toHaveBeenCalledWith(null)
    rerender(<PulseEvents {...props({ events: [] })} />)
    expect(screen.getByText(en['squad.timeline.empty'])).toBeTruthy()
    expect(screen.getByText('Showing 0 / 0')).toBeTruthy()
  })

  it('selects a row and closes it when pressed again', () => {
    const onSelectEvent = vi.fn()
    render(<PulseEvents {...props({ onSelectEvent, selectedEventId: 'message:m1' })} />)
    const row = eventRow('message:m1')
    expect(row.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(row)
    expect(onSelectEvent).toHaveBeenCalledWith(null)
    fireEvent.click(eventRow('message:m2'))
    expect(onSelectEvent).toHaveBeenCalledWith(expect.objectContaining({ id: 'message:m2' }))
  })

  it('shows the message detail with both participants and closes it', () => {
    const onSelectEvent = vi.fn()
    render(<PulseEvents {...props({ onSelectEvent, selectedEventId: 'message:m1' })} />)
    const detail = document.querySelector('[data-pulse-event-detail]') as HTMLElement
    expect(detail).not.toBeNull()
    expect(detail.textContent).toContain('alpha')
    expect(detail.textContent).toContain('lead')
    expect(detail.textContent).toContain('review done')
    expect(detail.textContent).toContain('Sender')
    fireEvent.click(screen.getByRole('button', { name: en['squad.events.closeDetail'] }))
    expect(onSelectEvent).toHaveBeenCalledWith(null)
  })

  it('filters from the detail to a teammate and opens their conversation', () => {
    const onSelectAgent = vi.fn()
    const openTeammate = vi.fn()
    const openAgent = vi.fn()
    render(<PulseEvents {...props({ selectedEventId: 'delegation:a', onSelectAgent, openTeammate, openAgent })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Filter to alpha' }))
    expect(onSelectAgent).toHaveBeenCalledWith(A)
    fireEvent.click(screen.getByRole('button', { name: en['squad.events.openAgent'] }))
    expect(openTeammate).toHaveBeenCalledWith(SESSION, A)
    cleanup()
    render(<PulseEvents {...props({ selectedEventId: 'message:m1', openAgent, openTeammate })} />)
    fireEvent.click(screen.getByRole('button', { name: en['squad.events.openAgent'] }))
    expect(openAgent).toHaveBeenLastCalledWith(SESSION)
    cleanup()
    render(<PulseEvents {...props({ selectedEventId: 'delegation:b', openAgent })} />)
    const detail = document.querySelector('[data-pulse-event-detail]') as HTMLElement
    expect(detail.textContent).toContain('lead delegated to beta')
    expect(detail.textContent).toContain('beta')
  })

  it('renders the delegation detail with a sender that is not a family member', () => {
    const outcast: CollaborationEvent = { id: 'message:z', time: 500, kind: 'message', senderLabel: 'stranger', target: A_AGENT, text: 'hi', messageKind: 'agent-message' }
    render(<PulseEvents {...props({ events: [outcast], selectedEventId: 'message:z' })} />)
    const row = eventRow('message:z')
    expect(row.textContent).toContain('stranger')
    const detail = document.querySelector('[data-pulse-event-detail]') as HTMLElement
    expect(detail.textContent).toContain('stranger')
    expect(detail.textContent).toContain('hi')
  })

  it('resolves the roster lead name as the sender of a team message', () => {
    const lead: CollaborationEvent = {
      id: 'message:team', time: 2_500, kind: 'message', senderLabel: 'lead', target: B_AGENT,
      text: 'clean up the plan', messageKind: 'team-message',
    }
    render(<PulseEvents {...props({ events: [lead], selectedEventId: 'message:team' })} />)
    const row = eventRow('message:team')
    expect(row.textContent).toContain('L')
    expect(row.textContent).not.toContain('?')
    const detail = document.querySelector('[data-pulse-event-detail]') as HTMLElement
    expect(detail.textContent).toContain('lead')
    expect(detail.textContent).toContain('clean up the plan')
  })

  it('keeps the detail closed for an unknown selected event id', () => {
    render(<PulseEvents {...props({ selectedEventId: 'missing' })} />)
    expect(document.querySelector('[data-pulse-event-detail]')).toBeNull()
  })

  it('reveals a lane-selected event by clearing hiding filters and scrolling its row', () => {
    const scrollIntoView = vi.fn()
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, writable: true, value: scrollIntoView })
    try {
      const onSelectAgent = vi.fn()
      const revealEvent = { id: 'message:m1' }
      const { rerender } = render(<PulseEvents {...props({ selectedAgentId: B, onSelectAgent })} />)
      fireEvent.click(screen.getByRole('button', { name: 'Delegations 2' }))
      fireEvent.change(screen.getByRole('searchbox', { name: en['squad.events.search'] }), { target: { value: 'hello' } })
      expect(eventRow('message:m1')).toBeNull()
      rerender(<PulseEvents {...props({
        selectedAgentId: B, onSelectAgent, selectedEventId: 'message:m1', revealEvent,
      })} />)
      expect(onSelectAgent).toHaveBeenCalledWith(null)
      rerender(<PulseEvents {...props({
        selectedAgentId: null, onSelectAgent, selectedEventId: 'message:m1', revealEvent,
      })} />)
      expect(eventRow('message:m1')).not.toBeNull()
      expect(screen.getByRole('button', { name: 'All 4' }).getAttribute('aria-pressed')).toBe('true')
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' })
      expect(scrollIntoView.mock.instances.at(-1)).toBe(eventRow('message:m1'))
      scrollIntoView.mockClear()
      rerender(<PulseEvents {...props({
        selectedAgentId: null, onSelectAgent, selectedEventId: 'message:m1', revealEvent,
      })} />)
      expect(scrollIntoView).not.toHaveBeenCalled()
    } finally {
      if (descriptor === undefined) Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
      else Object.defineProperty(Element.prototype, 'scrollIntoView', descriptor)
    }
  })
})
