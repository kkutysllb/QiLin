/** Pure work-item, task-filter, and event helpers for the Team Mission Pulse page. */
import type { TeamProjection, TeamTaskView as TeamTask } from '@qilin-agent/agent-team/client'
import type { SessionId } from '@qilin-agent/session/types'
import type { CollaborationEvent, SquadAgent } from './squad-model.ts'

/** Task board filters, aligned with the four states the Teamwork Tasks tabs expose. */
export type TeamTaskFilter = 'all' | 'in_progress' | 'pending' | 'completed'

/** Event inspection kinds: both QiLin message paths plus delegations. */
export type PulseEventFilter = 'all' | 'agent-message' | 'team-message' | 'delegation'

/** One item in the unified work list: a durable team task or an agent-only delegation. */
export interface PulseWorkItem {
  readonly key: string
  readonly kind: 'task' | 'agent'
  readonly id: string
  readonly subject: string
  readonly description: string
  readonly status: TeamTask['status']
  readonly ownerName?: string
  readonly ownerId?: SessionId
  readonly ready?: boolean
  readonly blockedBy?: readonly string[]
  readonly writeScopes?: readonly string[]
  readonly warnings?: readonly string[]
}

/** One owner group in the Teamwork Tasks panel. */
export interface TeamTaskGroup {
  readonly ownerName?: string
  readonly owner?: SquadAgent
  readonly tasks: readonly TeamTask[]
}

/** Short task badge, aligned with dsh-context's task-N → N badge.
 * @param id - durable task id.
 * @returns the numeric suffix, or the whole id when it is not a numeric task id.
 */
export function taskBadgeOf(id: string): string {
  const match = /^task-(\d+)$/u.exec(id)
  return match?.[1] ?? id
}

/** Unified work items: durable team tasks plus delegated agents without a matching task.
 * @param team - the lead's durable Team projection, when present.
 * @param agents - the drawn agent family.
 * @returns task items first, then delegated agents without an owned task.
 */
export function workItemsOf(
  team: TeamProjection | undefined,
  agents: readonly SquadAgent[],
): readonly PulseWorkItem[] {
  const tasks = team?.tasks ?? []
  const items: PulseWorkItem[] = tasks.map(task => ({
    key: `task:${task.id}`,
    kind: 'task',
    id: task.id,
    subject: task.subject,
    description: task.description,
    status: task.status,
    ...(task.ownerName === undefined ? {} : { ownerName: task.ownerName }),
    ready: task.ready,
    blockedBy: task.blockedBy,
    writeScopes: task.writeScopes,
    warnings: task.writeScopeWarnings,
  }))
  const ownedNames = new Set(tasks.map(task => task.ownerName).filter((name): name is string => name !== undefined))
  for (const agent of agents) {
    if (agent.isLead || ownedNames.has(agent.label)) continue
    items.push({
      key: `agent:${agent.id}`,
      kind: 'agent',
      id: agent.id,
      subject: agent.label,
      description: '',
      status: agent.activity === 'running' ? 'in_progress' : agent.activity === 'done' ? 'completed' : 'pending',
      ownerName: agent.label,
      ownerId: agent.id,
    })
  }
  return items
}

/** Distinct peer message count across the family.
 * @param agents - the drawn agent family.
 * @returns count of unique message ids.
 */
export function messageCountOf(agents: readonly SquadAgent[]): number {
  const ids = new Set<string>()
  for (const agent of agents) {
    for (const message of agent.messages ?? []) ids.add(message.id)
  }
  return ids.size
}

/** Counts for the four Teamwork Tasks filters.
 * @param tasks - tasks in scope.
 * @returns counts keyed by filter.
 */
export function taskFilterCounts(tasks: readonly TeamTask[]): Readonly<Record<TeamTaskFilter, number>> {
  let inProgress = 0
  let pending = 0
  let completed = 0
  for (const task of tasks) {
    if (task.status === 'in_progress') inProgress += 1
    else if (task.status === 'pending') pending += 1
    else completed += 1
  }
  return { all: tasks.length, in_progress: inProgress, pending, completed }
}

/** Filter tasks by status tab and a case-insensitive subject/description/owner search.
 * @param tasks - tasks in scope.
 * @param filter - selected status tab.
 * @param query - raw search text.
 * @returns matching tasks in input order.
 */
export function filterTeamTasks(
  tasks: readonly TeamTask[],
  filter: TeamTaskFilter,
  query: string,
): readonly TeamTask[] {
  const needle = query.trim().toLowerCase()
  return tasks.filter((task) => {
    if (filter !== 'all' && task.status !== filter) return false
    if (needle === '') return true
    return [task.id, task.subject, task.description, task.ownerName ?? '']
      .some(value => value.toLowerCase().includes(needle))
  })
}

/** Group visible tasks in agent roster order, then extra owners, then unowned.
 * @param tasks - visible tasks.
 * @param agents - the drawn agent family.
 * @returns owner groups in display order.
 */
export function groupTasksByOwner(
  tasks: readonly TeamTask[],
  agents: readonly SquadAgent[],
): readonly TeamTaskGroup[] {
  const byOwner = new Map<string, TeamTask[]>()
  for (const task of tasks) {
    const key = task.ownerName ?? ''
    const list = byOwner.get(key) ?? []
    list.push(task)
    byOwner.set(key, list)
  }
  const groups: TeamTaskGroup[] = []
  const used = new Set<string>()
  for (const agent of agents) {
    const list = byOwner.get(agent.label)
    if (list !== undefined && !used.has(agent.label)) {
      groups.push({ ownerName: agent.label, owner: agent, tasks: list })
      used.add(agent.label)
    }
  }
  for (const [ownerName, list] of byOwner) {
    if (!used.has(ownerName) && ownerName !== '') groups.push({ ownerName, tasks: list })
  }
  const unowned = byOwner.get('')
  if (unowned !== undefined) groups.push({ tasks: unowned })
  return groups
}

/** The focused task plus every transitive blocked-by prerequisite.
 * @param tasks - all board tasks.
 * @param focusId - selected task id, or null.
 * @returns ids of the focus and its transitive blockers.
 */
export function dependencyChainOf(
  tasks: readonly TeamTask[],
  focusId: string | null,
): ReadonlySet<string> {
  const chain = new Set<string>()
  if (focusId === null) return chain
  const byId = new Map(tasks.map(task => [String(task.id), task]))
  const queue: string[] = [focusId]
  while (queue.length > 0) {
    const id = queue.shift() as string
    if (chain.has(id)) continue
    chain.add(id)
    const task = byId.get(id)
    if (task === undefined) continue
    for (const blocker of task.blockedBy) queue.push(String(blocker))
  }
  return chain
}

/** Resolve a record's sender label (durable label, session id, or the roster's literal lead name).
 * @param agents - the drawn agent family.
 * @param senderLabel - label recorded on the event.
 * @returns the matching agent, when the family contains it.
 */
export function senderAgentOf(agents: readonly SquadAgent[], senderLabel: string): SquadAgent | undefined {
  return agents.find(agent => agent.label === senderLabel)
    ?? agents.find(agent => agent.id === senderLabel)
    ?? (senderLabel === 'lead' ? agents.find(agent => agent.isLead) : undefined)
}

/** Classification of one collaboration event for the event inspector tabs.
 * @param event - one collaboration record.
 * @returns its filter key.
 */
export function eventFilterOf(event: CollaborationEvent): Exclude<PulseEventFilter, 'all'> {
  return event.kind === 'delegation' ? 'delegation' : event.messageKind
}

/** Filter events by kind tab, text query, and one selected family agent.
 * @param events - family collaboration records.
 * @param agents - the drawn agent family.
 * @param filter - selected kind tab.
 * @param query - raw search text.
 * @param selectedAgentId - lane/agent filter, or null.
 * @returns matching events in input order.
 */
export function filterPulseEvents(
  events: readonly CollaborationEvent[],
  agents: readonly SquadAgent[],
  filter: PulseEventFilter,
  query: string,
  selectedAgentId: SessionId | null,
): readonly CollaborationEvent[] {
  const needle = query.trim().toLowerCase()
  const selected = selectedAgentId === null ? undefined : agents.find(agent => agent.id === selectedAgentId)
  return events.filter((event) => {
    if (filter !== 'all' && eventFilterOf(event) !== filter) return false
    if (selected !== undefined && event.target.id !== selected.id
      && senderAgentOf(agents, event.senderLabel)?.id !== selected.id) return false
    if (needle === '') return true
    const text = event.kind === 'message' ? event.text : event.senderLabel
    return [event.senderLabel, event.target.label, text].some(value => value.toLowerCase().includes(needle))
  })
}

/** The selected agent together with its parent/children and event-connected partners.
 * @param agents - the drawn agent family.
 * @param events - family collaboration records.
 * @param selectedId - the focused agent.
 * @returns the focus, its lineage, and event partners.
 */
export function relatedAgentIdsOf(
  agents: readonly SquadAgent[],
  events: readonly CollaborationEvent[],
  selectedId: SessionId,
): ReadonlySet<SessionId> {
  const related = new Set<SessionId>([selectedId])
  const selected = agents.find(agent => agent.id === selectedId)
  if (selected === undefined) return related
  if (selected.parentId !== undefined) related.add(selected.parentId)
  for (const agent of agents) {
    if (agent.parentId === selectedId) related.add(agent.id)
  }
  for (const event of events) {
    const senderId = senderAgentOf(agents, event.senderLabel)?.id
    if (event.target.id === selectedId && senderId !== undefined) related.add(senderId)
    if (senderId === selectedId) related.add(event.target.id)
  }
  return related
}

/** Group one agent's events newest first/oldest first as the timeline order requests.
 * @param events - family collaboration records (newest first).
 * @param agentId - receiving agent.
 * @param order - requested direction.
 * @returns records targeting the agent in the requested order.
 */
export function eventsOfAgent(
  events: readonly CollaborationEvent[],
  agentId: SessionId,
  order: 'earliest' | 'latest',
): readonly CollaborationEvent[] {
  const own = events.filter(event => event.target.id === agentId)
  return order === 'earliest' ? [...own].reverse() : own
}

/** Owner accent palette shared by the network, lanes, task groups, and event rows. */
const PULSE_HUES: readonly string[] = [
  'var(--qilin-alias-brand-primary)',
  'var(--qilin-static-green-500)',
  'var(--qilin-static-amber-500)',
  'var(--qilin-static-violet-400)',
  'var(--qilin-alias-state-error-primary)',
  'var(--qilin-static-blue-400)',
]

const LEAD_HUE = 'var(--qilin-alias-brand-primary)'

/** Stable accent for one agent, keyed by its top-level branch and ordinal.
 * @param agent - the agent to colour.
 * @returns a CSS colour token.
 */
export function agentHueOf(agent: SquadAgent): string {
  if (agent.isLead) return LEAD_HUE
  /* v8 ignore next -- the palette has six entries, so the modulo always hits one */
  return PULSE_HUES[Math.abs(agent.family + agent.ordinal) % PULSE_HUES.length] ?? LEAD_HUE
}

/** Accent for one owner display name, falling back to the neutral border.
 * @param agents - the drawn agent family.
 * @param ownerName - task owner display name.
 * @returns a CSS colour token.
 */
export function ownerHueOf(agents: readonly SquadAgent[], ownerName: string | undefined): string {
  if (ownerName === undefined) return 'var(--qilin-alias-border-l2)'
  const agent = agents.find(candidate => candidate.label === ownerName)
  return agent === undefined ? 'var(--qilin-alias-border-l3)' : agentHueOf(agent)
}
