/**
 * Cross-Agent Collaboration lanes: one horizontal track per agent, task chips
 * on top, event points on a shared time scale, and delegation lines from the
 * delegating lane to the receiving lane. Selecting a lane filters the family,
 * selecting a point opens it in the Event Inspection panel below.
 */
import { useState, type CSSProperties, type ReactNode } from 'react'
import type { TeamTaskView as TeamTask } from '@qilin-agent/agent-team/client'
import type { SessionId } from '@qilin-agent/session/types'
import type { TranslateNS } from '@qilin-agent/client-ui-slots'
import { IconChevronDown, IconSearchOutlineRegular } from '@qilin-agent/client-ui-primitives'
import {
  agentHueOf, eventsOfAgent, ownerHueOf, relatedAgentIdsOf, senderAgentOf, taskBadgeOf,
  type PulseEventFilter,
} from './pulse-model.ts'
import {
  formatSquadClock, formatSquadDuration, formatSquadTokens,
  type CollaborationEvent, type SquadAgent,
} from './squad-model.ts'
import type { NS } from './locales.ts'
import css from './SquadLanes.module.css'

/** One rendered lane height, shared with the arrow overlay. */
export const SQUAD_LANE_HEIGHT = 56

/** Props of the SquadLanes panel. */
export interface SquadLanesProps {
  readonly agents: readonly SquadAgent[]
  readonly events: readonly CollaborationEvent[]
  readonly tasks: readonly TeamTask[]
  readonly hoveredOwner: string | undefined
  readonly selectedAgentId: SessionId | null
  readonly onSelectAgent: (id: SessionId | null) => void
  readonly selectedEventId: string | null
  readonly onSelectEvent: (event: CollaborationEvent) => void
  readonly selectedTaskId: string | null
  readonly onSelectTask: (id: string | null) => void
  readonly t: TranslateNS<typeof NS>
}

const KIND_CLASS: Readonly<Record<Exclude<PulseEventFilter, 'all'>, string | undefined>> = {
  'agent-message': css.pointAgent,
  'team-message': css.pointTeam,
  delegation: css.pointDelegation,
}

function eventFilterOf(event: CollaborationEvent): Exclude<PulseEventFilter, 'all'> {
  return event.kind === 'delegation' ? 'delegation' : event.messageKind
}

function eventAriaLabel(event: CollaborationEvent, t: TranslateNS<typeof NS>): string {
  const clock = formatSquadClock(event.time)
  return event.kind === 'delegation'
    ? `${clock} · ${t('squad.timeline.row', { parent: event.senderLabel, child: event.target.label })}`
    : `${clock} · ${t('squad.timeline.message', { sender: event.senderLabel, target: event.target.label })} · ${event.text}`
}

/** Render the cross-agent collaboration lanes. */
export function SquadLanes({
  agents, events, tasks, hoveredOwner, selectedAgentId, onSelectAgent,
  selectedEventId, onSelectEvent, selectedTaskId, onSelectTask, t,
}: SquadLanesProps): ReactNode {
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState<'latest' | 'earliest'>('latest')
  const [showQuiet, setShowQuiet] = useState(true)

  const times = events.map(event => event.time)
  const minTime = Math.min(...times, 0)
  const maxTime = Math.max(...times, 0)
  const range = Math.max(1, maxTime - minTime)

  const xOf = (time: number): number => {
    const fraction = (time - minTime) / range
    const raw = order === 'earliest' ? 4 + fraction * 92 : 96 - fraction * 92
    return Math.min(96, Math.max(4, raw))
  }
  const orderedEvents = [...events].sort((left, right) => (order === 'earliest' ? left.time - right.time : right.time - left.time))

  const related = selectedAgentId === null ? null : relatedAgentIdsOf(agents, events, selectedAgentId)
  const needle = query.trim().toLowerCase()
  const laneHasTraffic = (agent: SquadAgent): boolean => events.some(event =>
    event.target.id === agent.id || event.senderLabel === agent.label)
  const matched = (agent: SquadAgent): boolean => {
    if (related !== null && !related.has(agent.id)) return false
    if (needle === '') return true
    return agent.label.toLowerCase().includes(needle)
      || eventsOfAgent(events, agent.id, order).some((event) => {
        const text = event.kind === 'message' ? event.text : event.senderLabel
        return event.senderLabel.toLowerCase().includes(needle)
          || event.target.label.toLowerCase().includes(needle)
          || text.toLowerCase().includes(needle)
      })
  }
  const filteredAgents = agents.filter(matched)
  const quietAgents = filteredAgents.filter(agent => !laneHasTraffic(agent))
  const visibleAgents = showQuiet || related !== null || needle !== '' ? filteredAgents : filteredAgents.filter(laneHasTraffic)
  const hiddenQuiet = filteredAgents.length - visibleAgents.length
  const laneOfRow = new Map(visibleAgents.map((agent, index) => [agent.id, { agent, index }]))

  const eventText = (event: CollaborationEvent): string => event.kind === 'delegation'
    ? t('squad.timeline.row', { parent: event.senderLabel, child: event.target.label })
    : event.text

  return (
    <div className={css.root} data-squad-lanes>
      <div className={css.header}>
        <span className={css.meta}>
          {t('squad.lanes.count', { records: String(events.length), lanes: String(agents.length) })}
        </span>
        <label className={css.search}>
          <IconSearchOutlineRegular size={13} />
          <input
            type="search"
            value={query}
            placeholder={t('squad.lanes.search')}
            aria-label={t('squad.lanes.search')}
            onChange={(event) => { setQuery(event.target.value) }}
          />
        </label>
        <div className={css.orderGroup} role="group" aria-label={t('squad.lanes.order')}>
          <button
            type="button"
            className={order === 'earliest' ? css.orderButtonActive : css.orderButton}
            aria-pressed={order === 'earliest'}
            onClick={() => { setOrder('earliest') }}
          >
            {t('squad.lanes.earliest')}
          </button>
          <button
            type="button"
            className={order === 'latest' ? css.orderButtonActive : css.orderButton}
            aria-pressed={order === 'latest'}
            onClick={() => { setOrder('latest') }}
          >
            {t('squad.lanes.latest')}
          </button>
        </div>
      </div>

      {tasks.length > 0 && (
        <div className={css.taskStrip} data-squad-task-strip>
          {tasks.map(task => (
            <button
              key={task.id}
              type="button"
              className={selectedTaskId === task.id ? css.taskChipActive : css.taskChip}
              style={{ '--lane-hue': ownerHueOf(agents, task.ownerName) } as CSSProperties}
              data-task-chip={task.id}
              aria-pressed={selectedTaskId === task.id}
              aria-label={`${task.id} · ${task.subject}`}
              title={`${task.id} · ${task.subject}`}
              onClick={() => { onSelectTask(selectedTaskId === task.id ? null : task.id) }}
            >
              {taskBadgeOf(task.id)}
            </button>
          ))}
        </div>
      )}

      {events.length === 0
        ? <p className={css.empty}>{t('squad.timeline.empty')}</p>
        : visibleAgents.length === 0
          ? <p className={css.empty}>{t('squad.lanes.noMatch')}</p>
          : (
            <div className={css.lanesBody}>
              <div className={css.laneLabels}>
                {visibleAgents.map((agent) => {
                  const laneEvents = eventsOfAgent(events, agent.id, order)
                  const firstEvent = laneEvents[0]
                  const selected = selectedAgentId === agent.id
                  const hovered = hoveredOwner === agent.label
                  const tokens = agent.tokens === undefined ? undefined : formatSquadTokens(agent.tokens, t)
                  const duration = agent.durationMs === undefined ? undefined : formatSquadDuration(agent.durationMs, t)
                  const steps = agent.totals === undefined ? undefined : t('squad.steps', { count: agent.totals.steps })
                  const sub = [agent.model, tokens, duration, steps].filter((value): value is string => value !== undefined).join(' · ') || '—'
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      className={selected ? css.laneLabelSelected : hovered ? css.laneLabelHover : css.laneLabel}
                      style={{ height: `${SQUAD_LANE_HEIGHT}px`, '--lane-hue': agentHueOf(agent) } as CSSProperties}
                      data-squad-lane={agent.id}
                      aria-pressed={selected}
                      aria-label={t('squad.lanes.selectAgent', { name: agent.label })}
                      onClick={() => { onSelectAgent(selected ? null : agent.id) }}
                    >
                      <span className={css.avatar} aria-hidden>
                        {agent.isLead ? t('squad.role.leadGlyph') : agent.ordinal}
                      </span>
                      <span className={css.laneInfo}>
                        <span className={css.laneName}>{agent.label}</span>
                        <span className={css.laneSub} title={sub}>{sub}</span>
                        <span className={css.laneMeta}>
                          {t('squad.lanes.events', { count: String(laneEvents.length) })}
                          {firstEvent === undefined ? '' : ` · ${formatSquadClock(firstEvent.time)}`}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
              <div className={css.laneTrackArea}>
                <div className={css.laneCanvas} style={{ height: `${visibleAgents.length * SQUAD_LANE_HEIGHT}px` }}>
                  <svg className={css.arrowLayer} viewBox={`0 0 100 ${visibleAgents.length * SQUAD_LANE_HEIGHT}`} preserveAspectRatio="none" aria-hidden>
                    {orderedEvents.filter(event => event.kind === 'delegation').map((event) => {
                      const child = laneOfRow.get(event.target.id)
                      const senderId = senderAgentOf(agents, event.senderLabel)?.id
                      const sender = senderId === undefined ? undefined : laneOfRow.get(senderId)
                      if (child === undefined || sender === undefined || sender.index === child.index) return null
                      const x = xOf(event.time)
                      return (
                        <line
                          key={event.id}
                          className={css.arrow}
                          x1={x}
                          y1={(sender.index + 0.5) * SQUAD_LANE_HEIGHT}
                          x2={x}
                          y2={(child.index + 0.5) * SQUAD_LANE_HEIGHT}
                          stroke={agentHueOf(child.agent)}
                          vectorEffect="non-scaling-stroke"
                        />
                      )
                    })}
                  </svg>
                  {visibleAgents.map((agent, index) => {
                    const selected = selectedAgentId === agent.id
                    const hovered = hoveredOwner === agent.label
                    return (
                      <div
                        key={agent.id}
                        className={selected ? css.laneTrackSelected : hovered ? css.laneTrackHover : css.laneTrack}
                        style={{ height: `${SQUAD_LANE_HEIGHT}px`, top: `${index * SQUAD_LANE_HEIGHT}px` }}
                        data-lane-track={agent.id}
                        onClick={() => { onSelectAgent(selected ? null : agent.id) }}
                      >
                        {eventsOfAgent(events, agent.id, order).map((event) => {
                          const kind = eventFilterOf(event)
                          const selectedEvent = selectedEventId === event.id
                          const sender = event.kind === 'message' ? senderAgentOf(agents, event.senderLabel) : undefined
                          const fromHue = sender === undefined ? undefined : agentHueOf(sender)
                          return (
                            <button
                              key={event.id}
                              type="button"
                              className={[
                                css.eventPoint,
                                KIND_CLASS[kind],
                                selectedEvent ? css.pointSelected : '',
                                event.kind === 'delegation' ? css.pointDelegationGlyph : '',
                              ].filter(Boolean).join(' ')}
                              style={{
                                left: `${xOf(event.time)}%`,
                                '--lane-hue': agentHueOf(agent),
                                ...(fromHue === undefined ? {} : { '--from-hue': fromHue }),
                              } as CSSProperties}
                              data-event-key={event.id}
                              data-record={event.kind}
                              data-target={agent.id}
                              data-squad-target={agent.id}
                              aria-label={eventAriaLabel(event, t)}
                              aria-pressed={selectedEvent}
                              title={`${formatSquadClock(event.time)} · ${eventText(event)}`}
                              onClick={(clickEvent) => {
                                clickEvent.stopPropagation()
                                onSelectEvent(event)
                              }}
                            >
                              {event.kind === 'delegation' ? '+' : ''}
                            </button>
                          )
                        })}
                      </div>
                    )
                  })}
                  {hiddenQuiet > 0 && (
                    <div className={css.quietRow} style={{ top: `${visibleAgents.length * SQUAD_LANE_HEIGHT}px` }}>
                      {t('squad.lanes.quietHidden', { count: String(hiddenQuiet) })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
      {quietAgents.length > 0 && related === null && needle === '' && (
        <button type="button" className={css.quietToggle} onClick={() => { setShowQuiet(current => !current) }}>
          <IconChevronDown size={12} className={showQuiet ? css.quietChevronUp : undefined} />
          {showQuiet
            ? t('squad.lanes.hideQuiet', { count: String(quietAgents.length) })
            : t('squad.lanes.showQuiet', { count: String(quietAgents.length) })}
        </button>
      )}
    </div>
  )
}
