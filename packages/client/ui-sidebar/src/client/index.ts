/** Registers the sidebar shell and global panel navigation. */
import type { Context as ClientContext } from '@qilin-agent/kylin'
import { createSnapshotStore } from '@qilin-agent/client-store'
import { resolveSlotLabel } from '@qilin-agent/client-ui-slots'
import { watchDarwinDesktop } from '@qilin-agent/client-ui-primitives'
import type { MainPanelId } from '@qilin-agent/client-ui-layout/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@qilin-agent/client-locale/client'
// Type-only: pulls the SlotRegistry service merge (ctx.slots).
import type {} from '@qilin-agent/client-ui-renderer/client'
// Type-only: pulls the Session root standard-props merge.
import type {} from '@qilin-agent/client-ui-session/client'
// Type-only: pulls the conversation header slot declarations.
import type {} from '@qilin-agent/client-ui-conversation/client'
import type { SidebarPanelMetadata, SidebarRootInjected, SidebarSectionAssignmentsOwnerProps } from './contract/slots.ts'
// Type-only: pulls the `ctx.settingsShell` merge the row routing calls.
import type {} from '@qilin-agent/client-ui-settings/client'
import { createPanelPins } from './panel-pins.ts'
import { HeaderLeadingControls } from './HeaderLeadingControls.tsx'
import { PanelTrailing } from './PanelTrailing.tsx'
import { SidebarRoot } from './SidebarRoot.tsx'
import { en, zh, type SidebarKey } from './locales.ts'

export type {
  SidebarBrandMarkOwnerProps, SidebarBrandNameOwnerProps, SidebarFooterActionOwnerProps,
  SidebarPanelActionEntry, SidebarPanelActionsOwnerProps, SidebarPanelIconOwnerProps, SidebarPanelMetadata,
  SidebarPanelTrailingOwnerProps, SidebarRootComponentProps, SidebarRootInjected, SidebarSectionAssignmentsOwnerProps,
  SidebarSectionOwnerProps, SidebarSettingsOwnerProps,
} from './contract/slots.ts'
export type { SidebarKey } from './locales.ts'

declare module '@qilin-agent/client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Sidebar controls and global panel copy. */
    sidebar: SidebarKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'sidebar'

interface WorkspaceNavigation {
  startSession(workspaceId?: Parameters<SidebarRootInjected['startSession']>[0]): void
}

/** Services required by the sidebar plugin. */
export const inject = ['slots', 'layout', 'uiWorkspace', 'locale', 'shortcuts']

/** Registers the sidebar shell and its service callbacks.
 * @param ctx - Client root context.
 */
export function apply(ctx: ClientContext): void {
  const workspaceNavigation = ctx.get('uiWorkspace') as unknown as WorkspaceNavigation
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-sidebar: dictionaries')
  const t = ctx.locale.bind(NS)
  const panels = createSnapshotStore<readonly SidebarPanelMetadata[]>([])
  const syncPanels = (): void => {
    // Deployment-side section assignment: each `sidebar.section.assignments`
    // occupant contributes a row-id → section map through its inject face,
    // applied before grouping, so rows the deployment does not register
    // itself (engine panels) join sections of the deployment's naming. An
    // assignment wins over the row's own `section`.
    // 标记可能晚于 apply 落地（preload 兜底挂 DOMContentLoaded）；内置座位的
    // face 自己按标记返回，watchDarwinDesktop 在翻转时重算本投影。部署侧
    // 自带的座位不受门控——是否声明本来就是部署的选择。
    const assigned: Record<string, string> = {}
    for (const entry of ctx.slots.entriesOfSlot('sidebar.section.assignments')) {
      const face = entry.inject?.(undefined as never) as Partial<SidebarSectionAssignmentsOwnerProps> | undefined
      if (face?.assignments !== undefined) Object.assign(assigned, face.assignments)
    }
    const ordered = ctx.slots.entriesOfSlot('sidebar.panellist').map(({ options }) => {
      // The list registration requires an id; StoredEntry erases the slot kind.
      const id = options.id as MainPanelId
      // Any row without an assigned or declared section is plugin-contributed, so it
      // joins the trailing Extensions section on every surface; the engine's own rows
      // declare the General section where they register.
      const trailing = assigned[id] === undefined && resolveSlotLabel(options.section) === undefined
        ? t('section.extensions')
        : undefined
      const section = assigned[id] ?? resolveSlotLabel(options.section) ?? trailing
      return { id, order: options.order ?? 0, label: resolveSlotLabel(options.label) ?? id, section }
    }).sort((a, b) => a.order - b.order)
    // Group every row under its section while keeping the order sections first
    // appear at. Row order alone is not enough: a third-party panel may sort
    // between two engine rows and would otherwise split its section, drawing
    // the same header twice around the plugin row.
    const sectionOrder = new Map<string | undefined, number>()
    for (const panel of ordered) {
      if (!sectionOrder.has(panel.section)) sectionOrder.set(panel.section, sectionOrder.size)
    }
    const next = ordered
      .map(panel => ({ panel, section: sectionOrder.get(panel.section) as number }))
      .sort((a, b) => a.section - b.section)
      .map(({ panel }) => panel)
    const previous = panels.getSnapshot()
    if (previous.length === next.length && previous.every((panel, index) => {
      const candidate = next[index] as SidebarPanelMetadata
      return panel.id === candidate.id && panel.order === candidate.order
        && panel.label === candidate.label && panel.section === candidate.section
    })) return
    panels.set(next)
  }
  ctx.effect(() => ctx.slots.subscribe('sidebar.panellist', syncPanels), 'ui-sidebar: panel entries')
  ctx.effect(() => ctx.slots.subscribe('sidebar.section.assignments', syncPanels), 'ui-sidebar: section assignments')
  ctx.effect(() => ctx.locale.subscribe(syncPanels), 'ui-sidebar: panel labels')
  ctx.effect(() => watchDarwinDesktop(syncPanels), 'ui-sidebar: darwin mark')
  const panelPins = createPanelPins()
  const entryActions = {
    getSnapshot: () => ctx.slots.entriesOfSlot('sidebar.panellist.actions').length > 0,
    subscribe: (listener: () => void) => ctx.slots.subscribe('sidebar.panellist.actions', listener),
  }

  const injectProps = (): SidebarRootInjected => ({
    // The shell's New Session button rides the Workspace UI's shared action
    // (current Session Workspace, then recent Workspace).
    startSession: (workspaceId) => { workspaceNavigation.startSession(workspaceId) },
    toggleSidebar: () => { ctx.layout.toggleSidebar() },
    selectPanel: (id) => {
      // A row whose id names a live settings section reveals that page instead
      // of selecting a main panel: the settings shell owns every such page.
      if (ctx.slots.entriesOfSlot('settings.section').some(entry => entry.options.id === id)) {
        ctx.get('settingsShell')?.open(id)
        return
      }
      ctx.layout.selectPanel(id)
    },
    setPinned: panelPins.setPinned,
    trackEntryClick: (attributes) => { ctx.get('productAnalytics')?.track('sidebar_menu_click', attributes) },
    hooks: { panels, shortcuts: ctx.shortcuts.catalog, entryPins: panelPins.unpinned, entryActions },
  })
  ctx.slots.inject('sidebar', function* () {
    yield ctx.slots.registerFactory({
      name: 'sidebar.panel.trailing', scope: 'root',
      children: { 'sidebar.panellist.trailing': { kind: 'list', scope: 'root', inline: true } },
    }, PanelTrailing)
    yield ctx.slots.register({
      name: 'sidebar',
      locale: NS,
      children: {
        'sidebar.brand.mark': { kind: 'single', scope: 'root' },
        'sidebar.brand.name': { kind: 'single', scope: 'root' },
        'sidebar.toggle.badge': { kind: 'single', scope: 'root' },
        'sidebar.panellist': { kind: 'list', scope: 'root' },
        'sidebar.panellist.actions': { kind: 'list', scope: 'root' },
        'sidebar.session.action': { kind: 'single', scope: 'root' },
        'sidebar.section.assignments': { kind: 'list', scope: 'root' },
        'sidebar.workspaces': { kind: 'single', scope: 'root' },
        'sidebar.settings': { kind: 'single', scope: 'root' },
        'sidebar.account': { kind: 'single', scope: 'root' },
        'sidebar.footer.action': { kind: 'list', scope: 'root' },
      },
      inject: injectProps,
    }, SidebarRoot)
  })
  // macOS desktop hides the collapsed sidebar entirely, so the open/New
  // Session controls move into the conversation header's root-scoped leading
  // seat (present even with no Session selected); the occupant reuses the
  // shell's injected actions and shows itself purely through CSS against the
  // AppFrame's data-sidebar-collapsed attribute.
  ctx.slots.inject('conversation.header.leading', () => ctx.slots.register({
    name: 'conversation.header.leading',
    locale: NS,
    inject: injectProps,
  }, HeaderLeadingControls))
  // 侧栏面板分区：引擎自带的分组表头（同段行归并到首次出现的位置，SidebarRoot
  // 对 section 变化插 .panelSection），部署侧集中声明引擎面板行的归属。
  // 未声明的行一律归「扩展」尾部区：它们就是插件贡献的行。
  ctx.slots.inject('sidebar.section.assignments', () => ctx.slots.register({
    name: 'sidebar.section.assignments',
    id: 'ok-desktop-sections',
    inject: () => ({ assignments: { models: t('section.general'), 'model-manager': t('section.general'), plugins: t('section.general'), schedules: t('section.general'), mcp: t('section.general') } }),
  }, () => null))
  syncPanels()
}
