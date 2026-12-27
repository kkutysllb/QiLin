import type {} from '@qilin-agent/client-ui-session-status/client'
/**
 * The `agent-team` conversation View: the Mission Pulse page over one
 * conversation family — summary header, Agent Network, cross-agent lanes,
 * Teamwork Tasks, Event Inspection, the roster, and the task write forms.
 *
 * The page reads the lead Session's `agentTeam` projection through the shared
 * Session store and the family's live Session/status seats; every committed
 * write arrives as a projection push, so the page keeps no board copy of its
 * own. The write face records each outcome in the page store this body reads.
 */
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import type { SessionId } from '@qilin-agent/session/types'
import type { TeamMemberProjection, TeamTaskView as TeamTask } from '@qilin-agent/agent-team/client'
import type {} from '@qilin-agent/api-session-controller/client'
import {
  IconChecklistOutlineRegular, IconCloseOutlineRegular, IconPlusOutlineRegular,
  IconRefreshOutlineMedium, IconSearchOutlineRegular, IconTrashOutlineRegular, IconUserOutlineRegular,
  IconUsersOutlineRegular, StateDot,
} from '@qilin-agent/client-ui-primitives'
import type {
  InjectFace, PropsLocale, PropsRuntime, PropsStore, TranslateNS,
} from '@qilin-agent/client-ui-slots'
import type {} from '@qilin-agent/client-ui-session/client'
import type {} from '@qilin-agent/client-locale/client'
import type {} from '@qilin-agent/client-ui-renderer/client'
import {
  emptyTeamDraft, isTeamDraftCommittable, memberDotState, memberStatusKey,
  teamDraftOf, teamFormFieldsOf,
  type TeamDraft,
} from './team-model.ts'
import { useMemberFacts } from './member-facts.ts'
import { SquadFormation } from './SquadFormation.tsx'
import { SquadLanes } from './SquadLanes.tsx'
import { FleetTimeline } from './FleetTimeline.tsx'
import { PulseEvents } from './PulseEvents.tsx'
import { TaskCardHead, TaskFacts } from './TaskCardParts.tsx'
import {
  agentHueOf, dependencyChainOf, filterTeamTasks, groupTasksByOwner, messageCountOf, ownerHueOf,
  taskBadgeOf, taskFilterCounts, workItemsOf,
  type TeamTaskFilter,
} from './pulse-model.ts'
import { collaborationEvents, type CollaborationEvent } from './squad-model.ts'
import { useFormation } from './use-formation.ts'
import type { createTeamPageStore } from './team-page-store.ts'
import type { TeamPageInjected } from './team-writes.ts'
import { NS } from './locales.ts'
import css from './TeamBody.module.css'

/** The body's composed props: the View seat it renders on, its store, its face, and its copy. */
export type TeamBodyProps =
  & PropsRuntime<'conversation.view'>
  & PropsStore<ReturnType<typeof createTeamPageStore>>
  & InjectFace<TeamPageInjected>
  & PropsLocale<typeof NS>

/** The create or edit form the page may show, one at a time. */
type PageForm = { readonly kind: 'create'; readonly draft: TeamDraft }
  | { readonly kind: 'edit'; readonly task: TeamTask; readonly draft: TeamDraft }
  | null

/** Shared props of the page's parts: the tab identity, the copy, and the write-busy flag. */
type PagePartProps =
  & Pick<TeamBodyProps, 'sessionId' | 't'>
  & { readonly busy: boolean }

/** One roster card: activity dot, durable name, live status, and the open action. */
function MemberRow({
  member, sessionId, useSessions, useSessionStatus, openTeammate, t,
}: PagePartProps
  & Pick<TeamBodyProps, 'useSessions' | 'useSessionStatus'>
  & Pick<TeamPageInjected, 'openTeammate'>
  & { member: TeamMemberProjection }): ReactNode {
  const { model, status, isCurrent } = useMemberFacts(member, sessionId, { useSessions, useSessionStatus })
  const openable = !isCurrent && status !== 'failed' && status !== 'provisioning'
  return (
    <button
      type="button"
      className={css.member}
      disabled={!openable}
      onClick={() => { openTeammate(sessionId, member.id) }}
    >
      <span className={css.memberDot}>
        {status === 'inactive'
          ? <IconUserOutlineRegular size={14} className={css.inactiveGlyph} />
          : <StateDot state={memberDotState(status)} />}
      </span>
      <span className={css.memberText}>
        <span className={css.memberName}>
          <span className={css.memberNameText}>{member.name}</span>
          {isCurrent && <span className={css.currentTag}>{t('current')}</span>}
        </span>
        <small>
          {t(memberStatusKey(status))}
          {model !== undefined && <span className={css.memberModel}>{` · ${t('model')}: ${model}`}</span>}
        </small>
        {member.error !== undefined && <small className={css.diagnostic}>{member.error}</small>}
      </span>
    </button>
  )
}

/** The owner select: every live roster name plus the unowned release option. */
function OwnerSelect({
  task, members, sessionId, busy, reassignTask, t,
}: PagePartProps & { task: TeamTask; members: readonly TeamMemberProjection[] }
  & Pick<TeamPageInjected, 'reassignTask'>): ReactNode {
  return (
    <label className={css.ownerSelect}>
      <span>{t('owner')}</span>
      <select
        value={task.ownerName ?? ''}
        disabled={busy}
        aria-label={t('owner')}
        onChange={(event) => {
          const owner = event.target.value
          reassignTask(sessionId, task, owner === '' ? undefined : owner)
        }}
      >
        <option value="">{t('unowned')}</option>
        {members.filter(member => member.phase === 'active').map(member => (
          <option key={member.id} value={member.name}>{member.name}</option>
        ))}
      </select>
    </label>
  )
}

/** One task card: badge, subject/status, description, facts, and the board controls. */
function TaskCard({
  task, members, sessionId, busy, openEdit, transitionTask, reassignTask, highlighted, onHoverOwner,
  hue, focused, chainMember, t,
}: PagePartProps
  & { task: TeamTask; members: readonly TeamMemberProjection[]; openEdit: (task: TeamTask) => void }
  & { highlighted: boolean; onHoverOwner: (name: string | undefined) => void; hue: string; focused: boolean; chainMember: boolean }
  & Pick<TeamPageInjected, 'transitionTask' | 'reassignTask'>): ReactNode {
  const [armed, setArmed] = useState(false)
  return (
    <article
      className={[
        css.task,
        highlighted && css.taskLinked,
        focused && css.taskFocused,
        chainMember && css.taskInChain,
      ].filter(Boolean).join(' ')}
      style={{ '--task-hue': hue } as CSSProperties}
      data-team-task={task.id}
      data-squad-task={task.id}
      data-team-task-linked={highlighted ? '' : undefined}
      onMouseEnter={() => { onHoverOwner(task.ownerName) }}
      onMouseLeave={() => { onHoverOwner(undefined) }}
    >
      <div className={css.taskHeadRow}>
        <span className={css.taskBadge} title={task.id}>{taskBadgeOf(task.id)}</span>
        <TaskCardHead task={task} styles={css} t={t} />
      </div>
      {task.description !== '' && (
        <p className={css.taskDescription} title={task.description}>{task.description}</p>
      )}
      <div className={css.meta}>
        <span>{task.id}</span>
        <TaskFacts task={task} styles={css} t={t} />
      </div>
      <div className={css.controls}>
        <OwnerSelect task={task} members={members} sessionId={sessionId} busy={busy} reassignTask={reassignTask} t={t} />
        <span className={css.actions}>
          {task.status === 'in_progress' && (
            <button type="button" className={css.actionButton} disabled={busy}
              onClick={() => { transitionTask(sessionId, task, 'complete') }}>
              {t('complete')}
            </button>
          )}
          {task.status === 'completed' && (
            <button type="button" className={css.actionButton} disabled={busy}
              onClick={() => { transitionTask(sessionId, task, 'reopen') }}>
              {t('reopen')}
            </button>
          )}
          <button
            type="button"
            className={css.actionButton}
            disabled={busy}
            onClick={() => { openEdit(task) }}
          >
            {t('edit')}
          </button>
          <button
            type="button"
            className={armed ? `${css.actionButton} ${css.deleteArmed}` : css.actionButton}
            disabled={busy}
            onClick={() => {
              if (!armed) {
                setArmed(true)
                return
              }
              setArmed(false)
              transitionTask(sessionId, task, 'delete')
            }}
          >
            <IconTrashOutlineRegular size={13} />
            {t(armed ? 'deleteArmed' : 'delete')}
          </button>
        </span>
      </div>
    </article>
  )
}

/** The create or edit form; the commit and change callbacks belong to the page. */
function TaskForm({
  title, draft, busy, change, commit, cancel, t,
}: {
  title: string
  draft: TeamDraft
  busy: boolean
  change: (part: Partial<TeamDraft>) => void
  commit: () => void
  cancel: () => void
  t: TranslateNS<typeof NS>
}): ReactNode {
  return (
    <form className={css.form} onSubmit={(event) => { event.preventDefault() }}>
      <strong>{title}</strong>
      <input
        className={css.textInput}
        value={draft.subject}
        placeholder={t('placeholder.subject')}
        aria-label={t('subject')}
        disabled={busy}
        onChange={(event) => { change({ subject: event.target.value }) }}
      />
      <textarea
        className={css.textInput}
        value={draft.description}
        placeholder={t('placeholder.description')}
        aria-label={t('description')}
        rows={3}
        disabled={busy}
        onChange={(event) => { change({ description: event.target.value }) }}
      />
      <input
        className={css.textInput}
        value={draft.blockers}
        placeholder={t('placeholder.blockers')}
        aria-label={t('blockedBy')}
        disabled={busy}
        onChange={(event) => { change({ blockers: event.target.value }) }}
      />
      <input
        className={css.textInput}
        value={draft.scopes}
        placeholder={t('placeholder.scopes')}
        aria-label={t('writeScopes')}
        disabled={busy}
        onChange={(event) => { change({ scopes: event.target.value }) }}
      />
      <small className={css.hint}>{t('formHint')}</small>
      <div className={css.actions}>
        <button type="button" className={css.actionButton} disabled={busy} onClick={cancel}>{t('cancel')}</button>
        <button
          type="button"
          className={css.commitButton}
          disabled={busy || !isTeamDraftCommittable(draft)}
          onClick={commit}
        >
          {t('commit')}
        </button>
      </div>
    </form>
  )
}

/** Status tabs in the Teamwork Tasks card, with counts. */
const FILTERS: readonly { readonly key: TeamTaskFilter; readonly label: 'squad.tasks.all' | 'squad.tasks.inProgress' | 'squad.tasks.pending' | 'squad.tasks.completed' }[] = [
  { key: 'all', label: 'squad.tasks.all' },
  { key: 'in_progress', label: 'squad.tasks.inProgress' },
  { key: 'pending', label: 'squad.tasks.pending' },
  { key: 'completed', label: 'squad.tasks.completed' },
]

/**
 * Render the Mission Pulse Team page.
 * @param props - the tab's shares, the page store, the write face, and the copy.
 * @returns the page.
 */
export function TeamBody({
  sessionId, useSession, useSessions, useSessionStatus, useStore, actions,
  openTeammate, openAgent, refresh, refreshAgent, createTask, editTask, transitionTask, reassignTask, t,
}: TeamBodyProps): ReactNode {
  const [form, setForm] = useState<PageForm>(null)
  /** The formation card and the board rows light each other through this owner name. */
  const [hoveredOwner, setHoveredOwner] = useState<string | undefined>(undefined)
  /** A commit awaiting its settlement: the form closes when the store stays notice-free. */
  const [closingForm, setClosingForm] = useState(false)
  const [selectedAgentId, setSelectedAgentId] = useState<SessionId | null>(null)
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null)
  const [eventReveal, setEventReveal] = useState<{ readonly id: string } | null>(null)
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [taskFilter, setTaskFilter] = useState<TeamTaskFilter>('all')
  const [taskQuery, setTaskQuery] = useState('')
  const busy = useStore(state => state.busy)
  const notice = useStore(state => state.notice)
  const leadSessionId = useSession(snapshot => snapshot.subagent?.address.parentSessionId) ?? sessionId
  const team = useSessions(state => state.projectionsBySession[leadSessionId]?.values.agentTeam)
  const opening = useSession(snapshot => snapshot.openState === 'loading')
  const listing = useSessions(state => state.phase === 'pending')
  const { agents, counts } = useFormation({ sessionId, useSessions, useSessionStatus })
  const events = useMemo(() => collaborationEvents(agents), [agents])
  const workItems = useMemo(() => workItemsOf(team, agents), [team, agents])
  const tasks = team?.tasks ?? []
  const selectedAgent = selectedAgentId === null ? undefined : agents.find(agent => agent.id === selectedAgentId)
  const scopedTasks = selectedAgent === undefined ? tasks : tasks.filter(task => task.ownerName === selectedAgent.label)
  const filterCounts = taskFilterCounts(scopedTasks)
  const visibleTasks = filterTeamTasks(scopedTasks, taskFilter, taskQuery)
  const taskGroups = groupTasksByOwner(visibleTasks, agents)
  const dependencyChain = dependencyChainOf(tasks, selectedTaskId)

  useEffect(() => {
    setForm(null)
    setClosingForm(false)
    setHoveredOwner(undefined)
    setSelectedAgentId(null)
    setSelectedEventId(null)
    setEventReveal(null)
    setSelectedTaskId(null)
    setTaskFilter('all')
    setTaskQuery('')
  }, [sessionId])

  useEffect(() => {
    if (!closingForm || busy) return
    setClosingForm(false)
    if (notice === undefined) setForm(null)
  }, [closingForm, busy, notice])

  const focusTask = (id: string | null): void => {
    setSelectedTaskId(id)
    if (id !== null) {
      setTaskFilter('all')
      setTaskQuery('')
      setSelectedAgentId(null)
    }
  }
  const selectEvent = (event: CollaborationEvent | null): void => {
    setSelectedEventId(event === null ? null : event.id)
    if (event !== null) setSelectedTaskId(null)
  }
  const revealEvent = (event: CollaborationEvent): void => {
    setSelectedEventId(event.id)
    setSelectedTaskId(null)
    setEventReveal({ id: event.id })
  }
  const groups = taskGroups
  const totalWork = workItems.length
  const messages = messageCountOf(agents)

  return (
    <div className={css.root} data-team-page>
      <header className={css.missionHeader}>
        <div className={css.missionHeading}>
          <div className={css.eyebrow}>{t('pulse.eyebrow')}</div>
          <div className={css.missionTitleRow}>
            <span className={css.beacon} aria-hidden><i /><i /><i /></span>
            <h2>{t('pulse.title')}</h2>
          </div>
          <p className={css.missionSubtitle}>{t('pulse.subtitle')}</p>
        </div>
        <dl className={css.missionStats}>
          <div className={css.stat}>
            <dt>{t('pulse.agents')}</dt>
            <dd>{counts.agents}</dd>
          </div>
          <div className={css.stat}>
            <dt>{t('pulse.running')}</dt>
            <dd>{counts.running}</dd>
          </div>
          <div className={css.stat}>
            <dt>{t('pulse.workItems')}</dt>
            <dd>{totalWork}</dd>
          </div>
          <div className={`${css.stat} ${css.statMessages}`}>
            <dt>{t('pulse.messages')}</dt>
            <dd>{messages}</dd>
          </div>
        </dl>
      </header>

      {busy && (
        <div className={css.notice} role="status"><StateDot state="ongoing" />{t('busy')}</div>
      )}
      {notice !== undefined && (
        <div
          className={notice.kind === 'conflict' ? `${css.notice} ${css.warningNotice}` : `${css.notice} ${css.errorNotice}`}
          role="alert"
        >
          <StateDot state={notice.kind === 'conflict' ? 'warning' : 'error'} />
          {notice.kind === 'conflict' ? t('conflict') : t('rejected', { message: notice.message })}
          <button
            type="button"
            className={css.noticeClose}
            aria-label={t('notice.close')}
            disabled={busy}
            onClick={actions.cleared}
          >
            <IconCloseOutlineRegular size={12} />
          </button>
        </div>
      )}
      {team === undefined && (
        <div className={css.notice} role="status">
          <StateDot state={opening || listing ? 'ongoing' : 'warning'} />
          {t(opening || listing ? 'loading' : 'unavailable')}
        </div>
      )}
      {team !== undefined && team.failure !== undefined && (
        <div className={`${css.notice} ${css.errorNotice}`} role="alert">
          <StateDot state="error" />{t('failure', { message: team.failure })}
        </div>
      )}

      <FleetTimeline
        agents={agents}
        events={events}
        selectedAgentId={selectedAgentId}
        onSelectAgent={(id) => {
          setSelectedAgentId(id)
          if (id !== null) setSelectedEventId(null)
        }}
        t={t}
      />

      <div className={css.pulseMain}>
        <section className={`${css.card} ${css.networkCard}`} aria-label={t('pulse.network.title')} data-agent-network>
          <div className={css.cardHead}>
            <div className={css.cardHeading}>
              <h3 className={css.cardTitle}>
                <IconUsersOutlineRegular size={14} />
                {t('pulse.network.title')}
              </h3>
              <p className={css.cardSub}>{t('pulse.network.subtitle')}</p>
            </div>
            <div className={css.cardTools}>
              <button type="button" className={css.actionButton} disabled={busy} onClick={() => { refresh(sessionId) }}>
                <IconRefreshOutlineMedium size={13} />
                {t('refresh')}
              </button>
            </div>
          </div>
          <SquadFormation
            sessionId={sessionId}
            useSessions={useSessions}
            useSessionStatus={useSessionStatus}
            hoveredOwner={hoveredOwner}
            onHoverOwner={setHoveredOwner}
            openAgent={openAgent}
            refreshAgent={refreshAgent}
            t={t}
          />
        </section>

        <div className={css.sideCol}>
          <section className={`${css.card} ${css.timelineCard}`} aria-label={t('squad.timeline')} data-collaboration-card>
            <div className={css.cardHead}>
              <div className={css.cardHeading}>
                <h3 className={css.cardTitle}>
                  <IconUsersOutlineRegular size={14} />
                  {t('squad.timeline')}
                </h3>
              </div>
            </div>
            <SquadLanes
              agents={agents}
              events={events}
              tasks={tasks}
              hoveredOwner={hoveredOwner}
              selectedAgentId={selectedAgentId}
              onSelectAgent={(id) => { setSelectedAgentId(id); if (id !== null) setSelectedEventId(null) }}
              selectedEventId={selectedEventId}
              onSelectEvent={revealEvent}
              selectedTaskId={selectedTaskId}
              onSelectTask={focusTask}
              onOpenAgent={(agent) => { openTeammate(sessionId, agent.id) }}
              t={t}
            />
          </section>

          <section className={`${css.card} ${css.tasksCard}`} aria-label={t('squad.collabTasks')} data-collaboration-tasks>
            <div className={css.cardHead}>
              <div className={css.cardHeading}>
                <h3 className={css.cardTitle}>
                  <IconChecklistOutlineRegular size={14} />
                  {t('squad.collabTasks')}
                </h3>
              </div>
              <div className={css.cardTools}>
                <span className={css.cardSub}>
                  {t('squad.tasks.count', { shown: String(visibleTasks.length), total: String(totalWork) })}
                </span>
                <button
                  type="button"
                  className={form?.kind === 'create' ? `${css.actionButton} ${css.toolbarActive}` : css.actionButton}
                  disabled={busy}
                  onClick={() => {
                    setClosingForm(false)
                    setForm(current => current?.kind === 'create' ? null : { kind: 'create', draft: emptyTeamDraft() })
                  }}
                >
                  <IconPlusOutlineRegular size={13} />
                  {t('create')}
                </button>
              </div>
            </div>
            <div className={css.tasksToolbar}>
              <div className={css.filterTabs} role="group" aria-label={t('squad.tasks.filterLabel')}>
                {FILTERS.map(filter => (
                  <button
                    key={filter.key}
                    type="button"
                    className={taskFilter === filter.key ? css.filterTabActive : css.filterTab}
                    aria-pressed={taskFilter === filter.key}
                    onClick={() => { setTaskFilter(filter.key) }}
                  >
                    {t(filter.label, { count: String(filterCounts[filter.key]) })}
                  </button>
                ))}
              </div>
              <label className={css.taskSearch}>
                <IconSearchOutlineRegular size={13} />
                <input
                  type="search"
                  value={taskQuery}
                  placeholder={t('squad.tasks.search')}
                  aria-label={t('squad.tasks.search')}
                  onChange={(event) => { setTaskQuery(event.target.value) }}
                />
              </label>
              {selectedAgent !== undefined && (
                <button
                  type="button"
                  className={css.agentFilter}
                  aria-label={t('squad.events.clearAgent', { name: selectedAgent.label })}
                  onClick={() => { setSelectedAgentId(null) }}
                >
                  <span className={css.agentFilterDot} style={{ '--lane-hue': agentHueOf(selectedAgent) } as CSSProperties} aria-hidden />
                  {selectedAgent.label}
                  <IconCloseOutlineRegular size={11} />
                </button>
              )}
            </div>

            {form?.kind === 'create' && (
              <TaskForm
                title={t('create')}
                draft={form.draft}
                busy={busy}
                change={(part) => { setForm({ kind: 'create', draft: { ...form.draft, ...part } }) }}
                commit={() => {
                  createTask(sessionId, teamFormFieldsOf(form.draft))
                  setClosingForm(true)
                }}
                cancel={() => { setForm(null) }}
                t={t}
              />
            )}
            {form?.kind === 'edit' && (
              <TaskForm
                title={t('edit')}
                draft={form.draft}
                busy={busy}
                change={(part) => { setForm({ kind: 'edit', task: form.task, draft: { ...form.draft, ...part } }) }}
                commit={() => {
                  editTask(sessionId, form.task, teamFormFieldsOf(form.draft))
                  setClosingForm(true)
                }}
                cancel={() => { setForm(null) }}
                t={t}
              />
            )}

            {team !== undefined && tasks.length === 0
              ? <p className={css.emptyNotice}>{t('empty')}</p>
              : team === undefined
                ? null
                : visibleTasks.length === 0
                  ? <p className={css.emptyNotice}>{t('squad.tasks.noMatch')}</p>
                  : (
                    <div className={css.taskGroups} data-team-tasks data-squad-tasks>
                      {groups.map((group) => {
                        const owner = group.owner
                        const ownerName = group.ownerName
                        const hue = ownerHueOf(agents, ownerName)
                        const status = owner === undefined
                          ? undefined
                          : owner.activity === 'running'
                            ? t('squad.activity.running')
                            : owner.activity === 'done' ? t('squad.tasks.ownerActivity.done') : t('squad.activity.idle')
                        const dot = owner === undefined ? 'idle' : owner.activity === 'running' ? 'ongoing' : owner.activity === 'done' ? 'done' : 'idle'
                        return (
                          <div key={ownerName ?? '__unowned__'} className={css.taskGroup} data-task-group={ownerName ?? 'unowned'}>
                            <div className={css.taskGroupHead}>
                              <span className={css.taskGroupAvatar} style={{ '--task-hue': hue } as CSSProperties} aria-hidden>
                                {owner === undefined ? (ownerName === undefined ? '–' : ownerName.slice(0, 1).toUpperCase()) : owner.isLead ? t('squad.role.leadGlyph') : owner.ordinal}
                              </span>
                              <span className={css.taskGroupInfo}>
                                <span className={css.taskGroupName}>{ownerName ?? t('unowned')}</span>
                                {status !== undefined && (
                                  <span className={css.taskGroupStatus}><StateDot state={dot} size={7} />{status}</span>
                                )}
                              </span>
                              <span className={css.taskGroupCount}>{t('squad.tasks.groupCount', { count: String(group.tasks.length) })}</span>
                            </div>
                            <div className={css.tasks}>
                              {group.tasks.map(task => (
                                <TaskCard
                                  key={task.id}
                                  task={task}
                                  members={team.members}
                                  sessionId={sessionId}
                                  busy={busy}
                                  openEdit={(task2) => {
                                    setClosingForm(false)
                                    setForm({ kind: 'edit', task: task2, draft: teamDraftOf(task2) })
                                  }}
                                  transitionTask={transitionTask}
                                  reassignTask={reassignTask}
                                  highlighted={hoveredOwner !== undefined && task.ownerName === hoveredOwner}
                                  onHoverOwner={setHoveredOwner}
                                  hue={ownerHueOf(agents, task.ownerName)}
                                  focused={selectedTaskId === task.id}
                                  chainMember={selectedTaskId !== null && dependencyChain.has(task.id) && selectedTaskId !== task.id}
                                  t={t}
                                />
                              ))}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
          </section>
        </div>
      </div>

      <section className={`${css.card} ${css.eventsCard}`} aria-label={t('squad.events.title')} data-event-inspection>
        <PulseEvents
          sessionId={sessionId}
          agents={agents}
          events={events}
          selectedAgentId={selectedAgentId}
          onSelectAgent={(id) => { setSelectedAgentId(id); if (id !== null) setSelectedTaskId(null) }}
          selectedEventId={selectedEventId}
          onSelectEvent={selectEvent}
          revealEvent={eventReveal ?? undefined}
          openAgent={openAgent}
          openTeammate={openTeammate}
          t={t}
        />
      </section>

      {team !== undefined && (
        <section className={css.card} aria-label={t('roster')}>
          <div className={css.cardHead}>
            <h3 className={css.cardTitle}>
              <IconUsersOutlineRegular size={14} />
              {t('roster')}
              <span className={css.count}>{team.members.length}</span>
            </h3>
          </div>
          <div className={css.roster} data-team-roster>
            {team.members.map(member => (
              <MemberRow
                key={member.id}
                member={member}
                sessionId={sessionId}
                useSessions={useSessions}
                useSessionStatus={useSessionStatus}
                openTeammate={openTeammate}
                busy={busy}
                t={t}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
