/** Pure Mission Pulse arithmetic: work items, task filters, dependency chains, and event filters. */
import { describe, expect, it } from 'vitest'
import type { SessionId } from '@qilin-agent/session/types'
import type { TeamTaskId, TeamTaskView as TeamTask, TeamProjection } from '@qilin-agent/agent-team/client'
import type { CollaborationEvent, SquadAgent } from '../src/client/squad-model.ts'
import {
  agentHueOf, dependencyChainOf, eventFilterOf, eventsOfAgent, filterPulseEvents, filterTeamTasks,
  groupTasksByOwner, messageCountOf, ownerHueOf, relatedAgentIdsOf, senderAgentOf, taskBadgeOf,
  taskFilterCounts, workItemsOf,
} from '../src/client/pulse-model.ts'

const LEAD = 'lead' as SessionId
const A = 'a' as SessionId
const B = 'b' as SessionId
const C = 'c' as SessionId
const T1 = 'task-1' as TeamTaskId
const T2 = 'task-2' as TeamTaskId
const T3 = 'task-3' as TeamTaskId
const T4 = 'task-4' as TeamTaskId
const T5 = 'task-5' as TeamTaskId

function agent(id: SessionId, label: string, extra: Partial<SquadAgent> = {}): SquadAgent {
  return {
    id, label, depth: 1, family: 1, ordinal: 1, activity: 'idle', isCurrent: false, isLead: false,
    ...extra,
  }
}

const LEAD_AGENT = agent(LEAD, 'lead', { isLead: true, depth: 0, family: -1, ordinal: 0, activity: 'running', isCurrent: true })
const A_AGENT = agent(A, 'alpha', { parentId: LEAD, ordinal: 1, activity: 'running', family: 1 })
const B_AGENT = agent(B, 'beta', { parentId: LEAD, ordinal: 2, activity: 'done', family: 2 })
const C_AGENT = agent(C, 'gamma', { parentId: A, ordinal: 1, depth: 2, family: 1 })
const AGENTS: readonly SquadAgent[] = [LEAD_AGENT, A_AGENT, B_AGENT, C_AGENT]

type TaskOverrides = Omit<Partial<TeamTask>, 'ownerName'> & { ownerName?: string | undefined }

function task(id: TeamTaskId, overrides: TaskOverrides = {}): TeamTask {
  const { ownerName, ...rest } = overrides
  const base: TeamTask = {
    id, revision: 1, subject: `Subject ${id}`, description: `Description ${id}`, status: 'pending',
    blockedBy: [], writeScopes: [], ready: true, writeScopeWarnings: [], ...rest,
  }
  if ('ownerName' in overrides && ownerName === undefined) return base
  return { ...base, ownerName: ownerName ?? 'alpha' }
}

describe('pulse-model', () => {
  it('badges task ids like dsh-context and keeps foreign ids whole', () => {
    expect(taskBadgeOf('task-12')).toBe('12')
    expect(taskBadgeOf('custom')).toBe('custom')
  })

  it('unifies team tasks with delegated agents that own no task', () => {
    const team: TeamProjection = {
      mode: 'on',
      members: [
        { id: LEAD, name: 'lead', role: 'lead', phase: 'active' },
        { id: A, name: 'alpha', role: 'teammate', phase: 'active' },
      ],
      tasks: [task(T1, { status: 'in_progress', ownerName: 'alpha', writeScopes: ['src'], writeScopeWarnings: ['w'] })],
    }
    const items = workItemsOf(team, AGENTS)
    expect(items.map(item => item.key)).toEqual(['task:task-1', `agent:${B}`, `agent:${C}`])
    expect(items[0]).toMatchObject({ kind: 'task', id: T1, status: 'in_progress', ownerName: 'alpha', writeScopes: ['src'], warnings: ['w'] })
    expect(items[1]).toMatchObject({ kind: 'agent', id: B, status: 'completed', ownerName: 'beta', ownerId: B })
    expect(items[2]).toMatchObject({ kind: 'agent', id: C, status: 'pending' })
    expect(workItemsOf(undefined, AGENTS).map(item => item.key)).toEqual([`agent:${A}`, `agent:${B}`, `agent:${C}`])
  })

  it('counts distinct peer messages by id', () => {
    const withMessages = [
      { ...LEAD_AGENT, messages: [{ id: 'm1', time: 1, kind: 'team-message' as const, senderId: A, text: 'x' }] },
      { ...A_AGENT, messages: [{ id: 'm1', time: 1, kind: 'team-message' as const, senderId: LEAD, text: 'x' }] },
      { ...B_AGENT, messages: [{ id: 'm2', time: 2, kind: 'agent-message' as const, senderId: LEAD, text: 'y' }] },
    ]
    expect(messageCountOf(withMessages)).toBe(2)
    expect(messageCountOf(AGENTS)).toBe(0)
  })

  it('counts task filters and filters by status and query', () => {
    const tasks = [
      task(T1, { status: 'in_progress', ownerName: 'alpha', subject: 'Implement runtime' }),
      task(T2, { status: 'pending', ownerName: 'beta' }),
      task(T3, { status: 'pending', ownerName: undefined, description: 'needs review' }),
      task(T4, { status: 'completed', ownerName: 'alpha' }),
    ]
    expect(taskFilterCounts(tasks)).toEqual({ all: 4, in_progress: 1, pending: 2, completed: 1 })
    expect(filterTeamTasks(tasks, 'pending', '').map(item => item.id)).toEqual([T2, T3])
    expect(filterTeamTasks(tasks, 'all', 'RUNTIME').map(item => item.id)).toEqual([T1])
    expect(filterTeamTasks(tasks, 'all', 'beta').map(item => item.id)).toEqual([T2])
    expect(filterTeamTasks(tasks, 'all', 'task-3').map(item => item.id)).toEqual([T3])
    expect(filterTeamTasks(tasks, 'all', 'review').map(item => item.id)).toEqual([T3])
    expect(filterTeamTasks(tasks, 'all', '   ')).toHaveLength(4)
  })

  it('groups tasks in roster order, then extra owners, then unowned', () => {
    const tasks = [
      task(T1, { ownerName: 'beta' }),
      task(T2, { ownerName: 'alpha' }),
      task(T3, { ownerName: 'ghost' }),
      task(T4, { ownerName: undefined }),
      task(T5, { ownerName: 'alpha' }),
    ]
    const groups = groupTasksByOwner(tasks, AGENTS)
    expect(groups.map(group => ({ name: group.ownerName, ids: group.tasks.map(item => item.id) }))).toEqual([
      { name: 'alpha', ids: [T2, T5] },
      { name: 'beta', ids: [T1] },
      { name: 'ghost', ids: [T3] },
      { name: undefined, ids: [T4] },
    ])
    expect(groups[0]?.owner?.id).toBe(A)
  })

  it('follows the transitive blocked-by chain and tolerates missing or cyclic blockers', () => {
    const tasks = [
      task(T1, { blockedBy: [T2] }),
      task(T2, { blockedBy: [T3] }),
      task(T3, { blockedBy: [] }),
      task(T4, { blockedBy: [T4, 'missing' as TeamTaskId] }),
    ]
    expect([...dependencyChainOf(tasks, T1)]).toEqual([T1, T2, T3])
    expect([...dependencyChainOf(tasks, T4)]).toEqual([T4, 'missing'])
    expect([...dependencyChainOf(tasks, 'nope')]).toEqual(['nope'])
    expect(dependencyChainOf(tasks, null).size).toBe(0)
  })

  it('classifies events and filters by kind, text, and selected agent', () => {
    const events: CollaborationEvent[] = [
      { id: 'delegation:a', time: 30, kind: 'delegation', senderLabel: 'lead', target: A_AGENT, text: '' },
      { id: 'message:m1', time: 20, kind: 'message', senderLabel: 'alpha', target: LEAD_AGENT, text: 'review done', messageKind: 'team-message' },
      { id: 'message:m2', time: 10, kind: 'message', senderLabel: 'ghost', target: B_AGENT, text: 'hello there', messageKind: 'agent-message' },
    ] as CollaborationEvent[]
    expect(events.map(eventFilterOf)).toEqual(['delegation', 'team-message', 'agent-message'])
    expect(filterPulseEvents(events, AGENTS, 'all', '', null)).toHaveLength(3)
    expect(filterPulseEvents(events, AGENTS, 'delegation', '', null).map(event => event.id)).toEqual(['delegation:a'])
    expect(filterPulseEvents(events, AGENTS, 'team-message', '', null).map(event => event.id)).toEqual(['message:m1'])
    expect(filterPulseEvents(events, AGENTS, 'agent-message', '', null).map(event => event.id)).toEqual(['message:m2'])
    expect(filterPulseEvents(events, AGENTS, 'all', 'REVIEW', null).map(event => event.id)).toEqual(['message:m1'])
    expect(filterPulseEvents(events, AGENTS, 'all', 'hello', null).map(event => event.id)).toEqual(['message:m2'])
    expect(filterPulseEvents(events, AGENTS, 'all', '', A).map(event => event.id)).toEqual(['delegation:a', 'message:m1'])
    expect(filterPulseEvents(events, AGENTS, 'all', '', LEAD).map(event => event.id)).toEqual(['delegation:a', 'message:m1'])
    expect(filterPulseEvents(events, AGENTS, 'all', 'ghost', LEAD)).toHaveLength(0)
    expect(filterPulseEvents(events, AGENTS, 'all', 'hello', B).map(event => event.id)).toEqual(['message:m2'])
  })

  it('computes related agents from ancestry and event traffic', () => {
    const events: CollaborationEvent[] = [
      { id: 'delegation:b', time: 30, kind: 'delegation', senderLabel: 'lead', target: B_AGENT, text: '' },
      { id: 'message:m', time: 20, kind: 'message', senderLabel: 'gamma', target: LEAD_AGENT, text: 'hi', messageKind: 'agent-message' },
      { id: 'message:g', time: 10, kind: 'message', senderLabel: 'ghost', target: A_AGENT, text: 'hi', messageKind: 'agent-message' },
      { id: 'message:z', time: 5, kind: 'message', senderLabel: 'ghost', target: B_AGENT, text: 'hi', messageKind: 'agent-message' },
    ] as CollaborationEvent[]
    expect([...relatedAgentIdsOf(AGENTS, events, A)]).toEqual([A, LEAD, C])
    expect([...relatedAgentIdsOf(AGENTS, events, LEAD)]).toEqual([LEAD, A, B, C])
    expect([...relatedAgentIdsOf(AGENTS, events, 'unknown' as SessionId)]).toEqual(['unknown'])
  })

  it('orders one agent events earliest or latest', () => {
    const events: CollaborationEvent[] = [
      { id: 'm2', time: 20, kind: 'message', senderLabel: 'lead', target: A_AGENT, text: 'later', messageKind: 'agent-message' },
      { id: 'm1', time: 10, kind: 'message', senderLabel: 'lead', target: A_AGENT, text: 'earlier', messageKind: 'agent-message' },
      { id: 'm3', time: 30, kind: 'message', senderLabel: 'lead', target: B_AGENT, text: 'other', messageKind: 'agent-message' },
    ] as CollaborationEvent[]
    expect(eventsOfAgent(events, A, 'latest').map(event => event.id)).toEqual(['m2', 'm1'])
    expect(eventsOfAgent(events, A, 'earliest').map(event => event.id)).toEqual(['m1', 'm2'])
  })

  it('resolves a sender by label, session id, or the roster literal lead name', () => {
    expect(senderAgentOf(AGENTS, 'alpha')?.id).toBe(A)
    expect(senderAgentOf(AGENTS, A)?.id).toBe(A)
    expect(senderAgentOf(AGENTS, 'lead')?.id).toBe(LEAD)
    expect(senderAgentOf(AGENTS, 'stranger')).toBeUndefined()
    const teamNamedLead = [agent(LEAD, 'research-lead', { isLead: true, depth: 0, family: -1, ordinal: 0 }), A_AGENT]
    expect(senderAgentOf(teamNamedLead, 'lead')?.id).toBe(LEAD)
    const message: CollaborationEvent = {
      id: 'message:from-lead', time: 15, kind: 'message', senderLabel: 'lead',
      target: A_AGENT, text: 'please review', messageKind: 'team-message',
    }
    expect(filterPulseEvents([message], AGENTS, 'all', '', LEAD).map(event => event.id)).toEqual(['message:from-lead'])
    expect([...relatedAgentIdsOf(teamNamedLead, [message], A)].sort()).toEqual([A, LEAD].sort())
  })

  it('assigns stable agent and owner hues', () => {
    expect(agentHueOf(LEAD_AGENT)).toBe('var(--qilin-alias-brand-primary)')
    expect(agentHueOf(A_AGENT)).toBe(agentHueOf(agent(A, 'alpha', { family: 1, ordinal: 1 })))
    expect(ownerHueOf(AGENTS, 'beta')).toBe(agentHueOf(B_AGENT))
    expect(ownerHueOf(AGENTS, 'ghost')).toBe('var(--qilin-alias-border-l3)')
    expect(ownerHueOf(AGENTS, undefined)).toBe('var(--qilin-alias-border-l2)')
  })
})
