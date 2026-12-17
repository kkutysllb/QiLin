/**
 * Shared tasks activity projection for the Session panel and its keyed slot
 * views: the expanded item content and the row-end control that opens the
 * Team page in the right Sidebar.
 */
import type { ReactNode } from 'react'
import type { TeamProjection, TeamTaskView } from '@qilin-agent/agent-team/client'
import type { SessionId } from '@qilin-agent/session/types'
import { IconChevronRightOutlineRegular, Tooltip } from '@qilin-agent/client-ui-primitives'
import type {
  SessionPanelActivityItem, SessionPanelActivityItemStatus,
} from '@qilin-agent/client-ui-session-panel/client'
import type { InjectFace, PropsLocale, PropsRuntime, TranslateNS } from '@qilin-agent/client-ui-slots'
import type {} from '@qilin-agent/client-ui-session/client'
import type { NS, TeamKey } from './locales.ts'
import css from './TeamBoard.module.css'

type VisibleTask = TeamTaskView & { status: Exclude<TeamTaskView['status'], 'deleted'> }

/** Synthetic activity id used when the team projection reports a board failure. */
export const TEAM_FAILURE_ACTIVITY_ID = '__team_failure__'

const statusKeys = {
  pending: 'status.pending', in_progress: 'status.in_progress', completed: 'status.completed',
} satisfies Record<VisibleTask['status'], TeamKey>

const activityStatuses = {
  pending: 'waiting', in_progress: 'running', completed: 'done',
} satisfies Record<VisibleTask['status'], SessionPanelActivityItemStatus>

function visibleTasks(team: TeamProjection): VisibleTask[] {
  return team.tasks.filter((task): task is VisibleTask => task.status !== 'deleted')
}

/**
 * Project one Lead Session's `agentTeam` projection into `SessionPanelActivityItem` rows.
 * Pending and blocked tasks both report `waiting`. Shared tasks carry no
 * state-change timestamp on the projection, so each row sets `time: null` and
 * the panel omits elapsed and relative times.
 * @param team - the Lead Session's `agentTeam` projection, or undefined.
 * @param t - `agent-team` dictionary translator.
 * @returns activity items, or an empty array while no Team is projected.
 */
export function teamActivities(team: TeamProjection | undefined, t: TranslateNS<typeof NS>): SessionPanelActivityItem[] {
  if (team === undefined) return []
  const rows: SessionPanelActivityItem[] = visibleTasks(team).map((task): SessionPanelActivityItem => {
    const owner = task.ownerName ?? t('unowned')
    const blocked = task.status === 'pending' && !task.ready
    return {
      id: task.id,
      status: activityStatuses[task.status],
      text: task.subject,
      time: null,
      action: { kind: 'expand' },
      details: {
        title: task.subject,
        statusText: blocked ? t('blocked') : t(statusKeys[task.status]),
        description: [t('hover.owner', { name: owner }), ...task.description ? [task.description] : []],
      },
    }
  })
  if (team.failure !== undefined) {
    const message = t('failure', { message: team.failure })
    rows.push({
      id: TEAM_FAILURE_ACTIVITY_ID,
      status: 'attention',
      text: message,
      time: null,
      details: { title: message },
    })
  }
  return rows
}

/** Full props of the shared-tasks expanded item content. */
export type TeamTaskContentProps =
  PropsRuntime<'conversation.session.panel.activity.item.content'>
  & PropsLocale<typeof NS>

/**
 * Render one expanded shared task's description and owner line. The board is
 * projected on the Lead Session, so a teammate's panel reads its Lead's
 * projection.
 * @param props - activity item id, the Session's snapshot hooks, and copy.
 * @returns the expanded task details, or null when the task is absent.
 */
export function TeamTaskContent({ itemId, sessionId, useSession, useSessions, t }: TeamTaskContentProps): ReactNode {
  const leadSessionId = useSession(snapshot => snapshot.subagent?.address.parentSessionId) ?? sessionId
  const team = useSessions(state => state.projectionsBySession[leadSessionId]?.values.agentTeam)
  const task = team === undefined ? undefined : visibleTasks(team).find(candidate => candidate.id === itemId)
  if (task === undefined) return null
  const owner = task.ownerName ?? t('unowned')
  return (
    <div className={css.details} data-team-task-details="">
      {task.description && <p className={css.description}>{task.description}</p>}
      <p className={css.owner} data-team-task-owner="">
        <span className={css.ownerLabel}>{t('owner')}: </span>
        <Tooltip label={owner} onlyWhenClipped delayMs={500} portal side="top">
          <span className={css.ownerValue}>{owner}</span>
        </Tooltip>
      </p>
    </div>
  )
}

/** Business face of the shared-task row's control. */
export interface TeamRowActionsInjected {
  /** Open the Team page of one conversation in the right Sidebar. */
  readonly openTeam: (sessionId: SessionId) => void
}

/** Full props of the shared-task row's control. */
export type TeamRowActionsProps =
  PropsRuntime<'conversation.session.panel.activity.item.actions'>
  & InjectFace<TeamRowActionsInjected>
  & PropsLocale<typeof NS>

/**
 * Offer to open the Team page in the right Sidebar from a shared-task row,
 * then close the panel's overlay.
 * @param props - the row's Session, the overlay control, the open callback, and copy.
 * @returns the control.
 */
export function TeamRowActions({ sessionId, dismissOverlay, openTeam, t }: TeamRowActionsProps): ReactNode {
  return (
    <Tooltip label={t('panel.openTeam')} delayMs={500} side="bottom" align="end" portal>
      <button
        type="button"
        aria-label={t('panel.openTeam')}
        data-team-open-page=""
        onClick={() => {
          openTeam(sessionId)
          dismissOverlay()
        }}
      >
        <IconChevronRightOutlineRegular size={14} />
      </button>
    </Tooltip>
  )
}
