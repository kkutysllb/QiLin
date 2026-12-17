/** Source-safe Agent Teams browser registration: write bridge, shared-tasks activity, and Team page. */

import type { Context as ClientContext } from '@qilin-agent/kylin'
import type { TypertRemoteContribution } from '@qilin-agent/typert-protocol'
import type { ISessions } from '@qilin-agent/api-session-controller/client'
import type { TeamProjection } from '@qilin-agent/agent-team/client'
import type { SessionPanelActivityItem } from '@qilin-agent/client-ui-session-panel/client'
import type { SessionId } from '@qilin-agent/session/types'
import type {} from '@qilin-agent/client-locale/client'
import type {} from '@qilin-agent/client-ui-renderer/client'
import type {} from '@qilin-agent/client-ui-session/client'
import type {} from '@qilin-agent/client-ui-sidebar-right/client'
import type {} from '@qilin-agent/client-ui-workspace/client'
import type {} from '@qilin-agent/agent-team/remote'
import type {} from '@qilin-agent/client-ui-conversation/client'
import { TeamBody, TeamTitle } from './TeamBody.tsx'
import { TeamPanelChip, type TeamPanelChipInjected } from './TeamPanelChip.tsx'
import { TEAM_ID, TEAM_KIND, teamDefinition } from './definition.tsx'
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

/**
 * Required browser services: navigation, slots, locale, tab registry, and the
 * Remote carrier. The `agentTeams` namespace is absent on purpose — this plugin
 * mounts it, so declaring it here would leave the fiber PENDING forever waiting
 * for its own output.
 */
export const inject = ['sessions', 'uiWorkspace', 'slots', 'locale', 'remote', 'sidebarRight', 'sidebarRightTabs',
  'uiSession.sessionStatus']

/** What the UI registration itself needs: the services above plus the namespace {@link mountAgentTeamUi} mounts first. */
const UI_INJECT = [...inject, 'remote.agentTeams']

/**
 * Register the Team locale dictionaries, the header tag that opens and closes
 * the right-Sidebar Team page, the Session panel's shared-tasks activity, and
 * that page. Both read the Lead Session's
 * `agentTeam` projection from the shared Session store; the page writes through
 * the mounted `agentTeams` Remote namespace, and the registration itself performs
 * no call.
 * @param ctx - Client Context carrying the injected services.
 */
export function registerAgentTeamUi(ctx: ClientContext): void {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'client-ui-agent-team: dictionaries')
  ctx.effect(() => ctx.sidebarRightTabs.register(teamDefinition(t)), 'client-ui-agent-team: team type')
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
  // The header tag opens and closes this package's Team page in the right
  // Sidebar, which draws both the graph and the shared board. It leads the
  // utilities row, ahead of the Session panel toggle.
  ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
    name: 'conversation.session.header.utilities',
    id: 'agent-team-panel',
    order: -20,
    locale: NS,
    inject: (): TeamPanelChipInjected => ({
      hooks: { openTabs: ctx.sidebarRight.openTabs },
      openTeam: (target) => { ctx.sidebarRight.openTabIn(target, TEAM_KIND) },
      closeTeam: (target, tabId) => { ctx.sidebarRight.closeIn(target, tabId) },
    }),
  }, TeamPanelChip))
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
      openTeam: (target) => { ctx.sidebarRight.openTabIn(target, TEAM_KIND) },
    }),
  }, TeamRowActions))
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
    { name: 'sidebar.right.pane.tab', key: TEAM_ID, locale: NS, store: createTeamPageStore(), inject: teamWritesFace(deps) },
    TeamBody,
  )), 'client-ui-agent-team: team page body')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register(
    { name: 'sidebar.right.pane.tab.title', key: TEAM_ID },
    TeamTitle,
  )), 'client-ui-agent-team: team page title')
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
