/**
 * Plugin manager, browser half: a standalone main page opened from the
 * sidebar. The page installs, enables, disables, and removes the
 * bundles of the Host's profile through the `pluginManager` Remote and
 * switches their rows in the profile's user layer. A plugin that carries its
 * own configuration renders it on this page through the slots the page
 * declares (`slot-contract.ts`).
 */
import type {} from '@qilin-agent/client-product-analytics/client'
import type {} from '@qilin-agent/client-locale/client'
import { Context as ClientContext } from '@qilin-agent/kylin'
// Type-only: the `shell.overlay` slot the refresh toast registers into, the
// keyed `main` slot the page occupies, and the layout service it selects.
import type { MainPanelId } from '@qilin-agent/client-ui-layout/client'
// Type-only: the ctx.configForms Context merge the configuration pages read.
import type {} from '@qilin-agent/client-ui-settings/client'
import type {} from '@qilin-agent/client-ui-renderer/client'
// Type-only: the ctx.remote Context merge and the forwarded-event key face.
import type {} from '@qilin-agent/api-remotes/client'
// Type-only: the forwarded events' own declaration (`$on`'s key face resolves
// through the owning package's client-safe types subpath).
import type {} from '@qilin-agent/plugin-manager/types'
import { IconCordisPluginOutlineMedium, IconCordisPluginOutlineRegular } from '@qilin-agent/client-ui-primitives'
import { createElement } from 'react'
import type { PropsRuntime } from '@qilin-agent/client-ui-slots'
import { isExperimentalBundle, isSwitchedLayer } from '@qilin-agent/official-bundles'
// Type-only: the `sidebar.panellist` row that selects this main panel.
import type {} from '@qilin-agent/client-ui-sidebar/client'
import { PluginManagerPage } from './PluginManagerPage.tsx'
import { createPluginHeaderRef } from './header-scroll.ts'
import { PluginRefreshToast, type PluginRefreshToastFace } from './PluginRefreshToast.tsx'
import { configLedgerSource } from './config-ledger.ts'
import { tabLedgerSource } from './tab-ledger.ts'
import { PluginManagerController } from './manager-store.ts'
import { en, zh, type PluginManagerLocaleKey } from './locales.ts'
import { createNavigationStore } from './navigation-store.ts'
import type {} from './slot-contract.ts'

declare module '@qilin-agent/kylin' {
  interface Context {
    /** Cross-plugin navigation to the standalone Plugins page. */
    pluginNavigation: {
      /**
       * Open a bundle's details without changing the current Session.
       * An absent bundle displays the plugin list after loading.
       * @param packageName - npm package name of the bundle.
       */
      openBundle(packageName: string): void
      /**
       * Open one built-in settings item by its registration id.
       * @param id - registration id of the plugins.item entry.
       */
      openItem(id: string): void
      /** Open the Plugins main list without opening a dialog or changing the current Session. */
      openList(): void
    }
  }
}

export type { PluginManagerPageProps } from './PluginManagerPage.tsx'
export type { ConfigLedger, OfficialItem } from './config-ledger.ts'
export type { PluginManagerFace } from './manager-store.ts'
export type { PluginManagerLocaleKey } from './locales.ts'
export type {
  ConfigPageForm, PluginActivationOwnerProps, PluginAddActionsProps, PluginTabInstall, PluginTabProps,
  PluginConfigViewProps, PluginDetailProps, PluginPackageRef, PluginRowRef, PluginsSubject,
} from './slot-contract.ts'

declare module '@qilin-agent/client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Plugin manager tab copy. */
    'pluginManager': PluginManagerLocaleKey
  }
}

/** Dictionary namespace owned by this plugin. */
export const NS = 'pluginManager'

/** Main panel key and sidebar row id that render the management page. */
export const PANEL_ID = 'plugins' as MainPanelId

/** Plugin manager navigation glyph for the sidebar row. */
const PluginsNavIcon = ({ size, active }: PropsRuntime<'sidebar.panellist'>) =>
  createElement(active ? IconCordisPluginOutlineMedium : IconCordisPluginOutlineRegular, { size })

/** Services required by the sidebar registration and the Remote methods; the inventory says whether the Host manages a profile. */
export const inject = ['slots', 'locale', 'layout', 'remote', 'remote:pluginManager', 'remote:pluginInventory', 'remote:pluginRegistryProbe', 'configForms']

/**
 * Contribute the Plugins entry to the sidebar with the management page it
 * opens, and keep it current on the Host's change events.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-plugin-manager: dictionaries')
  const t = ctx.locale.bind(NS)
  const controller = new PluginManagerController(ctx)
  ctx.effect(() => () => { controller.dispose() }, 'ui-plugin-manager: controller')
  // The Host says when what is installed, enabled, or composed changed — from
  // this page, the CLI, or another browser — and streams install output.
  ctx.effect(() => {
    // A page never rendered holds no snapshot to refresh.
    const refresh = (): void => {
      // A profile change can replace a bundle's files, and a restarted Host is read afresh.
      controller.details.reset()
      if (controller.getSnapshot().status !== 'idle') void controller.load()
    }
    const disposers = [
      ctx.remote.$on('plugin-manager/changed', refresh),
      ctx.remote.$on('plugin-manager/install-log', (chunk) => { controller.appendLog(chunk) }),
      ctx.remote.$on('plugin-manager/install-state', (progress) => { controller.installProgress(progress) }),
      ctx.remote.$on('plugin-manager/update-state', (progress) => { controller.updateProgress(progress) }),
      ctx.on('connection/reset', refresh),
    ]
    return () => { for (const dispose of disposers) dispose() }
  }, 'ui-plugin-manager: host invalidations')

  // The page is a standalone main panel: it belongs to the profile, not to a
  // Session, and the sidebar row selects it through the layout service. What is
  // installed and switched on is the page's own; a plugin's configuration
  // arrives through the slots the page declares here, so the page never names a
  // configurable plugin.
  const configLedger = configLedgerSource(ctx)
  const face = controller.inject(configLedger, tabLedgerSource(ctx), text => ctx.locale.resolveText(text))
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'plugin-manager.refresh-toast', locale: NS,
    inject: (): PluginRefreshToastFace => ({
      hooks: { pluginManager: face.hooks.pluginManager },
      dismissNotice: face.dismissNotice,
    }),
  }, PluginRefreshToast))
  // The page's store and the cross-plugin navigation share one handle, so a
  // request that arrives before the main slot renders still aims the next open.
  const handle = createNavigationStore(), instance = handle.create()
  const store: typeof handle = { ...handle, create: () => instance }
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 30,
    locale: NS,
    label: () => t('panel'),
  }, PluginsNavIcon))

  ctx.slots.inject('main', function* () {
    yield ctx.slots.register({
      name: 'main',
      key: PANEL_ID,
      locale: NS,
      store,
      inject: () => ({ ...face, createHeaderRef: createPluginHeaderRef }),
      children: {
        'plugins.add.actions': { kind: 'list', scope: 'root' },
        'plugins.tab': { kind: 'list', scope: 'root' },
        'plugins.item': { kind: 'list', scope: 'root' },
        'plugins.item.control': { kind: 'keyed', scope: 'root' },
        'plugins.bundle.activation': { kind: 'keyed', scope: 'root' },
        'plugins.bundle.config': { kind: 'keyed', scope: 'root' },
        'plugins.row.config': { kind: 'keyed', scope: 'root' },
        'plugins.detail.actions': { kind: 'list', scope: 'root' },
        'plugins.detail.badge': { kind: 'list', scope: 'root' },
        'plugins.detail.section': { kind: 'list', scope: 'root' },
      },
    }, PluginManagerPage)
  })
  // Cross-plugin navigation aims the shared store at the requested list or
  // bundle and selects the main panel; the sidebar stays visible. The provider
  // belongs to this plugin's fiber, not to the main slot cell, so it outlives a
  // panel remount.
  // A bundle the page lists belongs to one category tab; an unknown name (an
  // install target the Host has not reported yet) opens among the third-party
  // installs, where its card will land.
  const tabForBundle = (packageName: string): string => {
    const pkg = face.hooks.pluginManager.getSnapshot().packages.find(item => item.name === packageName)
    if (pkg?.official !== true && !isSwitchedLayer(packageName)) return 'thirdparty'
    return isExperimentalBundle(packageName) ? 'experimental' : 'builtin'
  }
  ctx.effect(() => ctx[ClientContext.services].provide('pluginNavigation', {
    openList: () => {
      instance.actions.setTab('builtin')
      instance.actions.setView({ kind: 'list' })
      ctx.layout.selectPanel(PANEL_ID)
    },
    openBundle: (packageName: string) => {
      instance.actions.setTab(tabForBundle(packageName))
      instance.actions.setView({ kind: 'package', name: packageName })
      ctx.layout.selectPanel(PANEL_ID)
    },
    openItem: (id: string) => {
      instance.actions.setTab('builtin')
      instance.actions.setView({ kind: 'item', id })
      ctx.layout.selectPanel(PANEL_ID)
    },
  }), 'ui-plugin-manager: navigation')

}
