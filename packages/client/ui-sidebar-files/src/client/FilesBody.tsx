/**
 * The `files` page's body: the session's workspace root, listed one level at
 * a time. The tree itself is `FileTree.tsx`, shared with the `file` editor's
 * side pane; this component adds the header row, the filename search beside
 * it, and the no-workspace case.
 *
 * The header row is the text preview's: the root's path, directories greyed
 * and the last segment in full ink, then the one control at its end, reload,
 * which drops every listed level and asks again for the expanded ones.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { IconRefreshOutlineRegular, IconSettingsOutlineRegular, Menu } from '@qilin-agent/client-ui-primitives'
import type { MenuEntry } from '@qilin-agent/client-ui-primitives'
import { fileAddressFor, pathPartsOf } from '@qilin-agent/util-workspace-path'
import { FileSearchBox, FileSearchResults, FileSearchSettings } from './FileSearch.tsx'
import { FileTree } from './FileTree.tsx'
import { openFileRow } from './file-preview.ts'
import type { FilesHostsInjected, FilesInjected, WorkspaceSearchFilters } from './face.ts'
import type { PropsLocale, PropsRenderSlots, PropsRuntime, PropsStore } from '@qilin-agent/client-ui-slots'
import type {} from './locales.ts'
import type { createFilesStore } from './store.ts'
import css from './FilesBody.module.css'
import { UploadOverlay } from './UploadOverlay.tsx'

/** The body's composed props: the tab it draws, its store, its face, and its copy. */
export type FilesBodyProps =
  & PropsRuntime<'sidebar.right.pane.tab'>
  & PropsStore<ReturnType<typeof createFilesStore>>
  & FilesInjected
  & PropsLocale<'sidebarFiles'>
  & PropsRenderSlots<'sidebar.right.tab.files.actions'>
  & { readonly hosts?: FilesHostsInjected }

/* jscpd:ignore-start -- the header row is the document preview's (ui-sidebar-documentpreview
   TextPreview `usePathClipped`), copied because a plugin bundle shares runtime code
   only through the platform modules. TODO: once the artifact and slot surfaces
   settle, one copy in ui-primitives could serve every pane header. */
/**
 * Keep the path row's `data-files-path-clipped` current: set while the path's
 * text is wider than its box, so the stylesheet fades the clipped start. Read
 * after each commit that can change the path or mount the header, and whenever
 * either box resizes; written to the DOM directly because it changes only how
 * the stylesheet fades what is already rendered.
 */
function usePathClipped(
  box: RefObject<HTMLDivElement | null>,
  text: RefObject<HTMLSpanElement | null>,
  path: string | undefined,
): void {
  useLayoutEffect(() => {
    const outer = box.current
    const inner = text.current
    if (outer === null || inner === null) return undefined
    const apply = (): void => {
      if (inner.offsetWidth > outer.clientWidth) outer.dataset.filesPathClipped = ''
      else delete outer.dataset.filesPathClipped
    }
    apply()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(apply)
    observer?.observe(outer)
    observer?.observe(inner)
    return () => { observer?.disconnect() }
  }, [box, text, path])
}
/* jscpd:ignore-end */

/** The file tree's body: the workspace root and whatever the reader has opened under it. */
export function FilesBody({
  useTabInfo, sessionId, useSessions, useStore, actions, start, load, toggle, search, createEntry, renameEntry,
  removeEntry, hosts, t, renderSlot,
}: FilesBodyProps): ReactNode {
  const { tab } = useTabInfo()
  const { signal, actions: tabActions } = tab
  // Declared before any early return: the body renders once without a working
  // directory or a seeded bucket, and a hook after those returns would change
  // the hook order on the next render.
  const [viewMenu, setViewMenu] = useState(false)
  const [searchSettings, setSearchSettings] = useState(false)
  const cwd = useSessions(sessions => sessions.byId[sessionId]?.cwd)
  const state = useStore(store => store.byTab[tab.id])
  const hostsState = useStore(store => store.hosts)
  // Discover the Session's file hosts and its current binding once per mount.
  useEffect(() => { hosts?.load(signal) }, [hosts, signal])
  const pathRef = useRef<HTMLDivElement>(null)
  const pathTextRef = useRef<HTMLSpanElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const scrollTopRef = useRef(0)
  usePathClipped(pathRef, pathTextRef, state?.root)
  // Come back where the reader was: loaded levels outlive the body in the
  // store, so a remounted tree lays out at its full height before this runs
  // and the stored offset re-lands exactly. A fresh tree stores 0.
  const seeded = state !== undefined
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (seeded && body !== null) {
      body.scrollTop = state.scrollTop
      scrollTopRef.current = body.scrollTop
    }
  }, [seeded])
  // Scrolling only moves the ref; the store hears about it once, on unmount,
  // so a scroll neither re-renders the tree nor writes after the owner's
  // abort has forgotten the bucket.
  useEffect(() => () => {
    if (seeded && !signal.aborted) actions.scrolled(tab.id, scrollTopRef.current)
  }, [seeded, signal, tab.id, actions])
  useEffect(() => {
    // A bucket gone because the record aborted must not be re-seeded by a
    // component that has not unmounted yet.
    if (state !== undefined || cwd === undefined || signal.aborted) return
    start(tab.id, cwd, signal)
  }, [state, cwd, tab.id, signal, start])

  if (cwd === undefined) {
    return (
      <div className={css.status} data-files-state="no-workspace">
        <p className={css.statusLine}>{t('noWorkspace')}</p>
      </div>
    )
  }
  if (state === undefined) return null
  // Reload drops every level and asks again for the expanded ones; a collapsed
  // level is fetched again the next time it opens.
  const reload = (): void => {
    actions.reset(tab.id)
    for (const path of state.expanded) load(tab.id, path, signal)
  }
  const { directory, name } = pathPartsOf(state.root)
  const uploaded = (): void => {
    actions.reset(tab.id)
    load(tab.id, state.root, signal)
    for (const path of state.expanded) load(tab.id, path, signal)
  }
  // A standing query takes the body: the matches describe the whole workspace,
  // so the open levels underneath have nothing to add. The box's own state
  // carries the query, which is why a blank box — not an empty result — is what
  // brings the tree back.
  const searching = state.search.query.trim() !== ''
  // View options drop entry kinds from every level; the menu reports the
  // current hidden set, so a checked row reads as "these are hidden now".
  const viewItems: readonly MenuEntry[] = [
    { id: 'hide-dotfiles', label: t('hideDotfiles') },
    { id: 'hide-node-modules', label: t('hideNodeModules') },
  ]
  const hiddenIds = [
    ...(state.hidden.dotfiles ? ['hide-dotfiles'] : []),
    ...(state.hidden.nodeModules ? ['hide-node-modules'] : []),
  ]
  const searchFilters = (
    mode = state.searchMode,
    hidden = state.hidden,
    excludes = state.searchExcludes,
  ): WorkspaceSearchFilters => ({
    mode,
    extraExcludedDirectories: excludes,
    hidden: { dotfiles: hidden.dotfiles, nodeModules: hidden.nodeModules },
  })
  const research = (filters: WorkspaceSearchFilters): void => {
    if (state.search.query.trim() === '') return
    search(tab.id, state.search.query, filters, signal)
  }
  const toggleHidden = (kind: 'dotfiles' | 'nodeModules'): void => {
    actions.toggleHidden(tab.id, kind)
    research(searchFilters(state.searchMode, { ...state.hidden, [kind]: !state.hidden[kind] }))
  }
  const changeMode = (mode: 'name' | 'path'): void => {
    actions.searchModeChanged(tab.id, mode)
    research(searchFilters(mode))
  }
  const addExclude = (name: string): void => {
    const trimmed = name.trim()
    if (trimmed === '' || state.searchExcludes.includes(trimmed)) return
    actions.searchExcludeAdded(tab.id, trimmed)
    research(searchFilters(state.searchMode, state.hidden, [...state.searchExcludes, trimmed]))
  }
  const removeExclude = (name: string): void => {
    actions.searchExcludeRemoved(tab.id, name)
    research(searchFilters(state.searchMode, state.hidden, state.searchExcludes.filter(entry => entry !== name)))
  }
  const toggleView = (id: string): void => {
    setViewMenu(false)
    // The menu offers exactly these two ids.
    if (id === 'hide-dotfiles') toggleHidden('dotfiles')
    else toggleHidden('nodeModules')
  }
  const openResult = (path: string): void => {
    openFileRow(tabActions, fileAddressFor(sessionId, state.root, path, hostsState.selected), path)
  }
  const hostOptions = hostsState.choices.filter(choice => choice.hostId !== undefined)
  const selectHost = (value: string): void => {
    const hostId = value === '' ? undefined : value
    hosts?.select(hostId)
    actions.reset(tab.id)
    start(tab.id, cwd, new AbortController().signal)
  }
  const hostChooser = hosts !== undefined && hostOptions.length > 0
    ? (
      <label>
        <span>{t('host.label')}</span>
        <select
          aria-label={t('host.label')}
          value={hostsState.selected ?? ''}
          onChange={(event) => { selectHost(event.target.value) }}
        >
          <option value="">
            {t('host.local')}
          </option>
          {hostOptions.map(choice => (
            <option key={choice.hostId} value={choice.hostId}>
              {choice.hostId}
            </option>
          ))}
        </select>
      </label>
    )
    : null
  return (
    <UploadOverlay sessionId={sessionId} root={state.root} onUploaded={uploaded} t={t}>
      {hostChooser}
      <div className={css.root} data-files-state="tree" data-files-root={state.root}>
        {/* jscpd:ignore-start -- the text preview's header row; see `usePathClipped`. */}
        <div className={css.header}>
          <div ref={pathRef} className={css.path} title={state.root} data-files-path>
            <span ref={pathTextRef} className={css.pathText}>
              {directory !== '' && <span className={css.pathDirectory}>{directory}</span>}
              <span className={css.pathName}>{name}</span>
            </span>
          </div>
          <button
            type="button"
            className={css.tool}
            aria-label={t('reload')}
            title={t('reload')}
            data-files-reload
            onClick={reload}
          >
            <IconRefreshOutlineRegular />
          </button>
          <Menu
            open={viewMenu}
            anchor={(
              <button
                type="button"
                className={css.tool}
                aria-label={t('viewOptions')}
                title={t('viewOptions')}
                aria-haspopup="menu"
                aria-expanded={viewMenu}
                data-files-view-options
                onClick={() => { setViewMenu(open => !open) }}
              >
                <IconSettingsOutlineRegular />
              </button>
            )}
            items={viewItems}
            selectedIds={hiddenIds}
            align="end"
            onSelect={toggleView}
            onClose={() => { setViewMenu(false) }}
          />
          {renderSlot('sidebar.right.tab.files.actions', {
            absolutePath: state.root,
          })}
        </div>
        {/* jscpd:ignore-end */}
        <FileSearchBox
          query={state.search.query}
          mode={state.searchMode}
          onQuery={(query) => {
            actions.searchTyped(tab.id, query)
            search(tab.id, query, searchFilters(), signal)
          }}
          onClear={() => {
            actions.searchCleared(tab.id)
            search(tab.id, '', searchFilters(), signal)
          }}
          onMode={changeMode}
          settingsOpen={searchSettings}
          onSettingsToggle={() => { setSearchSettings(open => !open) }}
          settings={searchSettings
            ? (
              <FileSearchSettings
                excludes={state.searchExcludes}
                hidden={state.hidden}
                onToggleHidden={toggleHidden}
                onAddExclude={addExclude}
                onRemoveExclude={removeExclude}
                onClose={() => { setSearchSettings(false) }}
                t={t}
              />
            )
            : undefined}
          t={t}
        />
        <div
          ref={bodyRef}
          className={css.body}
          data-files-body
          onScroll={(event) => { scrollTopRef.current = event.currentTarget.scrollTop }}
        >
          {searching
            ? (
              <ul className={css.level} data-files-search-results>
                <FileSearchResults state={state.search} onOpen={openResult} t={t} />
              </ul>
            )
            : (
              <FileTree
                state={state}
                onToggle={(path) => { toggle(tab.id, path, state.levels[path] !== undefined, signal) }}
                // Every row is under the tree's root, so its address is
                // session-relative; renderable documents open on the preview
                // viewer, everything else takes the ranked claim.
                onOpen={(path) => {
                  openFileRow(tabActions, fileAddressFor(sessionId, state.root, path, hostsState.selected), path)
                }}
                onCreate={(directory, name, kind) => { createEntry(tab.id, directory, name, kind, signal) }}
                onRename={(path, name) => { renameEntry(tab.id, path, name, state.root, signal) }}
                onDelete={(path, kind) => { removeEntry(tab.id, path, kind, state.root, signal) }}
                mutation={state.mutation}
                onDismissMutation={() => { actions.mutationCleared(tab.id) }}
                t={t}
              />
            )}
        </div>
      </div>
    </UploadOverlay>
  )
}
