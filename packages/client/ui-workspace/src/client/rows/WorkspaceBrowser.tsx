import type {} from '@qilin-agent/client-ui-session-status/client'
/**
 * The workspace/session browsing region filling the sidebar shell's
 * `sidebar.workspaces` hole: section header (title + view options + add
 * workspace), search, the grouped tree or flat list, and the workspace
 * dialogs. Wide state renders the full browser; rail state renders no region
 * control of its own, so the search and add requests each expand the column
 * through the owner share and act once it is wide. Adding is the header
 * button's one action, so it raises the directory flow with no menu in
 * between; the flow and its error dialog live in WorkspacePicker (same package
 * — direct composition, no slot between them).
 */
import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import {
  AnimatedRows, Button, IconArchiveCheckOutlineRegular, IconArchiveOffOutlineRegular, IconCloseFillRegular,
  IconPersonalizationOutlineRegular, IconProjectAddOutlineRegular, IconQueueOutlineRegular,
  IconSearchOutlineRegular, IconTriangleRightFillRegular, Menu, Modal, Tooltip,
} from '@qilin-agent/client-ui-primitives'
import type {
  SessionListState, SessionSearchArchived, SessionSearchFrame, SessionSearchItem,
} from '@qilin-agent/api-session-controller/client'
import type { WorkspaceId, WorkspaceView } from '@qilin-agent/api-workspace-controller/client'
import type { SessionId } from '@qilin-agent/session/types'
import type { WorkspaceBrowserProps } from '../contract/slots.ts'
import type { ArchivedFilter, GroupNode, SessionNode, SessionOrderBy } from '../tree.ts'
import {
  deriveFlat, deriveGroups, deriveSearchResults, orderByRecency, owningGroupKey, owningParentFolder,
  pinCurrentBlank, reconcileManualOrder, UNGROUPED_KEY, visibleSessionIds,
} from '../tree.ts'
import { ProjectRowItem, type RowMenus, SearchResultItem, SessionNodeItem } from './Rows.tsx'
import { FLAT_SESSION_ORDER_KEY, type SessionGroupBy } from '../stores.ts'
import { WorkspacePickFlow, type WorkspacePickFlowHandle } from '../WorkspacePicker.tsx'
import css from './WorkspaceBrowser.module.css'

/**
 * Column slide length (--ds-transition-duration-slow): the rail-expanded search
 * focus and the rail-expanded add picker both wait it out — focus() forces a
 * synchronous layout that would jank the slide, and the picker's anchor button
 * mounts only once the same slide has made the column wide.
 */
const EXPAND_SLIDE_MS = 300
/** Pause between the latest keystroke and a Host content-search request. */
const SEARCH_DEBOUNCE_MS = 250
/** `session.search` wire bound, measured in JavaScript UTF-16 code units. */
const SEARCH_QUERY_MAX_CODE_UNITS = 500
/** Non-blank Session rows visible per Workspace while no Session raises its watermark. */
const SESSION_WATERMARK_BASE = 5
/** Workspaces the project list keeps on its first page before folding the rest. */
const WORKSPACE_FIRST_PAGE = 10
/** Highest watermark that attention-bearing Sessions raise automatically; Show more may exceed it. */
const SESSION_WATERMARK_AUTO_MAX = 50

/** Show the blank row plus the first `watermark` non-blank rows, in list order. */
function watermarkRows(sessions: readonly SessionNode[], watermark: number): {
  rows: readonly SessionNode[]
  hiddenCount: number
} {
  let count = 0
  const rows = sessions.filter((session) => {
    if (session.blank) return true
    count += 1
    return count <= watermark
  })
  return { rows, hiddenCount: sessions.length - rows.length }
}

/**
 * Smallest watermark that covers every non-blank row within the automatic maximum that is running, has a running
 * child, awaits the user, carries an unread completion, or is current, and the reveal target at any position.
 */
function requiredWatermark(
  sessions: readonly SessionNode[],
  current: SessionId | undefined,
  revealSessionId: SessionId | undefined,
): number {
  let index = 0
  let required = 0
  for (const session of sessions) {
    if (session.blank) continue
    index += 1
    const attention = index <= SESSION_WATERMARK_AUTO_MAX && (
      session.running || session.runningSubagentCount > 0 || session.pendingInteraction !== undefined
      || session.completed || session.id === current
    )
    if (attention || session.id === revealSessionId) required = index
  }
  return required
}

/** Raise each listed group's watermark to its requirement; returns `marks` itself when nothing rises. */
function raiseWatermarks(
  marks: Readonly<Record<string, number>>,
  required: ReadonlyMap<string, number>,
): Readonly<Record<string, number>> {
  let raised = marks
  for (const [key, watermark] of required) {
    if (watermark > (raised[key] ?? SESSION_WATERMARK_BASE)) raised = { ...raised, [key]: watermark }
  }
  return raised
}

/** Keep controlled input and RPC payload inside the session.search wire contract. */
function sanitizeSearchQuery(value: string): string {
  const withoutNul = value.replaceAll('\0', '')
  if (withoutNul.length <= SEARCH_QUERY_MAX_CODE_UNITS) return withoutNul
  let end = SEARCH_QUERY_MAX_CODE_UNITS
  const last = withoutNul.charCodeAt(end - 1)
  const next = withoutNul.charCodeAt(end)
  if (last >= 0xD800 && last <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) end--
  return withoutNul.slice(0, end)
}

/**
 * Accept the native drag at document level while a row drag is active: row
 * hover still owns the insertion marker, and releasing outside the list must
 * not be rendered as a rejected drop before dragend commits that last marker.
 */
function useNativeDragAcceptance(active: boolean): void {
  useEffect(() => {
    if (!active) return
    const acceptDrag = (event: DragEvent): void => {
      event.preventDefault()
      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'move'
    }
    const acceptDrop = (event: DragEvent): void => { event.preventDefault() }
    document.addEventListener('dragover', acceptDrag)
    document.addEventListener('drop', acceptDrop)
    return () => {
      document.removeEventListener('dragover', acceptDrag)
      document.removeEventListener('drop', acceptDrop)
    }
  }, [active])
}

/** Grouping and ordering menu; own open state so it resets with the wide chrome. */
function ViewOptionsMenu({ groupBy, orderBy, archivedFilter, onGroupPick, onOrderPick, onArchivedFilterPick, t }: {
  groupBy: SessionGroupBy
  orderBy: SessionOrderBy
  archivedFilter: ArchivedFilter
  onGroupPick: (mode: SessionGroupBy) => void
  onOrderPick: (mode: SessionOrderBy) => void
  onArchivedFilterPick: (filter: ArchivedFilter) => void
  t: WorkspaceBrowserProps['t']
}) {
  const [open, setOpen] = useState(false)
  return (
    <Menu
      open={open}
      onClose={() => { setOpen(false) }}
      items={[
        { type: 'label' as const, id: 'group-by', text: t('groupBy.label') },
        { id: 'workspace', label: t('groupBy.workspace') },
        { id: 'workspace-tree', label: t('groupBy.workspaceTree') },
        { id: 'flat', label: t('groupBy.flat') },
        { type: 'separator' as const, id: 'order-by-separator' },
        { type: 'label' as const, id: 'order-by', text: t('orderBy.label') },
        { id: 'manual', label: t('orderBy.manual') },
        { id: 'updated', label: t('orderBy.updated') },
        { type: 'separator' as const, id: 'archived-filter-separator' },
        { type: 'label' as const, id: 'filter-by', text: t('filterBy.label') },
        { id: 'hide-archived', label: t('viewOptions.hideArchived'), icon: <IconArchiveOffOutlineRegular /> },
        { id: 'show-archived', label: t('viewOptions.showArchived'), icon: <IconQueueOutlineRegular /> },
        { id: 'only-archived', label: t('viewOptions.onlyArchived'), icon: <IconArchiveCheckOutlineRegular /> },
      ]}
      selectedIds={[
        groupBy,
        orderBy,
        { default: 'hide-archived', show: 'show-archived', only: 'only-archived' }[archivedFilter],
      ]}
      onSelect={(id) => {
        if (id === 'workspace' || id === 'workspace-tree' || id === 'flat') onGroupPick(id)
        else if (id === 'manual' || id === 'updated') onOrderPick(id)
        else if (id === 'hide-archived') onArchivedFilterPick('default')
        else if (id === 'show-archived') onArchivedFilterPick('show')
        else if (id === 'only-archived') onArchivedFilterPick('only')
        setOpen(false)
      }}
      align="end"
      dense
      // Portal: the section header clips overflow, so an in-place list would
      // be cut off at the header's bounds.
      portal
      anchor={(
        <Tooltip label={t('viewOptions.label')} side="bottom" delayMs={500}>
          <button
            type="button"
            className={clsx(css.iconButton, css.wide)}
            aria-label={t('viewOptions.label')}
            onClick={() => { setOpen(v => !v) }}
          >
            <IconPersonalizationOutlineRegular />
          </button>
        </Tooltip>
      )}
    />
  )
}

/** In-flight root-row drag: source identity plus the current insert marker. */
interface DragState {
  /** Workspace id, or {@link UNGROUPED_KEY} for the browser-local loose-session account. */
  accountKey: string
  sessionId: SessionNode['id']
  /** Row the marker sits on and which half (insert above/below it). */
  over: { id: SessionNode['id']; half: 'before' | 'after' } | null
}

/** In-flight Workspace-row drag: source identity plus the current marker. */
interface WorkspaceDragState {
  workspaceId: WorkspaceId
  over: { id: WorkspaceId; half: 'before' | 'after' } | null
}

/** Resolve an insertion side across the Workspace header, descendants, and Sessions. */
function workspaceGroupHalf(e: { clientY: number; currentTarget: HTMLElement }): 'before' | 'after' {
  const rect = e.currentTarget.getBoundingClientRect()
  return e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
}

type SessionTreeProps = Pick<
  WorkspaceBrowserProps,
  'useSessionStatus' | 'startSession' | 'open' | 'forkSession' | 'copySessionId' | 'unarchiveSession' | 'markSession' | 'archiveAllSessions'
  | 'insertWorkspaceBefore' | 'pinWorkspace' | 'unpinWorkspace' | 't' | 'usePanelInfo' | 'renderSlot'
> & {
  /** Archived-visibility choice the grouped list and its empty state follow. */
  archivedFilter: ArchivedFilter
  /** Switch the archived filter back to the default hide-archived view. */
  onLeaveArchivedOnly: () => void
  /** Always-mounted Session list snapshot. */
  list: SessionListState
  /** Host account home for POSIX hover-path abbreviation. */
  home?: string | undefined
  /** Workspaces in Host group order with browser-projected Session order. */
  workspaces: readonly WorkspaceView[]
  /** Browser-projected order for Sessions outside every Workspace. */
  ungroupedSessionIds: readonly SessionId[]
  /** Whether the current Workspace stream has a complete Host baseline. */
  workspaceReady: boolean
  /** Nest Workspaces under their nearest registered ancestors. */
  nestWorkspaces: boolean
  /** Explicit persisted group expansion, including descendants in tree mode. */
  groupExpansion: Readonly<Record<string, boolean>>
  /** Persist one Workspace group's expansion. */
  setGroupExpanded: (key: string, expanded: boolean) => void
  /** Whether the folded workspace tail is expanded. */
  workspaceOverflow: boolean
  /** Persist the folded tail's expansion. */
  setWorkspaceOverflow: (expanded: boolean) => void
  /** Save a drag order and select Manual. */
  setSessionOrder: (accountKey: string, order: readonly string[]) => void
  /** Registry-global archive set (hidden rows). */
  archivedSessionIds: readonly SessionNode['id'][]
  /** Sessions being permanently deleted; hidden under every archived filter. */
  deletingSessionIds: readonly SessionNode['id'][]
  /** Registry-global pin set; pinned rows lead their group. */
  pinnedSessionIds: readonly SessionNode['id'][]
  /** Pin a session (row menu and hover action). */
  onSessionPin: (sessionId: SessionNode['id']) => void
  /** Drop a session's pin. */
  onSessionUnpin: (sessionId: SessionNode['id']) => void
  /** Ask for the Edit workspace dialog of a real Workspace group. */
  onRequestEdit: (workspaceId: WorkspaceId) => void
  /** Open the browser-owned delete-confirmation dialog for a real Workspace group. */
  onDeleteRequest: (workspaceId: WorkspaceId, currentTitle: string) => void
  /** Open the browser-owned session rename dialog. */
  onSessionRename: (sessionId: SessionNode['id'], currentTitle: string) => void
  /** Archive a session (row menu action; the row disappears on the state echo). */
  onSessionArchive: (sessionId: SessionNode['id']) => void
  /** Ask for the permanent-delete confirmation of a session row (absent when the Host cannot delete). */
  onSessionDelete?: ((sessionId: SessionNode['id']) => void) | undefined
  /** Shared-menu gesture bindings for every row this tree renders. */
  menu: RowMenus
  /** One Session chosen from search that must be exposed and scrolled into view. */
  revealSessionId?: SessionId | undefined
  /** Acknowledge that the chosen Session row has been revealed. */
  onSessionRevealed: (sessionId: SessionId) => void
  /**
   * Identity of the current view (grouping, order, filter). A change replaces
   * every row, so the list settles it instead of animating row by row.
   */
  animationResetKey: string
}

/** The scrolling session tree; unmounting drops the sessions subscription and expand-all state. */
function SessionTree({
  list, useSessionStatus, startSession, open, forkSession, copySessionId, unarchiveSession, markSession, archiveAllSessions,
  archivedFilter, onLeaveArchivedOnly,
  pinWorkspace, unpinWorkspace,
  workspaces, ungroupedSessionIds, archivedSessionIds, pinnedSessionIds, onSessionPin, onSessionUnpin,
  deletingSessionIds,
  workspaceReady, usePanelInfo,
  onRequestEdit, onDeleteRequest, onSessionRename, onSessionArchive, onSessionDelete,
  insertWorkspaceBefore,
  nestWorkspaces, groupExpansion, setGroupExpanded, workspaceOverflow, setWorkspaceOverflow,
  setSessionOrder, home, t, renderSlot, menu,
  revealSessionId, onSessionRevealed, animationResetKey,
}: SessionTreeProps) {
  const panelActive = usePanelInfo(info => info.activePanelId !== null)
  const statuses = useSessionStatus(s => s)
  const current = panelActive
    ? undefined
    : Object.values(list.byId).find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
  const revealGroup = revealSessionId === undefined || !workspaceReady
    ? undefined
    : owningGroupKey(workspaces, revealSessionId)
  // Per-group raised watermarks; an absent key means the base watermark.
  const [storedWatermarks, setStoredWatermarks] = useState<Readonly<Record<string, number>>>({})
  // Advances on user-driven watermark changes so AnimatedRows settles them; automatic raises animate.
  const [watermarkMotionKey, setWatermarkMotionKey] = useState(0)
  // Transient drag marker state; the selected mode owns the resulting order.
  const [drag, setDrag] = useState<DragState | null>(null)
  const sessionDropCommitted = useRef(false)
  const [workspaceDrag, setWorkspaceDrag] = useState<WorkspaceDragState | null>(null)
  const workspaceDropCommitted = useRef(false)
  const nativeDragActive = drag !== null || workspaceDrag !== null
  useNativeDragAcceptance(nativeDragActive)
  const currentGroup = current === undefined || !workspaceReady
    ? undefined
    : owningGroupKey(workspaces, current)
  useEffect(() => {
    if (current === undefined || currentGroup === undefined || Object.hasOwn(groupExpansion, currentGroup)) return
    setGroupExpanded(currentGroup, true)
  }, [current, currentGroup, setGroupExpanded, groupExpansion])
  const parents = useMemo(() => {
    if (!nestWorkspaces) return new Map<string, WorkspaceId | undefined>()
    const keysByPath = new Map(workspaces.map(workspace => [workspace.path, workspace.workspaceId]))
    const paths = [...keysByPath.keys()]
    return new Map<string, WorkspaceId | undefined>(workspaces.map((workspace) => {
      const path = owningParentFolder(workspace.path, paths)
      return [workspace.workspaceId, path === undefined ? undefined : keysByPath.get(path)]
    }))
  }, [nestWorkspaces, workspaces])
  const currentAncestors = useMemo(() => {
    const keys = new Set<string>()
    for (let key = currentGroup === undefined ? undefined : parents.get(currentGroup); key !== undefined; key = parents.get(key)) {
      keys.add(key)
    }
    return keys
  }, [currentGroup, parents])
  const expandedGroups = useMemo(() => {
    const ancestorKeys = new Set<string | undefined>(parents.values())
    // A pinned Workspace opens with its Sessions (and their ancestors) unless the user explicitly collapsed one.
    const pinnedKeys = new Set<string>()
    for (const workspace of workspaces) {
      if (!workspace.pinned) continue
      let key: string | undefined = workspace.workspaceId
      while (key !== undefined && !pinnedKeys.has(key)) {
        pinnedKeys.add(key)
        key = parents.get(key)
      }
    }
    return [...workspaces.map(workspace => workspace.workspaceId), UNGROUPED_KEY]
      .filter(key => groupExpansion[key] ?? (ancestorKeys.has(key) || pinnedKeys.has(key)))
  }, [groupExpansion, parents, workspaces])
  const groups = useMemo(
    () => deriveGroups(list, workspaces, { pinnedSessionIds, archivedSessionIds, deletingSessionIds, archivedFilter }, statuses, {
      expandedGroups,
      ungroupedOrder: ungroupedSessionIds,
    }),
    [
      list, workspaces, pinnedSessionIds, archivedSessionIds, deletingSessionIds, archivedFilter, statuses,
      expandedGroups, ungroupedSessionIds,
    ],
  )
  useEffect(() => {
    for (let key = revealGroup; key !== undefined; key = parents.get(key)) {
      if (groupExpansion[key] === false || (key === revealGroup && groupExpansion[key] !== true)) {
        setGroupExpanded(key, true)
      }
    }
  }, [groupExpansion, parents, revealGroup, setGroupExpanded])
  const baselines = new Map(groups.map(group => [group.key, Math.max(SESSION_WATERMARK_BASE, requiredWatermark(
    group.sessions,
    current,
    group.key === revealGroup ? revealSessionId : undefined,
  ))]))
  const foldedKeys = new Set(groups.filter(group => !group.expanded).map(group => group.key))
  const underFoldedAncestor = (key: string): boolean => {
    for (let owner = parents.get(key); owner !== undefined; owner = parents.get(owner)) {
      if (foldedKeys.has(owner)) return true
    }
    return false
  }
  // A group hidden by a folded ancestor keeps its own expansion and rows but must not raise its watermark.
  const requiredWatermarks = new Map([...baselines].filter(([key]) => !underFoldedAncestor(key)))
  const sessionWatermarks = raiseWatermarks(storedWatermarks, requiredWatermarks)
  // Raising during render keeps the watermark monotonic without committing a lower frame first.
  if (sessionWatermarks !== storedWatermarks) setStoredWatermarks(marks => raiseWatermarks(marks, requiredWatermarks))
  const dropWatermarks = (drop: (key: string) => boolean): void => {
    if (!Object.keys(storedWatermarks).some(drop)) return
    setStoredWatermarks(marks => Object.fromEntries(Object.entries(marks).filter(([key]) => !drop(key))))
  }
  const withinGroup = (key: string, root: string): boolean => {
    for (let owner: string | undefined = key; owner !== undefined; owner = parents.get(owner)) {
      if (owner === root) return true
    }
    return false
  }
  const now = Date.now()
  const commitSessionDrag = (activeDrag: DragState, over: NonNullable<DragState['over']>): void => {
    if (sessionDropCommitted.current) return
    sessionDropCommitted.current = true
    setDrag(null)
    const group = groups.find(candidate => candidate.key === activeDrag.accountKey)
    if (group === undefined) return
    const watermark = sessionWatermarks[group.key] ?? SESSION_WATERMARK_BASE
    const visible = watermarkRows(group.sessions, watermark)
    const sessionsExpanded = visible.hiddenCount === 0
    const renderedSessions = visible.rows
    const targetIndex = renderedSessions.findIndex(session => session.id === over.id)
    if (targetIndex === -1) return
    const sourceIndex = renderedSessions.findIndex(session => session.id === activeDrag.sessionId)
    if (over.id === activeDrag.sessionId) return
    const withoutSource = renderedSessions.filter(session => session.id !== activeDrag.sessionId)
    const targetWithoutSourceIndex = withoutSource.findIndex(session => session.id === over.id)
    if (targetWithoutSourceIndex === -1) return
    const visibleInsertAt = over.half === 'before' ? targetWithoutSourceIndex : targetWithoutSourceIndex + 1
    if (sourceIndex !== -1 && visibleInsertAt === sourceIndex) return
    const accountSessionIds = activeDrag.accountKey === UNGROUPED_KEY
      ? ungroupedSessionIds
      : workspaces.find(workspace => workspace.workspaceId === activeDrag.accountKey)?.sessionIds
    if (accountSessionIds === undefined || !accountSessionIds.includes(activeDrag.sessionId)) return
    const nextOrder = accountSessionIds.filter(id => id !== activeDrag.sessionId)
    let anchor: SessionId | undefined
    if (sessionsExpanded) {
      anchor = over.half === 'before' ? over.id : renderedSessions[targetIndex + 1]?.id
    } else {
      // Place the source at the visible boundary before hidden account members.
      const previousVisible = withoutSource[visibleInsertAt - 1]?.id
      if (previousVisible === undefined) {
        anchor = nextOrder[0]
      } else {
        const previousIndex = nextOrder.indexOf(previousVisible)
        if (previousIndex === -1) return
        anchor = nextOrder[previousIndex + 1]
      }
    }
    const insertAt = anchor === undefined ? nextOrder.length : nextOrder.indexOf(anchor)
    nextOrder.splice(insertAt === -1 ? nextOrder.length : insertAt, 0, activeDrag.sessionId)
    if (!sessionsExpanded && sourceIndex !== -1) {
      const nodes = new Map(group.sessions.map(node => [node.id, node]))
      const nextGroup = nextOrder.flatMap((id) => {
        const node = nodes.get(id)
        return node === undefined ? [] : [node]
      })
      if (!watermarkRows(nextGroup, watermark).rows.some(node => node.id === activeDrag.sessionId)) return
    }
    const currentBlank = group.sessions.find(node => node.blank)?.id
    setSessionOrder(activeDrag.accountKey, pinCurrentBlank(nextOrder, currentBlank))
  }
  const commitWorkspaceDrag = (
    activeDrag: WorkspaceDragState,
    over: NonNullable<WorkspaceDragState['over']>,
  ): void => {
    if (workspaceDropCommitted.current) return
    workspaceDropCommitted.current = true
    setWorkspaceDrag(null)
    const owner = parents.get(activeDrag.workspaceId)
    const siblings = workspaces.filter(workspace => parents.get(workspace.workspaceId) === owner)
    const rowIndex = siblings.findIndex(workspace => workspace.workspaceId === over.id)
    if (rowIndex === -1) return
    const anchor = over.half === 'before' ? over.id : siblings[rowIndex + 1]?.workspaceId
    if (anchor === activeDrag.workspaceId) return
    const sourceIndex = siblings.findIndex(workspace => workspace.workspaceId === activeDrag.workspaceId)
    const anchorIndex = anchor === undefined
      ? siblings.length
      : siblings.findIndex(workspace => workspace.workspaceId === anchor)
    if (sourceIndex !== -1 && (anchorIndex === sourceIndex || anchorIndex === sourceIndex + 1)) return
    insertWorkspaceBefore(activeDrag.workspaceId, anchor).catch((reason: unknown) => {
      console.warn('workspace reorder rejected:', reason)
    })
  }
  const childrenByParent = useMemo(() => {
    const children = new Map<string | undefined, GroupNode[]>()
    for (const group of groups) {
      const parent = parents.get(group.key)
      const siblings = children.get(parent)
      if (siblings === undefined) children.set(parent, [group])
      else siblings.push(group)
    }
    return children
  }, [groups, parents])
  const rootGroups = childrenByParent.get(undefined) ?? []
  const workspaceDropAtListStart = rootGroups[0]?.workspaceId !== undefined
    && workspaceDrag?.over?.id === rootGroups[0].workspaceId
    && workspaceDrag.over.half === 'before'

  // Row identity for AnimatedRows, accumulated as the tree renders in DOM order:
  // a Workspace row, its nested Workspaces, its Session rows, then its overflow
  // control.
  const rowKeys: string[] = groups.length === 0 ? ['empty'] : []
  const renderGroup = (group: GroupNode, depth: number): ReactNode => {
    const workspaceId = group.workspaceId
    const children = childrenByParent.get(group.key) ?? []
    const compatibleDrag = workspaceDrag !== null && parents.get(workspaceDrag.workspaceId) === parents.get(group.key)
    const watermark = sessionWatermarks[group.key] ?? SESSION_WATERMARK_BASE
    const collapsed = watermarkRows(group.sessions, baselines.get(group.key) ?? SESSION_WATERMARK_BASE)
    const visible = watermarkRows(group.sessions, watermark)
    const sessionsExpanded = visible.hiddenCount === 0
    rowKeys.push(`workspace:${group.key}`)
    const childRows = group.expanded ? children.map(child => renderGroup(child, depth + 1)) : []
    for (const node of visible.rows) rowKeys.push(`session:${node.id}`)
    if (collapsed.hiddenCount > 0) rowKeys.push(`overflow:${group.key}`)
    const workspaceMarker = workspaceId !== undefined && workspaceDrag?.over?.id === workspaceId
      ? workspaceDrag.over.half
      : null
    const workspaceDragProps = workspaceId === undefined ? undefined : {
      start: () => {
        workspaceDropCommitted.current = false
        setWorkspaceDrag({ workspaceId, over: null })
      },
      end: () => {
        if (workspaceDrag?.over !== null && workspaceDrag?.over !== undefined) {
          commitWorkspaceDrag(workspaceDrag, workspaceDrag.over)
        } else {
          setWorkspaceDrag(null)
        }
        workspaceDropCommitted.current = false
      },
    }
    const hoverWorkspace = workspaceId === undefined || !compatibleDrag
      ? undefined
      : (half: 'before' | 'after') => {
        setWorkspaceDrag(active => active === null
          ? active
          : { ...active, over: { id: workspaceId, half } })
      }
    const dropWorkspace = workspaceId === undefined || !compatibleDrag
      ? undefined
      : (half: 'before' | 'after') => {
        commitWorkspaceDrag(workspaceDrag, { id: workspaceId, half })
      }
    return (
    // Group section: header, descendant Workspaces, and own Session rows. The
    // inter-group breathing room is the section's own margin
    // (WorkspaceBrowser.module.css).
      <div
        key={group.key}
        style={{ '--dsh-workspace-indent': `${depth * 12}px` } as CSSProperties}
        className={clsx(
          css.groupSection,
          workspaceMarker === 'before' && css.workspaceDropBefore,
          workspaceMarker === 'after' && css.workspaceDropAfter,
        )}
        onDragOver={workspaceDrag === null
          ? undefined
          : (e) => {
            e.preventDefault()
            if (hoverWorkspace === undefined && parents.get(group.key) !== undefined) return
            e.stopPropagation()
            if (hoverWorkspace === undefined) {
              e.dataTransfer.dropEffect = 'none'
              if (workspaceDrag.over !== null) setWorkspaceDrag({ ...workspaceDrag, over: null })
            } else {
              e.dataTransfer.dropEffect = 'move'
              hoverWorkspace(workspaceGroupHalf(e))
            }
          }}
        onDrop={workspaceDrag === null
          ? undefined
          : (e) => {
            e.preventDefault()
            if (dropWorkspace === undefined && parents.get(group.key) !== undefined) return
            e.stopPropagation()
            if (dropWorkspace === undefined) {
              workspaceDropCommitted.current = true
              setWorkspaceDrag(null)
            } else {
              dropWorkspace(workspaceGroupHalf(e))
            }
          }}
      >
        <ProjectRowItem
          group={group}
          containsCurrentDescendant={currentAncestors.has(group.key)}
          home={home}
          t={t}
          onToggle={() => {
            if (group.expanded) dropWatermarks(key => withinGroup(key, group.key))
            setGroupExpanded(group.key, !group.expanded)
          }}
          onCreate={() => {
            if (group.workspaceId !== undefined) {
              setGroupExpanded(group.key, true)
              startSession(group.workspaceId)
            }
          }}
          drag={workspaceDragProps}
          menu={menu.workspace}
          actions={group.workspaceId === undefined
            ? undefined
            : {
              edit: () => {
              /* v8 ignore next -- narrowing guard: the actions object exists only for real-workspace groups. */
                if (group.workspaceId !== undefined) onRequestEdit(group.workspaceId)
              },
              pinned: group.pinned,
              pin: () => {
              /* v8 ignore next -- narrowing guard: the actions object exists only for real-workspace groups. */
                if (group.workspaceId !== undefined) {
                  void pinWorkspace(group.workspaceId).catch((reason: unknown) => {
                    console.warn('workspace pin rejected:', reason)
                  })
                }
              },
              unpin: () => {
              /* v8 ignore next -- narrowing guard: the actions object exists only for real-workspace groups. */
                if (group.workspaceId !== undefined) {
                  void unpinWorkspace(group.workspaceId).catch((reason: unknown) => {
                    console.warn('workspace unpin rejected:', reason)
                  })
                }
              },
              archiveAll: () => {
              /* v8 ignore next -- narrowing guard: the actions object exists only for real-workspace groups. */
                if (group.workspaceId !== undefined) archiveAllSessions(group.workspaceId)
              },
              archiveAllDisabled: group.sessions.every(session => archivedSessionIds.includes(session.id)),
              delete: () => {
              /* v8 ignore next -- narrowing guard: the actions object exists only for real-workspace groups. */
                if (group.workspaceId !== undefined) onDeleteRequest(group.workspaceId, group.label)
              },
            }}
        />
        {group.expanded && children.length > 0 && (
          <div role="group">{childRows}</div>
        )}
        {visible.rows.map((node) => {
        // Session drag never leaves its browser-local account.
          const sameGroupDrag = drag !== null && drag.accountKey === group.key
          const normalizeHalf = (half: 'before' | 'after'): 'before' | 'after' =>
            node.blank ? 'after' : half
          const dragProps = {
            start: () => {
              sessionDropCommitted.current = false
              setDrag({ accountKey: group.key, sessionId: node.id, over: null })
            },
            active: sameGroupDrag,
            marker: sameGroupDrag && drag.over?.id === node.id ? drag.over.half : null,
            hover: (half: 'before' | 'after') => {
            /* v8 ignore next -- narrowing guard: Rows gates hover on `active`, which is false while the drag state is null. */
              setDrag(d => (d === null ? d : {
                ...d, over: { id: node.id, half: normalizeHalf(half) },
              }))
            },
            drop: (half: 'before' | 'after') => {
            /* v8 ignore next -- narrowing guard: Rows gates drop on `active`, which is false while the drag state is null. */
              if (drag === null) return
              commitSessionDrag(drag, { id: node.id, half: normalizeHalf(half) })
            },
            end: () => {
              if (drag?.over !== null && drag?.over !== undefined) commitSessionDrag(drag, drag.over)
              else setDrag(null)
              sessionDropCommitted.current = false
            },
          }
          return (
            <SessionNodeItem
              key={node.id}
              node={node}
              currentId={current}
              now={now}
              onOpen={open}
              onRename={onSessionRename}
              onFork={forkSession}
              onArchive={onSessionArchive}
              onDelete={onSessionDelete}
              onCopyId={(sessionId) => { void copySessionId(sessionId) }}
              onPin={onSessionPin}
              onUnpin={onSessionUnpin}
              archived={archivedSessionIds.includes(node.id)}
              unread={statuses.get(node.id)?.completionUnread === true}
              onUnarchive={(sessionId) => { void unarchiveSession(sessionId) }}
              onMarkRead={(sessionId) => { markSession(sessionId, false) }}
              onMarkUnread={(sessionId) => { markSession(sessionId, true) }}
              onReveal={node.id === revealSessionId && group.key === revealGroup
                ? () => { onSessionRevealed(node.id) }
                : undefined}
              drag={dragProps}
              renderSlot={renderSlot}
              menu={menu.session}
              t={t}
            />
          )
        })}
        {collapsed.hiddenCount > 0 && (
          <button
            type="button"
            className={css.sessionOverflowButton}
            data-row-key={`overflow:${group.key}`}
            aria-expanded={sessionsExpanded}
            onClick={() => {
              if (sessionsExpanded) {
                dropWatermarks(key => key === group.key)
                return
              }
              setStoredWatermarks(marks => ({
                ...marks,
                [group.key]: visible.hiddenCount <= SESSION_WATERMARK_BASE ? Infinity : watermark + SESSION_WATERMARK_BASE,
              }))
              setWatermarkMotionKey(key => key + 1)
            }}
          >
            {sessionsExpanded
              ? t('sessions.collapse')
              : t('sessions.expand', { n: visible.hiddenCount })}
          </button>
        )}
      </div>
    )
  }

  // The first page holds the most recently used Workspaces: the newest Session
  // update inside one, or the Workspace's own last mutation when it has none.
  // Rows beyond the page fold under one disclosure, in the caller's order.
  const workspaceRoots = rootGroups.filter(group => group.workspaceId !== undefined)
  const ungroupedRoots = rootGroups.filter(group => group.workspaceId === undefined)
  const paged = workspaceRoots.length > WORKSPACE_FIRST_PAGE
  const firstPage = new Set<string>()
  if (paged) {
    const recency = new Map<string, number>()
    for (const workspace of workspaces) {
      const mutated = Date.parse(workspace.updatedAt)
      let latest = Number.isNaN(mutated) ? 0 : mutated
      for (const sessionId of workspace.sessionIds) {
        const updated = list.byId[sessionId]?.updatedAt
        if (updated !== undefined && updated > latest) latest = updated
      }
      recency.set(workspace.workspaceId, latest)
    }
    const pinnedRoots = workspaceRoots.filter(group => group.pinned)
    const pinnedIds = new Set(pinnedRoots.map(group => group.workspaceId as string))
    for (const id of pinnedIds) firstPage.add(id)
    const ranked = workspaceRoots
      .map((group, index) => ({
        workspaceId: group.workspaceId as string,
        index,
        recency: recency.get(group.workspaceId as string) ?? 0,
      }))
      .filter(entry => !pinnedIds.has(entry.workspaceId))
      .sort((left, right) => right.recency - left.recency || left.index - right.index)
    for (const entry of ranked.slice(0, Math.max(0, WORKSPACE_FIRST_PAGE - pinnedIds.size))) {
      firstPage.add(entry.workspaceId)
    }
  }
  const shownRoots = paged ? workspaceRoots.filter(group => firstPage.has(group.workspaceId as string)) : workspaceRoots
  const foldedRoots = paged ? workspaceRoots.filter(group => !firstPage.has(group.workspaceId as string)) : []
  const lastPinnedIndex = shownRoots.findLastIndex(group => group.pinned)
  const unpinnedWorkspaceAfterPins = lastPinnedIndex !== -1 && (
    shownRoots.slice(lastPinnedIndex + 1).some(group => !group.pinned) || foldedRoots.some(group => !group.pinned)
  )
  const projectRows: ReactNode[] = []
  for (const [index, group] of shownRoots.entries()) {
    projectRows.push(renderGroup(group, 0))
    if (index === lastPinnedIndex && unpinnedWorkspaceAfterPins) {
      rowKeys.push('workspaces:pin-divider')
      projectRows.push(
        <div
          key="workspaces:pin-divider"
          className={css.pinDivider}
          role="separator"
          aria-orientation="horizontal"
          data-row-key="workspaces:pin-divider"
          data-pinned-divider
        />,
      )
    }
  }
  if (foldedRoots.length > 0) {
    if (workspaceOverflow) {
      for (const group of foldedRoots) projectRows.push(renderGroup(group, 0))
      rowKeys.push('workspaces:less')
      projectRows.push((
        <button
          key="workspaces:less"
          type="button"
          className={css.moreRow}
          data-row-key="workspaces:less"
          aria-expanded
          onClick={() => { setWorkspaceOverflow(false) }}
        >
          <IconTriangleRightFillRegular size={10} className={clsx(css.moreChevron, css.moreChevronOpen)} />
          <span>{t('workspaces.less')}</span>
        </button>
      ))
    } else {
      rowKeys.push('workspaces:more')
      projectRows.push((
        <button
          key="workspaces:more"
          type="button"
          className={css.moreRow}
          data-row-key="workspaces:more"
          aria-expanded={false}
          onClick={() => { setWorkspaceOverflow(true) }}
        >
          <IconTriangleRightFillRegular size={10} className={css.moreChevron} />
          <span>{t('workspaces.more', { n: foldedRoots.length })}</span>
        </button>
      ))
    }
  }
  for (const group of ungroupedRoots) projectRows.push(renderGroup(group, 0))
  return (
    <div className={clsx(css.treeBody, css.wide)}>
      {workspaceDropAtListStart && <span className={css.listTopDropIndicator} aria-hidden="true" />}
      <AnimatedRows
        className={clsx(css.list, workspaceDropAtListStart && css.listTopDropActive)}
        role="tree"
        label={t('section.sessions')}
        rowKeys={rowKeys}
        ready={list.phase === 'ready' && workspaceReady && !nativeDragActive}
        resetKey={JSON.stringify([animationResetKey, watermarkMotionKey])}
      >
        {groups.length === 0 && (
          <div className={css.empty} data-row-key="empty">
            {t(archivedFilter === 'only' ? 'empty.noneArchived' : 'empty.none')}
            {archivedFilter === 'only' && (
              <button type="button" className={css.searchMore} onClick={onLeaveArchivedOnly}>
                {t('empty.viewOthers')}
              </button>
            )}
          </div>
        )}
        {projectRows}
      </AnimatedRows>
      <span className={css.fade} />
    </div>
  )
}

/** The flat "In one list" body: every session is one draggable top-level row. */
function FlatList({
  list, sessionIds, pinnedSessionIds, archivedSessionIds, useSessionStatus, open, forkSession, copySessionId, unarchiveSession, markSession,
  onSessionRename, onSessionArchive, onSessionDelete, onSessionPin, onSessionUnpin,
  usePanelInfo, setSessionOrder, workspaceReady, animationResetKey,
  revealSessionId, onSessionRevealed, t, renderSlot, menu,
}: Pick<
  SessionTreeProps,
  | 'workspaceReady'
  | 'animationResetKey'
  | 'useSessionStatus'
  | 'open'
  | 'forkSession'
  | 'copySessionId'
  | 'unarchiveSession'
  | 'markSession'
  | 'archivedSessionIds'
  | 'onSessionRename'
  | 'onSessionArchive'
  | 'onSessionDelete'
  | 'onSessionPin'
  | 'onSessionUnpin'
  | 'usePanelInfo'
  | 'setSessionOrder'
  | 'revealSessionId'
  | 'onSessionRevealed'
  | 't'
  | 'renderSlot'
  | 'menu'
> & {
  list: SessionListState
  sessionIds: readonly SessionId[]
  pinnedSessionIds: readonly SessionId[]
}) {
  const panelActive = usePanelInfo(info => info.activePanelId !== null)
  const statuses = useSessionStatus(s => s)
  const rows = useMemo(
    () => deriveFlat(list, sessionIds, pinnedSessionIds, statuses),
    [list, sessionIds, pinnedSessionIds, statuses],
  )
  const [drag, setDrag] = useState<DragState | null>(null)
  const dropCommitted = useRef(false)
  useNativeDragAcceptance(drag !== null)
  const currentId = panelActive
    ? undefined
    : Object.values(list.byId).find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
  const commitDrag = (activeDrag: DragState, over: NonNullable<DragState['over']>): void => {
    if (dropCommitted.current) return
    dropCommitted.current = true
    setDrag(null)
    const targetIndex = rows.findIndex(row => row.id === over.id)
    if (targetIndex === -1) return
    const anchor = over.half === 'before' ? over.id : rows[targetIndex + 1]?.id
    if (anchor === activeDrag.sessionId) return
    const sourceIndex = rows.findIndex(row => row.id === activeDrag.sessionId)
    const anchorIndex = anchor === undefined ? rows.length : rows.findIndex(row => row.id === anchor)
    if (sourceIndex !== -1 && (anchorIndex === sourceIndex || anchorIndex === sourceIndex + 1)) return
    const nextOrder = rows.map(row => row.id).filter(id => id !== activeDrag.sessionId)
    const insertAt = anchor === undefined ? nextOrder.length : nextOrder.indexOf(anchor)
    nextOrder.splice(insertAt === -1 ? nextOrder.length : insertAt, 0, activeDrag.sessionId)
    const currentBlank = rows.find(node => node.blank)?.id
    setSessionOrder(FLAT_SESSION_ORDER_KEY, pinCurrentBlank(nextOrder, currentBlank))
  }
  const now = Date.now()
  return (
    <div className={clsx(css.treeBody, css.wide)}>
      <AnimatedRows
        className={clsx(css.list, css.flatList)}
        role="tree"
        label={t('section.sessions')}
        rowKeys={rows.length === 0 ? ['empty'] : rows.map(row => `session:${row.id}`)}
        ready={list.phase === 'ready' && workspaceReady && drag === null}
        resetKey={animationResetKey}
      >
        {rows.length === 0 && (
          <div className={css.empty} data-row-key="empty">{t('empty.none')}</div>
        )}
        {rows.map((node) => {
          const active = drag !== null
          const normalizeHalf = (half: 'before' | 'after'): 'before' | 'after' =>
            node.blank ? 'after' : half
          return (
            <SessionNodeItem
              key={node.id}
              node={node}
              currentId={currentId}
              now={now}
              onOpen={open}
              onRename={onSessionRename}
              onFork={forkSession}
              onArchive={onSessionArchive}
              onDelete={onSessionDelete}
              onCopyId={(sessionId) => { void copySessionId(sessionId) }}
              onPin={onSessionPin}
              onUnpin={onSessionUnpin}
              archived={archivedSessionIds.includes(node.id)}
              unread={statuses.get(node.id)?.completionUnread === true}
              onUnarchive={(sessionId) => { void unarchiveSession(sessionId) }}
              onMarkRead={(sessionId) => { markSession(sessionId, false) }}
              onMarkUnread={(sessionId) => { markSession(sessionId, true) }}
              onReveal={node.id === revealSessionId
                ? () => { onSessionRevealed(node.id) }
                : undefined}
              renderSlot={renderSlot}
              drag={{
                start: () => {
                  dropCommitted.current = false
                  setDrag({ accountKey: FLAT_SESSION_ORDER_KEY, sessionId: node.id, over: null })
                },
                active,
                marker: active && drag.over?.id === node.id ? drag.over.half : null,
                hover: (half) => {
                  setDrag(current => current === null ? current : {
                    ...current, over: { id: node.id, half: normalizeHalf(half) },
                  })
                },
                drop: (half) => {
                  if (drag !== null) commitDrag(drag, { id: node.id, half: normalizeHalf(half) })
                },
                end: () => {
                  if (drag?.over !== null && drag?.over !== undefined) commitDrag(drag, drag.over)
                  else setDrag(null)
                  dropCommitted.current = false
                },
              }}
              menu={menu.session}
              t={t}
            />
          )
        })}
      </AnimatedRows>
      <span className={css.fade} />
    </div>
  )
}

interface RemoteSearchState {
  query: string
  /** `loading` may already carry the hits streamed so far. */
  status: 'idle' | 'loading' | 'ready' | 'unavailable' | 'error'
  items: readonly SessionSearchItem[]
  hasMore: boolean
  /** Whether the Host search covered all searchable history. */
  complete: boolean
  progress?: Extract<SessionSearchFrame, { type: 'done' }>['progress']
}

/** Which archived Sessions the Host search returns under each sidebar archived filter. */
const ARCHIVED_SEARCH: Record<ArchivedFilter, SessionSearchArchived> = { default: 'exclude', show: 'include', only: 'only' }

/** Flat search body: local metadata matches plus the current Host result pages. */
function SearchResults({
  useSessions,
  useSessionStatus,
  open,
  onUnarchive,
  workspaces,
  archivedSessionIds,
  deletingSessionIds,
  archivedFilter,
  query,
  remote,
  resultLimit,
  showMore,
  usePanelInfo,
  useSessionAccess,
  t,
}: Pick<WorkspaceBrowserProps, 'useSessions' | 'useSessionStatus' | 'open' | 't' | 'usePanelInfo' | 'useSessionAccess'> & {
  workspaces: readonly WorkspaceView[]
  archivedSessionIds: readonly SessionNode['id'][]
  /** Sessions being permanently deleted; hidden from results. */
  deletingSessionIds: readonly SessionNode['id'][]
  /** Search matches follow the archived filter selected for the list. */
  archivedFilter: ArchivedFilter
  /** Unarchive an archived result row in place. */
  onUnarchive: (id: SessionNode['id']) => void
  query: string
  remote: RemoteSearchState
  resultLimit: number
  /** Reveal the next bounded page; activating More calls this. */
  showMore: () => void
}) {
  const panelActive = usePanelInfo(info => info.activePanelId !== null)
  const list = useSessions(s => s)
  const statuses = useSessionStatus(s => s)
  const currentRemote: RemoteSearchState = remote.query === query
    ? remote
    : { query, status: 'loading' as const, items: [], hasMore: false, complete: true }
  const results = useMemo(
    () => deriveSearchResults(
      list,
      workspaces,
      query,
      { archivedSessionIds, deletingSessionIds, archivedFilter },
      statuses,
      currentRemote,
      resultLimit,
    ),
    [list, workspaces, query, archivedSessionIds, deletingSessionIds, archivedFilter, statuses, currentRemote, resultLimit],
  )
  const pending = currentRemote.status === 'loading'
  const indexing = !currentRemote.complete && (currentRemote.progress?.state ?? 'indexing') === 'indexing'
  const failed = currentRemote.status === 'error'
  const unavailable = currentRemote.status === 'unavailable'
  const currentId = panelActive
    ? undefined
    : Object.values(list.byId).find(session => (session.retainedBy.mainView ?? 0) > 0)?.id

  return (
    <div className={clsx(css.treeBody, css.wide)}>
      <div className={css.list}>
        <div className={css.searchTree} role="tree" aria-label={t('search.results.aria')}>
          {results.items.map(result => (
            <SearchResultItem
              key={result.id}
              result={result}
              query={query}
              currentId={currentId}
              onOpen={open}
              onUnarchive={onUnarchive}
              useSessionAccess={useSessionAccess}
              t={t}
            />
          ))}
        </div>
        {(pending || indexing) && (
          <div className={clsx(css.searchTail, css.skeletonPulse)} role="status" aria-label={t('search.pending')}>
            <div className={css.skeletonRow}>
              <span className={css.skeletonDot} />
              <span className={css.skeletonBars}>
                <span className={css.skeletonBar} />
                <span className={css.skeletonBarWide} />
              </span>
            </div>
          </div>
        )}
        {!(pending || indexing) && results.hasMore && (
          <button type="button" className={css.searchMore} aria-label={t('search.more')} onClick={showMore}>
            {t('search.more')}
          </button>
        )}
        {failed && (
          <div className={css.searchWarning} role="status">
            {t('search.failed')}
          </div>
        )}
        {unavailable && (
          <div className={css.searchWarning} role="status">
            {t('search.unavailable')}
          </div>
        )}
        {!(pending || indexing) && !failed && results.items.length === 0 && (
          <div className={css.empty}>{t('search.noMatches')}</div>
        )}
      </div>
      <span className={css.fade} />
    </div>
  )
}

/**
 * Render the browsing region.
 * @param props - composed slot props (shell owner share + store + injected actions).
 * @returns the region element tree.
 */
export function WorkspaceBrowser({
  wide,
  usePanelInfo,
  expandSidebar,
  useSessions,
  useSessionStatus,
  useSessionAccess,
  useWorkspaces,
  useStore,
  actions,
  startSession,
  open,
  renameSession,
  forkSession,
  requestProjectEdit,
  deleteWorkspace,
  insertWorkspaceBefore,
  archiveSession,
  unarchiveSession,
  archiveAllSessions,
  markSession,
  copySessionId,
  pinSession,
  unpinSession,
  pinWorkspace,
  unpinWorkspace,
  createWorkspace,
  searchSessions,
  searchResultLimit,
  requestSearch,
  requestAddWorkspace,
  closeAddWorkspace,
  closeRenameRequest,
  setDirectoryBusy,
  useDirectoryFlow,
  useHeaderActionCount,
  useHostInfo,
  useWorkspaceShortcuts,
  useShortcuts,
  useContextMenu,
  useSessionRenameRequest,
  useWorkspaceActionRequest,
  useSearchRetryMs,
  useSearchRetryMaxMs,
  settleSessionRename,
  settleWorkspaceAction,
  requestSessionDelete,
  renderSlot,
  t,
}: WorkspaceBrowserProps) {
  const home = useHostInfo(info => info.home)
  const searchRetryMs = useSearchRetryMs(ms => ms)
  const searchRetryMaxMs = useSearchRetryMaxMs(ms => ms)
  // Ordering remains live while the rail or search replaces the list body.
  const list = useSessions(state => state)
  const workspaces = useWorkspaces(state => state.items)
  const workspacePhase = useWorkspaces(state => state.phase)
  const workspaceStreamState = useWorkspaces(state => state.state)
  const archivedSessionIds = useWorkspaces(state => state.archivedSessionIds)
  const pinnedSessionIds = useWorkspaces(state => state.pinnedSessionIds)
  const deletingSessionIds = useWorkspaces(state => state.deletingSessionIds)
  const sessionDeleteAvailable = useWorkspaces(state => state.capabilities.sessionDelete)
  // Live occupancy of this surface's directory-flow hole (the same source the
  // flow reads): a composition without a picking affordance can add nothing.
  const directoryFlowAvailable = useDirectoryFlow(occupied => occupied)
  // Registered header actions. The rail's header is the add button alone, so only the wide header counts them.
  const headerActionCount = useHeaderActionCount(count => count)
  const headerActions = wide ? headerActionCount : 0
  const groupBy = useStore(s => s.groupBy)
  const orderBy = useStore(s => s.orderBy)
  const archivedFilter = useStore(s => s.archivedFilter)
  const groupExpansion = useStore(s => s.groupExpansion)
  const workspaceOverflow = useStore(s => s.workspaceOverflow) ?? false
  const sessionOrderByAccount = useStore(s => s.sessionOrderByAccount)
  const workspaceReady = workspacePhase === 'ready' && workspaceStreamState !== 'loading'
  const mainSessionId = Object.values(list.byId)
    .find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
  const currentBlank = mainSessionId !== undefined && list.byId[mainSessionId]?.blank === true
    ? mainSessionId
    : undefined
  const ungroupedMemberIds = useMemo(() => {
    const accounted = new Set(workspaces.flatMap(workspace => workspace.sessionIds))
    return list.ids.filter(id => list.byId[id] !== undefined && !accounted.has(id))
  }, [list, workspaces])
  const flatMemberIds = useMemo(
    () => visibleSessionIds(list, { archivedSessionIds, deletingSessionIds, archivedFilter }),
    [archivedSessionIds, deletingSessionIds, archivedFilter, list],
  )
  const orderedWorkspaces = useMemo(() => workspaces.map((workspace) => {
    const memberIds = workspace.sessionIds
    const baseOrder = orderBy === 'updated'
      ? orderByRecency(memberIds, list.byId)
      : reconcileManualOrder(memberIds, sessionOrderByAccount[workspace.workspaceId], list.byId)
    return {
      ...workspace,
      sessionIds: pinCurrentBlank(
        baseOrder,
        currentBlank !== undefined && memberIds.includes(currentBlank) ? currentBlank : undefined,
      ),
    }
  }), [currentBlank, list.byId, orderBy, sessionOrderByAccount, workspaces])
  const orderedUngroupedSessionIds = useMemo(() => {
    const baseOrder = orderBy === 'updated'
      ? orderByRecency(ungroupedMemberIds, list.byId)
      : reconcileManualOrder(ungroupedMemberIds, sessionOrderByAccount[UNGROUPED_KEY], list.byId)
    return pinCurrentBlank(
      baseOrder,
      currentBlank !== undefined && ungroupedMemberIds.includes(currentBlank) ? currentBlank : undefined,
    )
  }, [currentBlank, list.byId, orderBy, sessionOrderByAccount, ungroupedMemberIds])
  const orderedFlatSessionIds = useMemo(() => {
    const baseOrder = orderBy === 'updated'
      ? orderByRecency(flatMemberIds, list.byId)
      : reconcileManualOrder(flatMemberIds, sessionOrderByAccount[FLAT_SESSION_ORDER_KEY], list.byId)
    return pinCurrentBlank(
      baseOrder,
      currentBlank !== undefined && flatMemberIds.includes(currentBlank) ? currentBlank : undefined,
    )
  }, [currentBlank, flatMemberIds, list.byId, orderBy, sessionOrderByAccount])
  // A pinned Workspace carries its Sessions to the top of the flat list without
  // changing their saved manual order or drawing Session-level pin markers.
  const flatDisplaySessionIds = useMemo(() => {
    const pinnedMembers = new Set(workspaces.filter(workspace => workspace.pinned).flatMap(workspace => workspace.sessionIds))
    if (pinnedMembers.size === 0) return orderedFlatSessionIds
    const leading = orderedFlatSessionIds.filter(id => pinnedMembers.has(id))
    const rest = orderedFlatSessionIds.filter(id => !pinnedMembers.has(id))
    return [...leading, ...rest]
  }, [orderedFlatSessionIds, workspaces])
  const activeSessionOrders = useMemo<Readonly<Record<string, readonly string[]>>>(() => Object.fromEntries([
    ...orderedWorkspaces.map(workspace => [workspace.workspaceId, workspace.sessionIds] as const),
    [UNGROUPED_KEY, orderedUngroupedSessionIds] as const,
    [FLAT_SESSION_ORDER_KEY, orderedFlatSessionIds] as const,
  ]), [orderedFlatSessionIds, orderedUngroupedSessionIds, orderedWorkspaces])
  useEffect(() => {
    if (workspacePhase !== 'ready') return
    actions.retainAccountKeys([
      UNGROUPED_KEY,
      FLAT_SESSION_ORDER_KEY,
      ...workspaces.map(workspace => workspace.workspaceId),
    ])
  }, [actions.retainAccountKeys, workspacePhase, workspaces])
  useEffect(() => {
    if (list.phase !== 'ready' || workspaceReady || orderBy !== 'manual' || currentBlank === undefined) return
    // A first prompt can end blank pinning before the Workspace baseline arrives.
    // Preserve saved members until that baseline can establish departures.
    const changed: Record<string, readonly string[]> = {}
    for (const [key, ids] of Object.entries(activeSessionOrders)) {
      if (key !== FLAT_SESSION_ORDER_KEY && workspacePhase !== 'ready') continue
      const saved = sessionOrderByAccount[key] ?? []
      if (ids[0] !== currentBlank || saved[0] === currentBlank) continue
      changed[key] = [currentBlank, ...saved.filter(id => id !== currentBlank)]
    }
    if (Object.keys(changed).length > 0) actions.syncSessionOrders(changed)
  }, [
    actions.syncSessionOrders,
    activeSessionOrders,
    currentBlank,
    list.phase,
    orderBy,
    sessionOrderByAccount,
    workspacePhase,
    workspaceReady,
  ])
  useEffect(() => {
    if (list.phase !== 'ready' || !workspaceReady || orderBy !== 'manual') return
    const changed = Object.fromEntries(Object.entries(activeSessionOrders).filter(([key, ids]) => {
      const saved = sessionOrderByAccount[key]
      return saved === undefined || saved.length !== ids.length || ids.some((id, index) => id !== saved[index])
    }))
    if (Object.keys(changed).length > 0) actions.syncSessionOrders(changed)
  }, [
    actions.syncSessionOrders,
    activeSessionOrders,
    list.phase,
    orderBy,
    sessionOrderByAccount,
    workspaceReady,
  ])
  const saveSessionOrder = (accountKey: string, order: readonly string[]): void => {
    actions.setSessionOrder(accountKey, order, activeSessionOrders)
  }
  // The query outlives the tree and the input (both wide-only) so collapsing
  // does not silently drop an in-progress filter.
  const [query, setQuery] = useState('')
  const [searchExpanded, setSearchExpanded] = useState(false)
  const [revealSessionId, setRevealSessionId] = useState<SessionId | undefined>(undefined)
  const normalizedQuery = sanitizeSearchQuery(query).trim()
  const [remoteSearch, setRemoteSearch] = useState<RemoteSearchState>({
    query: '',
    status: 'idle',
    items: [],
    hasMore: false,
    complete: true,
  })
  const searchRoot = useRef<HTMLDivElement | null>(null)
  const searchInput = useRef<HTMLInputElement | null>(null)
  // Section-header ＋ opens the picker menu; the button is wide-only chrome, so
  // a request that arrives on the rail expands the column first and opens the
  // menu once that button has mounted (addOnExpand).
  const [wsPickerOpen, setWsPickerOpen] = useState(false)
  const pickFlow = useRef<WorkspacePickFlowHandle>(null)
  // The flow below adopts a header action's directory as it adopts one of its own picks. An action that answers
  // after this region is gone finds no flow and adds nothing.
  const addWorkspace = useCallback(async (path: string): Promise<boolean> => await pickFlow.current?.adopt(path) ?? false, [])
  const [addOnExpand, setAddOnExpand] = useState(false)
  const wsPlusRef = useRef<HTMLButtonElement>(null)
  const composingRef = useRef(false)

  const openSearchResult = (sessionId: SessionId): void => {
    setRevealSessionId(sessionId)
    setQuery('')
    setSearchExpanded(false)
    open(sessionId)
  }
  const acknowledgeSessionReveal = (sessionId: SessionId): void => {
    setRevealSessionId(current => current === sessionId ? undefined : current)
  }
  useEffect(() => {
    if (normalizedQuery !== '') setRevealSessionId(undefined)
  }, [normalizedQuery])

  // Rail search = expand + land in the search box: the flag arms before the
  // expand request; once the shell flips wide the input mounts and takes focus.
  const [searchOnExpand, setSearchOnExpand] = useState(false)
  useEffect(() => {
    if (wide && searchOnExpand) {
      const timer = window.setTimeout(() => {
        searchInput.current?.focus({ preventScroll: true })
        setSearchOnExpand(false)
      }, EXPAND_SLIDE_MS)
      return () => { window.clearTimeout(timer) }
    }
  }, [wide, searchOnExpand])

  useEffect(() => {
    if (!wide || !searchExpanded || searchOnExpand) return
    searchInput.current?.focus({ preventScroll: true })
  }, [wide, searchExpanded, searchOnExpand])

  // Outside-click dismissal stays off while the rail gesture is in flight
  // (searchOnExpand): the rail click flips the shell wide and mounts this
  // listener during its own dispatch, then keeps bubbling to document with
  // the now-unmounted rail button as its target — outside searchRoot, so the
  // listener would dismiss the search that click just opened.
  useEffect(() => {
    if (!wide || !searchExpanded || searchOnExpand) return
    const onClick = (event: MouseEvent): void => {
      if (!(event.target instanceof Node) || searchRoot.current?.contains(event.target) === true) return
      searchInput.current?.blur()
      if (normalizedQuery !== '') return
      setSearchExpanded(false)
    }
    document.addEventListener('click', onClick)
    return () => { document.removeEventListener('click', onClick) }
  }, [normalizedQuery, wide, searchExpanded, searchOnExpand])

  const archivedSearch = ARCHIVED_SEARCH[archivedFilter]
  // The Host filters archived Sessions when the search starts, so a changed
  // archive set searches again unless archived Sessions are included either way.
  const searchedArchive = archivedSearch === 'include' ? undefined : archivedSessionIds
  const [page, setPage] = useState<{ limit: number; before?: readonly SessionSearchItem[] | undefined }>({
    limit: searchResultLimit,
  })
  const { before } = page
  const showMore = useCallback(() => {
    const fetch = remoteSearch.hasMore && remoteSearch.items.length <= page.limit
    setPage({ limit: page.limit + searchResultLimit, before: fetch ? remoteSearch.items : before })
  }, [page.limit, searchResultLimit, before, remoteSearch])
  useEffect(() => {
    if (normalizedQuery === '') {
      setRemoteSearch({ query: '', status: 'idle', items: [], hasMore: false, complete: true })
      return
    }
    const controller = new AbortController()
    const base = { query: normalizedQuery }
    const expanded = before !== undefined
    setRemoteSearch(previous => expanded
      ? { ...previous, status: 'loading' }
      : { ...base, status: 'loading' as const, items: [], hasMore: false, complete: true })
    // Keep earlier pages in place. Refresh only the active window while indexing catches up.
    const seen = before?.map(item => item.sessionId)
    let windowItems: readonly SessionSearchItem[] = []
    const run = async (refresh: boolean): Promise<boolean> => {
      const fresh = new Map<SessionId, SessionSearchItem>()
      const frames = searchSessions({
        ...base, archived: archivedSearch,
        ...seen ? { expanded: true, seen } : {},
        ...refresh || expanded ? { continuation: true } : {},
      }, controller.signal)
      for await (const frame of frames) {
        if (controller.signal.aborted) return true
        if (frame.type === 'matches') {
          for (const item of frame.items) fresh.set(item.sessionId, item)
          if (!refresh && !expanded) {
            setRemoteSearch({ ...base, status: 'loading', items: [...fresh.values()], hasMore: false, complete: true })
          }
        } else {
          const retained: SessionSearchItem[] = []
          for (const item of windowItems) {
            const updated = fresh.get(item.sessionId)
            if (updated) {
              retained.push(updated)
              fresh.delete(item.sessionId)
            }
          }
          windowItems = [...retained, ...fresh.values()]
          setRemoteSearch({
            ...base, status: frame.available ? 'ready' : 'unavailable', items: [...(before ?? []), ...windowItems],
            complete: frame.complete, progress: frame.progress,
            hasMore: frame.hasMore && windowItems.length > 0,
          })
          return frame.complete || (frame.progress !== undefined && frame.progress.state !== 'indexing')
        }
      }
      return true
    }
    let timer = 0
    // An incomplete search repeats only once the synced pauses arrive, which reruns this effect.
    const retry = searchRetryMs === undefined || searchRetryMaxMs === undefined
      ? undefined
      : { delay: Math.min(searchRetryMs, searchRetryMaxMs), max: searchRetryMaxMs }
    const schedule = (refresh: boolean, delay: number): void => {
      timer = window.setTimeout(() => {
        run(refresh).then((complete) => {
          if (complete || controller.signal.aborted || retry === undefined) return
          schedule(true, retry.delay)
          retry.delay = Math.min(retry.delay * 2, retry.max)
        }, () => {
          if (controller.signal.aborted) return
          setRemoteSearch(previous => ({
            ...previous, status: 'error', complete: true, hasMore: false,
          }))
        })
      }, delay)
    }
    schedule(false, expanded ? 0 : SEARCH_DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [normalizedQuery, archivedSearch, searchedArchive, before, searchSessions,
    searchRetryMs, searchRetryMaxMs])
  // The search results' restore button; the row actions own the rest of the
  // Session verbs as slot entries.
  const onSessionUnarchive = useCallback((sessionId: SessionNode['id']) => {
    unarchiveSession(sessionId).catch((reason: unknown) => {
      console.warn('session unarchive rejected:', reason)
    })
  }, [unarchiveSession])
  const leaveArchivedOnly = useCallback((): void => { actions.setArchivedFilter('default') }, [actions])

  // Session rename dialog (same browser-owned pattern as the workspace delete dialog;
  // sessions have no client-side name-conflict rule — the host normalizes).
  // Unlike workspace rename, an unchanged title is NOT blocked: confirming
  // the current automatic title is the gesture that pins it.
  const [sessionRenameTarget, setSessionRenameTarget] = useState<{ sessionId: SessionNode['id']; currentTitle: string } | null>(null)
  const [sessionRenameDraft, setSessionRenameDraft] = useState('')
  const [sessionRenaming, setSessionRenaming] = useState(false)
  const [sessionRenameError, setSessionRenameError] = useState<string | null>(null)
  const sessionRenameTrimmed = sessionRenameDraft.trim()
  const sessionRenameBlocked = sessionRenaming || sessionRenameTrimmed === '' || sessionRenameTarget === null
  const closeSessionRename = () => {
    if (sessionRenaming) return
    setSessionRenameTarget(null)
    setSessionRenameError(null)
  }
  const confirmSessionRename = () => {
    if (sessionRenameBlocked) return
    setSessionRenaming(true)
    setSessionRenameError(null)
    renameSession(sessionRenameTarget.sessionId, sessionRenameTrimmed).then(() => {
      setSessionRenaming(false)
      setSessionRenameTarget(null)
    }).catch((reason: unknown) => {
      setSessionRenaming(false)
      setSessionRenameError(reason instanceof Error ? reason.message : String(reason))
    })
  }
  const onSessionRename = (sessionId: SessionNode['id'], currentTitle: string) => {
    setSessionRenameTarget({ sessionId, currentTitle })
    setSessionRenameDraft(currentTitle)
    setSessionRenameError(null)
  }

  // Keyboard-command requests arrive through the shared shortcut state; each
  // consumed request drives the same surface its pointer gesture drives.
  const shortcutState = useWorkspaceShortcuts(state => state)
  const addShortcut = useShortcuts(rows => rows.find(row => row.id === 'workspace.add'))
  const searchShortcut = useShortcuts(rows => rows.find(row => row.id === 'session.search'))
  useEffect(() => {
    if (shortcutState.searchRequest === 0) return
    closeAddWorkspace()
    setSearchExpanded(true)
    if (!wide) {
      setSearchOnExpand(true)
      expandSidebar()
    } else searchInput.current?.focus({ preventScroll: true })
    // Only a new request opens the search: the counter never resets, so listing
    // the unstable sidebar callbacks re-runs this effect on unrelated renders
    // and reopens a search the user just closed.
  }, [shortcutState.searchRequest])
  useEffect(() => {
    if (!shortcutState.addRequested) return
    closeAddWorkspace()
    if (!wide) {
      setAddOnExpand(true)
      expandSidebar()
      return
    }
    setWsPickerOpen(true)
  }, [closeAddWorkspace, shortcutState.addRequested])
  // A rail request's picker waits for the slide: its anchor button is wide-only
  // and Menu placement skips a frame whose anchor rect is still absent.
  useEffect(() => {
    if (!wide || !addOnExpand) return
    const timer = window.setTimeout(() => {
      setWsPickerOpen(true)
      setAddOnExpand(false)
    }, EXPAND_SLIDE_MS)
    return () => { window.clearTimeout(timer) }
  }, [wide, addOnExpand])
  useEffect(() => {
    const target = shortcutState.renameTarget
    if (target === null) return
    closeRenameRequest()
    setSessionRenameTarget({ sessionId: target.sessionId, currentTitle: target.currentTitle })
    setSessionRenameDraft(target.currentTitle)
    setSessionRenameError(null)
  }, [closeRenameRequest, shortcutState.renameTarget])
  useEffect(() => { setDirectoryBusy(wsPickerOpen) }, [setDirectoryBusy, wsPickerOpen])

  // Archive is dialog-free: not destructive (the log and the accounting slot
  // remain), so the menu action commits directly; the row disappears when the
  // archive-set echo lands. Failures are non-fatal console diagnostics, the
  // same posture as reorder rejections.
  const onSessionArchive = (sessionId: SessionNode['id']) => {
    archiveSession(sessionId).catch((reason: unknown) => {
      console.warn('session archive rejected:', reason)
    })
  }

  // Pin is a two-sided gesture: the Host call decides the set, and a rejection
  // is a non-fatal console diagnostic like the other row verbs.
  const onSessionPin = (sessionId: SessionNode['id']) => {
    pinSession(sessionId).catch((reason: unknown) => {
      console.warn('session pin rejected:', reason)
    })
  }
  const onSessionUnpin = (sessionId: SessionNode['id']) => {
    unpinSession(sessionId).catch((reason: unknown) => {
      console.warn('session unpin rejected:', reason)
    })
  }

  // Delete dialog is separate from the row so a successful removal can
  // unmount that row without tearing down the in-flight confirmation state.
  const [deleteTarget, setDeleteTarget] = useState<{ workspaceId: WorkspaceId; title: string } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteCommittedId, setDeleteCommittedId] = useState<WorkspaceId | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  useEffect(() => {
    if (deleteCommittedId === null
      || workspaces.some(workspace => workspace.workspaceId === deleteCommittedId)) return
    setDeleting(false)
    setDeleteCommittedId(null)
    setDeleteTarget(null)
  }, [deleteCommittedId, workspaces])
  const closeDelete = () => {
    if (deleting) return
    setDeleteTarget(null)
    setDeleteError(null)
  }
  const confirmDelete = () => {
    /* v8 ignore next -- the Modal is absent without a target and its button is disabled while deleting. */
    if (deleting || deleteTarget === null) return
    setDeleting(true)
    setDeleteCommittedId(null)
    setDeleteError(null)
    deleteWorkspace(deleteTarget.workspaceId).then(() => {
      // Keep the confirmation pending until this component has rendered the
      // committed list projection without the deleted id. Closing earlier
      // exposes one stale React frame to the next Create Workspace gesture.
      setDeleteCommittedId(deleteTarget.workspaceId)
    }).catch((reason: unknown) => {
      setDeleting(false)
      setDeleteError(reason instanceof Error ? reason.message : String(reason))
    })
  }

  // Right-click captures the same objects the ellipsis menus act on; the
  // shared menu renders the actions contributed to ctx.contextMenus.
  const { getTriggerProps } = useContextMenu()
  const menus: RowMenus = {
    session: (sessionId, displayTitle) => getTriggerProps({ kind: 'session', value: { sessionId, displayTitle } }),
    workspace: (workspaceId, path, displayTitle) => getTriggerProps({
      kind: 'workspace', value: { workspaceId, path: path ?? '', displayTitle },
    }),
  }

  // Menu-originated requests open the browser-owned dialogs and settle at once,
  // so the same gesture repeated opens the same dialog again.
  const pendingSessionRename = useSessionRenameRequest(request => request)
  useEffect(() => {
    if (pendingSessionRename === null) return
    setSessionRenameTarget({ sessionId: pendingSessionRename.sessionId, currentTitle: pendingSessionRename.currentTitle })
    setSessionRenameDraft(pendingSessionRename.currentTitle)
    setSessionRenameError(null)
    settleSessionRename()
  }, [pendingSessionRename, settleSessionRename])
  const pendingWorkspaceAction = useWorkspaceActionRequest(request => request)
  useEffect(() => {
    if (pendingWorkspaceAction === null) return
    setDeleteTarget({ workspaceId: pendingWorkspaceAction.workspaceId, title: pendingWorkspaceAction.currentTitle })
    setDeleteError(null)
    settleWorkspaceAction()
  }, [pendingWorkspaceAction, settleWorkspaceAction])

  return (
    <div className={clsx(css.root, !wide && css.rail)}>
      <div className={css.sectionHeader}>
        {wide && (
          <span className={clsx(css.sectionLabel, css.wide, searchExpanded && css.sectionLabelHidden)}>
            {groupBy === 'flat' ? t('section.sessions') : t('section.workspaces')}
          </span>
        )}
        {wide && (
          <div className={clsx(css.searchSlot, searchExpanded && css.searchSlotExpanded)}>
            <div
              ref={searchRoot}
              className={clsx(css.search, searchExpanded && css.searchExpanded)}
              onClick={() => {
                setWsPickerOpen(false)
                setSearchExpanded(true)
                searchInput.current?.focus()
                requestSearch()
              }}
            >
              <Tooltip label={t('search')} shortcutKeys={searchShortcut?.keys} side="bottom" delayMs={500} disabled={searchExpanded}>
                <button
                  type="button"
                  className={css.searchButton}
                  aria-label={t('search.sessions.aria')}
                  aria-keyshortcuts={searchShortcut?.aria}
                  aria-expanded={searchExpanded}
                  onClick={() => {
                    setWsPickerOpen(false)
                    setSearchExpanded(true)
                    requestSearch()
                  }}
                >
                  <IconSearchOutlineRegular size={searchExpanded ? 11 : 14} />
                </button>
              </Tooltip>
              <input
                ref={searchInput}
                className={css.searchInput}
                type="text"
                placeholder={t('search.placeholder')}
                maxLength={SEARCH_QUERY_MAX_CODE_UNITS}
                value={query}
                tabIndex={searchExpanded ? 0 : -1}
                onChange={(e) => { setQuery(sanitizeSearchQuery(e.target.value)) }}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return
                  setQuery('')
                  setSearchExpanded(false)
                }}
              />
              {searchExpanded && (
                <button
                  type="button"
                  className={css.clearButton}
                  aria-label={t('search.clear')}
                  onClick={(e) => {
                    e.stopPropagation()
                    setQuery('')
                    setSearchExpanded(false)
                  }}
                >
                  <IconCloseFillRegular />
                </button>
              )}
            </div>
          </div>
        )}
        {wide && (
          <div className={clsx(css.headerActions, searchExpanded && css.headerActionsHidden)}>
            <ViewOptionsMenu
              groupBy={groupBy}
              orderBy={orderBy}
              archivedFilter={archivedFilter}
              onGroupPick={(mode) => { actions.setGroupBy(mode) }}
              onOrderPick={(mode) => { actions.setOrderBy(mode, activeSessionOrders) }}
              onArchivedFilterPick={actions.setArchivedFilter}
              t={t}
            />
            {/* Adding is the button's one action, so a composition with no
                picking affordance has nothing to offer here: the region hides the
                button rather than leaving a dead one in the header. */}
            {directoryFlowAvailable && (
              <Tooltip label={t('workspace.add')} shortcutKeys={addShortcut?.keys} side="bottom" delayMs={500}>
                <button
                  ref={wsPlusRef}
                  type="button"
                  className={css.iconButton}
                  aria-label={t('workspace.add')}
                  aria-keyshortcuts={addShortcut?.aria}
                  onClick={() => {
                    requestAddWorkspace()
                  }}
                >
                  <IconProjectAddOutlineRegular size={16} />
                </button>
              </Tooltip>
            )}
          </div>
        )}
        {/* Actions other packages register, in a cluster of their own that exists only while one is registered. It
            animates its width with the cluster before it, so it is told how many buttons it holds. */}
        {headerActions > 0 && (
          <div
            className={clsx(css.headerActions, css.headerActionList, searchExpanded && css.headerActionsHidden)}
            style={{ '--workspace-header-action-count': headerActions } as CSSProperties}
          >
            {renderSlot('sidebar.workspaces.header.action', { busy: shortcutState.directoryBusy, addWorkspace })}
          </div>
        )}
        {/* Add flow + its error dialog (same package — direct composition). */}
        <WorkspacePickFlow
          t={t}
          open={wsPickerOpen}
          anchorRef={wsPlusRef}
          useWorkspaces={useWorkspaces}
          createWorkspace={createWorkspace}
          useDirectoryFlow={useDirectoryFlow}
          renderDirectoryFlow={owner => renderSlot('sidebar.workspaces.directoryFlow', owner)}
          addOnly
          ref={pickFlow}
          side="right"
          onPick={(workspaceId) => {
            setWsPickerOpen(false)
            startSession(workspaceId)
          }}
          onClose={() => { setWsPickerOpen(false) }}
        />
      </div>

      {/* Always-mounted seat keeps the region's flex slot while the list
          itself is wide-only. */}
      <div className={css.listArea}>
        {wide && (normalizedQuery !== ''
          ? (
            <SearchResults
              usePanelInfo={usePanelInfo}
              useSessions={useSessions}
              useSessionStatus={useSessionStatus}
              open={openSearchResult}
              onUnarchive={onSessionUnarchive}
              workspaces={workspaces}
              archivedSessionIds={archivedSessionIds}
              deletingSessionIds={deletingSessionIds}
              archivedFilter={archivedFilter}
              query={normalizedQuery}
              remote={remoteSearch}
              resultLimit={searchResultLimit}
              showMore={showMore}
              useSessionAccess={useSessionAccess}
              t={t}
            />
          )
          : groupBy === 'flat'
            ? (
              <FlatList
                usePanelInfo={usePanelInfo}
                list={list}
                sessionIds={flatDisplaySessionIds}
                workspaceReady={workspaceReady}
                animationResetKey={`${groupBy}/${orderBy}`}
                useSessionStatus={useSessionStatus}
                open={open} forkSession={forkSession} copySessionId={copySessionId}
                onSessionRename={onSessionRename} onSessionArchive={onSessionArchive}
                onSessionDelete={sessionDeleteAvailable ? requestSessionDelete : undefined}
                onSessionPin={onSessionPin} onSessionUnpin={onSessionUnpin}
                archivedSessionIds={archivedSessionIds}
                unarchiveSession={unarchiveSession} markSession={markSession}
                pinnedSessionIds={pinnedSessionIds}
                setSessionOrder={saveSessionOrder}
                revealSessionId={revealSessionId}
                onSessionRevealed={acknowledgeSessionReveal}
                renderSlot={renderSlot}
                menu={menus}
                t={t}
              />
            )
            : (
              <SessionTree
                archivedFilter={archivedFilter}
                onLeaveArchivedOnly={leaveArchivedOnly}
                usePanelInfo={usePanelInfo}
                list={list}
                animationResetKey={`${groupBy}/${orderBy}`}
                useSessionStatus={useSessionStatus}
                copySessionId={copySessionId}
                renderSlot={renderSlot}
                menu={menus}
                onSessionRename={onSessionRename}
                onSessionArchive={onSessionArchive}
                onSessionDelete={sessionDeleteAvailable ? requestSessionDelete : undefined}
                onSessionPin={onSessionPin}
                onSessionUnpin={onSessionUnpin}
                unarchiveSession={unarchiveSession} markSession={markSession} archiveAllSessions={archiveAllSessions}
                forkSession={forkSession}
                workspaces={orderedWorkspaces}
                ungroupedSessionIds={orderedUngroupedSessionIds}
                workspaceReady={workspaceReady}
                nestWorkspaces={groupBy === 'workspace-tree'}
                groupExpansion={groupExpansion}
                setGroupExpanded={actions.setGroupExpanded}
                workspaceOverflow={workspaceOverflow}
                setWorkspaceOverflow={actions.setWorkspaceOverflow}
                setSessionOrder={saveSessionOrder}
                archivedSessionIds={archivedSessionIds}
                deletingSessionIds={deletingSessionIds}
                pinnedSessionIds={pinnedSessionIds}
                startSession={startSession}
                open={open}
                insertWorkspaceBefore={insertWorkspaceBefore}
                pinWorkspace={pinWorkspace}
                unpinWorkspace={unpinWorkspace}
                revealSessionId={revealSessionId}
                onSessionRevealed={acknowledgeSessionReveal}
                home={home}
                t={t}
                onRequestEdit={requestProjectEdit}
                onDeleteRequest={(workspaceId, title) => {
                  setDeleteTarget({ workspaceId, title })
                  setDeleteError(null)
                }}
              />
            ))}
      </div>

      <Modal
        open={sessionRenameTarget !== null}
        onClose={closeSessionRename}
        closeLabel={t('close')}
        title={t('rename.session.title')}
        footer={(
          <>
            <Button variant="outline" disabled={sessionRenaming} onClick={closeSessionRename}>{t('cancel')}</Button>
            <Button variant="primary" disabled={sessionRenameBlocked} onClick={confirmSessionRename}>{t('rename')}</Button>
          </>
        )}
      >
        <input
          className={css.renameInput}
          value={sessionRenameDraft}
          aria-label={t('field.sessionName')}
          autoFocus
          disabled={sessionRenaming}
          onFocus={(e) => { e.target.select() }}
          onChange={(e) => { setSessionRenameDraft(e.target.value); setSessionRenameError(null) }}
          onCompositionStart={() => { composingRef.current = true }}
          onCompositionEnd={() => { composingRef.current = false }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !composingRef.current) {
              e.preventDefault()
              confirmSessionRename()
            }
          }}
        />
        {sessionRenameError !== null && <div className={css.renameError} role="alert">{sessionRenameError}</div>}
      </Modal>
      <Modal
        open={deleteTarget !== null}
        onClose={closeDelete}
        closeLabel={t('close')}
        title={t('delete.workspace')}
        {...deleteTarget === null
          ? {}
          : { description: t('delete.desc', { name: deleteTarget.title }) }}
        footer={(
          <>
            <Button variant="outline" disabled={deleting} onClick={closeDelete}>{t('cancel')}</Button>
            <Button
              variant="outline"
              className={css.deleteAction}
              disabled={deleting}
              onClick={confirmDelete}
            >
              {t('delete.workspace')}
            </Button>
          </>
        )}
      >
        {deleting && <div className={css.deleteStatus} role="status">{t('delete.pending')}</div>}
        {deleteError !== null && <div className={css.renameError} role="alert">{deleteError}</div>}
      </Modal>
    </div>
  )
}
