/**
 * Browser half: register this package's two right-Sidebar tab types.
 *
 * The `files` page — the workspace tree as an empty-state explorer — and the
 * `file` editor workbench, which claims session file addresses with editable
 * extensions. Each type goes through the public two-stage path: the type into
 * `ctx.sidebarRightTabs`, its body into the keyed `sidebar.right.pane.tab`
 * seat and its chip title into the keyed `sidebar.right.pane.tab.title` seat,
 * all under the type's own `id`.
 *
 * The file split is this package's layering: what each type IS
 * (`definition.tsx`, `file-definition.ts`), what it keeps (`store.ts`), how it
 * lists, mutates, and saves (`face.ts`, `file-mutations.ts`, `file-face.ts`,
 * `file-pages.ts`), how it hands a
 * file to the preview viewer (`file-preview.ts`), what it draws
 * (`FilesBody.tsx`, `FilesTitle.tsx`, `FileBody.tsx`, `FileTitle.tsx`,
 * `FileTree.tsx`), the editor surface behind the adapter (`file-editor.ts`),
 * what it says (`locales.ts`), and this module, which only wires them
 * together.
 */
import type { Context as ClientContext } from '@qilin-agent/kylin'
import type { BoundActions } from '@qilin-agent/client-store'
import type { SessionId } from '@qilin-agent/session/types'
import type { ClientRemote } from '@qilin-agent/api-remotes/client'
import type {} from '@qilin-agent/api-remotes/client'
import type {} from '@qilin-agent/client-ui-renderer/client'
import type {} from '@qilin-agent/client-ui-session/client'
import type {} from '@qilin-agent/client-ui-sidebar-right/client'
import { FILES_ID, filesDefinition } from './definition.tsx'
import { FILE_ID, FILE_KIND, fileDefinition } from './file-definition.ts'
import { createList, createSearch, filesFace, navigatorFace } from './face.ts'
import { FileNavigator } from './FileNavigator.tsx'
import { NavigatorToggle } from './NavigatorToggle.tsx'
import { createMutations, createTabReconcile } from './file-mutations.ts'
import { fileEditFace } from './file-face.ts'
import { filePreviewFace } from './file-preview.ts'
import type { FilesHostsInjected, FilesInjected, FilesNavigatorInjected } from './face.ts'
import type { FileEditorInjected, WriteWorkspaceFile } from './file-face.ts'
import type { FilePreviewInjected } from './file-preview.ts'
import { createReadWhole } from './file-pages.ts'
import type { ReadWorkspaceFilePage } from './file-pages.ts'
import { FilesBody } from './FilesBody.tsx'
import { FilesTitle } from './FilesTitle.tsx'
import { FileBody } from './FileBody.tsx'
import { FileTitle } from './FileTitle.tsx'
import { en, zh } from './locales.ts'
import { UnsavedTabs, type FileDirtyInjected } from './unsaved.ts'
import { createFilesStore } from './store.ts'

declare module '@qilin-agent/client-ui-slots' {
  interface SlotMap {
    /** Workspace directory actions after the file tree's reload control. */
    'sidebar.right.tab.files.actions': {
      kind: 'list'
      scope: 'session'
      owner: {
        /** Absolute directory path displayed by the file tree. */
        readonly absolutePath: string
      }
    }
  }
}

export type { SidebarFilesKey } from './locales.ts'
export type { DirLevel, FileEditState, FilesState, FilesTabState, LevelState } from './store.ts'
export type {
  FilesHostsInjected, FilesInjected, FilesNavigatorInjected, ListWorkspaceDirectory, SearchWorkspaceFileNames, WorkspaceFilesTreeRemote,
} from './face.ts'
export type { FileNavigatorInput } from './FileNavigator.tsx'
export type { NavigatorToggleInput } from './NavigatorToggle.tsx'
export type { TreeState } from './FileTree.tsx'
export type { FilePreviewInjected } from './file-preview.ts'
export type { FilesBodyProps } from './FilesBody.tsx'

/** This package's copy namespace. */
const NS = 'sidebarFiles'

/**
 * The slice of the Client Remote face this package calls: the `workspaceFiles`
 * namespace's `write`, exactly as the Host's generated client declares it.
 */
export interface WorkspaceFilesWriteRemote {
  readonly workspaceFiles: {
    /** Save one complete UTF-8 text file. */
    write: WriteWorkspaceFile
  }
}

/**
 * Bind the write to one Remote face, keeping the call's shape.
 * @param remote - the Client Remote face carrying the `workspaceFiles` namespace.
 * @returns the write the editor's face performs.
 */
export function createWriteFile(remote: WorkspaceFilesWriteRemote): WriteWorkspaceFile {
  return (sessionId, location, text, request, signal) =>
    remote.workspaceFiles.write(sessionId, location, text, request, signal)
}

/**
 * Bind the paged read to one Remote face. The page length is the Host's
 * configured cap, so no `limit` travels; the walk starts at line 1.
 * @param remote - the Client Remote face carrying the `workspaceFiles` namespace.
 * @returns the read the whole-file walk performs.
 */
export function createReadPage(remote: {
  readonly workspaceFiles: Pick<ClientRemote['workspaceFiles'], 'read'>
}): ReadWorkspaceFilePage {
  return (sessionId, path, offset, signal) => remote.workspaceFiles.read(sessionId, { path }, { offset }, signal)
}

/**
 * Required browser services: the tab registry, the keyed seat, the Sidebar
 * controller (the preview open), the Remote carrier and its namespaces, and copy.
 */
export const inject = [
  'slots', 'locale', 'sidebarRightTabs', 'sidebarRight', 'remote', 'remote:workspaceFiles', 'remote:fileHosts',
]

/**
 * Client plugin body: register both types, their dictionaries, and each body
 * and chip title under its own id.
 * @param ctx - client root context carrying the registry, the slots, and the Remote face.
 */
export function apply(ctx: ClientContext): void {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.sidebarRightTabs.register(filesDefinition(t)), 'ui-sidebar-files: files type')
  ctx.effect(() => ctx.sidebarRightTabs.register(fileDefinition(t)), 'ui-sidebar-files: file type')
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-sidebar-files: dictionaries')
  const unsaved = new UnsavedTabs()
  ctx.effect(() => unsaved.guardPage(), 'ui-sidebar-files: leaving the page')
  ctx.effect(() => ctx.sidebarRight.registerCloseHandler(FILE_KIND, (sessionId, tab) => {
    const confirmed = unsaved.confirm(sessionId, tab.id)
    if (confirmed === undefined) return undefined
    // The prompt shows in the tab's body, which only the selected tab renders.
    if (ctx.sidebarRight.mounted.getSnapshot() === sessionId) ctx.sidebarRight.focus(tab.id)
    void confirmed.then((ok) => {
      if (!ok) return
      unsaved.discard(sessionId, tab.id)
      ctx.sidebarRight.closeIn(sessionId, tab.id)
    })
    return false
  }), 'ui-sidebar-files: closing an unsaved tab')

  // One store instance per session, shared by both seats: the editor's tree
  // pane and the files page keep their buckets apart by tab id.
  const store = createFilesStore()
  // The host the tree's operations target; the chooser writes it through the
  // fileHosts binding, and every list, search, mutation, and address reads it.
  let currentHostId: string | undefined
  const treeFace = filesFace(
    createList(ctx.remote, () => currentHostId),
    createSearch(ctx.remote, () => currentHostId),
    createMutations(ctx.remote, () => currentHostId),
    createTabReconcile(ctx.sidebarRight, () => currentHostId),
  )
  const editFace = fileEditFace(
    createReadWhole(createReadPage(ctx.remote)),
    createWriteFile(ctx.remote),
  )
  const previewFace = filePreviewFace(ctx.sidebarRight)
  // One navigator face per store instance: its listing bookkeeping and its
  // refcounted forget must survive the Factory's per-render calls.
  const navigator = navigatorFace(createList(ctx.remote, () => currentHostId))
  const navigatorFaces = new WeakMap<object, FilesNavigatorInjected>()
  const navigatorOf = (sessionId: SessionId, actions: BoundActions<ReturnType<typeof createFilesStore>>): FilesNavigatorInjected => {
    const held = navigatorFaces.get(actions)
    if (held !== undefined) return held
    const face = navigator(sessionId, actions)
    navigatorFaces.set(actions, face)
    return face
  }
  const hostsFace = (
    sessionId: SessionId,
    actions: BoundActions<ReturnType<typeof createFilesStore>>,
  ): { readonly hosts: FilesHostsInjected } => ({
    hosts: {
      load: (signal) => {
        void ctx.remote.fileHosts.list(sessionId).then((result) => {
          if (signal.aborted || !result.ok) return
          currentHostId = result.value.boundHostId ?? undefined
          actions.hostsLoaded(result.value.hosts, result.value.boundHostId ?? undefined)
        })
      },
      select: (hostId) => {
        currentHostId = hostId
        actions.hostSelected(hostId)
        void ctx.remote.fileHosts.bind({ sessionId, ...(hostId === undefined ? {} : { hostId }) }).then((result) => {
          if (!result.ok) return
          currentHostId = result.value.boundHostId ?? undefined
          actions.hostSelected(currentHostId)
        })
      },
    },
  })
  const workbenchFace = (sessionId: SessionId, actions: BoundActions<ReturnType<typeof createFilesStore>>):
    FilesInjected & { readonly hosts: FilesHostsInjected } & FileEditorInjected & FilePreviewInjected & FileDirtyInjected => ({
    ...treeFace(sessionId, actions),
    ...hostsFace(sessionId, actions),
    ...editFace(sessionId, actions),
    ...previewFace(),
    markDirty: tabId => ctx.sidebarRight.tabDomain.occurrence(sessionId, { id: tabId }).markDirty(),
    trackUnsaved: (tabId, setAsking) => unsaved.add(sessionId, tabId, { setAsking, discard: () => {} }),
    answerUnsaved: (tabId, confirmed) => { unsaved.answer(sessionId, tabId, confirmed) },
  })
  // The reusable navigator: ui-sidebar-right renders it beside every preview it
  // hosts, and the toggle at that preview's header end shows or hides it.
  ctx.effect(() => ctx.slots.registerFactory({
    name: 'sidebar.files.navigator', scope: 'session', locale: NS, store, inject: navigatorOf,
  }, FileNavigator), 'ui-sidebar-files: navigator factory')
  ctx.effect(() => ctx.slots.registerFactory({
    name: 'sidebar.files.navigator.toggle',
    scope: 'session',
    locale: NS,
    store,
    inject: (sessionId: SessionId, actions: BoundActions<ReturnType<typeof createFilesStore>>) => ({
      shown: navigatorOf(sessionId, actions).shown,
    }),
  }, NavigatorToggle), 'ui-sidebar-files: navigator toggle factory')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
    {
      name: 'sidebar.right.pane.tab', key: FILES_ID, locale: NS, store,
      inject: (sessionId: SessionId, actions: BoundActions<ReturnType<typeof createFilesStore>>) => ({
        ...treeFace(sessionId, actions),
        ...hostsFace(sessionId, actions),
      }),
      children: { 'sidebar.right.tab.files.actions': { kind: 'list', scope: 'session' } },
    },
    FilesBody,
  )), 'ui-sidebar-files: files tab body')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register(
    { name: 'sidebar.right.pane.tab.title', key: FILES_ID },
    FilesTitle,
  )), 'ui-sidebar-files: files tab title')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
    { name: 'sidebar.right.pane.tab', key: FILE_ID, locale: NS, store, inject: workbenchFace },
    FileBody,
  )), 'ui-sidebar-files: file tab body')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register(
    { name: 'sidebar.right.pane.tab.title', key: FILE_ID },
    FileTitle,
  )), 'ui-sidebar-files: file tab title')
}

declare module '@qilin-agent/client-ui-sidebar-right/client' {
  interface SidebarRightResourceParamsMap {
    /** One file preview keyed by absolute path; `line` is the first row to reveal. */
    file: { line?: number }
  }
}
