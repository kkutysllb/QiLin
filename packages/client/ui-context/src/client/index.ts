/**
 * Browser Context dashboard plugin: a read-only Conversation View on the main
 * window's tab strip, directly after Trajectory. It reads the Trajectory
 * snapshot and the context pressure projection through framework hooks and
 * contributes no service, Host row, or session event of its own.
 */
import type { Context } from '@qilin-agent/kylin'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@qilin-agent/client-locale/client'
// Type-only: declares the 'conversation.view' SlotMap row.
import type {} from '@qilin-agent/client-ui-conversation/client'
import type {} from '@qilin-agent/client-ui-renderer/client'
import type {} from '@qilin-agent/client-ui-session/client'
import type {} from '@qilin-agent/client-ui-session-panel/client'
import type {} from '@qilin-agent/client-ui-trajectory/client'
import { ContextPanelCard, type ContextPanelCardInjected } from './ContextPanelCard.tsx'
import { ContextView } from './ContextView.tsx'
import { en, NS, zh } from './locales.ts'

/** Required Client services: the slot registry, locale, and Conversation View switcher. */
export const inject = ['slots', 'locale', 'uiConversation']

/**
 * Client plugin body: register the Context dictionaries and its Conversation
 * View. Both registrations ride effect wrappers, so unload removes them.
 * @param ctx - Client root context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-context: dictionaries')
  const t = ctx.locale.bind(NS)
  // After Trajectory (order 10), before the Agent Team View (order 20).
  ctx.effect(() => ctx.slots.inject('conversation.view', () => ctx.slots.register({
    name: 'conversation.view',
    id: 'context',
    order: 15,
    label: () => t('view.context'),
    locale: NS,
  }, ContextView)), 'ui-context: conversation view')
  // After the built-in Environment section (order 0).
  ctx.effect(() => ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register({
    name: 'conversation.session.panel.section',
    id: 'context',
    order: 10,
    label: () => t('view.context'),
    locale: NS,
    inject: (sessionId): ContextPanelCardInjected => ({
      openContext: (focus) => { ctx.uiConversation.openView(sessionId, 'context', focus) },
    }),
  }, ContextPanelCard)), 'ui-context: session panel section')
}
