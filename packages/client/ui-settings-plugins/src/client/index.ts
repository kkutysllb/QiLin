/**
 * Official plugin configuration pages, browser half. The configuration pages
 * register into the Plugins page's `plugins.item` slot for the host-plane
 * namespaces the deployment exposes, and appear in the page's Official group.
 * Each form binds its namespace through the client settings scope, which
 * keeps the pages unaware of one another.
 */

// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import { createElement } from 'react'
import { IconCordisPluginOutlineMedium, IconCordisPluginOutlineRegular } from '@qilin-agent/client-ui-primitives'
import type { PropsRuntime } from '@qilin-agent/client-ui-slots'
import type {} from '@qilin-agent/client-locale/client'
// Type-only: the settings shell's SlotMap merge (the 'settings.section' entry)
// and the ctx.configForms Context merge. Cross-plugin collaboration goes
// through the service, never a value import (client bundle purity gate).
import type {} from '@qilin-agent/client-ui-settings/client'
// Type-only: the Plugins page's SlotMap merge (the 'plugins.item' entry).
import type {} from '@qilin-agent/client-ui-plugin-manager/client'
import type {} from '@qilin-agent/client-ui-renderer/client'
import type { Context as ClientContext } from '@qilin-agent/kylin'
// Type-only: the ctx.remote Context merge and the forwarded-event key face.
import type {} from '@qilin-agent/api-remotes/client'
import { AgentLoopCard } from './AgentLoopCard.tsx'
import { BashCard } from './BashCard.tsx'
import { GitCard } from './GitCard.tsx'
import { AGENT_LOOP_NS, AgentLoopCardController } from './agent-loop-card-controller.ts'
import { SHELL_NS, BashCardController } from './bash-card-controller.ts'
import { GIT_NS, GitCardController } from './git-card-controller.ts'
import { en, zh, type PluginsSettingsLocaleKey } from './locales.ts'

declare module '@qilin-agent/client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Built-in plugin configuration page copy. */
    'settings.plugins': PluginsSettingsLocaleKey
  }
}

export type { PluginConfigFormProps } from './PluginConfigForm.tsx'
export type { SettingsFieldProps } from '@qilin-agent/client-ui-primitives'
export type {
  SettingsFormActions, SettingsFieldSpec, SettingsFieldState, SettingsSecretSpec, SettingsFormShell,
} from '@qilin-agent/client-ui-primitives'
export type { AgentLoopCardFace, AgentLoopCardState } from './agent-loop-card-controller.ts'
export type { BashCardFace, BashCardState } from './bash-card-controller.ts'

/** Dictionary namespace owned by this plugin. */
const NS = 'settings.plugins'

/** Required services (cordis fiber inject). */
export const inject = [
  'slots', 'locale', 'remote', 'configForms',
]

/**
 * Plugins page navigation glyph: the section icon at the shell's requested
 * size, drawn heavier while the page is the selected section.
 * @param props - owner props supplied by the settings shell's nav row.
 * @returns the plugin glyph.
 */
const PluginsNavIcon = ({ size, active }: PropsRuntime<'settings.section.icon'>) => createElement(
  active ? IconCordisPluginOutlineMedium : IconCordisPluginOutlineRegular,
  { size },
)

/**
 * Mount the configuration pages this package ships.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-settings-plugins: section dictionaries')

  // The Plugins section itself is ui-plugin-manager's; its navigation glyph is
  // the plugin configuration face this package owns, so the id matches that
  // section rather than one this package registers.
  ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
    name: 'settings.section.icon',
    id: 'plugins',
  }, PluginsNavIcon))

  const bash = new BashCardController(ctx.configForms.get(SHELL_NS))
  const git = new GitCardController(ctx.configForms.get(GIT_NS))
  const agentLoop = new AgentLoopCardController(ctx.configForms.get(AGENT_LOOP_NS))

  // Configuration pages register while the Host serves their namespaces.
  // A deployment without those plugins shows no trace of them. Card registration order is the page order, not the
  // Host's description order, which follows plugin activation and can change
  // between boots.
  const pages: ReadonlyArray<readonly [namespaces: readonly [string, ...string[]], register: () => () => void]> = [
    [[SHELL_NS], () => ctx.slots.inject('plugins.item', () => ctx.slots.register({
      name: 'plugins.item', id: 'bash', order: 40, label: () => t('bashTitle'), locale: NS, inject: () => bash.inject(),
    }, BashCard))],
    [[GIT_NS], () => ctx.slots.inject('plugins.item', () => ctx.slots.register({
      name: 'plugins.item', id: 'git', order: 45, label: () => t('gitTitle'), locale: NS, inject: () => git.inject(),
    }, GitCard))],
    [[AGENT_LOOP_NS], () => ctx.slots.inject('plugins.item', () => ctx.slots.register({
      name: 'plugins.item', id: 'agent-loop', order: 30, label: () => t('agentLoopTitle'), locale: NS, inject: () => agentLoop.inject(),
    }, AgentLoopCard))],
  ]
  ctx.effect(() => {
    const offs = pages.map(([namespaces, register]) =>
      ctx.configForms.whileServed([...namespaces], () => register()))
    return () => { for (const off of offs) off() }
  }, 'ui-settings-plugins: configuration pages')

}
