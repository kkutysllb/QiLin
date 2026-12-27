/**
 * Browser trajectory plugin over the Trajectory target without defining a
 * service: the graph draws the ledger as a live node and edge flow on the
 * conversation's View tab strip, and the right Sidebar keeps the event ledger
 * page the graph's Ledger control and Chat's inspect action open.
 */
import type { Context } from '@qilin-agent/kylin'
import type { ImageAttachmentRef } from '@qilin-agent/attachment'
import type { SessionBinding } from '@qilin-agent/api-session-controller/client'
import type { ObservableSnapshot } from '@qilin-agent/client-store'
import type { SessionId } from '@qilin-agent/session/types'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@qilin-agent/client-locale/client'
// Type-only: the 'sidebar.right.pane.tab' SlotMap row and the tab-type
// registry's Context merge, both declared by the Sidebar's owning package.
import type {} from '@qilin-agent/client-ui-sidebar-right/client'
import type {} from '@qilin-agent/client-ui-conversation/client'
import type {} from '@qilin-agent/client-ui-renderer/client'
import type {} from '@qilin-agent/client-ui-session/client'
import { createTrajectoryDurationStore } from './duration-store.ts'
import { createTrajectoryStringWrappingStore } from './string-wrapping-store.ts'
import { en, NS, zh } from './locales.ts'
import { registerTrajectoryAssistantDefinition } from './trajectory-assistant-definition.ts'
import { registerTrajectoryCompactionDefinitions } from './trajectory-compaction-definition.ts'
import { registerTrajectoryMessageDefinitions } from './trajectory-message-definitions.ts'
import { registerTrajectoryRequestHeaderDefinition } from './trajectory-request-header-definition.ts'
import {
  EMPTY_TRAJECTORY_SNAPSHOT, registerTrajectoryConversationView,
} from './trajectory-snapshot-builder.ts'
import type { TrajectorySnapshot } from './trajectory-contract.ts'
import { registerTrajectoryToolDefinition } from './trajectory-tool-definition.ts'
import { TRAJECTORY_ID, TRAJECTORY_KIND, trajectoryTabDefinition } from './trajectory-tab-definition.ts'
import { TrajectoryView, type TrajectoryViewInjected } from './TrajectoryView.tsx'
import { TrajectoryGraphView, type TrajectoryGraphViewInjected } from './TrajectoryGraphView.tsx'

export type { TrajectoryKey } from './locales.ts'
export type {
  TrajectoryContribution,
  TrajectoryConversationViewNode,
  TrajectoryPruneEvent,
  TrajectoryRequestHeaderState,
  TrajectorySnapshot,
  UseTrajectory,
} from './trajectory-contract.ts'
export type { TrajectoryTabParams } from './trajectory-tab-definition.ts'
export { TRAJECTORY_ID, TRAJECTORY_KIND } from './trajectory-tab-definition.ts'

/** Required services: the Sidebar controller and tab registry, the slot registry, Session paging, and the locale service. */
export const inject = [
  'slots', 'sessions', 'uiSession', 'uiConversation', 'sidebarRight', 'sidebarRightTabs', 'locale',
]

/**
 * The conversation View id this package claims. It restates ui-conversation's
 * `TRAJECTORY_VIEW_ID`: the roster hides that id while Developer tools are off,
 * and a feature plugin must not runtime-import another plugin's value.
 */
const TRAJECTORY_CONVERSATION_VIEW = 'trajectory'

/**
 * Client plugin body: register the Sidebar tab type, its body, and its data
 * contributions. Each registration rides an effect wrapper, so plugin unload
 * removes the type and its seats together.
 * @param ctx - client root context.
 */
export function apply(ctx: Context): void {
  const trajectorySources = new WeakMap<SessionBinding, ObservableSnapshot<TrajectorySnapshot>>()
  const trajectorySource = (binding: SessionBinding): ObservableSnapshot<TrajectorySnapshot> => {
    let source = trajectorySources.get(binding)
    if (source === undefined) {
      const target = ctx.uiConversation.binding(binding).target('trajectory')
      source = {
        getSnapshot: () => target.getSnapshot() ?? EMPTY_TRAJECTORY_SNAPSHOT,
        subscribe: listener => target.subscribe(listener),
      }
      trajectorySources.set(binding, source)
    }
    return source
  }
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-trajectory: dictionaries')
  // Registration-time text (the tab chip and guide labels) reads through the
  // bound translate as a thunk, so it follows the active locale without
  // re-registration.
  const t = ctx.locale.bind(NS)
  const duration = createTrajectoryDurationStore()
  const stringWrapping = createTrajectoryStringWrappingStore()
  /** The session-authorized image URL reader both tab bodies hand to their attachment rows. */
  const imageLoader = (sessionId: SessionId) => Object.assign(
    (attachment: ImageAttachmentRef) => ctx.uiConversation.imageUrl(sessionId, attachment),
    { peek: (attachment: ImageAttachmentRef) => ctx.uiConversation.peekImageUrl(sessionId, attachment) },
  )
  registerTrajectoryMessageDefinitions(ctx)
  registerTrajectoryRequestHeaderDefinition(ctx)
  registerTrajectoryAssistantDefinition(ctx)
  registerTrajectoryToolDefinition(ctx)
  registerTrajectoryCompactionDefinitions(ctx)
  registerTrajectoryConversationView(ctx)
  ctx.effect(
    () => ctx.sidebarRightTabs.register(trajectoryTabDefinition(t)),
    'ui-trajectory: tab type',
  )
  ctx.uiSession.provide({
    hooks: ['trajectory'],
    resolve: binding => ({ hooks: { trajectory: trajectorySource(binding) } }),
  })
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: TRAJECTORY_ID,
    locale: NS,
    children: {
      'conversation.trajectory.images': { kind: 'single', scope: 'session' },
    },
    inject: (sessionId: SessionId): TrajectoryViewInjected => {
      const session = ctx.sessions.binding(sessionId)?.session
      if (session === undefined) {
        throw new Error(`ui-trajectory: session "${sessionId}" is unavailable`)
      }
      const trajectory = ctx.uiConversation.binding(sessionId).target('trajectory')
      return {
        hooks: { duration },
        jsonStringWrapping: {
          getDefault: () => stringWrapping.getSnapshot(),
          setDefault: (value: boolean) => { stringWrapping.set(value) },
        },
        loadOlder: async () => {
          const before = trajectory.getSnapshot()
          await session.loadOlder()
          return trajectory.getSnapshot() !== before
        },
        loadImage: imageLoader(sessionId),
        setActualDuration: (value) => { duration.set(value) },
      }
    },
  }, TrajectoryView)), 'ui-trajectory: tab body')
  // The graph itself is a conversation View: the tab strip after Chat, hidden
  // with the rest of the trajectory surface while Developer tools are off.
  // Its Ledger control opens the Sidebar's ledger page — the same one a Chat
  // tool card's inspect action reaches, focused on a call.
  ctx.effect(() => ctx.slots.inject('conversation.view', () => ctx.slots.register({
    name: 'conversation.view',
    id: TRAJECTORY_CONVERSATION_VIEW,
    // Directly after Chat (order 0), before every later View.
    order: 10,
    label: () => t('view.trajectoryGraph'),
    locale: NS,
    inject: (sessionId: SessionId): TrajectoryGraphViewInjected => ({
      loadImage: imageLoader(sessionId),
      openLedger: () => { ctx.sidebarRight.openTab(TRAJECTORY_KIND) },
    }),
  }, TrajectoryGraphView)), 'ui-trajectory: conversation view')
}
