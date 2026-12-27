/**
 * Event Inspection: the family's collaboration records with kind tabs, search,
 * one selected-agent filter, and a detail panel that can narrow the page to a
 * participant or open its conversation.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { SessionId } from '@qilin-agent/session/types'
import type { SessionTarget } from '@qilin-agent/api-session-controller/client'
import type { TranslateNS } from '@qilin-agent/client-ui-slots'
import { IconCloseOutlineRegular, IconSearchOutlineRegular } from '@qilin-agent/client-ui-primitives'
import {
  agentHueOf, eventFilterOf, filterPulseEvents, senderAgentOf,
  type PulseEventFilter,
} from './pulse-model.ts'
import type { CollaborationEvent, SquadAgent } from './squad-model.ts'
import type { NS } from './locales.ts'
import css from './PulseEvents.module.css'

/** Props of the Event Inspection panel. */
export interface PulseEventsProps {
  readonly sessionId: SessionId
  readonly agents: readonly SquadAgent[]
  readonly events: readonly CollaborationEvent[]
  readonly selectedAgentId: SessionId | null
  readonly onSelectAgent: (id: SessionId | null) => void
  readonly selectedEventId: string | null
  readonly onSelectEvent: (event: CollaborationEvent | null) => void
  /** A lane-node request: the inspector clears hiding filters and scrolls the row into view. */
  readonly revealEvent?: { readonly id: string } | undefined
  readonly openAgent: (target: SessionTarget) => void
  readonly openTeammate: (sessionId: SessionId, childSessionId: SessionId) => void
  readonly t: TranslateNS<typeof NS>
}

interface KindTab {
  readonly key: PulseEventFilter
  readonly label: string
}

function clockOf(ms: number): string {
  return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(ms))
}

function dateOf(ms: number): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(ms))
}

function kindKey(kind: Exclude<PulseEventFilter, 'all'>): 'squad.events.kind.agent' | 'squad.events.kind.team' | 'squad.events.kind.delegation' {
  if (kind === 'delegation') return 'squad.events.kind.delegation'
  return kind === 'team-message' ? 'squad.events.kind.team' : 'squad.events.kind.agent'
}

const BADGE_CLASS: Readonly<Record<Exclude<PulseEventFilter, 'all'>, string | undefined>> = {
  'agent-message': css.badgeAgent,
  'team-message': css.badgeTeam,
  delegation: css.badgeDelegation,
}

/** Render the Event Inspection card. */
export function PulseEvents({
  sessionId, agents, events, selectedAgentId, onSelectAgent,
  selectedEventId, onSelectEvent, revealEvent, openAgent, openTeammate, t,
}: PulseEventsProps): ReactNode {
  const [kind, setKind] = useState<PulseEventFilter>('all')
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const handledReveal = useRef<{ readonly id: string } | null>(null)
  const selectedAgent = selectedAgentId === null ? undefined : agents.find(agent => agent.id === selectedAgentId)
  const selectedEvent = selectedEventId === null ? undefined : events.find(event => event.id === selectedEventId)

  const counts = useMemo(() => {
    const base: Record<PulseEventFilter, number> = { all: events.length, 'agent-message': 0, 'team-message': 0, delegation: 0 }
    for (const event of events) base[eventFilterOf(event)] += 1
    return base
  }, [events])
  const tabs: readonly KindTab[] = [
    { key: 'all', label: t('squad.events.all', { count: String(counts.all) }) },
    { key: 'agent-message', label: t('squad.events.messages', { count: String(counts['agent-message']) }) },
    { key: 'team-message', label: t('squad.events.teamMessages', { count: String(counts['team-message']) }) },
    { key: 'delegation', label: t('squad.events.delegations', { count: String(counts.delegation) }) },
  ]
  const visible = useMemo(
    () => filterPulseEvents(events, agents, kind, query, selectedAgentId),
    [events, agents, kind, query, selectedAgentId],
  )
  const senderAgent = selectedEvent === undefined
    ? undefined
    : senderAgentOf(agents, selectedEvent.senderLabel)
  const targetAgent = selectedEvent === undefined ? undefined : selectedEvent.target
  const openDetail = selectedEvent !== undefined && targetAgent !== undefined
  const target = targetAgent
  const previewOf = (event: CollaborationEvent): string => event.kind === 'delegation'
    ? t('squad.timeline.row', { parent: event.senderLabel, child: event.target.label })
    : event.text
  const openTarget = (agent: SquadAgent): void => {
    if (agent.isLead) openAgent(agent.id)
    else openTeammate(sessionId, agent.id)
  }

  useEffect(() => {
    if (revealEvent === undefined) {
      handledReveal.current = null
      return
    }
    if (handledReveal.current === revealEvent || revealEvent.id !== selectedEventId) return
    if (!events.some(event => event.id === revealEvent.id)) return
    if (!visible.some(event => event.id === revealEvent.id)) {
      setKind('all')
      setQuery('')
      const agentScoped = selectedAgentId === null
        || filterPulseEvents(events, agents, 'all', '', selectedAgentId)
          .some(event => event.id === revealEvent.id)
      if (!agentScoped) onSelectAgent(null)
      return
    }
    const row = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[data-pulse-event]') ?? [])
      .find(node => node.getAttribute('data-pulse-event') === revealEvent.id)
    if (row === undefined) return
    handledReveal.current = revealEvent
    /* v8 ignore next -- jsdom lacks scrollIntoView; browsers always have it. */
    if (typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [agents, events, kind, onSelectAgent, query, revealEvent, selectedAgentId, selectedEventId, visible])

  return (
    <div className={css.root} data-pulse-events ref={rootRef}>
      <div className={css.header}>
        <div className={css.titleGroup}>
          <span className={css.eyebrow} aria-hidden>↑</span>
          <h3>{t('squad.events.title')}</h3>
        </div>
        <span className={css.showing}>{t('squad.events.showing', { shown: String(visible.length), total: String(events.length) })}</span>
      </div>
      <div className={css.controls}>
        <div className={css.tabs} role="group" aria-label={t('squad.events.filterLabel')}>
          {tabs.map(tab => (
            <button
              key={tab.key}
              type="button"
              className={kind === tab.key ? css.tabActive : css.tab}
              aria-pressed={kind === tab.key}
              onClick={() => { setKind(tab.key) }}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <label className={css.search}>
          <IconSearchOutlineRegular size={13} />
          <input
            type="search"
            value={query}
            placeholder={t('squad.events.search')}
            aria-label={t('squad.events.search')}
            onChange={(event) => { setQuery(event.target.value) }}
          />
        </label>
        {selectedAgent !== undefined && (
          <button
            type="button"
            className={css.agentFilter}
            aria-label={t('squad.events.clearAgent', { name: selectedAgent.label })}
            onClick={() => { onSelectAgent(null) }}
          >
            <span className={css.agentFilterDot} style={{ '--lane-hue': agentHueOf(selectedAgent) } as CSSProperties} aria-hidden />
            {selectedAgent.label}
            <IconCloseOutlineRegular size={11} />
          </button>
        )}
      </div>
      <div className={selectedEvent === undefined ? css.body : `${css.body} ${css.bodyWithDetail}`}>
        {visible.length === 0
          ? <p className={css.empty}>{events.length === 0 ? t('squad.timeline.empty') : t('squad.events.noMatch')}</p>
          : (
            <ol className={css.list} data-pulse-event-list>
              {visible.map((event) => {
                const kindOfEvent = eventFilterOf(event)
                const selected = selectedEventId === event.id
                const from = senderAgentOf(agents, event.senderLabel)
                const to = event.target
                return (
                  <li key={event.id}>
                    <button
                      type="button"
                      className={selected ? css.rowSelected : css.row}
                      data-pulse-event={event.id}
                      data-pulse-kind={kindOfEvent}
                      aria-pressed={selected}
                      onClick={() => { onSelectEvent(selected ? null : event) }}
                    >
                      <time className={css.time}>{clockOf(event.time)}</time>
                      <span className={css.avatar} style={{ '--lane-hue': from === undefined ? 'var(--qilin-alias-border-l2)' : agentHueOf(from) } as CSSProperties} aria-hidden>
                        {from === undefined ? event.senderLabel.slice(0, 1).toUpperCase() : from.isLead ? t('squad.role.leadGlyph') : from.ordinal}
                      </span>
                      <span className={css.sender}>{event.senderLabel}</span>
                      <span className={css.arrow} aria-hidden>→</span>
                      <span className={css.avatar} style={{ '--lane-hue': agentHueOf(to) } as CSSProperties} aria-hidden>
                        {to.isLead ? t('squad.role.leadGlyph') : to.ordinal}
                      </span>
                      <span className={css.target}>
                        {to.label}
                        {to.isCurrent && <span className={css.current}>{t('squad.current')}</span>}
                      </span>
                      <span className={css.preview} title={previewOf(event)}>{previewOf(event)}</span>
                      <span className={[css.badge, BADGE_CLASS[kindOfEvent]].filter(Boolean).join(' ')}>
                        {t(kindKey(kindOfEvent))}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
        {openDetail && target !== undefined && (
          <aside className={css.detail} data-pulse-event-detail aria-label={t('squad.events.detail')}>
            <div className={css.detailHead}>
              <div className={css.detailMeta}>
                <span className={css.badge}>{t(kindKey(eventFilterOf(selectedEvent)))}</span>
                <time className={css.detailTime}>{dateOf(selectedEvent.time)}</time>
              </div>
              <button
                type="button"
                className={css.close}
                aria-label={t('squad.events.closeDetail')}
                onClick={() => { onSelectEvent(null) }}
              >
                <IconCloseOutlineRegular size={12} />
              </button>
            </div>
            <div className={css.participants}>
              <div className={css.participant} style={{ '--lane-hue': senderAgent === undefined ? 'var(--qilin-alias-border-l2)' : agentHueOf(senderAgent) } as CSSProperties}>
                <span className={css.participantRole}>{t('squad.events.sender')}</span>
                <span className={css.avatar} aria-hidden>{senderAgent === undefined ? selectedEvent.senderLabel.slice(0, 1).toUpperCase() : senderAgent.isLead ? t('squad.role.leadGlyph') : senderAgent.ordinal}</span>
                <span className={css.participantName}>{selectedEvent.senderLabel}</span>
              </div>
              <span className={css.arrow} aria-hidden>→</span>
              <div className={css.participant} style={{ '--lane-hue': agentHueOf(target) } as CSSProperties}>
                <span className={css.participantRole}>{t('squad.events.recipient')}</span>
                <span className={css.avatar} aria-hidden>{target.isLead ? t('squad.role.leadGlyph') : target.ordinal}</span>
                <span className={css.participantName}>
                  {target.label}
                  {target.isCurrent && <span className={css.current}>{t('squad.current')}</span>}
                </span>
              </div>
            </div>
            <div className={css.message}>
              {selectedEvent.kind === 'delegation'
                ? previewOf(selectedEvent)
                : selectedEvent.text}
            </div>
            <div className={css.detailActions}>
              <button
                type="button"
                className={css.action}
                onClick={() => { onSelectAgent(target.id) }}
              >
                {t('squad.events.filterAgent', { name: target.label })}
              </button>
              <button
                type="button"
                className={css.action}
                onClick={() => { openTarget(target) }}
              >
                {t('squad.events.openAgent')}
              </button>
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
