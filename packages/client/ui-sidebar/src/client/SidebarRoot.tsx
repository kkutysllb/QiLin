/**
 * Sidebar shell: column geometry and global panel navigation.
 * Collapse is a slide plus crossfade:
 * content freezes at its expanded width (inline style) and fades out in place
 * while the sliding column (AppFrame grid tracks) clips it — nothing reflows
 * mid-slide. At settle the wide-only content unmounts and the upper
 * controls enter the 56px rail from the same horizontal offset (one icon each,
 * same top-down order) on one fade that ends with the slide. The bottom-pinned
 * footer seats only fade. The workspace/session browsing region between
 * global panel rows and the foot is the `sidebar.workspaces` registrant's,
 * and the foot stacks `sidebar.footer.action`, the `sidebar.account` row, and
 * `sidebar.settings`; the shell hands them the wide flag (plus an expand
 * request callback for the browser).
 *
 * The column also owns whether the scroll regions nested in it draw a
 * scrollbar at all: the shell tracks the pointer and rebinds ui-theme's
 * scrollbar indirection away while it is elsewhere, so a list the user is not
 * pointing at carries no bar.
 */
import {
  Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import clsx from 'clsx'
import {
  focusWithoutRing, IconAppsAddOutlineRegular, IconNewChatOutlineRegular, IconPanelLeftOutlineRegular, IconPinFillRegular,
  isBehindModal, isDarwinDesktop, Menu, QilinSeal, ShortcutKeys, Tooltip, useModalLayer,
} from '@qilin-agent/client-ui-primitives'
import type { InjectFace, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@qilin-agent/client-ui-slots'
import type {
  SidebarPanelActionsOwnerProps, SidebarPanelMetadata, SidebarRootComponentProps, SidebarRootInjected, SidebarSectionOwnerProps,
} from './contract/slots.ts'
import { accountScopedName } from '@qilin-agent/client-store'
import { FIXED_PANEL_ID } from './panel-pins.ts'
import css from './SidebarRoot.module.css'

/** Folded sections of the panel list, scoped to the account the document names. */
const FOLDED_SECTIONS_KEY = 'qilin.sidebar.folded-sections.v1'

/** Wide-content unmount delay; matches the 150ms wide-content fade-out. */
const COLLAPSE_SETTLE_MS = 150

/**
 * How long the column's scrollbars stay drawn after the pointer leaves it.
 * The bar is a pointer affordance here, and hiding it on the leave event
 * itself makes it blink out while the pointer is only crossing the column's
 * edge — on the way to the conversation, or around a portalled menu.
 */
const SCROLLBAR_LINGER_MS = 2000

/** Build identity for the brand badge: the chip's version and the full build string. */
interface LocalBuild {
  /** Product version the badge shows. */
  readonly version: string
  /** Version with the commit and dirty suffix, carried as the badge's tooltip. */
  readonly detail: string
}

/**
 * Read the build identity the client artifact was compiled with.
 * @returns the badge facts, or undefined when the artifact carries no version.
 */
function localBuild(): LocalBuild | undefined {
  // The deployment's own product version wins the chip; the engine version the
  // artifact was built from stays in the tooltip, so a product release remains
  // traceable back to the engine that produced the bytes.
  const engine = process.env.QILIN_CLIENT_VERSION
  const version = process.env.QILIN_CLIENT_PRODUCT_VERSION ?? engine
  if (version === undefined) return undefined
  const commit = process.env.QILIN_CLIENT_COMMIT_HASH
  return {
    version,
    detail: version
      + (commit === undefined ? '' : `-${commit}`)
      + (process.env.QILIN_CLIENT_GIT_DIRTY === 'true' ? '-dirty' : '')
      + (engine === undefined || engine === version ? '' : `（引擎 ${engine}）`),
  }
}

type PanelRowProps =
  Pick<SidebarPanelMetadata, 'id' | 'label'>
  & Pick<SidebarSectionOwnerProps, 'wide'>
  & Pick<PropsRuntime<'sidebar'>, 'usePanelInfo'>
  & Pick<InjectFace<SidebarRootInjected>, 'selectPanel' | 'setPinned' | 'trackEntryClick'>
  & PropsRenderSlots<'sidebar.panellist'>
  & PropsRenderFactories
  & {
    /** Localized accessible name of this row's unpin control. */
    readonly unpinLabel: string
    /** Localized tooltip above the unpin control. */
    readonly unpinTooltip: string
    /** Whether the More menu can hold the row after it is unpinned. */
    readonly canUnpin: boolean
  }

/** Analytics category of an official panel; other panels are never reported. */
function officialEntry(id: string): 'plugin' | 'cron' | undefined {
  if (id === 'plugins') return 'plugin'
  return id === 'schedules' ? 'cron' : undefined
}

/** Each panel row subscribes only to its own selection state. */
function PanelRow({
  id, label, wide, unpinLabel, unpinTooltip, canUnpin, usePanelInfo, selectPanel, setPinned, trackEntryClick, renderSlot,
  renderFactorySlot,
}: PanelRowProps) {
  const active = usePanelInfo(info => info.activePanelId === id)
  const trailing = useId()
  return (
    <div className={clsx(css.panelEntry, wide && css.panelEntryWide, active && css.panelEntryActive)}>
      <Tooltip label={label} delayMs={500} disabled={wide}>
        <button
          type="button"
          className={clsx(css.panelRow, active && css.panelActive)}
          aria-label={label}
          aria-describedby={trailing}
          aria-current={active ? 'page' : undefined}
          onClick={() => {
            const entry = officialEntry(id)
            if (entry !== undefined) trackEntryClick({ menu_name: entry, position: 'sidebar' })
            selectPanel(id)
          }}
        >
          <span className={css.panelGlyph} aria-hidden="true">
            {renderSlot('sidebar.panellist', { size: wide ? 16 : 18, active }, { only: id })}
          </span>
          {wide && (
            <span className={clsx(css.panelTitle, css.wide)}>
              {label}
            </span>
          )}
          <span id={trailing} className={css.panelTrailing}>
            {renderFactorySlot('sidebar.panel.trailing', { id, wide, active })}
          </span>
        </button>
      </Tooltip>
      {wide && canUnpin && (
        <Tooltip label={unpinTooltip} side="bottom" align="end" delayMs={500} portal>
          <button type="button" className={css.panelUnpin} aria-label={unpinLabel} onClick={(event) => {
            // Unpin renders only inside the navigation landmark and beside a More menu.
            const navigation = event.currentTarget.closest('nav') as HTMLElement
            const more = navigation.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement
            focusWithoutRing(more)
            setPinned(id, false)
          }}>
            <IconPinFillRegular size={14} />
          </button>
        </Tooltip>
      )}
    </div>
  )
}

type PanelMoreMenuProps =
  Pick<SidebarSectionOwnerProps, 'wide'>
  & Omit<SidebarPanelActionsOwnerProps, 'onDismiss'>
  & PropsRenderSlots<'sidebar.panellist.actions'>
  & Pick<InjectFace<SidebarRootInjected>, 'trackEntryClick'>
  & { readonly label: string }

/** The panel list's More launcher: a panel-row button whose menu rows come from `sidebar.panellist.actions`. */
function PanelMoreMenu({ wide, label, entries, onOpen, onPinnedChange, trackEntryClick, renderSlot }: PanelMoreMenuProps) {
  const [open, setOpen] = useState(false)
  const onDismiss = (): void => { setOpen(false) }
  return (
    <Menu open={open} onClose={onDismiss} portal autoFocus className={css.moreAnchor} listClassName={css.moreMenu}
      anchor={(
        <Tooltip label={label} delayMs={500} disabled={wide}>
          <button type="button" className={css.panelRow} aria-label={label} aria-haspopup="menu" aria-expanded={open}
            onClick={() => {
              trackEntryClick({ menu_name: 'more', position: 'sidebar' })
              setOpen(value => !value)
            }}>
            <span className={css.panelGlyph} aria-hidden="true"><IconAppsAddOutlineRegular size={wide ? 16 : 18} /></span>
            {wide && <span className={clsx(css.panelTitle, css.wide)}>{label}</span>}
          </button>
        </Tooltip>
      )}>
      {renderSlot('sidebar.panellist.actions', { entries, onOpen, onPinnedChange, onDismiss })}
    </Menu>
  )
}

/**
 * Render the sidebar column shell.
 * @param props - composed slot props (runtime share + injected callbacks, contract/slots.ts).
 * @returns the sidebar element tree.
 */
export function SidebarRoot({
  collapsed,
  width,
  drawer,
  startSession,
  toggleSidebar,
  selectPanel,
  setPinned,
  trackEntryClick,
  usePanels,
  useEntryPins,
  useEntryActions,
  useShortcuts,
  usePanelInfo,
  t,
  renderSlot,
  renderFactorySlot,
}: SidebarRootComponentProps) {
  const panels = usePanels(snapshot => snapshot)
  const unpinned = useEntryPins(ids => ids)
  const activePanelId = usePanelInfo(info => info.activePanelId)
  const hasEntryActions = useEntryActions(registered => registered)
  const shortcut = useShortcuts(rows => rows.find(row => row.id === 'sidebar.left.toggle'))
  const newShortcut = useShortcuts(rows => rows.find(row => row.id === 'session.new'))
  // Wide content stays mounted while the collapse animates (fading via
  // .collapsed .wide), unmounts at settle, and remounts right away on expand.
  // A closed drawer retains its content with the rail phase already settled.
  const [settled, setSettled] = useState(collapsed)
  useEffect(() => {
    if (drawer || !collapsed) { setSettled(collapsed); return }
    const timer = window.setTimeout(() => { setSettled(true) }, COLLAPSE_SETTLE_MS)
    return () => { window.clearTimeout(timer) }
  }, [collapsed, drawer])
  const windowsTitlebar = document.documentElement.hasAttribute('data-windows-titlebar')
  const wide = drawer || (windowsTitlebar ? !collapsed : !collapsed || !settled)
  // The Windows titlebar hosts the New Session controls while the sidebar is collapsed.
  const openNewSession = (): void => {
    trackEntryClick({ menu_name: 'new_session', position: windowsTitlebar && collapsed ? 'titlebar' : 'sidebar' })
    startSession()
  }

  // Freeze the content at its expanded width while it fades out (collapsed
  // && wide): the sliding column then clips it instead of reflowing it. The
  // rail layout (.collapsed styles) only applies once the fade settles.
  const lastWideWidth = useRef(width)
  if (drawer || !collapsed) lastWideWidth.current = width

  // A closed drawer returns to the static rail; only a live collapse fades in.
  const animateRail = useRef(!collapsed)
  if (drawer || !collapsed) animateRail.current = !collapsed

  // Scrollbars in the column follow the pointer (.quietBars rebinds them
  // away): drawn while it is inside, and for SCROLLBAR_LINGER_MS after it
  // leaves. A pointer that returns within that window cancels the pending
  // hide rather than restarting from a hidden bar.
  const column = useRef<HTMLDivElement>(null)
  const toggleButton = useRef<HTMLButtonElement>(null)
  // Focus owned by the column before it hid: the collapse moves focus back to
  // the control that reopens it (the header opener for a drawer, the rail
  // toggle otherwise). The modal layer's own return focus cannot cover a
  // column that stays mounted, so this handoff lives here.
  const sidebarFocus = useRef<Element | null>(null)
  useModalLayer(column, drawer && !collapsed, toggleSidebar)
  useLayoutEffect(() => {
    if (!collapsed) return
    const controlled = sidebarFocus.current?.getAttribute('aria-controls')?.split(/\s+/) ?? []
    const ownsMenuFocus = controlled.some(id => document.getElementById(id)?.contains(document.activeElement))
    if (sidebarFocus.current !== document.activeElement && !ownsMenuFocus) return
    const opener = drawer
      ? column.current?.ownerDocument.querySelector<HTMLElement>('[data-sidebar-opener]')
      : toggleButton.current
    if (opener != null && !isBehindModal(opener)) focusWithoutRing(opener, { preventScroll: true })
  }, [drawer, collapsed])
  const [pointerInside, setPointerInside] = useState(false)
  const lingerTimer = useRef<number | undefined>(undefined)
  const armLinger = (): void => {
    if (lingerTimer.current !== undefined) return
    lingerTimer.current = window.setTimeout(() => {
      lingerTimer.current = undefined
      setPointerInside(false)
    }, SCROLLBAR_LINGER_MS)
  }
  const cancelLinger = (): void => {
    window.clearTimeout(lingerTimer.current)
    lingerTimer.current = undefined
  }
  // Leaving is decided by the column's BOX, not by DOM containment, and only
  // while the bars are drawn. ui-settings renders its full-viewport panel as a
  // fixed-position DESCENDANT of this column, so a pointer moved onto that
  // panel — or onto the conversation once it closes — fires no `pointerleave`
  // here, and the bars would stay drawn over a column nobody is pointing at.
  // The element's own leave stays as the one signal geometry cannot give: a
  // pointer that leaves the window emits no further moves.
  useEffect(() => {
    if (!pointerInside) return
    const onMove = (event: PointerEvent): void => {
      const rect = column.current?.getBoundingClientRect()
      /* v8 ignore next -- the listener only exists while the column is mounted and revealed. */
      if (rect === undefined) return
      const inside = event.clientX >= rect.left && event.clientX < rect.right
        && event.clientY >= rect.top && event.clientY < rect.bottom
      if (inside) cancelLinger()
      else armLinger()
    }
    document.addEventListener('pointermove', onMove)
    return () => {
      document.removeEventListener('pointermove', onMove)
      cancelLinger()
    }
  }, [pointerInside])

  const build = localBuild()
  // The desktop shell's preload marker; a browser tab of the same build lacks it.
  const desktop = 'qilinDesktop' in window

  const darwinDesktop = isDarwinDesktop()
  // OpenKylin 桌面：分区折叠（KStock K19 同款语义）。折叠只收该分区的行，
  // 表头保留、箭头翻转；状态持久在 localStorage（qilin.sidebar.folded-
  // sections.v1）。rail 态表头本来就只剩一条竖线，不参与折叠。
  const [foldedSections, setFoldedSections] = useState<ReadonlySet<string>>(() => {
    try {
      const raw = localStorage.getItem(accountScopedName(FOLDED_SECTIONS_KEY))
      const list: unknown = raw === null ? [] : JSON.parse(raw)
      return new Set(Array.isArray(list) ? list.filter((row): row is string => typeof row === 'string') : [])
    } catch { return new Set<string>() }
  })
  const toggleSection = (section: string): void => {
    setFoldedSections((previous) => {
      const next = new Set(previous)
      if (next.has(section)) next.delete(section)
      else next.add(section)
      try { localStorage.setItem(accountScopedName(FOLDED_SECTIONS_KEY), JSON.stringify([...next])) } catch { /* 私有模式等：仅记忆失败 */ }
      return next
    })
  }
  // Rail resting state is the seal mark; hovering swaps in the panel icon
  // (the expand affordance, figma sidebar-hover flow). Expanded it is a plain
  // panel icon.
  const toggle = (
    <Tooltip label={collapsed ? t('toggle.open') : t('toggle.collapse')} shortcutKeys={shortcut?.keys} delayMs={500} portal={drawer}>
      <button
        ref={toggleButton}
        data-sidebar-toggle=""
        data-modal-autofocus={drawer || undefined}
        type="button"
        className={clsx(css.iconButton, css.toggle)}
        aria-label={collapsed ? t('toggle.open') : t('toggle.collapse')}
        aria-keyshortcuts={shortcut?.aria}
        onClick={() => { toggleSidebar() }}
      >
        {!wide && !windowsTitlebar && (
          <span className={css.railMark} aria-hidden="true">
            {renderSlot('sidebar.brand.mark', { size: 24 }, { fallback: <QilinSeal size={24} /> })}
          </span>
        )}
        {/* Rail icons render at 18 (figma rail spec); expanded keeps the glyph-native sizes. */}
        <IconPanelLeftOutlineRegular className={css.panelIcon} size={wide || windowsTitlebar ? 16 : 18} />
        {!wide && renderSlot('sidebar.toggle.badge', {})}
      </button>
    </Tooltip>
  )

  return (
    <div
      ref={column}
      onFocusCapture={(event) => { sidebarFocus.current = event.target }}
      role={drawer ? 'dialog' : undefined}
      data-shortcut-modal={drawer ? 'sidebar' : undefined}
      aria-modal={drawer && !collapsed ? true : undefined}
      aria-label={drawer ? t('navigation.label') : undefined}
      tabIndex={drawer ? -1 : undefined}
      className={clsx(
        css.root, windowsTitlebar && css.windowsTitlebar, !wide && css.collapsed, !wide && animateRail.current && css.railIn,
        !drawer && collapsed && wide && css.fading, !pointerInside && css.quietBars,
      )}
      style={wide ? { width: !drawer && collapsed ? lastWideWidth.current : width } : undefined}
      onPointerEnter={() => {
        cancelLinger()
        setPointerInside(true)
      }}
      onPointerLeave={() => { armLinger() }}
    >
      {/* macOS hiddenInset titlebar: the strip shares the row with the
          traffic lights and keeps the toggle at the sidebar's top-right; the
          mark makes the strip's own box the window drag region (ui-web
          base.css declares the one darwin rule). */}
      {darwinDesktop && <div className={css.topStrip} data-window-drag>{toggle}</div>}
      {/* OpenKylin: fixed fallback strip for panel pages (插件管理/自动化任务
          …) — they have no conversation header, so the header's leading
          controls don't exist there and a collapsed sidebar would strand the
          user without a toggle. Sits beside the traffic lights on the same
          26px optical line; CSS hides it when the conversation header's own
          controls are mounted ([_headerLeading] present). */}
      {darwinDesktop && !wide && (
        <div className={css.topStripFixed} data-window-drag>
          <Tooltip label={t('toggle.open')} delayMs={500}>
            <button
              type="button"
              className={css.iconButton}
              aria-label={t('toggle.open')}
              onClick={() => { toggleSidebar() }}
            >
              <IconPanelLeftOutlineRegular size={16} />
            </button>
          </Tooltip>
          <Tooltip label={t('session.new.label')} delayMs={500}>
            <button
              type="button"
              className={css.iconButton}
              aria-label={t('session.new.label')}
              aria-keyshortcuts={newShortcut?.aria}
              onClick={() => { startSession() }}
            >
              <IconNewChatOutlineRegular size={16} />
            </button>
          </Tooltip>
        </div>
      )}
      <div className={css.logoRow}>
        {/* Expanded, the brand doubles as a New Session shortcut; the
            collapsed rail's logo is the expand toggle below instead. */}
        {wide && (
          <button
            type="button"
            className={clsx(css.brand, css.wide)}
            aria-label={t('session.new.label')}
            aria-keyshortcuts={newShortcut?.aria}
            onClick={openNewSession}
          >
            <span className={css.brandIdentity} aria-hidden="true">
              <span className={css.brandMark}>
                {renderSlot('sidebar.brand.mark', { size: 24 }, { fallback: <QilinSeal size={24} /> })}
              </span>
              <span className={css.brandName}>
                {renderSlot('sidebar.brand.name', {}, {
                  fallback: <span className={css.fallbackBrandName}>{t('brand.localBuild')}</span>,
                })}
                {build !== undefined && (
                  /* The chip rides the wordmark's top-right corner: the version
                     identifies the product without taking a line of its own.
                     Inside the desktop shell (its preload marker) the badge
                     prepends the surface label, distinguishing the desktop
                     deployment from a browser tab of the same build. */
                  <span
                    className={css.buildBadge}
                    title={desktop ? `${t('brand.desktop')}·${build.detail}` : build.detail}
                  >
                    {desktop ? `${t('brand.desktop')} ${build.version}` : build.version}
                  </span>
                )}
              </span>
            </span>
          </button>
        )}
        {!darwinDesktop && toggle}
      </div>

      {/* Expanded, the button carries its own label — tooltip only on the rail.
          The inline keys fade in on hover/focus so the label keeps its width. */}
      {/* The rail keeps a fixed New Session control; the expanded column renders it
          as the first row of the panel list, so one menu-item geometry covers both. */}
      {!wide && (
        <>
          <Tooltip label={t('session.new.label')} shortcutKeys={newShortcut?.keys} delayMs={500}>
            <button
              type="button"
              className={css.newSession}
              aria-label={t('session.new.label')}
              aria-keyshortcuts={newShortcut?.aria}
              onClick={openNewSession}
            >
              <IconNewChatOutlineRegular size={windowsTitlebar ? 16 : 18} />
            </button>
          </Tooltip>
          {renderSlot('sidebar.session.action', { wide: false })}
        </>
      )}

      {(() => {
        const newSessionRow = wide
          ? (
            <Tooltip label={t('session.new.label')} shortcutKeys={newShortcut?.keys} delayMs={500} disabled>
              <button
                type="button"
                className={clsx(css.panelRow, css.newSessionRow)}
                aria-label={t('session.new.label')}
                aria-keyshortcuts={newShortcut?.aria}
                onClick={openNewSession}
              >
                <span className={css.panelGlyph} aria-hidden="true">
                  <IconNewChatOutlineRegular size={16} />
                </span>
                <span className={clsx(css.panelTitle, css.wide)}>{t('session.new')}</span>
                {newShortcut !== undefined && newShortcut.keys.length > 0 && <span className={css.newSessionKeys} aria-hidden="true">
                  <ShortcutKeys keys={newShortcut.keys} />
                </span>}
              </button>
            </Tooltip>
          )
          : null
        return (
          <nav className={css.panelList} aria-label={t('panels.label')}>
            {panels.length === 0 && newSessionRow}
            {panels.filter(({ id }) => id === FIXED_PANEL_ID || !unpinned.includes(id)).map(({ id, label, section }, index, visible) => {
              const sectionFolded = section !== undefined && foldedSections.has(section)
              return (
                <Fragment key={id}>
                  {/* A header opens a section and never repeats inside it. Rows
                    without a section render header-less, so a host that never
                    sets one keeps the original flat list exactly. Foldable
                    when wide (the rail's header is just a divider). */}
                  {section !== undefined && section !== visible[index - 1]?.section ? (
                    <div
                      className={clsx(css.panelSection, wide && css.wide)}
                      aria-hidden={!wide}
                      {...(wide
                        ? {
                          role: 'button',
                          tabIndex: 0,
                          'aria-expanded': !foldedSections.has(section),
                          onClick: () => { toggleSection(section) },
                          onKeyDown: (event: ReactKeyboardEvent) => {
                            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleSection(section) }
                          },
                        }
                        : {})}
                    >
                      {wide ? section : <span className={css.panelSectionRail} />}
                      {wide && (
                        <span
                          className={clsx(css.sectionCaret, foldedSections.has(section) && css.sectionCaretFolded)}
                          aria-hidden="true"
                        >
                          <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6.5 8 10.5 12 6.5" /></svg>
                        </span>
                      )}
                    </div>
                  ) : null}
                  {index === 0 && newSessionRow}
                  {index === 0 && renderSlot('sidebar.session.action', { wide: true })}
                  {section === undefined || !sectionFolded ? (
                    <PanelRow
                      id={id}
                      label={label}
                      wide={wide}
                      unpinLabel={t('panels.unpin', { name: label })}
                      unpinTooltip={t('panels.unpinTooltip')}
                      canUnpin={hasEntryActions}
                      usePanelInfo={usePanelInfo}
                      selectPanel={selectPanel}
                      setPinned={setPinned}
                      trackEntryClick={trackEntryClick}
                      renderSlot={renderSlot}
                      renderFactorySlot={renderFactorySlot}
                    />
                  ) : null}
                </Fragment>
              )
            })}
            {hasEntryActions && (
              <PanelMoreMenu
                wide={wide}
                label={t('panels.more')}
                entries={panels.filter(({ id }) => id !== FIXED_PANEL_ID)
                  .map(({ id, label }) => ({ id, label, pinned: !unpinned.includes(id), active: id === activePanelId }))}
                onOpen={(id) => {
                  const entry = officialEntry(id)
                  if (entry !== undefined) trackEntryClick({ menu_name: entry, position: 'sidebar_more' })
                  const panel = panels.find(candidate => candidate.id === id)
                  /* v8 ignore next -- the menu ids come from this same panels list, so a selection always resolves a panel. */
                  if (panel !== undefined) selectPanel(panel.id)
                }}
                onPinnedChange={setPinned}
                trackEntryClick={trackEntryClick}
                renderSlot={renderSlot}
              />
            )}
          </nav>
        )
      })()}

      {/* The browsing region fills the column between the controls and the
          foot in both states; its rail icon column rides the same slot. */}
      <div className={css.regionArea}>
        {renderSlot('sidebar.workspaces', {
          wide,
          expandSidebar: () => { if (collapsed) toggleSidebar() },
        })}
      </div>

      {/* Footer seats: additive actions stack above the account and settings rows. */}
      <div className={css.footArea}>
        <div className={css.footerActions}>
          {renderSlot('sidebar.footer.action', { wide })}
        </div>
        <div className={css.accountArea}>
          {renderSlot('sidebar.account', { wide })}
        </div>
        <div className={css.settingsArea}>
          {renderSlot('sidebar.settings', { wide })}
        </div>
      </div>
    </div>
  )
}
