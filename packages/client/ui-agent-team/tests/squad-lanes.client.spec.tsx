// @vitest-environment jsdom
/** Cross-Agent Collaboration lanes: labels, event points, delegation lines, task chips, filters, and ordering. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@qilin-agent/client-test-runtime'
import type { SessionId } from '@qilin-agent/session/types'
import type { TeamTaskId, TeamTaskView as TeamTask } from '@qilin-agent/agent-team/client'
import { SquadLanes } from '../src/client/SquadLanes.tsx'
import type { CollaborationEvent, SquadAgent } from '../src/client/squad-model.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)
const t = makeTranslate(en)

const LEAD = 'lead' as SessionId
const A = 'a' as SessionId
const B = 'b' as SessionId
const Q = 'quiet' as SessionId
const T1 = 'task-1' as TeamTaskId

function agent(id: SessionId, label: string, extra: Partial<SquadAgent> = {}): SquadAgent {
  return { id, label, depth: 1, family: 1, ordinal: 1, activity: 'idle', isCurrent: false, isLead: false, ...extra }
}

const LEAD_AGENT = agent(LEAD, 'lead', { isLead: true, depth: 0, family: -1, ordinal: 0, activity: 'running', isCurrent: true, model: 'm-1', tokens: 1500, durationMs: 65_000, totals: { turns: 2, steps: 7, activeMs: 65_000 } as never })
const A_AGENT = agent(A, 'alpha', { parentId: LEAD, ordinal: 1, activity: 'running', family: 1, tokens: 2400 })
const B_AGENT = agent(B, 'beta', { parentId: LEAD, ordinal: 2, activity: 'done', family: 2 })
const Q_AGENT = agent(Q, 'quiet', { parentId: B, ordinal: 1, depth: 2, family: 2 })
const AGENTS = [LEAD_AGENT, A_AGENT, B_AGENT, Q_AGENT] as const

const task = (overrides: Partial<TeamTask> = {}): TeamTask => ({
  id: T1, revision: 1, subject: 'Implement runtime', description: 'Build it', status: 'in_progress',
  ownerName: 'alpha', blockedBy: [], writeScopes: [], ready: true, writeScopeWarnings: [], ...overrides,
})

const EVENTS: CollaborationEvent[] = [
  { id: 'delegation:a', time: 1000, kind: 'delegation', senderLabel: 'lead', target: A_AGENT },
  { id: 'message:m1', time: 2000, kind: 'message', senderLabel: 'alpha', target: LEAD_AGENT, text: 'review done', messageKind: 'team-message' },
  { id: 'message:m2', time: 3000, kind: 'message', senderLabel: 'ghost', target: B_AGENT, text: 'hello there', messageKind: 'agent-message' },
  { id: 'delegation:b', time: 4000, kind: 'delegation', senderLabel: 'beta', target: B_AGENT },
]

function props(overrides: Partial<Parameters<typeof SquadLanes>[0]> = {}): Parameters<typeof SquadLanes>[0] {
  return {
    agents: AGENTS,
    events: EVENTS,
    tasks: [task()],
    hoveredOwner: undefined,
    selectedAgentId: null,
    onSelectAgent: vi.fn(),
    selectedEventId: null,
    onSelectEvent: vi.fn(),
    selectedTaskId: null,
    onSelectTask: vi.fn(),
    t,
    ...overrides,
  }
}

describe('SquadLanes', () => {
  it('renders each agent lane with its facts and event points', () => {
    render(<SquadLanes {...props()} />)
    expect(screen.getByText('4/4 records · 4 lanes')).toBeTruthy()
    const leadLane = document.querySelector('[data-squad-lane="lead"]') as HTMLElement
    expect(leadLane.textContent).toContain('lead')
    expect(leadLane.textContent).toContain('m-1')
    expect(leadLane.textContent).toContain('1.5k Token')
    expect(leadLane.textContent).toContain('0 tasks · 1 events')
    const alphaLane = document.querySelector('[data-squad-lane="a"]') as HTMLElement
    expect(alphaLane.textContent).toContain('alpha')
    expect(alphaLane.textContent).toContain('2.4k Token')
    const points = document.querySelectorAll('[data-event-key]')
    expect(points).toHaveLength(4)
    expect(document.querySelector('[data-squad-target="a"][data-record="delegation"]')).not.toBeNull()
    expect(document.querySelector('[data-squad-target="lead"][data-record="message"]')).not.toBeNull()
    expect(document.querySelector('[data-squad-target="b"][data-record="message"]')).not.toBeNull()
  })

  it('draws a delegation line only when both lanes are visible', () => {
    const { container } = render(<SquadLanes {...props()} />)
    expect(container.querySelectorAll('line[class*="arrow"]').length).toBeGreaterThanOrEqual(1)
    cleanup()
    const onlyLeadEdge = render(<SquadLanes {...props({ agents: [LEAD_AGENT, A_AGENT] })} />)
    expect(onlyLeadEdge.container.querySelectorAll('line[class*="arrow"]')).toHaveLength(2)
    cleanup()
    const hidden = render(<SquadLanes {...props({ agents: [A_AGENT, B_AGENT] })} />)
    expect(hidden.container.querySelectorAll('line[class*="arrow"]')).toHaveLength(0)
  })

  it('lays records out as node-step columns with source markers and arrows', () => {
    const { container } = render(<SquadLanes {...props()} />)
    const lefts = Array.from(container.querySelectorAll('[data-event-key]'))
      .map(node => (node as HTMLElement).style.left)
      .sort((left, right) => Number.parseFloat(left) - Number.parseFloat(right))
    expect(lefts).toEqual(['24px', '56px', '88px', '120px'])
    expect(container.querySelectorAll('[data-edge-key]')).toHaveLength(2)
    const sources = Array.from(container.querySelectorAll('[data-edge-source]'))
      .map(node => node.getAttribute('data-edge-source'))
      .sort()
    expect(sources).toEqual(['delegation:a', 'message:m1'])
  })

  it('announces event points with their clock and participants', () => {
    render(<SquadLanes {...props()} />)
    const delegation = document.querySelector('[data-event-key="delegation:a"]') as HTMLElement
    expect(delegation.getAttribute('aria-label')).toContain('lead delegated to alpha')
    const message = document.querySelector('[data-event-key="message:m1"]') as HTMLElement
    expect(message.getAttribute('aria-label')).toContain('alpha → lead · review done')
  })

  it('selects a lane from its label and clears it when selected again', () => {
    const onSelectAgent = vi.fn()
    render(<SquadLanes {...props({ onSelectAgent, selectedAgentId: A })} />)
    const alpha = document.querySelector('[data-squad-lane="a"]') as HTMLElement
    expect(alpha.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(alpha)
    expect(onSelectAgent).toHaveBeenCalledWith(null)
    fireEvent.click(document.querySelector('[data-squad-lane="lead"]') as HTMLElement)
    expect(onSelectAgent).toHaveBeenLastCalledWith(LEAD)
  })

  it('filters lanes to the selected agent neighborhood', () => {
    const onSelectAgent = vi.fn()
    render(<SquadLanes {...props({ selectedAgentId: A, onSelectAgent })} />)
    const lanes = Array.from(document.querySelectorAll('[data-squad-lane]')).map(node => node.getAttribute('data-squad-lane'))
    expect(lanes).toEqual([LEAD, A])
  })

  it('selects an event from its point and keeps track clicks selecting the lane', () => {
    const onSelectEvent = vi.fn()
    const onSelectAgent = vi.fn()
    const onSelectAgent2 = vi.fn()
    render(<SquadLanes {...props({ onSelectEvent, onSelectAgent, selectedEventId: 'message:m1' })} />)
    const point = document.querySelector('[data-event-key="message:m1"]') as HTMLElement
    expect(point.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(point)
    expect(onSelectEvent).toHaveBeenCalledWith(expect.objectContaining({ id: 'message:m1' }))
    expect(onSelectAgent).not.toHaveBeenCalled()
    const track = document.querySelector('[data-lane-track="a"]') as HTMLElement
    fireEvent.click(track)
    expect(onSelectAgent).toHaveBeenCalledWith(A)
    cleanup()
    render(<SquadLanes {...props({ onSelectEvent, onSelectAgent: onSelectAgent2, selectedAgentId: A })} />)
    fireEvent.click(document.querySelector('[data-lane-track="a"]') as HTMLElement)
    expect(onSelectAgent2).toHaveBeenCalledWith(null)
  })

  it('toggles the task chip and shows hovered lane state', () => {
    const onSelectTask = vi.fn()
    render(<SquadLanes {...props({ onSelectTask, selectedTaskId: T1, hoveredOwner: 'alpha' })} />)
    const chip = document.querySelector('[data-task-chip="task-1"]') as HTMLElement
    expect(chip.getAttribute('aria-pressed')).toBe('true')
    expect(chip.getAttribute('aria-label')).toContain('task-1 · Implement runtime')
    fireEvent.click(chip)
    expect(onSelectTask).toHaveBeenCalledWith(null)
    cleanup()
    render(<SquadLanes {...props({ onSelectTask, selectedTaskId: null })} />)
    fireEvent.click(document.querySelector('[data-task-chip="task-1"]') as HTMLElement)
    expect(onSelectTask).toHaveBeenCalledWith(T1)
  })

  it('searches agent labels and event text and reports no matches', () => {
    const { rerender } = render(<SquadLanes {...props()} />)
    const search = screen.getByRole('searchbox', { name: en['squad.lanes.search'] })
    fireEvent.change(search, { target: { value: 'hello' } })
    expect(Array.from(document.querySelectorAll('[data-squad-lane]')).map(node => node.getAttribute('data-squad-lane'))).toEqual([B])
    fireEvent.change(search, { target: { value: 'alpha' } })
    expect(Array.from(document.querySelectorAll('[data-squad-lane]')).map(node => node.getAttribute('data-squad-lane'))).toEqual([LEAD, A])
    fireEvent.change(search, { target: { value: 'zzz' } })
    expect(screen.getByText(en['squad.lanes.noMatch'])).toBeTruthy()
    rerender(<SquadLanes {...props({ events: [] })} />)
    expect(screen.getByText(en['squad.timeline.empty'])).toBeTruthy()
  })

  it('switches order between earliest and latest', () => {
    render(<SquadLanes {...props()} />)
    const latest = screen.getByRole('button', { name: en['squad.lanes.latest'] })
    const earliest = screen.getByRole('button', { name: en['squad.lanes.earliest'] })
    expect(latest.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(earliest)
    expect(earliest.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: en['squad.lanes.latest'] }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: en['squad.lanes.latest'] }))
    expect(latest.getAttribute('aria-pressed')).toBe('true')
  })

  it('collapses and reopens quiet lanes', () => {
    render(<SquadLanes {...props()} />)
    expect(Array.from(document.querySelectorAll('[data-squad-lane]')).map(node => node.getAttribute('data-squad-lane'))).toEqual([LEAD, A, B, Q])
    const toggle = screen.getByRole('button', { name: en['squad.lanes.hideQuiet'].replace('{count}', '1') })
    fireEvent.click(toggle)
    expect(Array.from(document.querySelectorAll('[data-squad-lane]')).map(node => node.getAttribute('data-squad-lane'))).toEqual([LEAD, A, B])
    expect(screen.getByText(en['squad.lanes.quietHidden'].replace('{count}', '1'))).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en['squad.lanes.showQuiet'].replace('{count}', '1') }))
    expect(Array.from(document.querySelectorAll('[data-squad-lane]')).map(node => node.getAttribute('data-squad-lane'))).toEqual([LEAD, A, B, Q])
  })
})
