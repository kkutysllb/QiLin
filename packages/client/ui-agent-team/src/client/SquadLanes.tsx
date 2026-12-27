/**
 * Cross-Agent Collaboration waterfall: columns are node-step records in
 * chronological order and rows are agents. Every record places a receiver
 * marker on its target lane, a source marker on the sender lane, and an arrow
 * between the two lanes; task chips ride a top track aligned to the same
 * columns. Selecting a lane filters the family, selecting a record opens it in
 * Event Inspection, and Earliest / Latest scroll to the ends of the sequence.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { TeamTaskView as TeamTask } from '@qilin-agent/agent-team/client'
import type { SessionId } from '@qilin-agent/session/types'
import type { TranslateNS } from '@qilin-agent/client-ui-slots'
import { IconChecklistOutlineRegular, IconChevronDown, IconSearchOutlineRegular } from '@qilin-agent/client-ui-primitives'
import {
  agentHueOf, eventsOfAgent, ownerHueOf, relatedAgentIdsOf, senderAgentOf, taskBadgeOf,
  type PulseEventFilter,
} from './pulse-model.ts'
import {
  agentInitials, formatSquadClock, formatSquadTokens,
  type CollaborationEvent, type SquadAgent,
} from './squad-model.ts'
import type { NS } from './locales.ts'
import css from './SquadLanes.module.css'

/** One rendered lane height, shared with arrow geometry. */
export const SQUAD_LANE_HEIGHT = 68

const SLOT_WIDTH = 32
const TRACK_PAD = 8
const TASK_LANE_HEIGHT = 40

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
  /** Open one agent's conversation from its lane arrow. */
  readonly onOpenAgent?: ((agent: SquadAgent) => void) | undefined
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
    ? clock + ' · ' + t('squad.timeline.row', { parent: event.senderLabel, child: event.target.label })
    : clock + ' · ' + t('squad.timeline.message', { sender: event.senderLabel, target: event.target.label }) + ' · ' + event.text
}

/** Render the cross-agent collaboration waterfall. */
export function SquadLanes({
  agents, events, tasks, hoveredOwner, selectedAgentId, onSelectAgent,
  selectedEventId, onSelectEvent, selectedTaskId, onSelectTask, onOpenAgent, t,
}: SquadLanesProps): ReactNode {
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState<'latest' | 'earliest'>('latest')
  const [showQuiet, setShowQuiet] = useState(true)
  const scrollerRef = useRef<HTMLDivElement>(null)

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
  const visibleIds = new Set(visibleAgents.map(agent => agent.id))

  const trackEvents = events
    .filter(event => visibleIds.has(event.target.id))
    .slice()
    .sort((left, right) => left.time - right.time || (left.id < right.id ? -1 : 1))
  const eventIndexOf = new Map(trackEvents.map((event, index) => [event.id, index]))
  const xAt = (index: number): number => TRACK_PAD + index * SLOT_WIDTH + SLOT_WIDTH / 2

  const taskChips: { readonly task: TeamTask; readonly x: number }[] = []
  const placedTasks = new Set<string>()
  for (const [index, event] of trackEvents.entries()) {
    const names = new Set([event.target.label, event.senderLabel])
    for (const task of tasks) {
      if (placedTasks.has(task.id) || task.ownerName === undefined || !names.has(task.ownerName)) continue
      placedTasks.add(task.id)
      taskChips.push({ task, x: xAt(index) })
    }
  }
  let extraSlots = 0
  for (const task of tasks) {
    if (placedTasks.has(task.id)) continue
    taskChips.push({ task, x: xAt(trackEvents.length + extraSlots) })
    extraSlots++
  }
  const slotCount = Math.max(1, trackEvents.length + extraSlots)
  const trackWidth = TRACK_PAD * 2 + slotCount * SLOT_WIDTH
  const hasTaskLane = tasks.length > 0
  const laneTracksHeight = visibleAgents.length * SQUAD_LANE_HEIGHT
  const canvasHeight = (hasTaskLane ? TASK_LANE_HEIGHT : 0) + laneTracksHeight
  const eventRoutes = trackEvents.map((event) => {
    const sender = senderAgentOf(agents, event.senderLabel)
    const from = sender === undefined ? undefined : laneOfRow.get(sender.id)
    const to = laneOfRow.get(event.target.id)
    const slot = eventIndexOf.get(event.id) ?? 0
    return { event, from, to, x: xAt(slot) }
  })
  const shownRecords = trackEvents.length

  useEffect(() => {
    const scroller = scrollerRef.current
    if (scroller === null) return
    scroller.scrollLeft = order === 'latest' ? scroller.scrollWidth : 0
  }, [order, trackEvents.length])

  const eventText = (event: CollaborationEvent): string => event.kind === 'delegation'
    ? t('squad.timeline.row', { parent: event.senderLabel, child: event.target.label })
    : event.text

  return (
    <div className={css.root} data-squad-lanes>
      <div className={css.header}>
        <span className={css.meta}>
          {t('squad.lanes.count', {
            shown: String(shownRecords), total: String(events.length), lanes: String(agents.length),
          })}
        </span>
        <label className={css.search}>
          <IconSearchOutlineRegular size={14} />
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

      {events.length === 0
        ? <p className={css.empty}>{t('squad.timeline.empty')}</p>
        : visibleAgents.length === 0
          ? <p className={css.empty}>{t('squad.lanes.noMatch')}</p>
          : (
            <div className={css.lanesBody}>
              <div className={css.laneLabels}>
                {hasTaskLane && (
                  <div className={css.taskLaneLabel}>
                    <IconChecklistOutlineRegular size={12} />
                    <span>{t('squad.collabTasks')}</span>
                  </div>
                )}
                {visibleAgents.map((agent) => {
                  const laneEvents = trackEvents.filter(event => event.target.id === agent.id)
                  const selected = selectedAgentId === agent.id
                  const current = selectedAgentId === null && agent.isCurrent
                  const hovered = hoveredOwner === agent.label
                  const tokens = formatSquadTokens(agent.tokens ?? 0, t)
                  const ownedTasks = tasks.filter(task => task.ownerName === agent.label).length
                  const openClass = selected || current ? css.laneLabelSelected : hovered ? css.laneLabelHover : css.laneLabel
                  return (
                    <div
                      key={agent.id}
                      className={css.laneLabelRow}
                      style={{ height: SQUAD_LANE_HEIGHT + 'px' }}
                    >
                      <button
                        type="button"
                        className={openClass}
                        style={{ '--lane-hue': agentHueOf(agent) } as CSSProperties}
                        data-squad-lane={agent.id}
                        aria-pressed={selected}
                        aria-label={t('squad.lanes.selectAgent', { name: agent.label })}
                        onClick={() => { onSelectAgent(selected ? null : agent.id) }}
                      >
                        <span className={css.avatar} aria-hidden>
                          {agent.isLead ? t('squad.lanes.leadAvatar') : agentInitials(agent.label)}
                        </span>
                        <span className={css.laneInfo}>
                          <span className={css.laneName}>{agent.label}</span>
                          {agent.model !== undefined && <span className={css.laneModel}>{agent.model}</span>}
                          <span className={css.laneTokens}>{t('squad.lanes.tokens', { value: tokens })}</span>
                          <span className={css.laneMeta}>
                            {t('squad.lanes.tasks', { count: String(ownedTasks) })}
                            {' · '}
                            {t('squad.lanes.eventCount', { count: String(laneEvents.length) })}
                          </span>
                        </span>
                      </button>
                      {onOpenAgent !== undefined && (
                        <button
                          type="button"
                          className={css.laneOpen}
                          aria-label={t('squad.lanes.openAgent', { name: agent.label })}
                          title={t('squad.lanes.openAgent', { name: agent.label })}
                          onClick={() => { onOpenAgent(agent) }}
                        >
                          <svg viewBox="0 0 12 12" width="11" height="11" fill="none" aria-hidden="true">
                            <path d="M3 9L9 3M4 3H9V8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
              <div className={css.laneTrackArea} ref={scrollerRef}>
                <div
                  className={css.laneCanvas}
                  style={{ height: canvasHeight + 'px', minWidth: trackWidth + 'px' }}
                >
                  {hasTaskLane && (
                    <div
                      className={css.taskLaneTrack}
                      data-squad-task-strip
                      style={{ height: TASK_LANE_HEIGHT + 'px' }}
                    >
                      {taskChips.map(({ task, x }) => (
                        <button
                          key={task.id}
                          type="button"
                          className={selectedTaskId === task.id ? css.taskChipActive : css.taskChip}
                          style={{ left: x + 'px', '--lane-hue': ownerHueOf(agents, task.ownerName) } as CSSProperties}
                          data-task-chip={task.id}
                          aria-pressed={selectedTaskId === task.id}
                          aria-label={task.id + ' · ' + task.subject}
                          title={task.id + ' · ' + task.subject}
                          onClick={() => { onSelectTask(selectedTaskId === task.id ? null : task.id) }}
                        >
                          {taskBadgeOf(task.id)}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className={css.laneTracks} style={{ height: laneTracksHeight + 'px' }}>
                    <svg className={css.arrowLayer} width="100%" height={laneTracksHeight} aria-hidden="true">
                      {eventRoutes.map(({ event, from, to, x }) => {
                        if (from === undefined || to === undefined || from.index === to.index) return null
                        const y1 = (from.index + 0.5) * SQUAD_LANE_HEIGHT
                        const y2 = (to.index + 0.5) * SQUAD_LANE_HEIGHT
                        const direction = y2 >= y1 ? 1 : -1
                        const tipY = y2 - direction * 10
                        const baseY = tipY - direction * 7
                        const hue = agentHueOf(from.agent)
                        return (
                          <g key={event.id} data-edge-key={event.id}>
                            <line
                              className={css.arrow}
                              x1={x}
                              y1={y1}
                              x2={x}
                              y2={baseY}
                              stroke={hue}
                              vectorEffect="non-scaling-stroke"
                            />
                            <path
                              d={'M ' + x + ' ' + tipY + ' L ' + (x - 5) + ' ' + baseY + ' L ' + (x + 5) + ' ' + baseY + ' Z'}
                              fill={hue}
                            />
                          </g>
                        )
                      })}
                    </svg>
                    {eventRoutes.map(({ event, from, to, x }) => from !== undefined && to !== undefined && from.index !== to.index
                      ? (
                        <span
                          key={'source:' + event.id}
                          className={css.eventSource}
                          data-edge-source={event.id}
                          style={{
                            left: x + 'px',
                            top: (from.index + 0.5) * SQUAD_LANE_HEIGHT + 'px',
                            '--from-hue': agentHueOf(from.agent),
                          } as CSSProperties}
                          aria-hidden="true"
                        />
                      )
                      : null)}
                    {visibleAgents.map((agent, index) => {
                      const selected = selectedAgentId === agent.id
                      const hovered = hoveredOwner === agent.label
                      return (
                        <div
                          key={agent.id}
                          className={selected ? css.laneTrackSelected : hovered ? css.laneTrackHover : css.laneTrack}
                          style={{
                            height: SQUAD_LANE_HEIGHT + 'px',
                            top: index * SQUAD_LANE_HEIGHT + 'px',
                            '--lane-hue': agentHueOf(agent),
                          } as CSSProperties}
                          data-lane-track={agent.id}
                          onClick={() => { onSelectAgent(selected ? null : agent.id) }}
                        >
                          {trackEvents.filter(event => event.target.id === agent.id).map((event) => {
                            const slot = eventIndexOf.get(event.id) ?? 0
                            const x = xAt(slot)
                            const selectedEvent = selectedEventId === event.id
                            const sender = senderAgentOf(agents, event.senderLabel)
                            const fromHue = sender === undefined ? agentHueOf(agent) : agentHueOf(sender)
                            const kind = eventFilterOf(event)
                            return (
                              <button
                                key={event.id}
                                type="button"
                                className={[css.eventPoint, KIND_CLASS[kind], selectedEvent ? css.pointSelected : ''].filter(Boolean).join(' ')}
                                style={{
                                  left: x + 'px',
                                  '--lane-hue': agentHueOf(agent),
                                  '--from-hue': fromHue,
                                } as CSSProperties}
                                data-event-key={event.id}
                                data-record={event.kind}
                                data-target={agent.id}
                                data-squad-target={agent.id}
                                aria-label={eventAriaLabel(event, t)}
                                aria-pressed={selectedEvent}
                                title={formatSquadClock(event.time) + ' · ' + eventText(event)}
                                onClick={(clickEvent) => {
                                  clickEvent.stopPropagation()
                                  onSelectEvent(event)
                                }}
                              >
                                <span className={css.eventDot} aria-hidden="true">
                                  {event.kind === 'delegation' ? '+' : ''}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      )
                    })}
                    {hiddenQuiet > 0 && (
                      <div className={css.quietRow} style={{ top: laneTracksHeight + 'px' }}>
                        {t('squad.lanes.quietHidden', { count: String(hiddenQuiet) })}
                      </div>
                    )}
                  </div>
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
