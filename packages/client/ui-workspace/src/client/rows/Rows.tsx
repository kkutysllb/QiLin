/**
 * Workspace browser tree row components (figma Cell set 14:3080): pure presentational —
 * all data and callbacks arrive via props. Hover swaps (folder->chevron,
 * time->ellipsis, action buttons) are CSS-only, and a session row's clipped
 * title marquees programmatically while the row is hovered, fading both
 * clipping edges from the depth of its travel. Row ... menus cover workspace
 * Rename/Delete and session Rename/Fork/Archive; a right-click on the row
 * captures the same object for the shared context menu. The session and
 * workspace hover cards are suppressed while a menu is open.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent, ReactNode, RefObject } from 'react'
import clsx from 'clsx'
import {
  HoverCard, IconArchiveOutlineRegular, IconBranch, IconBranchOutlineRegular, IconCopyOutlineRegular,
  IconEditOutlineRegular, IconEllipsisOutlineRegular, IconFolderCloseRegular, IconFolderOpenRegular,
  IconPinFillRegular, IconPinOutlineRegular, IconPlusOutlineRegular, IconTrashOutlineRegular, IconUnarchiveOutlineRegular,
  IconTriangleRightFillRegular, Menu, prefersReducedMotion, relativeTime,
  StateDot, Tooltip,
} from '@qilin-agent/client-ui-primitives'
import type { StateDotState } from '@qilin-agent/client-ui-primitives'
import type { ContextMenuTriggerProps } from '@qilin-agent/client-ui-context-menu/client'
import { MailReadIcon, MailUnreadIcon } from '../mail-icons.tsx'
import type { PropsRenderSlots } from '@qilin-agent/client-ui-slots'
import { abbreviateHomePath } from '@qilin-agent/util-workspace-path'
import type { WorkspaceId } from '@qilin-agent/api-workspace-controller/client'
import type { WorkspaceBrowserProps } from '../contract/slots.ts'
import type { GroupNode, SearchResultNode, SessionNode } from '../tree.ts'
import css from './Rows.module.css'

/** The standard locale seat, prop-passed from the browser root. */
type RowTranslate = WorkspaceBrowserProps['t']

/**
 * Shared-menu gesture bindings the browser resolves for one row. The rows own
 * no menu state: the menu plugin captures the target and renders the actions.
 */
export interface RowMenus {
  /** Bind one Session row's captured identity. */
  session: (sessionId: SessionNode['id'], displayTitle: string) => ContextMenuTriggerProps
  /** Bind one Workspace header's captured identity and directory. */
  workspace: (workspaceId: WorkspaceId, path: string | undefined, displayTitle: string) => ContextMenuTriggerProps
}

/** Row display title: blank rows show the localized New Session label. */
function displayTitle(node: SessionNode, t: RowTranslate): string {
  return node.blank ? t('session.new') : (node.title || t('session.untitled'))
}

/* Overflow this small hides no meaningful tail; scrolling for it reads as an
   accidental jitter, so the title stays put. */
const MIN_TITLE_REVEAL_PX = 8

/* Marquee travel speed: slow enough to read the text as it passes. */
const TITLE_MARQUEE_PX_PER_MS = 0.03

/**
 * Place the title's scroll position and publish the stylesheet's fade-mask
 * hooks: `data-scrolled` while the title has left its start (left fade) and
 * `data-clipped` while text remains beyond the right edge (right fade).
 * @param title - the row's clipping title element.
 * @param left - scroll offset in CSS pixels.
 * @param range - the title's maximum scroll offset in CSS pixels.
 */
function placeTitle(title: HTMLSpanElement, left: number, range: number): void {
  // jsdom implements no scrollTo; the lane's direct assignment is instant there
  // anyway, so both paths land on the same position.
  if (typeof title.scrollTo === 'function') title.scrollTo({ left, behavior: 'instant' })
  else title.scrollLeft = left
  if (left > 0) title.dataset.scrolled = ''
  else delete title.dataset.scrolled
  if (left < range) title.dataset.clipped = ''
  else delete title.dataset.clipped
}

/**
 * Return the title to its resting state: scrolled to the start with both fade
 * masks off, so the resting ellipsis renders at full strength.
 * @param title - the row's clipping title element.
 */
function restTitle(title: HTMLSpanElement): void {
  if (typeof title.scrollTo === 'function') title.scrollTo({ left: 0, behavior: 'instant' })
  else title.scrollLeft = 0
  delete title.dataset.scrolled
  delete title.dataset.clipped
}

/**
 * Marquee a title wider than its one-line cell while its row is hovered: the
 * title clips its own text, so entering crawls it at a constant speed until the
 * far edge (a fork's incremented title, for example) is in view, then rests
 * there under the pointer. Overflow of at most {@link MIN_TITLE_REVEAL_PX}
 * stays put — a barely-clipped title moving a few pixels reads as jitter, not a
 * reveal. Leaving returns the title to the start in one step, because the
 * resting ellipsis and the narrowed cell would otherwise meet the text while it
 * travelled back. Reduced motion jumps to the far edge instead of crawling.
 * @param title - ref to the row's clipping title element.
 * @returns stable pointer enter/leave handlers for the row.
 */
function useTitleMarquee(title: RefObject<HTMLSpanElement | null>): {
  enter: (event: PointerEvent) => void
  leave: () => void
} {
  const frame = useRef(0)
  useEffect(() => () => { cancelAnimationFrame(frame.current) }, [])
  return useMemo(() => ({
    enter: (event: PointerEvent): void => {
      // A touch pointer enters the row only to tap it; a crawl would run under
      // the finger and be discarded with the next row.
      if (event.pointerType === 'touch') return
      /* v8 ignore next -- defensive: the title span renders unconditionally. */
      if (title.current === null) return
      const element = title.current
      const range = element.scrollWidth - element.clientWidth
      if (range <= MIN_TITLE_REVEAL_PX) return
      if (prefersReducedMotion()) {
        placeTitle(element, range, range)
        return
      }
      cancelAnimationFrame(frame.current)
      let previous: number | undefined
      let position = 0
      const step = (now: DOMHighResTimeStamp): void => {
        position += previous === undefined ? 0 : (now - previous) * TITLE_MARQUEE_PX_PER_MS
        previous = now
        placeTitle(element, Math.min(position, range), range)
        if (position < range) frame.current = requestAnimationFrame(step)
      }
      frame.current = requestAnimationFrame(step)
    },
    leave: (): void => {
      cancelAnimationFrame(frame.current)
      /* v8 ignore next -- defensive: the title span renders unconditionally. */
      if (title.current === null) return
      restTitle(title.current)
    },
  }), [title])
}

/** Localized compact relative time ("刚刚"/"5分钟" in zh, "now"/"5min" in en). */
function timeLabel(updatedAt: number, now: number, t: RowTranslate): string {
  const { unit, n } = relativeTime(updatedAt, now)
  return unit === 'now' ? t('time.now') : t(`time.${unit}`, { n })
}

/** Hover-card variant: distances wrap in the ago template; the now bucket stays bare (no "now ago"). */
function hoverTimeLabel(updatedAt: number, now: number, t: RowTranslate): string {
  const { unit, n } = relativeTime(updatedAt, now)
  return unit === 'now' ? t('time.now') : t('time.ago', { t: t(`time.${unit}`, { n }) })
}

/**
 * Absolute creation time through the dictionary's date template (the message
 * clock pattern): `toLocaleString` would follow the browser language, not the
 * app locale, and produce mixed-language text after a switch.
 */
function createdLabel(createdAt: number, t: RowTranslate): string {
  const d = new Date(createdAt)
  const pad2 = (v: number): string => String(v).padStart(2, '0')
  const date = t('date.ymd', { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() })
  return t('hover.created', { time: `${date} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` })
}

/** Hover-card body: workspace title, display directory path, absolute creation time. */
function WorkspaceHoverContent({ label, cwd, createdAt, t }: {
  label: string
  cwd: string | undefined
  createdAt: number
  t: RowTranslate
}) {
  return (
    <div className={css.hoverContent}>
      <div className={css.hoverTitle}>{label}</div>
      <div className={css.hoverPath}>{cwd}</div>
      <div className={css.hoverTime}>{createdLabel(createdAt, t)}</div>
    </div>
  )
}

/**
 * Row drag wiring supplied by the tree owner. `drop` reports the half of the
 * row where the pointer released so the owner can resolve an insert anchor.
 */
export interface RowDragProps {
  /** Start dragging this row. */
  start: () => void
  /** A compatible row drag is in flight. */
  active: boolean
  /** Current marker on this row: insert line above, below, or none. */
  marker: 'before' | 'after' | null
  /** Report the hovered half while a compatible drag passes over this row. */
  hover: (half: 'before' | 'after') => void
  drop: (half: 'before' | 'after') => void
  end: () => void
}

/** Drag lifecycle owned by a workspace row; its enclosing group owns hit testing. */
interface WorkspaceRowDragProps {
  start: () => void
  end: () => void
}

/** Pointer-position half of a row (insert line above or below). */
function rowHalf(e: { clientY: number; currentTarget: HTMLElement }): 'before' | 'after' {
  const rect = e.currentTarget.getBoundingClientRect()
  return e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
}

/**
 * Project (workspace) header row: a branch glyph for a Git repository and a
 * folder glyph for a plain directory, then the title;
 * hover reveals the chevron and create button, and dwelling on a real
 * Workspace shows its hover card (the ungrouped bucket has none).
 * `containsCurrent` arrives on the node (derivation fact, no renderer scan).
 * @param props.group - derived group node.
 * @param props.containsCurrentDescendant - highlight an ancestor even when its subtree is collapsed.
 * @param props.onToggle - expand/collapse the group.
 * @param props.onCreate - start a frontend Session inside this Workspace.
 * @param props.drag - optional workspace-row drag wiring.
 * @param props.home - host account home for POSIX hover-path abbreviation.
 * @param props.t - the browser root's locale seat.
 * @returns the row element.
 */
export function ProjectRowItem({ group, containsCurrentDescendant = false, onToggle, onCreate, actions, drag, home, menu, t }: {
  group: GroupNode
  containsCurrentDescendant?: boolean
  onToggle: () => void
  onCreate: () => void
  /** Real-Workspace actions; absent for the ungrouped bucket (no menu shown). */
  actions?: {
    edit: () => void
    pinned: boolean
    pin: () => void
    unpin: () => void
    archiveAll?: (() => void) | undefined
    archiveAllDisabled?: boolean | undefined
    delete: () => void
  } | undefined
  /** Shared-menu gesture bindings for a real Workspace header. */
  menu?: RowMenus['workspace'] | undefined
  /** Present only for real Workspace rows in the grouped view. */
  drag?: WorkspaceRowDragProps | undefined
  /** Host account home; POSIX home-rooted hover paths display as `~`. */
  home?: string | undefined
  t: RowTranslate
}) {
  const row = group
  // A pinned Workspace turns its marker into the unpin button; other rows keep the marker inert.
  const unpin = actions?.unpin
  // The ungrouped bucket has no workspace title: its label is dictionary copy.
  const label = row.workspaceId === undefined ? t('group.ungrouped') : row.label
  const active = containsCurrentDescendant || (group.expanded && group.containsCurrent)
  const [menuOpen, setMenuOpen] = useState(false)
  const workspaceMenuItems = [
    { id: 'edit', label: t('project.edit'), icon: <IconEditOutlineRegular /> },
    ...(actions === undefined ? [] : [{
      id: 'pin',
      label: t(actions.pinned ? 'menu.unpinWorkspace' : 'menu.pinWorkspace'),
      icon: actions.pinned ? <IconPinFillRegular size={16} /> : <IconPinOutlineRegular size={16} />,
    }]),
    ...(actions?.archiveAll === undefined ? [] : [{
      id: 'archiveAll', label: t('menu.archiveAllSessions'), icon: <IconArchiveOutlineRegular size={16} />,
      disabled: actions.archiveAllDisabled === true,
    }]),
    { id: 'delete', label: t('delete.workspace'), icon: <IconTrashOutlineRegular />, danger: true },
  ]
  // A right-click anywhere on the header captures the same Workspace the
  // ellipsis menu acts on; the ungrouped bucket has no Workspace to bind.
  const menuProps = row.workspaceId === undefined ? undefined : menu?.(row.workspaceId, row.cwd, label)
  const ownRow = (
    <div
      className={clsx(css.projectRow, menuOpen && css.menuOpen)}
      role="treeitem"
      data-row-key={`workspace:${row.key}`}
      aria-expanded={row.expanded}
      tabIndex={0}
      {...menuProps}
      onClick={onToggle}
      onKeyDown={(event) => {
        menuProps?.onKeyDown?.(event)
        if (event.defaultPrevented) return
        if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return
        event.preventDefault()
        onToggle()
      }}
      draggable={drag !== undefined}
      onDragStart={drag === undefined
        ? undefined
        : (e) => {
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', row.key)
          drag.start()
        }}
      onDragEnd={drag?.end}
    >
      {row.workspaceId !== undefined && (
        <span
          className={css.kindBadge}
          data-workspace-kind={row.section === 'repository' ? 'repository' : 'ordinary'}
        >
          {t(row.section === 'repository' ? 'badge.coding' : 'badge.ordinary')}
        </span>
      )}
      <span
        className={clsx(css.slot, css.folder, active && css.folderActive)}
        data-workspace-icon={row.section === 'repository' ? 'repository' : 'folder'}
      >
        {row.section === 'repository'
          ? <IconBranch size={15} />
          : row.expanded ? <IconFolderOpenRegular /> : <IconFolderCloseRegular />}
      </span>
      <span className={clsx(css.slot, css.chevron)}>
        <IconTriangleRightFillRegular className={clsx(css.arrow, row.expanded && css.arrowOpen)} />
      </span>
      <span className={css.projectText}>
        <span className={css.projectTitleLine}>
          <span className={css.title}>{label}</span>
          {row.pinned && <PinnedIndicator t={t} onUnpin={unpin} />}
        </span>
      </span>
      <span className={css.rowActions}>
        {actions !== undefined && (
          <Menu
            open={menuOpen}
            onClose={() => { setMenuOpen(false) }}
            items={workspaceMenuItems}
            onSelect={(id) => {
              setMenuOpen(false)
              // Unknown ids leave before the dispatch: a future menu row must
              // not inherit the destructive branch as an else fallback.
              /* v8 ignore next -- Menu can emit only the rows supplied above. */
              if (id !== 'edit' && id !== 'pin' && id !== 'archiveAll' && id !== 'delete') return
              if (id === 'edit') actions.edit()
              else if (id === 'pin') (actions.pinned ? actions.unpin : actions.pin)()
              else if (id === 'archiveAll') actions.archiveAll?.()
              else actions.delete()
            }}
            portal
            closeOnPointerLeave
            anchor={(
              <button
                type="button"
                className={css.iconButton}
                aria-label={t('actions.workspace.aria', { name: label })}
                onClick={(e) => { e.stopPropagation(); setMenuOpen(v => !v) }}
              >
                <IconEllipsisOutlineRegular />
              </button>
            )}
          />
        )}
        {/* The ungrouped bucket has no Workspace to create into: a create
            control there would do nothing. */}
        {row.workspaceId === undefined ? null : (
          <button
            type="button"
            className={css.iconButton}
            aria-label={t('actions.newSession.aria', { name: label })}
            onClick={(e) => { e.stopPropagation(); onCreate() }}
          >
            <IconPlusOutlineRegular size={14} />
          </button>
        )}
      </span>
    </div>
  )
  // The ungrouped bucket has no backing Workspace: no card to show.
  if (row.createdAt === undefined) return ownRow
  return (
    <HoverCard
      anchor={ownRow}
      content={<WorkspaceHoverContent
        label={row.label}
        cwd={row.cwd === undefined ? undefined : abbreviateHomePath(row.cwd, home)}
        createdAt={row.createdAt}
        t={t}
      />}
      disabled={menuOpen}
      copyText={row.cwd}
      copyLabel={t('copy')}
      copiedLabel={t('hover.copied')}
    />
  )
}

/* v8 ignore next 3 -- closed-union backstop; only reached if the status is forged */
function assertNever(value: never): never {
  throw new Error(`unknown pending interaction: ${String(value)}`)
}

interface SessionStatus {
  state: StateDotState
  label: string
}

/**
 * Session status presentation; pending interaction is primary and live activity
 * outranks completion reminders.
 */
function sessionStatuses(
  node: Pick<SessionNode, 'pendingInteraction' | 'running' | 'runningSubagentCount' | 'completed'>,
  t: RowTranslate,
): readonly [SessionStatus, ...SessionStatus[]] {
  const subagents: SessionStatus | undefined = node.runningSubagentCount === 0
    ? undefined
    : {
      state: 'ongoing',
      label: t(
        node.runningSubagentCount === 1
          ? 'status.subagentsRunning.one'
          : 'status.subagentsRunning.other',
        { n: node.runningSubagentCount },
      ),
    }
  let pending: SessionStatus | undefined
  switch (node.pendingInteraction) {
    case 'approval':
      pending = { state: 'warning', label: t('status.waitingApproval') }
      break
    case 'plan-review':
      pending = { state: 'warning', label: t('status.planReview') }
      break
    case 'question':
      pending = { state: 'warning', label: t('status.waitingAnswer') }
      break
    case undefined: break
    /* v8 ignore next -- closed PendingInteractionStatus union */
    default: return assertNever(node.pendingInteraction)
  }
  if (pending !== undefined) return subagents === undefined ? [pending] : [pending, subagents]
  if (node.running) {
    const primary: SessionStatus = { state: 'ongoing', label: t('status.running') }
    return subagents === undefined ? [primary] : [primary, subagents]
  }
  if (subagents !== undefined) return [subagents]
  if (node.completed) return [{ state: 'done', label: t('status.completed') }]
  return [{ state: 'done', label: t('status.idle') }]
}

/** Primary status dot plus every status's screen-reader label, shared by the search and session rows. */
function SessionStatusDots({ statuses }: { statuses: readonly [SessionStatus, ...SessionStatus[]] }) {
  return (
    <>
      <StateDot state={statuses[0].state} />
      {statuses.map(status => (
        <span className={css.visuallyHidden} key={status.label}>{status.label}</span>
      ))}
    </>
  )
}

/**
 * Pinned-row marker. With `onUnpin` it is the row's unpin button (a Workspace pin);
 * without it the marker is inert and the enclosing row or hover strip acts.
 */
function PinnedIndicator({ t, onUnpin }: { t: RowTranslate; onUnpin?: (() => void) | undefined }) {
  const label = t(onUnpin === undefined ? 'row.pinned' : 'menu.unpinWorkspace')
  if (onUnpin === undefined) {
    return (
      <span className={css.pinIndicator} role="img" aria-label={label} title={label}>
        <IconPinFillRegular size={14} />
      </span>
    )
  }
  return (
    <Tooltip label={label} side='bottom' delayMs={500} portal>
      <button
        type="button"
        className={clsx(css.pinIndicator, css.pinButton)}
        aria-label={label}
        onClick={(event) => { event.stopPropagation(); onUnpin() }}
      >
        <IconPinFillRegular size={14} />
      </button>
    </Tooltip>
  )
}

/** Child seats a Session row renders: its leading decoration and hover-card section. */
type SessionRowRenderSlots = PropsRenderSlots<'sidebar.session.row.leading' | 'sidebar.session.row.trailing' | 'sidebar.session.row.hover'>['renderSlot']

/**
 * Hover-card body: full title, relative time, the Session's own scheduled-task
 * section, and every relevant live status. The seat section sits above the
 * status lines so they stay the card's trailing status line.
 */
function SessionHoverContent({ node, now, renderSlot, t }: {
  node: SessionNode
  now: number
  renderSlot: SessionRowRenderSlots
  t: RowTranslate
}) {
  const statuses = sessionStatuses(node, t)
  return (
    <div className={css.hoverContent}>
      <div className={css.hoverTitle}>{displayTitle(node, t)}</div>
      {/* Same placeholder rule as the row's trailing cell: no timestamp
          before the first prompt. */}
      {!node.blank && <div className={css.hoverTime}>{hoverTimeLabel(node.updatedAt, now, t)}</div>}
      {renderSlot('sidebar.session.row.hover', { sessionId: node.id })}
      {statuses.map(status => (
        <div className={css.hoverStatus} key={status.label}>
          <StateDot state={status.state} />
          <span>{status.label}</span>
        </div>
      ))}
    </div>
  )
}

/**
 * One flat search result: title, Workspace context, and optional content
 * excerpt. Search navigation opens the session only; it does not address an
 * event inside the conversation.
 * @param props.result - merged local/content search row.
 * @param props.currentId - selected session id.
 * @param props.onOpen - open the selected session.
 * @param props.t - Workspace-browser translation seat.
 * @returns the result button.
 */
export function SearchResultItem({ result, query, currentId, onOpen, onUnarchive, useSessionAccess, t }: {
  result: SearchResultNode
  /** Current search text; its terms are marked in the title and the Workspace label. */
  query: string
  currentId: string | undefined
  onOpen: (id: SearchResultNode['id']) => void
  /** Unarchive an archived result row in place. */
  onUnarchive: (id: SearchResultNode['id']) => void
  /** The browser root's Session access Hook; the restore control appears only while the snapshot allows unarchive. */
  useSessionAccess: WorkspaceBrowserProps['useSessionAccess']
  t: RowTranslate
}) {
  const selected = result.id === currentId
  const canUnarchive = result.archived === true && useSessionAccess(result.id, 'workspace/unarchiveSession')
  const statuses = sessionStatuses(result, t)
  const primaryStatus = statuses[0]
  const title = plainTitle(result.title)
  const workspace = result.workspace || t('group.ungrouped')
  // A title match is marked in the title, so its excerpt would repeat it.
  const excerpt = result.field === undefined || result.field === 'title' ? undefined : result.snippet
  return (
    <div
      className={clsx(css.searchResultRow, selected && css.selected, result.archived && css.archived)}
      role="treeitem"
      aria-selected={selected}
      onClick={() => { onOpen(result.id) }}
    >
      <span className={css.searchResultHeading}>
        <span className={css.slot}>
          {(result.archived !== true && primaryStatus.state !== 'done' || result.completed) && (
            <SessionStatusDots statuses={statuses} />
          )}
        </span>
        <span className={css.searchResultTitle}>
          {title === '' ? t('session.untitled') : markedText(title, queryRanges(title, query))}
        </span>
        {result.archived === true && canUnarchive && (
          <span className={css.rowActions}>
            <Tooltip label={t('menu.unarchiveSession')} side="bottom" align="end" delayMs={500} portal>
              <button
                type="button"
                className={css.iconButton}
                aria-label={t('menu.unarchiveSession')}
                onClick={(e) => { e.stopPropagation(); onUnarchive(result.id) }}
              >
                <IconUnarchiveOutlineRegular size={14} />
              </button>
            </Tooltip>
          </span>
        )}
      </span>
      {/* A content match shows only its excerpt; a title or Workspace match shows the Workspace it belongs to. */}
      <span className={css.searchResultMeta}>
        {excerpt === undefined
          ? <span className={css.searchResultWorkspace}>{markedText(workspace, queryRanges(workspace, query))}</span>
          : <span className={css.searchResultSnippet}>{highlightedSnippet(excerpt, result.highlights ?? [], result.field as NonNullable<SearchResultNode['field']>)}</span>}
      </span>
    </div>
  )
}

/**
 * Title text without a leading Markdown heading, quote, or list marker, which a first-prompt title can start with.
 * Other characters stay as typed, so a title still shows every word a name match can mark.
 * @param title - stored Session title.
 * @returns the title without its leading marker.
 */
function plainTitle(title: string): string {
  return title.replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+)/u, '').trim()
}

/**
 * Ranges of `text` that contain a term of the search text, ignoring case. A term matched only by folding,
 * such as `strasse` in `Straße`, or only as a fuzzy subsequence, is not marked.
 * @param text - displayed text.
 * @param query - search text; quotes are ignored and each whitespace-separated term is marked.
 * @returns ascending, non-overlapping UTF-16 `[start, end)` ranges.
 */
function queryRanges(text: string, query: string): NonNullable<SearchResultNode['highlights']> {
  const lower = text.toLowerCase()
  // Lowercasing that changes the length, as for `İ`, would misplace every later range.
  if (lower.length !== text.length) return []
  const found: Array<{ start: number; end: number }> = []
  for (const term of query.replaceAll('"', ' ').toLowerCase().split(/\s+/u)) {
    if (term === '') continue
    for (let at = lower.indexOf(term); at !== -1; at = lower.indexOf(term, at + 1)) found.push({ start: at, end: at + term.length })
  }
  found.sort((left, right) => left.start - right.start || right.end - left.end)
  const merged: Array<{ start: number; end: number }> = []
  for (const range of found) {
    const last = merged.at(-1)
    if (last !== undefined && range.start <= last.end) last.end = Math.max(last.end, range.end)
    else merged.push({ ...range })
  }
  return merged
}

/**
 * Text with the given ranges in `mark` elements.
 * @param text - displayed text.
 * @param ranges - ascending, non-overlapping UTF-16 `[start, end)` ranges of `text`.
 * @returns text runs with each range in a `mark` element.
 */
function markedText(text: string, ranges: NonNullable<SearchResultNode['highlights']>): ReactNode[] {
  const parts: ReactNode[] = []
  let cursor = 0
  for (const { start, end } of ranges) {
    if (start > cursor) parts.push(text.slice(cursor, start))
    parts.push(<mark key={start} className={css.searchHighlight}>{text.slice(start, end)}</mark>)
    cursor = end
  }
  if (cursor < text.length) parts.push(text.slice(cursor))
  return parts
}

/** Characters kept before the leading match when a snippet starts earlier, so the match stays inside the two-line excerpt. */
const SNIPPET_LEAD_CHARS = 16

const NON_WORD = /^[^\p{L}\p{N}\p{M}_]*$/u

/**
 * Start of the longest run of marks that touch or sit at most one non-word character apart, so the
 * excerpt opens on the matched phrase rather than on an earlier stray occurrence of one term.
 */
function leadingMatch(text: string, ranges: readonly { start: number; end: number }[]): number {
  let best = { start: ranges[0]?.start ?? 0, length: 0 }
  let run = best
  let previousEnd = -Infinity
  for (const { start, end } of ranges) {
    const joins = start - previousEnd <= 1 && NON_WORD.test(text.slice(previousEnd, start))
    run = joins ? { start: run.start, length: run.length + end - start } : { start, length: end - start }
    if (run.length > best.length) best = run
    previousEnd = end
  }
  return best.start
}

/** Characters that JSON escape sequences in a stored tool argument stand for. */
const JSON_ESCAPES: Readonly<Record<string, string>> = { '"': '"', '\\': '\\', '/': '/' }

/** Displayed text of one escape sequence or whitespace run of a stored excerpt. */
function displayedUnit(source: string): string {
  if (source.startsWith('\\u')) return String.fromCharCode(Number.parseInt(source.slice(2), 16))
  const escaped = source.length === 2 && source.startsWith('\\') ? JSON_ESCAPES[source[1] as string] : undefined
  return escaped ?? ' '
}

/** Excerpt text as displayed, with the displayed offsets of every stored offset. */
interface ReadableText {
  readonly text: string
  /** Displayed offset of stored offsets `0..length`; one inside an escape or whitespace run maps to where it starts. */
  readonly from: readonly number[]
  /** Like `from`, except that an offset inside an escape or whitespace run maps to where it ends. */
  readonly to: readonly number[]
}

/**
 * Excerpt text as a reader expects it: runs of whitespace become one space, and in tool-call text, which the index
 * stores as JSON arguments, JSON escape sequences become the characters they stand for. Other fields store plain text,
 * so a backslash there is shown as written. The whole excerpt is converted at once, so an escape is decoded even
 * when a matched range starts or ends inside it.
 * @param text - stored excerpt.
 * @param field - Session text the excerpt comes from.
 * @returns the displayed text and the offset map from the stored excerpt to it.
 */
function readable(text: string, field: SearchResultNode['field']): ReadableText {
  const units = field === 'tool-call' ? /(?:\s|\\[nrt])+|\\(?:u[0-9a-fA-F]{4}|["\\/])/gu : /\s+/gu
  let shown = ''
  const from: number[] = []
  const to: number[] = []
  let cursor = 0
  const copy = (until: number): void => {
    for (; cursor < until; cursor += 1) {
      from.push(shown.length)
      to.push(shown.length)
      shown += text[cursor] as string
    }
  }
  for (const unit of text.matchAll(units)) {
    copy(unit.index)
    const source = unit[0]
    const start = shown.length
    shown += displayedUnit(source)
    from.push(start)
    to.push(start)
    for (let index = 1; index < source.length; index += 1) {
      from.push(start)
      to.push(shown.length)
    }
    cursor = unit.index + source.length
  }
  copy(text.length)
  from.push(shown.length)
  to.push(shown.length)
  return { text: shown, from, to }
}

/**
 * Render a content excerpt with its matched ranges marked. Ranges that overlap an earlier one or
 * fall outside the text are skipped. A long lead before the longest run of adjacent matches is cut to its
 * last {@link SNIPPET_LEAD_CHARS} UTF-16 units, starting on a whole character, after an ellipsis so the two-line
 * excerpt shows the match. The excerpt is shown through {@link readable}, and each matched range is
 * moved to the displayed text through its offset map.
 * @param snippet - plain-text excerpt.
 * @param highlights - ascending UTF-16 `[start, end)` ranges of `snippet`.
 * @param field - Session text the excerpt comes from; it decides whether JSON escapes are decoded.
 * @returns text runs with each match in a `mark` element.
 */
function highlightedSnippet(
  snippet: string,
  highlights: NonNullable<SearchResultNode['highlights']>,
  field: NonNullable<SearchResultNode['field']>,
): ReactNode[] {
  const shown = readable(snippet, field)
  const ranges = highlights.flatMap(({ start, end }) => end <= start || end > snippet.length
    ? []
    : [{ start: shown.from[start] as number, end: shown.to[end] as number }])
  const first = leadingMatch(shown.text, ranges)
  let cursor = first > SNIPPET_LEAD_CHARS ? first - SNIPPET_LEAD_CHARS : 0
  // The lead starts on a whole code point: a cut between the halves of a surrogate pair moves back one unit.
  const unit = shown.text.charCodeAt(cursor)
  if (cursor > 0 && unit >= 0xDC00 && unit <= 0xDFFF) cursor -= 1
  const parts: ReactNode[] = cursor === 0 ? [] : ['…']
  for (const { start, end } of ranges) {
    if (start < cursor || end <= start) continue
    if (start > cursor) parts.push(shown.text.slice(cursor, start))
    parts.push(<mark key={start} className={css.searchHighlight}>{shown.text.slice(start, end)}</mark>)
    cursor = end
  }
  if (cursor < shown.text.length) parts.push(shown.text.slice(cursor))
  return parts
}

/**
 * One top-level 32px session row: status dot (pending user interaction outranks
 * own or descendant activity), a title that marquees while the row is hovered,
 * relative time, and the hover action strip (menu, archive, pin).
 * @param props.node - derived session node.
 * @param props.currentId - selected session id (row highlight).
 * @param props.now - epoch ms for relative-time formatting.
 * @param props.onOpen - open a session by id.
 * @param props.onRename - open the session rename dialog (id + current title).
 * @param props.onFork - fork a session at its last completed turn.
 * @param props.onArchive - archive a session by id.
 * @param props.onCopyId - copy a session's complete id without opening it.
 * @param props.onPin - pin a session by id (leading its group and the flat list).
 * @param props.onUnpin - drop a session's pin.
 * @param props.onReveal - scroll this row into view after search navigation, then acknowledge it.
 * @param props.drag - optional row-drag target wiring; blank rows cannot start a drag.
 * @param props.t - the browser root's locale seat.
 * @returns the session row.
 */
export function SessionNodeItem({
  node, currentId, now, onOpen, onRename, onFork, onArchive, onDelete, onCopyId, onPin, onUnpin, onReveal, drag, renderSlot, menu,
  archived = false, unread = false, onUnarchive, onMarkRead, onMarkUnread, t,
}: {
  node: SessionNode
  currentId: string | undefined
  now: number
  onOpen: (id: SessionNode['id']) => void
  /** Open the browser-owned session rename dialog (row menu action). */
  onRename: (id: SessionNode['id'], currentTitle: string) => void
  /** Fork a session at its last completed turn (row menu action). */
  onFork: (id: SessionNode['id']) => void
  /** Archive this session (row menu action; commits without a dialog). */
  onArchive: (id: SessionNode['id']) => void
  /** Ask for this session's permanent-delete confirmation (row menu action, offered when the Host supports deletion). */
  onDelete?: ((id: SessionNode['id']) => void) | undefined
  /** Copy this session's complete id without opening it (row menu action). */
  onCopyId: (id: SessionNode['id']) => void
  /** Pin this session ahead of unpinned rows (row menu and hover action). */
  onPin: (id: SessionNode['id']) => void
  /** Drop this session's pin (row menu and hover action). */
  onUnpin: (id: SessionNode['id']) => void
  /** Whether the Session is in the registry-global archive set. */
  archived?: boolean | undefined
  /** Whether the Session carries an unread completion reminder. */
  unread?: boolean | undefined
  /** Restore this archived Session. */
  onUnarchive?: ((id: SessionNode['id']) => void) | undefined
  /** Mark this Session read through the Host reading record. */
  onMarkRead?: ((id: SessionNode['id']) => void) | undefined
  /** Mark this Session unread through the Host reading record. */
  onMarkUnread?: ((id: SessionNode['id']) => void) | undefined
  /** Scroll this row into view after search navigation, then acknowledge it. */
  onReveal?: (() => void) | undefined
  /** Present on reorderable-list rows so every row can remain a drop target. */
  drag?: RowDragProps | undefined
  /** Child-seat renderer for the row's leading decoration and hover-card section. */
  renderSlot: SessionRowRenderSlots
  /** Shared-menu gesture bindings; blank rows capture nothing. */
  menu?: RowMenus['session'] | undefined
  t: RowTranslate
}) {
  const row = node
  const menuProps = row.blank ? undefined : menu?.(node.id, row.title)
  const title = displayTitle(node, t)
  const selected = node.id === currentId
  const statuses = sessionStatuses(node, t)
  const primaryStatus = statuses[0]
  const showStatus = primaryStatus.state !== 'done' || row.completed
  const draggable = drag !== undefined && !row.blank
  const [menuOpen, setMenuOpen] = useState(false)
  const rowRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLSpanElement>(null)
  const marquee = useTitleMarquee(titleRef)
  useEffect(() => {
    if (onReveal === undefined) return
    rowRef.current?.scrollIntoView({ block: 'nearest' })
    onReveal()
  }, [onReveal])
  // Archive hides the row through the registry-global archive set and never
  // touches the session log, so it is not styled as destructive and needs no
  // confirmation dialog.
  const sessionMenuItems = [
    // Matches the shared context menu order: pin, rename, read state, fork,
    // Session id, archive/unarchive.
    ...(!archived ? [{
      id: 'pin',
      label: t(row.pinned ? 'menu.unpinSession' : 'menu.pinSession'),
      icon: row.pinned ? <IconPinFillRegular /> : <IconPinOutlineRegular />,
    }] : []),
    { id: 'rename', label: t('rename'), icon: <IconEditOutlineRegular /> },
    ...(!archived && (onMarkRead !== undefined || onMarkUnread !== undefined) ? [{
      id: 'read-state',
      label: t(unread ? 'menu.markRead' : 'menu.markUnread'),
      icon: unread ? <MailReadIcon /> : <MailUnreadIcon />,
    }] : []),
    { id: 'fork', label: t('menu.fork'), icon: <IconBranchOutlineRegular /> },
    { id: 'copyId', label: t('menu.sessionId'), icon: <IconCopyOutlineRegular /> },
    // Archive is not destructive: the log and accounting slot remain.
    archived
      ? { id: 'unarchive', label: t('menu.unarchiveSession'), icon: <IconUnarchiveOutlineRegular size={16} /> }
      : { id: 'archive', label: t('menu.archiveSession'), icon: <IconArchiveOutlineRegular size={16} /> },
    ...(onDelete === undefined ? [] : [{
      id: 'delete', label: t('menu.deleteSession'), icon: <IconTrashOutlineRegular size={16} />, danger: true,
    }]),
  ]
  const ownRow = (
    <div
      ref={rowRef}
      className={clsx(
        css.sessionRow, selected && css.selected, menuOpen && css.menuOpen,
        drag?.marker === 'before' && css.dropBefore, drag?.marker === 'after' && css.dropAfter,
      )}
      role="treeitem"
      data-row-key={`session:${node.id}`}
      aria-selected={selected}
      {...menuProps}
      onClick={() => { onOpen(node.id) }}
      onPointerEnter={marquee.enter}
      onPointerLeave={marquee.leave}
      draggable={draggable}
      onDragStart={drag === undefined || row.blank
        ? undefined
        : (e) => {
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', node.id)
          drag.start()
        }}
      onDragEnd={drag === undefined || row.blank ? undefined : drag.end}
      onDragOver={drag === undefined
        ? undefined
        : (e) => {
          if (!drag.active) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          drag.hover(rowHalf(e))
        }}
      onDrop={drag === undefined
        ? undefined
        : (e) => {
          if (!drag.active) return
          e.preventDefault()
          drag.drop(rowHalf(e))
        }}
    >
      {/* Pending interaction and own or descendant activity outrank the
          finished-but-unviewed reminder, which returns after activity stops
          and is cleared by opening the session. */}
      {/* The leading cell hosts the row's state dot, or the leading seat
          while the row's primary state is idle, so a status dot and a leading
          occupant never share the row. Archived rows keep the cell blank — the
          grayed row carries the archived look — and their live status stays on
          the hover card only. */}
      <span className={css.slot}>
        {!row.blank && (showStatus
          ? <SessionStatusDots statuses={statuses} />
          : renderSlot('sidebar.session.row.leading', { sessionId: node.id }))}
      </span>
      <span ref={titleRef} className={css.title}>{title}</span>
      {/* A blank New Session row is a provisional placeholder: nothing has
          happened in it yet, so a "now" timestamp and the row verbs
          (rename/fork/archive) would all act on content that does not
          exist — both trailing cells stay off until the first prompt. */}
      {!row.blank && <span className={css.time}>{timeLabel(row.updatedAt, now, t)}</span>}
      {!row.blank && renderSlot('sidebar.session.row.trailing', { sessionId: node.id })}
      {/* Trails the time so the marker occupies the same right-edge cell as
          the hover pin button that replaces it. */}
      {row.pinned && !row.blank && <PinnedIndicator t={t} />}
      {/* The strip's clicks stay in the strip (each button stops propagation):
          the menu trigger and the row verbs act without also opening the row.
          Order follows the upstream cell — menu, archive, then pin, whose
          glyph lands where the rest-state pin marker sits. */}
      {!row.blank && (
        <span className={css.rowActions}>
          <Menu
            open={menuOpen}
            onClose={() => { setMenuOpen(false) }}
            items={sessionMenuItems}
            onSelect={(id) => {
              setMenuOpen(false)
              if (id === 'pin') (row.pinned ? onUnpin : onPin)(node.id)
              if (id === 'rename') onRename(node.id, row.title)
              if (id === 'read-state') (unread ? onMarkRead : onMarkUnread)?.(node.id)
              if (id === 'fork') onFork(node.id)
              if (id === 'archive') onArchive(node.id)
              if (id === 'unarchive') onUnarchive?.(node.id)
              if (id === 'delete') onDelete?.(node.id)
              if (id === 'copyId') onCopyId(node.id)
            }}
            portal
            closeOnPointerLeave
            anchor={(
              <button
                type="button"
                className={css.iconButton}
                aria-label={t('actions.session.aria', { name: title })}
                onClick={(e) => { e.stopPropagation(); setMenuOpen(v => !v) }}
              >
                <IconEllipsisOutlineRegular />
              </button>
            )}
          />
          <Tooltip label={t('actions.archive')} side="bottom" delayMs={500} portal>
            <button
              type="button"
              className={clsx(css.iconButton, css.secondaryAction)}
              aria-label={t('menu.archiveSession')}
              onClick={(e) => { e.stopPropagation(); onArchive(node.id) }}
            >
              {/* 20-native glyph in the 16px action cell, like the menu's. */}
              <IconArchiveOutlineRegular size={16} />
            </button>
          </Tooltip>
          <Tooltip label={t(row.pinned ? 'actions.unpin' : 'actions.pin')} side="bottom" delayMs={500} portal>
            <button
              type="button"
              className={css.iconButton}
              aria-label={t(row.pinned ? 'actions.unpin' : 'actions.pin')}
              onClick={(e) => { e.stopPropagation(); (row.pinned ? onUnpin : onPin)(node.id) }}
            >
              {row.pinned ? <IconPinFillRegular size={14} /> : <IconPinOutlineRegular size={14} />}
            </button>
          </Tooltip>
        </span>
      )}
    </div>
  )
  return (
    <HoverCard
      anchor={ownRow}
      content={<SessionHoverContent node={node} now={now} renderSlot={renderSlot} t={t} />}
      disabled={menuOpen || drag?.active === true}
      copyText={row.blank || row.title === '' ? undefined : row.title}
      copyLabel={t('copy')}
      copiedLabel={t('hover.copied')}
    />
  )
}
