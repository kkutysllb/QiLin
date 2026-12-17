/**
 * Sidebar slot contract: the registrant-side props composition for the
 * layout-owned `sidebar` slot, plus the holes this shell declares. The shell
 * owns column geometry, the brand row, New Session,
 * and global panel rows; everything between the workspace section header and
 * the list bottom is the `sidebar.workspaces` registrant's (ui-workspace), and
 * the foot is the `sidebar.settings` registrant's (ui-settings), followed by
 * optional footer actions in `sidebar.footer.action`.
 */
import type {
  InjectFace, PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime,
} from '@qilin-agent/client-ui-slots'
import type { ObservableSnapshot } from '@qilin-agent/client-store'
import type { WorkspaceId } from '@qilin-agent/api-workspace-controller/client'
import type { MainPanelId } from '@qilin-agent/client-ui-layout/client'
import type { ShortcutCatalogEntry } from '@qilin-agent/client-shortcuts/client'
import type { ProductEventMap } from '@qilin-agent/client-product-analytics/client'

declare module '@qilin-agent/client-ui-slots' {
  interface SlotFactoryMap {
    /** Render a panel's trailing content in its navigation row. */
    'sidebar.panel.trailing': {
      scope: 'root'
      props: SidebarPanelTrailingOwnerProps & { readonly id: string }
      children: { 'sidebar.panellist.trailing': { kind: 'list'; scope: 'root'; inline: true } }
    }
  }
  interface SlotMap {
    /** Non-interactive notification inside the collapsed sidebar expand button. */
    'sidebar.toggle.badge': { kind: 'single'; scope: 'root'; owner: Record<never, never> }
    /**
     * Brand mark rendered in the expanded brand row and collapsed rail.
     * Declared by this package's `sidebar` entry; deployments may replace
     * the shell's fish fallback without replacing the surrounding controls.
     */
    'sidebar.brand.mark': { kind: 'single'; scope: 'root'; owner: SidebarBrandMarkOwnerProps }
    /**
     * Brand name rendered beside the expanded mark. Declared by this
     * package's `sidebar` entry; the shell supplies a generic text fallback.
     */
    'sidebar.brand.name': { kind: 'single'; scope: 'root'; owner: SidebarBrandNameOwnerProps }
    /**
     * Global panel icons. Each list id addresses the matching main panel;
     * the sidebar owns the button and resolves its label from list metadata.
     */
    'sidebar.panellist': { kind: 'list'; scope: 'root'; owner: SidebarPanelIconOwnerProps }
    /**
     * Non-interactive inline content at the end of a panel's navigation row, registered with the panel's id, such as a
     * count. The expanded row lays it out after its title, before the space its unpin action takes, so a row without
     * content keeps its full title width; the collapsed rail shows it over the icon's top trailing corner. It renders
     * inside the row's button: its text describes that button for assistive technology, so decorative parts are
     * `aria-hidden`, and it holds no interactive elements.
     */
    'sidebar.panellist.trailing': { kind: 'list'; scope: 'root'; inline: true; owner: SidebarPanelTrailingOwnerProps }
    /** Rows of the panel list's More menu; the sidebar shows More only while this list has registrations. */
    'sidebar.panellist.actions': { kind: 'list'; scope: 'root'; owner: SidebarPanelActionsOwnerProps }
    /**
     * A session-scoped action beside New Session, rendered after it in both the
     * expanded panel list and the collapsed rail. Declared by this package's
     * `sidebar` entry; the DeepSeek chat import layer registers its trigger here.
     */
    'sidebar.session.action': { kind: 'single'; scope: 'root'; owner: SidebarSessionActionOwnerProps }
    /**
     * Deployment-side section assignment for panel rows. Each occupant's
     * inject face contributes a row-id → section-label map applied over the
     * panel list before grouping, so a deployment can join rows it does not
     * register itself (engine panels) into sections of its naming. An
     * assignment wins over the row's own `section`. Declared by this
     * package's `sidebar` entry.
     */
    'sidebar.section.assignments': { kind: 'list'; scope: 'root'; owner: SidebarSectionAssignmentsOwnerProps }
    /**
     * The workspace/session browsing region: section header, search, the
     * grouped/flat session list, and every workspace dialog. Declared by this
     * package's 'sidebar' entry (declaring is claiming); ui-workspace
     * registers the browser.
     */
    'sidebar.workspaces': { kind: 'single'; scope: 'root'; owner: SidebarSectionOwnerProps }
    /**
     * The settings seat at the sidebar foot. Declared by this package's
     * 'sidebar' entry; ui-settings registers its panel and the connection
     * recovery row it reports while closed. The sidebar passes only its
     * column state — it holds no settings state, and the account menu owns
     * the visible Settings entry point.
     */
    'sidebar.settings': { kind: 'single'; scope: 'root'; owner: SidebarSettingsOwnerProps }
    /**
     * The sidebar foot's account row, declared by this package's 'sidebar'
     * entry and occupied by the account menu. It stacks below the footer
     * actions and receives only the column state.
     */
    'sidebar.account': { kind: 'single'; scope: 'root'; owner: SidebarFooterActionOwnerProps }
    /**
     * Optional additive actions at the sidebar foot, stacked above the account
     * row. Declared by this package's 'sidebar' entry; each action receives
     * only the column state.
     */
    'sidebar.footer.action': { kind: 'list'; scope: 'root'; owner: SidebarFooterActionOwnerProps }
  }
}

/** Owner share for the session action beside New Session. */
export interface SidebarSessionActionOwnerProps {
  /** Whether the sidebar renders its expanded column rather than the rail. */
  readonly wide: boolean
}

/** Geometry supplied to the sidebar brand-mark occupant. */
export interface SidebarBrandMarkOwnerProps {
  /** Requested square edge in pixels. */
  size: number
}

/** Empty owner share for the sidebar brand-name occupant. */
export interface SidebarBrandNameOwnerProps {
  /** Marker field: the occupant owns its own content and width. */
  children?: never
}

/** Icon presentation supplied by the global panel row. */
export interface SidebarPanelIconOwnerProps {
  /** Requested square edge in pixels. */
  size: number
  /** Whether this panel is selected in the main column. */
  active: boolean
}

/** Owner share of a panel row's trailing content, such as a count. */
export interface SidebarPanelTrailingOwnerProps {
  /** Whether the sidebar is expanded; the collapsed rail leaves room for a mark of a few pixels only. */
  wide: boolean
  /** Whether this panel is selected in the main column. */
  active: boolean
}

/** Owner share of a section-assignments seat: row-id → section label. */
export interface SidebarSectionAssignmentsOwnerProps {
  /** Applied over every panel row; an assignment wins over the row's own section. */
  assignments: Readonly<Record<string, string>>
}

/** Serializable metadata for one active global panel list registration. */
export interface SidebarPanelMetadata {
  /** List id and matching main panel key. */
  id: MainPanelId
  /** Ascending row order; ties retain registration order. */
  order: number
  /** Row title and accessible name: resolved label, or the id when omitted. */
  label: string
  /**
   * Optional grouping label. Rows sharing a section are grouped under one
   * header at the position the section first appears; `undefined` rows render
   * header-less. The sidebar owns the header because it owns the list.
   *
   * Grouping is independent of row order: a later plugin row that sorts between
   * two rows of one section must not split that section's header.
   *
   * Spelled `| undefined` on purpose: this value is copied out of the
   * type-erased registration options (which admit undefined under
   * exactOptionalPropertyTypes), so the projection must accept it.
   */
  section?: string | undefined
}

/**
 * Owner share of the browser hole — the only facts crossing the shell/region
 * boundary. Business data and actions arrive through the region's own inject.
 */
export interface SidebarSectionOwnerProps {
  /** Shell fold-state output: wide renders the full browser, rail the icon column. */
  wide: boolean
  /** Rail icons request expansion; the browser rides the wide flip for focus. */
  expandSidebar: () => void
}

/**
 * Owner share of the sidebar settings seat: the column display state the
 * occupant renders against (wide row vs 56px rail).
 */
export interface SidebarSettingsOwnerProps {
  /** Whether the sidebar renders wide content (false = 56px rail). */
  wide: boolean
}

/** Owner share of an action rendered at the sidebar foot. */
export interface SidebarFooterActionOwnerProps {
  /** Whether the sidebar renders wide content (false = 56px rail). */
  wide: boolean
}

/** One customizable panel launcher listed in the More menu. */
export interface SidebarPanelActionEntry {
  /** Panel id. */
  readonly id: string
  /** Resolved panel label. */
  readonly label: string
  /** False while the launcher is unpinned from the sidebar. */
  readonly pinned: boolean
  /** Whether this panel is selected, independently of its pin state. */
  readonly active?: boolean
}

/** Owner share of the panel list's More menu rows. */
export interface SidebarPanelActionsOwnerProps {
  /** Customizable panels in registration order; Plugins is never listed. */
  readonly entries: readonly SidebarPanelActionEntry[]
  /**
   * Open a panel without changing its pin state.
   * @param id - Listed panel id.
   */
  readonly onOpen: (id: string) => void
  /**
   * Show (true) or unpin (false) a panel launcher.
   * @param id - Listed panel id.
   * @param pinned - Whether the launcher shows in the sidebar.
   */
  readonly onPinnedChange: (id: string, pinned: boolean) => void
  /** Close the More menu. */
  readonly onDismiss: () => void
}

/**
 * Registrant-private injected share (arrives via the register inject
 * factory). The renderer binds the panel metadata source to usePanels.
 */
export type SidebarRootInjected = {
  /**
   * Start a New Session: with a workspace, reuse-or-create its blank session
   * and open it; without one, inherit the current Session Workspace, then the
   * recent Workspace, or clear into the New Session pure view when none exist.
   */
  startSession: (workspaceId?: WorkspaceId) => void
  /** Toggle the sidebar column through the layout service. */
  toggleSidebar: () => void
  /** Select the global panel addressed by a sidebar row. */
  selectPanel: (id: MainPanelId) => void
  /**
   * Show or unpin one panel launcher; Plugins is ignored.
   * @param id - Panel id.
   * @param pinned - Whether the launcher shows in the sidebar.
   */
  setPinned: (id: string, pinned: boolean) => void
  /** Record activation of an official navigation control without changing navigation. */
  trackEntryClick: (attributes: ProductEventMap['sidebar_menu_click']) => void
  /** Private reactive sources bound to framework selector hooks. */
  hooks: {
    panels: ObservableSnapshot<readonly SidebarPanelMetadata[]>
    shortcuts: ObservableSnapshot<readonly ShortcutCatalogEntry[]>
    /** Ids of unpinned panel launchers held in memory until plugin reload. */
    entryPins: ObservableSnapshot<readonly string[]>
    /** Whether `sidebar.panellist.actions` has registrations. */
    entryActions: ObservableSnapshot<boolean>
  }
}

/**
 * Full component props: layout owner state/actions plus the declared holes'
 * render shares, this package's injected callbacks, and the standard locale
 * seat. Panel metadata arrives through an injected observable.
 */
export type SidebarRootComponentProps =
  PropsRuntime<'sidebar'>
  & PropsRenderSlots<
    | 'sidebar.brand.mark'
    | 'sidebar.brand.name'
    | 'sidebar.toggle.badge'
    | 'sidebar.panellist'
    | 'sidebar.panellist.actions'
    | 'sidebar.session.action'
    | 'sidebar.workspaces'
    | 'sidebar.settings'
    | 'sidebar.account'
    | 'sidebar.footer.action'
  >
  & PropsRenderFactories
  & InjectFace<SidebarRootInjected> & PropsLocale<'sidebar'>
