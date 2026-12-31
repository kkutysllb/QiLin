/**
 * The tree's asynchronous half: listing directories into the store, and the
 * row mutations that change what a directory holds.
 *
 * The component never awaits anything. It calls `start` / `load` / `toggle` /
 * `search` / `createEntry` / `renameEntry` / `removeEntry`, and this face
 * performs the work and writes the outcome through the store's own actions —
 * the Slot-standard `inject` shape, so the session id is resolved by the
 * framework and the write set stays the store's.
 *
 * The listing itself is bound here to the Client Remote face: the tree keys
 * every level by absolute path and hands the endpoint that same absolute path;
 * the endpoint answers with the directory's workspace-relative path as well,
 * which the tree has no use for and drops. The mutations are bound the same
 * way, and their successful settlement re-lists the directory that held the
 * entry and reconciles the tabs open on the touched path.
 *
 * One level has one listing in force, and one tab has one mutation in force:
 * asking for a level again — the reload gesture, a directory reopened after a
 * reset — retires the listing still in flight for it, and a newer gesture
 * retires the mutation still out, whose settlement then writes nothing.
 * Cleanup rides the owner's `signal`: a request is not made for a record that
 * already ended, and when the record goes away the bucket and the tab's
 * listing bookkeeping are forgotten, so no later settlement writes to it.
 */
import type { ClientRemote, RemoteResult } from '@qilin-agent/api-remotes/client'
import type { BoundActions } from '@qilin-agent/client-store'
import type { PaneId, TabId } from '@qilin-agent/client-ui-dockkit'
import type { WorkspaceFileNameSearch, WorkspaceFileNameSearchRequest } from '@qilin-agent/api-workspace-files/types'
import type { SessionId } from '@qilin-agent/session/types'
import { joinEntryPath, parentDirectoryOf } from './file-mutations.ts'
import type { EntryKind, TabReconcile, WorkspaceFileMutations } from './file-mutations.ts'
import type { DirLevel, createFilesStore } from './store.ts'

/**
 * One directory listing, bound to a Remote face.
 *
 * The session travels with the call because the endpoint resolves the workspace
 * root from it: the same path means different directories in different sessions.
 * A Remote call does not reject — the result carries the failure.
 */
export type ListWorkspaceDirectory = (
  sessionId: SessionId,
  path: string,
  signal: AbortSignal,
) => Promise<RemoteResult<DirLevel>>

/** The search's walk filters, as the box's settings hold them. */
export type WorkspaceSearchFilters = Pick<WorkspaceFileNameSearchRequest, 'mode' | 'extraExcludedDirectories' | 'hidden'>

/**
 * One filename search, bound to a Remote face.
 *
 * The request carries the query, the text it matches, and the walk's filters;
 * the answer is workspace-relative paths below the same root the listing is
 * rooted at.
 */
export type SearchWorkspaceFileNames = (
  sessionId: SessionId,
  request: WorkspaceFileNameSearchRequest,
  signal: AbortSignal,
) => Promise<RemoteResult<WorkspaceFileNameSearch>>

/**
 * The slice of the Client Remote face this package calls: the `workspaceFiles`
 * namespace's `list` and `searchNames`, exactly as the Host's generated client
 * declares them.
 */
export type WorkspaceFilesTreeRemote = {
  readonly workspaceFiles: Pick<ClientRemote['workspaceFiles'], 'list' | 'searchNames'>
}

/**
 * Bind the listing to one Remote face, keeping only what the tree stores.
 * @param remote - the Client Remote face carrying the `workspaceFiles` namespace's `list`.
 * @param currentHost - resolves the active execution host id, or undefined for the local host.
 * @returns the listing the tree's face performs.
 */
export function createList(
  remote: { readonly workspaceFiles: Pick<ClientRemote['workspaceFiles'], 'list'> },
  currentHost: () => string | undefined = () => undefined,
): ListWorkspaceDirectory {
  return async (sessionId, path, signal) => {
    const hostId = currentHost()
    const location = hostId === undefined ? { path } : { path, hostId }
    const result = await remote.workspaceFiles.list(sessionId, location, signal)
    if (!result.ok) return result
    return { ok: true, value: { entries: result.value.entries, truncated: result.value.truncated } }
  }
}

/**
 * How long the box settles before a query reaches the Host. Keystrokes that
 * arrive inside the window replace the pending query instead of asking the
 * Host for a prefix nobody wants finished.
 */
export const SEARCH_SETTLE_MS = 200

/**
 * Bind the filename search to one Remote face, dropping the entries this
 * package does not draw.
 * @param remote - the Client Remote face carrying the `workspaceFiles` namespace's `searchNames`.
 * @param currentHost - resolves the active execution host id, or undefined for the local host.
 * @returns the search the tree's face performs.
 */
export function createSearch(
  remote: { readonly workspaceFiles: Pick<ClientRemote['workspaceFiles'], 'searchNames'> },
  currentHost: () => string | undefined = () => undefined,
): SearchWorkspaceFileNames {
  return (sessionId, request, signal) => {
    const hostId = currentHost()
    const location = hostId === undefined ? { path: '' } : { path: '', hostId }
    return remote.workspaceFiles.searchNames(sessionId, location, request, signal)
  }
}

/**
 * The file-host chooser's injected face: discovery and binding over
 * `ctx.remote.fileHosts`.
 */
export interface FilesHostsInjected {
  /**
   * Load the host choices and the Session's current binding into the store.
   * @param signal - the tab record's lifetime.
   */
  readonly load: (signal: AbortSignal) => void
  /**
   * Bind the Session to one execution host, or unbind it back to the local
   * filesystem, and clear the tree so it re-reads the chosen host's roots.
   * @param hostId - the host to target; undefined keeps the local filesystem.
   */
  readonly select: (hostId: string | undefined) => void
}

/**
 * The tree's injected business face, as the body receives it.
 */
export interface FilesInjected {
  /**
   * Seed this tab's tree and list its root.
   * @param tabId - the tab being drawn.
   * @param root - absolute path of the workspace root.
   * @param signal - the tab record's lifetime.
   */
  readonly start: (tabId: TabId, root: string, signal: AbortSignal) => void
  /**
   * List one directory into the store.
   * @param tabId - the tab being drawn.
   * @param path - absolute directory path.
   * @param signal - the tab record's lifetime.
   */
  readonly load: (tabId: TabId, path: string, signal: AbortSignal) => void
  /**
   * Open or collapse one directory, listing it the first time it opens.
   * @param tabId - the tab being drawn.
   * @param path - absolute directory path.
   * @param loaded - whether this level already has state.
   * @param signal - the tab record's lifetime.
   */
  readonly toggle: (tabId: TabId, path: string, loaded: boolean, signal: AbortSignal) => void
  /**
   * Ask for the files whose names contain one query, after the box settles.
   * @param tabId - the tab being drawn.
   * @param query - the box's text, exactly as typed; blank asks nothing.
   * @param signal - the tab record's lifetime.
   */
  readonly search: (tabId: TabId, query: string, filters: WorkspaceSearchFilters, signal: AbortSignal) => void
  /**
   * Create one empty file or one directory inside a listed directory.
   * @param tabId - the tab being drawn.
   * @param directory - absolute path of the directory to create the entry in.
   * @param name - the entry name, already normalized by the caller.
   * @param kind - whether to write an empty file or make a directory.
   * @param signal - the tab record's lifetime.
   */
  readonly createEntry: (
    tabId: TabId,
    directory: string,
    name: string,
    kind: EntryKind,
    signal: AbortSignal,
  ) => void
  /**
   * Rename one entry in place, keeping it in its own directory.
   * @param tabId - the tab being drawn.
   * @param path - absolute path of the entry to rename.
   * @param name - the entry name, already normalized by the caller.
   * @param root - absolute workspace root, which the tabs' addresses are relative to.
   * @param signal - the tab record's lifetime.
   */
  readonly renameEntry: (tabId: TabId, path: string, name: string, root: string, signal: AbortSignal) => void
  /**
   * Delete one entry; a directory goes with everything inside it.
   * @param tabId - the tab being drawn.
   * @param path - absolute path of the entry to delete.
   * @param kind - whether the entry is a directory, which decides `recursive`.
   * @param root - absolute workspace root, which the tabs' addresses are relative to.
   * @param signal - the tab record's lifetime.
   */
  readonly removeEntry: (tabId: TabId, path: string, kind: EntryKind, root: string, signal: AbortSignal) => void
}

/**
 * The navigator's injected face, as a preview pane's navigator receives it.
 * Every method names the pane it draws; a pane's tree outlives the tab that
 * first showed it, because the navigator is the pane's, not the tab's.
 */
export interface FilesNavigatorInjected {
  /**
   * Keep one pane's navigator alive while this viewer draws it.
   * @param paneId - the pane being drawn.
   * @param signal - the drawing record's lifetime; the last holder's end forgets the pane's tree.
   */
  readonly attach: (paneId: PaneId, signal: AbortSignal) => void
  /**
   * Seed one pane's navigator at its workspace root and list the root.
   * @param paneId - the pane being drawn.
   * @param root - absolute path of the workspace root.
   * @param signal - the drawing record's lifetime.
   */
  readonly start: (paneId: PaneId, root: string, signal: AbortSignal) => void
  /**
   * List one directory into a pane's navigator.
   * @param paneId - the pane being drawn.
   * @param path - absolute directory path.
   * @param signal - the drawing record's lifetime.
   */
  readonly load: (paneId: PaneId, path: string, signal: AbortSignal) => void
  /**
   * Open or collapse one directory of a pane's navigator, listing it the first time it opens.
   * @param paneId - the pane being drawn.
   * @param path - absolute directory path.
   * @param loaded - whether this level already has state.
   * @param signal - the drawing record's lifetime.
   */
  readonly toggle: (paneId: PaneId, path: string, loaded: boolean, signal: AbortSignal) => void
  /**
   * Show or hide one pane's navigator.
   * @param paneId - the pane being drawn.
   * @param open - whether the navigator is shown.
   */
  readonly shown: (paneId: PaneId, open: boolean) => void
  /**
   * Record where one pane's navigator body is scrolled to.
   * @param paneId - the pane being drawn.
   * @param scrollTop - the body's scroll offset, in px.
   */
  readonly scrolled: (paneId: PaneId, scrollTop: number) => void
}

/**
 * Bind the navigator's face to one directory listing.
 * @param list - the bound `workspaceFiles.list` call.
 * @returns the Slot `inject` factory: session and bound actions in, face out.
 */
export function navigatorFace(
  list: ListWorkspaceDirectory,
): (sessionId: SessionId, actions: BoundActions<ReturnType<typeof createFilesStore>>) => FilesNavigatorInjected {
  return (sessionId: SessionId, actions: BoundActions<ReturnType<typeof createFilesStore>>): FilesNavigatorInjected => {
    /** Per pane, per absolute path: the listing generation a settlement must match; the latest request wins. */
    const generations = new Map<PaneId, Map<string, number>>()
    /** Per pane, how many live drawings hold its tree: one counter shared by its attachments. */
    const holders = new Map<PaneId, { count: number }>()
    const nextGeneration = (paneId: PaneId, path: string): number => {
      const byPath = generations.get(paneId) ?? new Map<string, number>()
      generations.set(paneId, byPath)
      const generation = (byPath.get(path) ?? 0) + 1
      byPath.set(path, generation)
      return generation
    }
    const load = (paneId: PaneId, path: string, signal: AbortSignal): void => {
      if (signal.aborted) return
      const generation = nextGeneration(paneId, path)
      actions.navigatorLoading(paneId, path)
      void list(sessionId, path, signal).then((result) => {
        // A newer listing of this level was asked for since, or the pane's
        // record is gone and its bookkeeping with it: nothing left to write.
        if (generations.get(paneId)?.get(path) !== generation) return
        if (result.ok) actions.navigatorLoaded(paneId, path, result.value)
        else actions.navigatorFailed(paneId, path, result.error)
      })
    }
    return {
      attach(paneId, signal) {
        if (signal.aborted) return
        // The counter object, not the map entry, is what this attachment owns:
        // another drawing's abort cannot take this one's count away, so the
        // listener needs no missing-entry default.
        const holder = holders.get(paneId) ?? { count: 0 }
        holders.set(paneId, holder)
        holder.count += 1
        signal.addEventListener('abort', () => {
          holder.count -= 1
          if (holder.count > 0) return
          holders.delete(paneId)
          generations.delete(paneId)
          actions.navigatorForget(paneId)
        }, { once: true })
      },
      start(paneId, root, signal) {
        if (signal.aborted) return
        actions.navigatorStart(paneId, root)
        load(paneId, root, signal)
      },
      load,
      toggle(paneId, path, loaded, signal) {
        actions.navigatorToggled(paneId, path)
        if (!loaded) load(paneId, path, signal)
      },
      shown(paneId, open) {
        actions.navigatorShown(paneId, open)
      },
      scrolled(paneId, scrollTop) {
        actions.navigatorScrolled(paneId, scrollTop)
      },
    }
  }
}

/**
 * Bind the tree's face to one directory listing, one filename search, and the
 * row mutations.
 * @param list - the bound `workspaceFiles.list` call.
 * @param searchNames - the bound `workspaceFiles.searchNames` call.
 * @param mutations - the bound create, move, and remove calls.
 * @param reconcile - how a touched path is settled against the open tabs.
 * @returns the Slot `inject` factory: session and bound actions in, face out.
 */
export function filesFace(
  list: ListWorkspaceDirectory,
  searchNames: SearchWorkspaceFileNames,
  mutations: WorkspaceFileMutations,
  reconcile: TabReconcile,
): (sessionId: SessionId, actions: BoundActions<ReturnType<typeof createFilesStore>>) => FilesInjected {
  return (
    sessionId: SessionId,
    actions: BoundActions<ReturnType<typeof createFilesStore>>,
  ): FilesInjected => {
    /** Per tab, per absolute path: the listing generation a settlement must match; the latest request wins. */
    const generations = new Map<TabId, Map<string, number>>()
    const nextGeneration = (tabId: TabId, path: string): number => {
      const byPath = generations.get(tabId) ?? new Map<string, number>()
      generations.set(tabId, byPath)
      const generation = (byPath.get(path) ?? 0) + 1
      byPath.set(path, generation)
      return generation
    }
    const load = (tabId: TabId, path: string, signal: AbortSignal): void => {
      if (signal.aborted) return
      const generation = nextGeneration(tabId, path)
      actions.loading(tabId, path)
      void list(sessionId, path, signal).then((result) => {
        // A newer listing of this level was asked for since, or the record is
        // gone and its bookkeeping with it: nothing left for this one to write.
        if (generations.get(tabId)?.get(path) !== generation) return
        if (result.ok) actions.loaded(tabId, path, result.value)
        else actions.failed(tabId, path, result.error)
      })
    }
    /**
     * Per tab, the settled-query generation an answer must match: the newest
     * text wins, and an answer for replaced text is dropped rather than shown.
     */
    const queryGenerations = new Map<TabId, number>()
    /** Per tab, the settle timer still waiting to ask the Host. */
    const settling = new Map<TabId, ReturnType<typeof setTimeout>>()
    const searchQuery = (tabId: TabId, query: string, filters: WorkspaceSearchFilters, signal: AbortSignal): void => {
      if (signal.aborted) return
      const generation = (queryGenerations.get(tabId) ?? 0) + 1
      queryGenerations.set(tabId, generation)
      const waiting = settling.get(tabId)
      if (waiting !== undefined) clearTimeout(waiting)
      const needle = query.trim()
      if (needle === '') {
        settling.delete(tabId)
        actions.searchCleared(tabId)
        return
      }
      settling.set(tabId, setTimeout(() => {
        settling.delete(tabId)
        // The map holds only the newest timer, so every later query and the
        // record's own abort clear this one before it can observe a newer
        // generation; the guard is insurance, not a reachable outcome.
        /* v8 ignore next -- a superseded timer is always cleared before it fires. */
        if (queryGenerations.get(tabId) !== generation) return
        actions.searchRunning(tabId, query)
        void searchNames(sessionId, { query: needle, ...filters }, signal).then((result) => {
          if (queryGenerations.get(tabId) !== generation) return
          if (result.ok) actions.searchSettled(tabId, query, result.value.matches, result.value.truncated)
          else actions.searchFailed(tabId, query, result.error)
        })
      }, SEARCH_SETTLE_MS))
    }
    /**
     * Per tab, the mutation generation a settlement must match: the newest
     * gesture wins, and an answer for a replaced one is dropped rather than
     * written or re-listed.
     */
    const mutationGenerations = new Map<TabId, number>()
    const mutate = (
      tabId: TabId,
      signal: AbortSignal,
      call: () => Promise<RemoteResult<unknown>>,
      settle: () => void,
    ): void => {
      if (signal.aborted) return
      const generation = (mutationGenerations.get(tabId) ?? 0) + 1
      mutationGenerations.set(tabId, generation)
      actions.mutationStarted(tabId)
      void call().then((result) => {
        // A newer gesture was asked for since, or the record is gone and its
        // bookkeeping with it: nothing left for this one to write or reload.
        if (signal.aborted || mutationGenerations.get(tabId) !== generation) return
        if (!result.ok) {
          actions.mutationFailed(tabId, result.error)
          return
        }
        actions.mutationCleared(tabId)
        settle()
      })
    }
    return {
      start(tabId, root, signal) {
        actions.start(tabId, root)
        signal.addEventListener('abort', () => {
          const waiting = settling.get(tabId)
          if (waiting !== undefined) clearTimeout(waiting)
          settling.delete(tabId)
          queryGenerations.delete(tabId)
          generations.delete(tabId)
          mutationGenerations.delete(tabId)
          actions.forget(tabId)
        }, { once: true })
        load(tabId, root, signal)
      },
      load,
      toggle(tabId, path, loaded, signal) {
        actions.toggled(tabId, path)
        if (!loaded) load(tabId, path, signal)
      },
      search(tabId, query, filters, signal) {
        searchQuery(tabId, query, filters, signal)
      },
      createEntry(tabId, directory, name, kind, signal) {
        const path = joinEntryPath(directory, name)
        mutate(
          tabId,
          signal,
          () => kind === 'file'
            ? mutations.createFile(sessionId, path, signal)
            : mutations.createDirectory(sessionId, path, signal),
          () => { load(tabId, directory, signal) },
        )
      },
      renameEntry(tabId, path, name, root, signal) {
        // A rename keeps the entry in its directory, so a path naming no
        // directory is a caller that never had a row to act on.
        const directory = parentDirectoryOf(path)
        if (directory === '') throw new Error(`ui-sidebar-files: "${path}" has no parent directory`)
        const destination = joinEntryPath(directory, name)
        mutate(
          tabId,
          signal,
          () => mutations.move(sessionId, path, destination, signal),
          () => {
            reconcile.moved(sessionId, root, path, destination)
            load(tabId, directory, signal)
          },
        )
      },
      removeEntry(tabId, path, kind, root, signal) {
        // As for a rename: a removed entry is named under a directory.
        const directory = parentDirectoryOf(path)
        if (directory === '') throw new Error(`ui-sidebar-files: "${path}" has no parent directory`)
        mutate(
          tabId,
          signal,
          () => mutations.remove(sessionId, path, kind === 'directory', signal),
          () => {
            reconcile.removed(sessionId, root, path)
            load(tabId, directory, signal)
          },
        )
      },
    }
  }
}
