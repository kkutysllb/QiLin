/**
 * The two view states this package owns, one store per session, bucketed by
 * tab id because two tabs in one session are independent:
 *
 * - the file tree: which directories are expanded, what each loaded level
 *   contains, and the filename search beside it. Shared by the `files` page and
 *   the `file` editor's tree pane.
 * - the file editor: one open file's load state, draft, and save state.
 *
 * Writers run between `start` and `forget` (tree) or the editor face's abort
 * listener (editor): the owner's `signal` is what ends a bucket's life, and
 * the faces stop dispatching once it aborts.
 */
import { defineStore, type EngineStoreHandle } from '@qilin-agent/client-store'
import type { RemoteFailure } from '@qilin-agent/api-remotes/client'
import type { PaneId, TabId } from '@qilin-agent/client-ui-dockkit'
import type { WorkspaceDirectoryEntry, WorkspaceFileNameMatch } from '@qilin-agent/api-workspace-files/types'

/**
 * One directory's contents, as one expanded level of the tree.
 *
 * The endpoint's listing also names the directory as a workspace-relative path;
 * the tree keys every level by absolute path instead, so the adapter drops it.
 */
export interface DirLevel {
  /** The directory's entries, in the endpoint's order. */
  readonly entries: readonly WorkspaceDirectoryEntry[]
  /** The listing hit the endpoint's entry cap, so entries are missing. */
  readonly truncated: boolean
}

/** What one directory level is doing right now. */
export type LevelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly level: DirLevel }
  | { readonly kind: 'failed'; readonly failure: RemoteFailure }

/**
 * What one tab's filename search is showing, carrying the box's own text so the
 * input is restored with its result after a remount.
 *
 * `idle` is the box's content with nothing asked of the Host yet — including the
 * empty box — and it is also where typing lands: the previous answer describes a
 * different query, so it is dropped the moment the text changes.
 */
export type FileSearchState =
  | { readonly kind: 'idle'; readonly query: string }
  | { readonly kind: 'running'; readonly query: string }
  | {
    readonly kind: 'ready'
    readonly query: string
    readonly matches: readonly WorkspaceFileNameMatch[]
    readonly truncated: boolean
  }
  | { readonly kind: 'failed'; readonly query: string; readonly failure: RemoteFailure }

/**
 * What one tab's last row mutation is doing: the create, rename, or delete
 * gesture the tree asked for and has not heard back about, or the failure it
 * ended in. One gesture is in force at a time, so a newer one replaces the
 * record rather than queueing behind it.
 */
export type TreeMutationState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'running' }
  | { readonly kind: 'failed'; readonly failure: RemoteFailure }

/** Entry kinds the reader can drop from a listing. */
export interface HiddenKinds {
  /** Names starting with a dot. */
  readonly dotfiles: boolean
  /** The dependency directory every install writes. */
  readonly nodeModules: boolean
}

/** The kinds a fresh tree hides: a workspace root is read for its own sources, not for dotfiles or installed dependencies. */
export const DEFAULT_HIDDEN: HiddenKinds = { dotfiles: true, nodeModules: true }

/** Which text the filename search matches against. */
export type SearchMode = 'name' | 'path'

/** A fresh tree searches basenames. */
export const DEFAULT_SEARCH_MODE: SearchMode = 'name'

/**
 * One tab's tree: its root, the levels it has asked for, what is open, the
 * filename search beside it, the hidden-entry kinds, and the last row mutation.
 *
 * Every path here is absolute: the root is the session's working directory as
 * the Host reports it, and a child is the parent joined with the entry name.
 */
export interface FilesTabState {
  /** Absolute path of the workspace root this tree is rooted at. */
  root: string
  /** Level state by absolute directory path; a path absent here was never asked for. */
  levels: Record<string, LevelState>
  /** Expanded absolute directory paths, root included. */
  expanded: string[]
  /** The body's scroll offset in px, so a remounted tree comes back where the reader was. */
  scrollTop: number
  /** What the search box holds and has last heard back. */
  search: FileSearchState
  /** Which text the search matches: the basename or the workspace path. */
  searchMode: SearchMode
  /** Directory basenames this reader excludes on top of the Host's configured list. */
  searchExcludes: readonly string[]
  /** How the last create, rename, or delete gesture ended, for the tree's strip. */
  mutation: TreeMutationState
  /** Entry kinds this tree drops from its listings. */
  hidden: HiddenKinds
}

/** What one file editor is doing with its file right now. */
export type FileEditPhase =
  | { readonly kind: 'reading' }
  | { readonly kind: 'ready' }
  | { readonly kind: 'failed'; readonly failure: RemoteFailure }

/** How the last finished save ended, for the toolbar status. */
export type FileSaveState = 'idle' | 'saved' | 'failed'

/**
 * One tab's editor: the file as the disk holds it, the unsaved draft on top
 * of it, and the save state between them.
 *
 * `version` is the opaque equality token every save writes against; `draft`
 * carries the editor document while it differs from the disk text, so a body
 * remount restores it. The state survives across a body's unmounts — that is
 * why it is a declared store and not component state.
 */
export interface FileEditState {
  phase: FileEditPhase
  /** The text as last read from or written to the disk. */
  text: string
  /** The freshness token of `text`; every save's `baseVersion`. */
  version: string
  /** Whether the editor holds unsaved changes. */
  dirty: boolean
  /** The editor document while dirty; absent when it matches `text`. */
  draft: string | undefined
  /** Whether a save is in flight. */
  saving: boolean
  /** How the last finished save ended. */
  saveState: FileSaveState
  /** The settled save failure, for its line. */
  saveFailure: RemoteFailure | undefined
  /** A save was refused because the disk moved on; the draft is intact. */
  conflict: boolean
  /** Whether the editor wraps lines. */
  wrap: boolean
  /** Bumped by every load that should remount the editor surface. */
  loadSeq: number
  /** The navigation revision whose line target has been answered. */
  answered: number
}

/**
 * One pane's navigator tree: the levels it listed and what is open. A preview
 * pane keeps its own tree beside the file it shows, independent of the
 * `files` page's tab bucket, so switching previews redraws it unchanged.
 */
export interface NavigatorTree {
  /** Absolute path of the workspace root this tree is rooted at. */
  root: string
  /** Level state by absolute directory path; a path absent here was never asked for. */
  levels: Record<string, LevelState>
  /** Expanded absolute directory paths, root included. */
  expanded: string[]
  /** The body's scroll offset in px, so a remounted navigator comes back where the reader was. */
  scrollTop: number
}

/** One pane's navigator: whether it shows, and the tree it lists once shown. */
export interface NavigatorPaneState {
  /** Whether a preview pane's navigator is shown; `undefined`, hidden, until the pane's first choice. */
  open: boolean | undefined
  /** The tree, listed once the navigator is first shown. */
  tree: NavigatorTree | undefined
}

/** Every tab's tree and editor, and every pane's navigator, keyed by their owner. */
/** The file-host choices of the page and the host the tree currently browses. */
export interface FilesHostsState {
  /** The local filesystem first, then each configured execution host. */
  choices: readonly { readonly hostId?: string; readonly rootDir: string }[]
  /** The execution host the tree's operations target; undefined keeps the local filesystem. */
  selected?: string
}

export interface FilesState {
  byTab: Record<TabId, FilesTabState>
  /** The `file` editor's buckets; the `files` page never seeds one. */
  edits: Record<TabId, FileEditState>
  /** Preview navigators, keyed by pane id. */
  navigators: Record<PaneId, NavigatorPaneState>
  /** The file-host choices and the current selection; page scope, shared by every tab. */
  hosts: FilesHostsState
}

/**
 * One pane's navigator bucket, created by its first write.
 * @param state - the draft.
 * @param paneId - the pane being written.
 * @returns the pane's navigator record.
 */
function navigatorOf(state: FilesState, paneId: PaneId): NavigatorPaneState {
  state.navigators[paneId] ??= { open: undefined, tree: undefined }
  return state.navigators[paneId]
}

/**
 * One pane's navigator tree, which every writer after `navigatorStart` relies on.
 * @param state - the draft.
 * @param paneId - the pane being written.
 * @returns the pane's tree.
 */
function navigatorTree(state: FilesState, paneId: PaneId): NavigatorTree {
  const tree = state.navigators[paneId]?.tree
  if (tree === undefined) throw new Error(`ui-sidebar-files: no navigator tree for pane "${paneId}"`)
  return tree
}

/**
 * One tab's tree bucket, which every writer after `start` relies on: the face only
 * dispatches while the record's signal is live, and `forget` runs on its abort.
 * @param state - the draft.
 * @param tabId - the tab being written.
 * @returns the tab's tree.
 */
function bucket(state: FilesState, tabId: TabId): FilesTabState {
  const tree = state.byTab[tabId]
  if (tree === undefined) throw new Error(`ui-sidebar-files: no tree for tab "${tabId}"`)
  return tree
}

/**
 * One tab's editor bucket, which every edit action relies on: the face only
 * dispatches while the record's signal is live, and `editForget` runs on its
 * abort.
 * @param state - the draft.
 * @param tabId - the tab being written.
 * @returns the tab's editor state.
 */
function editBucket(state: FilesState, tabId: TabId): FileEditState {
  const edit = state.edits[tabId]
  if (edit === undefined) throw new Error(`ui-sidebar-files: no editor for tab "${tabId}"`)
  return edit
}

/** A fresh editor bucket for a read that is starting. */
function freshEdit(): FileEditState {
  return {
    phase: { kind: 'reading' },
    text: '',
    version: '',
    dirty: false,
    draft: undefined,
    saving: false,
    saveState: 'idle',
    saveFailure: undefined,
    conflict: false,
    wrap: true,
    loadSeq: 0,
    answered: 0,
  }
}

/** The store's write set; every action names the tab it writes. */
type FilesActions = {
  start: (draft: FilesState, tabId: TabId, root: string) => void
  loading: (draft: FilesState, tabId: TabId, path: string) => void
  loaded: (draft: FilesState, tabId: TabId, path: string, level: DirLevel) => void
  failed: (draft: FilesState, tabId: TabId, path: string, failure: RemoteFailure) => void
  toggled: (draft: FilesState, tabId: TabId, path: string) => void
  scrolled: (draft: FilesState, tabId: TabId, scrollTop: number) => void
  toggleHidden: (draft: FilesState, tabId: TabId, kind: keyof HiddenKinds) => void
  searchTyped: (draft: FilesState, tabId: TabId, query: string) => void
  searchModeChanged: (draft: FilesState, tabId: TabId, mode: SearchMode) => void
  searchExcludeAdded: (draft: FilesState, tabId: TabId, name: string) => void
  searchExcludeRemoved: (draft: FilesState, tabId: TabId, name: string) => void
  searchRunning: (draft: FilesState, tabId: TabId, query: string) => void
  searchSettled: (
    draft: FilesState,
    tabId: TabId,
    query: string,
    matches: readonly WorkspaceFileNameMatch[],
    truncated: boolean,
  ) => void
  searchFailed: (draft: FilesState, tabId: TabId, query: string, failure: RemoteFailure) => void
  searchCleared: (draft: FilesState, tabId: TabId) => void
  /**
   * Record the file-host choices the Host reported and the binding it holds.
   * @param draft - the page's draft.
   * @param choices - the local filesystem first, then each configured execution host.
   * @param selected - the execution host the Session currently targets.
   */
  hostsLoaded: (
    draft: FilesState,
    choices: readonly { readonly hostId?: string; readonly rootDir: string }[],
    selected: string | undefined,
  ) => void
  /**
   * Record the host the tree now browses.
   * @param draft - the page's draft.
   * @param hostId - the execution host the operations target; undefined keeps the local filesystem.
   */
  hostSelected: (draft: FilesState, hostId: string | undefined) => void
  mutationStarted: (draft: FilesState, tabId: TabId) => void
  mutationFailed: (draft: FilesState, tabId: TabId, failure: RemoteFailure) => void
  mutationCleared: (draft: FilesState, tabId: TabId) => void
  reset: (draft: FilesState, tabId: TabId) => void
  forget: (draft: FilesState, tabId: TabId) => void
  editRead: (draft: FilesState, tabId: TabId) => void
  editLoaded: (draft: FilesState, tabId: TabId, text: string, version: string) => void
  editFailed: (draft: FilesState, tabId: TabId, failure: RemoteFailure) => void
  editDraft: (draft: FilesState, tabId: TabId, text: string) => void
  editSaving: (draft: FilesState, tabId: TabId) => void
  editSaved: (draft: FilesState, tabId: TabId, text: string, version: string) => void
  editSaveFailed: (draft: FilesState, tabId: TabId, failure: RemoteFailure) => void
  editWrap: (draft: FilesState, tabId: TabId, wrap: boolean) => void
  editAnswered: (draft: FilesState, tabId: TabId, revision: number) => void
  editForget: (draft: FilesState, tabId: TabId) => void
  navigatorStart: (draft: FilesState, paneId: PaneId, root: string) => void
  navigatorLoading: (draft: FilesState, paneId: PaneId, path: string) => void
  navigatorLoaded: (draft: FilesState, paneId: PaneId, path: string, level: DirLevel) => void
  navigatorFailed: (draft: FilesState, paneId: PaneId, path: string, failure: RemoteFailure) => void
  navigatorToggled: (draft: FilesState, paneId: PaneId, path: string) => void
  navigatorShown: (draft: FilesState, paneId: PaneId, open: boolean) => void
  navigatorScrolled: (draft: FilesState, paneId: PaneId, scrollTop: number) => void
  navigatorForget: (draft: FilesState, paneId: PaneId) => void
}

/** Whether a settled save failure is the disk-hasmoved refusal. */
function isStale(failure: RemoteFailure): boolean {
  return failure.code === 'workspace-file/stale'
}

/**
 * Declare the tree and editor store.
 *
 * A factory rather than a shared handle: the registrations declare it as an
 * exclusive store, so the framework mints one instance per session, shared by
 * the `files` and `file` seats that receive it.
 * @returns the store handle to declare on the registrations.
 */
export function createFilesStore(): EngineStoreHandle<FilesState, FilesActions> {
  return defineStore({
    init: (): FilesState => ({ byTab: {}, edits: {}, navigators: {}, hosts: { choices: [] } }),
    actions: {
      /**
       * Seed one tab's tree at its workspace root, with the root expanded.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param root - absolute path of the workspace root.
       */
      start: (d, tabId: TabId, root: string) => {
        d.byTab[tabId] = {
          root,
          levels: {},
          expanded: [root],
          scrollTop: 0,
          search: { kind: 'idle', query: '' },
          searchMode: DEFAULT_SEARCH_MODE,
          searchExcludes: [],
          mutation: { kind: 'idle' },
          hidden: DEFAULT_HIDDEN,
        }
      },
      /**
       * Mark one directory as being listed.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param path - absolute directory path.
       */
      loading: (d, tabId: TabId, path: string) => {
        bucket(d, tabId).levels[path] = { kind: 'loading' }
      },
      /**
       * Record one directory's contents.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param path - absolute directory path.
       * @param level - the listing to show under it.
       */
      loaded: (d, tabId: TabId, path: string, level: DirLevel) => {
        bucket(d, tabId).levels[path] = { kind: 'ready', level }
      },
      /**
       * Record why one directory could not be listed.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param path - absolute directory path.
       * @param failure - the settled Remote failure.
       */
      failed: (d, tabId: TabId, path: string, failure: RemoteFailure) => {
        bucket(d, tabId).levels[path] = { kind: 'failed', failure }
      },
      /**
       * Open a collapsed directory, or collapse an open one.
       *
       * A collapsed level keeps what it loaded, so reopening it draws at once.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param path - absolute directory path.
       */
      toggled: (d, tabId: TabId, path: string) => {
        const state = bucket(d, tabId)
        const at = state.expanded.indexOf(path)
        if (at >= 0) state.expanded.splice(at, 1)
        else state.expanded.push(path)
      },
      /**
       * Record where one tab's body is scrolled to.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param scrollTop - the body's scroll offset, in px.
       */
      scrolled: (d, tabId: TabId, scrollTop: number) => {
        bucket(d, tabId).scrollTop = scrollTop
      },
      /**
       * Flip one hidden-entry kind for this tree; the next drawing lists without it.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param kind - the entry kind to show or hide.
       */
      toggleHidden: (d, tabId: TabId, kind: keyof HiddenKinds) => {
        const tree = bucket(d, tabId)
        tree.hidden = { ...tree.hidden, [kind]: !tree.hidden[kind] }
      },
      /**
       * Record what the search box now holds, dropping any answer the previous
       * text produced: it describes a query the box no longer asks.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param query - the box's text, exactly as typed.
       */
      searchTyped: (d, tabId: TabId, query: string) => {
        bucket(d, tabId).search = { kind: 'idle', query }
      },
      /**
       * Switch what the search matches without discarding the query.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param mode - basename or workspace-path matching.
       */
      searchModeChanged: (d, tabId: TabId, mode: SearchMode) => {
        bucket(d, tabId).searchMode = mode
      },
      /**
       * Add one directory to this reader's own search exclusions.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param name - directory basename, as typed.
       */
      searchExcludeAdded: (d, tabId: TabId, name: string) => {
        const tree = bucket(d, tabId)
        const trimmed = name.trim()
        if (trimmed === '' || tree.searchExcludes.includes(trimmed)) return
        tree.searchExcludes = [...tree.searchExcludes, trimmed]
      },
      /**
       * Drop one of this reader's own search exclusions.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param name - the directory basename to stop excluding.
       */
      searchExcludeRemoved: (d, tabId: TabId, name: string) => {
        const tree = bucket(d, tabId)
        tree.searchExcludes = tree.searchExcludes.filter(entry => entry !== name)
      },
      /**
       * Mark one query as asked of the Host and not yet answered.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param query - the query the Host is looking for.
       */
      searchRunning: (d, tabId: TabId, query: string) => {
        bucket(d, tabId).search = { kind: 'running', query }
      },
      /**
       * Record one query's answer.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param query - the query the answer belongs to.
       * @param matches - the matching files, in the endpoint's walk order.
       * @param truncated - whether a Host cap stopped the walk.
       */
      searchSettled: (d, tabId: TabId, query: string, matches: readonly WorkspaceFileNameMatch[], truncated: boolean) => {
        bucket(d, tabId).search = { kind: 'ready', query, matches, truncated }
      },
      /**
       * Record why one query could not be answered.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param query - the query the failure belongs to.
       * @param failure - the settled Remote failure.
       */
      searchFailed: (d, tabId: TabId, query: string, failure: RemoteFailure) => {
        bucket(d, tabId).search = { kind: 'failed', query, failure }
      },
      /**
       * Empty the search box.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       */
      hostsLoaded: (d, choices, selected) => {
        d.hosts = { choices, ...(selected === undefined ? {} : { selected }) }
      },
      hostSelected: (d, hostId) => {
        d.hosts = { ...d.hosts, ...(hostId === undefined ? { choices: d.hosts.choices } : { choices: d.hosts.choices, selected: hostId }) }
        // The tree's levels and expansion belong to the previous host's paths.
        for (const tabId of Object.keys(d.byTab) as TabId[]) {
          const tab = d.byTab[tabId]
          if (tab !== undefined) {
            tab.levels = {}
            tab.expanded = tab.expanded.slice(0, 1)
            tab.search = { kind: 'idle', query: '' }
          }
        }
      },
      searchCleared: (d, tabId: TabId) => {
        bucket(d, tabId).search = { kind: 'idle', query: '' }
      },
      /**
       * Mark one row mutation as asked of the Host and not yet answered.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       */
      mutationStarted: (d, tabId: TabId) => {
        bucket(d, tabId).mutation = { kind: 'running' }
      },
      /**
       * Record why one row mutation failed; the tree keeps it until the next
       * gesture or a dismissal.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param failure - the settled Remote failure.
       */
      mutationFailed: (d, tabId: TabId, failure: RemoteFailure) => {
        bucket(d, tabId).mutation = { kind: 'failed', failure }
      },
      /**
       * Clear the row mutation's record, for one that finished or a dismissal.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       */
      mutationCleared: (d, tabId: TabId) => {
        bucket(d, tabId).mutation = { kind: 'idle' }
      },
      /**
       * Drop every loaded level, keeping what is expanded.
       *
       * This is the reload gesture's first half: the expanded set says which
       * levels to fetch again.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       */
      reset: (d, tabId: TabId) => {
        bucket(d, tabId).levels = {}
      },
      /**
       * Forget one tab's tree, for a tab record that is gone.
       * @param d - draft state.
       * @param tabId - the tab that went away.
       */
      forget: (d, tabId: TabId) => {
        d.byTab = Object.fromEntries(Object.entries(d.byTab).filter(([id]) => id !== tabId))
      },
      /**
       * Seed one pane's navigator tree at its workspace root, with the root expanded.
       * @param d - draft state.
       * @param paneId - the pane being drawn.
       * @param root - absolute path of the workspace root.
       */
      navigatorStart: (d, paneId: PaneId, root: string) => {
        navigatorOf(d, paneId).tree = { root, levels: {}, expanded: [root], scrollTop: 0 }
      },
      /**
       * Mark one directory of a pane's navigator as being listed.
       * @param d - draft state.
       * @param paneId - the pane being drawn.
       * @param path - absolute directory path.
       */
      navigatorLoading: (d, paneId: PaneId, path: string) => {
        navigatorTree(d, paneId).levels[path] = { kind: 'loading' }
      },
      /**
       * Record one directory's contents in a pane's navigator.
       * @param d - draft state.
       * @param paneId - the pane being drawn.
       * @param path - absolute directory path.
       * @param level - the listing to show under it.
       */
      navigatorLoaded: (d, paneId: PaneId, path: string, level: DirLevel) => {
        navigatorTree(d, paneId).levels[path] = { kind: 'ready', level }
      },
      /**
       * Record why a directory of a pane's navigator could not be listed.
       * @param d - draft state.
       * @param paneId - the pane being drawn.
       * @param path - absolute directory path.
       * @param failure - the settled Remote failure.
       */
      navigatorFailed: (d, paneId: PaneId, path: string, failure: RemoteFailure) => {
        navigatorTree(d, paneId).levels[path] = { kind: 'failed', failure }
      },
      /**
       * Open a collapsed directory of a pane's navigator, or collapse an open one.
       * @param d - draft state.
       * @param paneId - the pane being drawn.
       * @param path - absolute directory path.
       */
      navigatorToggled: (d, paneId: PaneId, path: string) => {
        const tree = navigatorTree(d, paneId)
        const at = tree.expanded.indexOf(path)
        if (at >= 0) tree.expanded.splice(at, 1)
        else tree.expanded.push(path)
      },
      /**
       * Show or hide one pane's navigator; the choice is the pane's, not the tab's.
       * @param d - draft state.
       * @param paneId - the pane being drawn.
       * @param open - whether the navigator is shown.
       */
      navigatorShown: (d, paneId: PaneId, open: boolean) => {
        navigatorOf(d, paneId).open = open
      },
      /**
       * Record where one pane's navigator body is scrolled to.
       * @param d - draft state.
       * @param paneId - the pane being drawn.
       * @param scrollTop - the body's scroll offset, in px.
       */
      navigatorScrolled: (d, paneId: PaneId, scrollTop: number) => {
        navigatorTree(d, paneId).scrollTop = scrollTop
      },
      /**
       * Forget one pane's navigator and tree, for a pane that went away.
       * @param d - draft state.
       * @param paneId - the pane whose records go.
       */
      navigatorForget: (d, paneId: PaneId) => {
        d.navigators = Object.fromEntries(Object.entries(d.navigators).filter(([id]) => id !== paneId))
      },
      /**
       * Start one tab's editor at a fresh read, dropping any draft and conflict.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       */
      editRead: (d, tabId: TabId) => {
        // `loadSeq` survives the reset: it must only ever climb, so a reload
        // after a first load still reads as a new surface to mount.
        const previous = d.edits[tabId]
        d.edits[tabId] = {
          ...freshEdit(),
          // `answered` survives like `loadSeq`: a navigation is answered once
          // per revision, however many times the surface rebuilds.
          loadSeq: previous?.loadSeq ?? 0,
          answered: previous?.answered ?? 0,
        }
      },
      /**
       * Record a whole file as read, becoming the editor's clean content.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param text - the file's whole text.
       * @param version - the freshness token the read reported.
       */
      editLoaded: (d, tabId: TabId, text: string, version: string) => {
        const edit = editBucket(d, tabId)
        edit.phase = { kind: 'ready' }
        edit.text = text
        edit.version = version
        edit.loadSeq += 1
      },
      /**
       * Record why the file could not be read.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param failure - the settled Remote failure.
       */
      editFailed: (d, tabId: TabId, failure: RemoteFailure) => {
        editBucket(d, tabId).phase = { kind: 'failed', failure }
      },
      /**
       * Record the editor document: the tab is dirty until a save or a load
       * lands, and the draft is what a remount restores.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param text - the editor document.
       */
      editDraft: (d, tabId: TabId, text: string) => {
        const edit = editBucket(d, tabId)
        edit.dirty = true
        edit.draft = text
        edit.saveState = 'idle'
        edit.saveFailure = undefined
      },
      /**
       * Mark one save as in flight.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       */
      editSaving: (d, tabId: TabId) => {
        const edit = editBucket(d, tabId)
        edit.saving = true
        edit.saveState = 'idle'
        edit.saveFailure = undefined
      },
      /**
       * Record a saved file: the written text is the new clean content, and the
       * save's version is what the next save writes against.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param text - the text the save wrote.
       * @param version - the freshness token the save produced.
       */
      editSaved: (d, tabId: TabId, text: string, version: string) => {
        const edit = editBucket(d, tabId)
        edit.saving = false
        edit.saveState = 'saved'
        edit.text = text
        edit.version = version
        edit.dirty = false
        edit.draft = undefined
        edit.conflict = false
      },
      /**
       * Record why a save failed. The stale refusal keeps the draft intact and
       * raises the conflict: the disk holds a different version, and the reader
       * chooses between them.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param failure - the settled Remote failure.
       */
      editSaveFailed: (d, tabId: TabId, failure: RemoteFailure) => {
        const edit = editBucket(d, tabId)
        edit.saving = false
        edit.saveState = 'failed'
        edit.saveFailure = failure
        edit.conflict = isStale(failure)
      },
      /**
       * Set whether the editor wraps lines.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param wrap - whether lines wrap.
       */
      editWrap: (d, tabId: TabId, wrap: boolean) => {
        editBucket(d, tabId).wrap = wrap
      },
      /**
       * Record the navigation revision whose line target the body landed on,
      * so one revision is answered once however often the effect re-runs.
       * @param d - draft state.
       * @param tabId - the tab being drawn.
       * @param revision - the answered navigation revision.
       */
      editAnswered: (d, tabId: TabId, revision: number) => {
        editBucket(d, tabId).answered = revision
      },
      /**
       * Forget one tab's editor, for a tab record that is gone.
       * @param d - draft state.
       * @param tabId - the tab that went away.
       */
      editForget: (d, tabId: TabId) => {
        d.edits = Object.fromEntries(Object.entries(d.edits).filter(([id]) => id !== tabId))
      },
    },
  })
}
