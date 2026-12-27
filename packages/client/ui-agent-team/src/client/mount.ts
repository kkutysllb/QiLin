/** Source-safe Agent Teams browser registration: write bridge, shared-tasks activity, and Team tab. */

import type { Context as ClientContext } from '@qilin-agent/kylin'
import type { TypertRemoteContribution } from '@qilin-agent/typert-protocol'
import type { ISessions } from '@qilin-agent/api-session-controller/client'
import type { TeamProjection } from '@qilin-agent/agent-team/client'
import type { SessionPanelActivityItem } from '@qilin-agent/client-ui-session-panel/client'
import type { SessionId } from '@qilin-agent/session/types'
import type {} from '@qilin-agent/client-locale/client'
import type {} from '@qilin-agent/client-ui-renderer/client'
import type {} from '@qilin-agent/client-ui-session/client'
import type {} from '@qilin-agent/client-ui-workspace/client'
import type {} from '@qilin-agent/client-ui-settings/client'
import type {} from '@qilin-agent/agent-team/remote'
import type {} from '@qilin-agent/client-ui-conversation/client'
import { createSnapshotStore } from '@qilin-agent/client-store'
import { TeamDisableConfirmation, type TeamDisableConfirmationInjected, type TeamDisableRequest } from './TeamDisableConfirmation.tsx'
import { TeamModeControl, type TeamModeControlInjected } from './TeamModeControl.tsx'
import { TeamBody } from './TeamBody.tsx'
import { createTeamPageStore } from './team-page-store.ts'
import { teamWritesFace, type TeamWriteDeps } from './team-writes.ts'
import { TeamRowActions, type TeamRowActionsInjected, TeamTaskContent, teamActivities } from './TeamBoard.tsx'
import { en, NS, zh, type TeamKey } from './locales.ts'

declare module '@qilin-agent/client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Agent Teams roster and task-board copy. */
    'agent-team': TeamKey
  }
}

/** The conversation View id this package claims on the main window's tab strip. */
const TEAM_CONVERSATION_VIEW = 'agent-team'

/**
 * Required browser services: navigation, slots, locale, the Conversation
 * service (the row control's View switcher), and the Remote carrier. The
 * `agentTeams` namespace is absent on purpose — this plugin mounts it, so
 * declaring it here would leave the fiber PENDING forever waiting for its own
 * output.
 */
export const inject = ['sessions', 'uiWorkspace', 'slots', 'locale', 'remote', 'uiConversation',
  'uiSession:sessionStatus', 'configForms']

/** What the UI registration itself needs: the services above plus the namespace {@link mountAgentTeamUi} mounts first. */
const UI_INJECT = [...inject, 'remote:agentTeams']

/**
 * Register the Team locale dictionaries, the Session panel's shared-tasks
 * activity, and the Team conversation View — the tab after Trajectory on the
 * main window's strip. Both read the Lead Session's `agentTeam` projection
 * from the shared Session store; the page writes through the mounted
 * `agentTeams` Remote namespace, and the registration itself performs no call.
 * @param ctx - Client Context carrying the injected services.
 */
export function registerAgentTeamUi(ctx: ClientContext): void {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'client-ui-agent-team: dictionaries')
  // The browser Session contract, not the host-plane `SessionStore` that also
  // augments `Context.sessions` in this program: a client bundle mounts the
  // controller-owned layer, and the two declarations share one key. Splitting
  // the host augmentation out of `@qilin-agent/session` retires this narrowing.
  const sessions = (ctx as ClientContext & { sessions: ISessions }).sessions
  const leadSessionId = (sessionId: SessionId): SessionId => {
    const address = sessions.binding(sessionId)?.session.getSnapshot().subagent?.address
    return address?.parentSessionId ?? sessionId
  }

  const deps: TeamWriteDeps = {
    writer: ctx.remote.agentTeams,
    refreshProjections: (sessionId: SessionId) => sessions.refreshProjections(sessionId),
    leadSessionId,
    mainViewCount: (sessionId: SessionId) => sessions.retainInfo(sessionId).getSnapshot().retainedBy.mainView ?? 0,
    openSession: (target) => { ctx.uiWorkspace.openSession(target) },
  }
  // The composer Team control writes the conversation-level `team/mode`
  // through the same mounted `agentTeams` namespace the page uses. The
  // disable confirmation outlives the control: its request store and the wire
  // call live here, in the plugin fiber, not in the control component.
  const disableRequest = createSnapshotStore<TeamDisableRequest | null>(null)
  const selectTeamMode = async (sessionId: SessionId, enabled: boolean): Promise<string | null> => {
    const response = await ctx.remote.agentTeams.setEnabled(sessionId, enabled)
    if (!response.ok) throw response.error
    const settings = ctx.configForms.get('agent-team')
    const saved = await settings.set('defaultEnabled', enabled).catch((error: unknown) => {
      ctx.logger.warn(error)
      return false
    })
    return ! saved ? t('mode.defaultFailed') : null
  }
  ctx.effect(() => ctx.slots.inject('conversation.input.team', () => ctx.slots.register({
    name: 'conversation.input.team',
    locale: NS,
    inject: (sessionId): TeamModeControlInjected => ({
      selectTeamMode: enabled => selectTeamMode(sessionId, enabled),
      requestDisableConfirmation: () => { disableRequest.set({ sessionId }) },
    }),
  }, TeamModeControl)), 'client-ui-agent-team: composer Team control')
  ctx.effect(() => ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
    name: 'conversation.input.overlay',
    id: 'agent-team.disable',
    locale: NS,
    inject: (): TeamDisableConfirmationInjected => ({
      hooks: { disableRequest },
      cancelDisable: (sessionId, warning) => {
        if (disableRequest.getSnapshot()?.sessionId !== sessionId) return
        disableRequest.set(warning === undefined ? null : { sessionId, warning })
      },
      disableTeam: sessionId => selectTeamMode(sessionId, false),
    }),
  }, TeamDisableConfirmation)), 'client-ui-agent-team: disable confirmation overlay')
  // The Session panel lists the Lead's shared tasks; a row opens the same
  // page. The panel provides the service; the entries below do not wait for it.
  ctx.inject(['sessionPanelActivities'], (scope) => {
    scope.effect(() => scope.sessionPanelActivities.register({
      id: 'shared-tasks',
      // After subagents (200), before background jobs (300).
      order: 250,
      showOnIsland: false,
      title: () => t('tasks'),
      observe: (sessionId) => {
        const lead = leadSessionId(sessionId)
        let cachedTeam: TeamProjection | undefined
        let cachedRevision = -1
        let cached: readonly SessionPanelActivityItem[] = []
        return {
          getSnapshot: () => {
            const team = sessions.list.getSnapshot().projectionsBySession[lead]?.values.agentTeam
            const revision = ctx.locale.getSnapshot().revision
            if (team !== cachedTeam || revision !== cachedRevision) {
              cachedTeam = team
              cachedRevision = revision
              cached = teamActivities(team, t)
            }
            return cached
          },
          subscribe: (listener) => {
            const offs = [sessions.list.subscribe(listener), ctx.locale.subscribe(listener)]
            return () => {
              for (const off of offs) off()
            }
          },
        }
      },
    }), 'client-ui-agent-team: activity')
  })
  ctx.slots.inject('conversation.session.panel.activity.item.content', () => ctx.slots.register({
    name: 'conversation.session.panel.activity.item.content',
    key: 'shared-tasks',
    locale: NS,
  }, TeamTaskContent))
  ctx.slots.inject('conversation.session.panel.activity.item.actions', () => ctx.slots.register({
    name: 'conversation.session.panel.activity.item.actions',
    key: 'shared-tasks',
    locale: NS,
    inject: (): TeamRowActionsInjected => ({
      openTeam: (target) => { ctx.uiConversation.openView(target, TEAM_CONVERSATION_VIEW) },
    }),
  }, TeamRowActions))
  // The Team page itself is a conversation View: the tab after Trajectory on
  // the main window's strip. Its writes ride the same page store the
  // Session-panel rows reach the face through.
  ctx.effect(() => ctx.slots.inject('conversation.view', () => ctx.slots.register(
    {
      name: 'conversation.view',
      id: TEAM_CONVERSATION_VIEW,
      // After Trajectory (order 10), before every later View.
      order: 20,
      label: () => t('trigger'),
      locale: NS,
      store: createTeamPageStore(),
      inject: teamWritesFace(deps),
    },
    TeamBody,
  )), 'client-ui-agent-team: team conversation view')
}

/**
 * Mount the experimental `agentTeams` write namespace and register the UI.
 * @param ctx - Client runtime owning the Remote, dictionaries, slots, and Session store.
 * @param contribution - the generated `agentTeams` Remote definitions.
 * @returns disposer joining the UI and the Remote withdrawal.
 */
export async function mountAgentTeamUi(
  ctx: ClientContext,
  contribution: TypertRemoteContribution,
): Promise<() => Promise<void>> {
  const disposeRemote = await ctx.remote.$mount(contribution)
  const ui = ctx.inject([...UI_INJECT], registerAgentTeamUi)
  try { await ui } catch (error) { await ui.dispose(); await disposeRemote(); throw error }
  return async () => { await ui.dispose(); await disposeRemote() }
}
