/**
 * Shared harness for the body specs: a real store instance, a real face over a
 * scripted paged read, a scripted `useResource`, and the owner props a tab
 * record carries.
 *
 * The framework's standard kit is replaced by the few members these components
 * read, behind one documented cast, so the specs exercise the components and
 * not the slot runtime.
 */
import { onTestFinished, vi } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { ResourceRegistry } from '@qilin-agent/client-resources/src/client/resources.ts'
import type { RenderOpts } from '@qilin-agent/client-ui-slots'
import type { UseSidebarRightTabInfo } from '@qilin-agent/client-ui-sidebar-right/client'
import type { Mock } from 'vitest'
import { act } from '@testing-library/react'
import { createElement, useSyncExternalStore } from 'react'
import { contextMenuHook } from '@qilin-agent/client-test-runtime'
import type { ReactNode } from 'react'
import type { RemoteFailure, RemoteResult } from '@qilin-agent/api-remotes/client'
import type { ResourceSnapshot } from '@qilin-agent/client-resources/client'
import type { SessionId } from '@qilin-agent/session/types'
import type { WorkspaceFileStat, WorkspaceFileText } from '@qilin-agent/api-workspace-files/types'
import type { TextPreviewProps } from '../src/client/TextPreview.tsx'
import { textFace } from '../src/client/face.ts'
import type { TextInjected } from '../src/client/face.ts'
import type { ReadDocumentBytes, ReadWorkspaceFilePage, SessionFile } from '../src/client/rpc.ts'
import { createTextStore } from '../src/client/store.ts'
import type { TextStore } from '../src/client/store.ts'
import type { DocumentBodyOwner, DocumentPreviewProps } from '../src/client/document/contract.ts'
import { CODE_BODY_ID } from '../src/client/code/index.ts'
import type { TabId } from '@qilin-agent/client-ui-dockkit'

/** One document-body dispatch, with the file owner and the enclosing tab hook a body fixture reads. */
type BodyDispatch = (
  key: 'sidebar.right.tab.document',
  owner: DocumentBodyOwner,
  opts: RenderOpts & { hookContext: UseSidebarRightTabInfo },
) => ReactNode

/** A real resource face over a fresh Context; the face's membership bookkeeping is what the specs drive. */
export function createResources(): ResourceRegistry {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  return new ResourceRegistry(ctx)
}

/**
 * Preserve the body-slot callback used by component fixtures. The frame's
 * other child seats carry owner shapes these body fixtures never render, so
 * only the document body dispatch reaches the fixture's callback.
 */
export function documentSlots(body: BodyDispatch): TextPreviewProps['renderSlot'] {
  return (key: string, owner: object, opts?: RenderOpts & { hookContext?: unknown }): ReactNode =>
    key === 'sidebar.right.tab.document'
      ? body(key, owner as DocumentBodyOwner, opts as Parameters<BodyDispatch>[2])
      : null
}

export const TAB_ID = 'tab-1' as TabId
export const SESSION = 's-1' as SessionId
/** The path relative to the session's workspace root, as the Host receives it. */
export const PATH = 'work/notes.md'
export const ABSOLUTE_PATH = '/host/project/work/notes.md'
/** The tab's address: the file under this session's scope. */
export const ADDRESS = 'qilin-resource://file/session/s-1/work/notes.md'
/** What the address names, as the face receives it. */
export const FILE: SessionFile = { sessionId: SESSION, path: PATH }

/** One page the Host would return: the lines joined without a terminator, and their count. */
export function page(offset: number, lines: readonly string[], eof: boolean, version = 'v1'): RemoteResult<WorkspaceFileText> {
  return { ok: true, value: { absolutePath: ABSOLUTE_PATH, version, offset, text: lines.join('\n'), lines: lines.length, eof, bytes: 100 } }
}

/** One failed page read. */
export function failure(code: string, details: Record<string, unknown> = {}): RemoteResult<WorkspaceFileText> {
  return { ok: false, error: { code, message: 'boom', details } as unknown as RemoteFailure }
}

/** The `file` resource's metadata: live, or failed beside the last live value. */
function meta(
  version: string | undefined, failure: RemoteFailure | undefined,
): ResourceSnapshot<WorkspaceFileStat> {
  const value = version === undefined ? undefined : { absolutePath: ABSOLUTE_PATH, version, bytes: 100 }
  return failure === undefined
    ? { status: version === undefined ? 'loading' : 'live', value, failure: undefined }
    : { status: 'failed', value, failure }
}

/** Test-local selector hook over a framework-neutral store instance. */
function hookOf<T>(inst: { subscribe: (fn: () => void) => () => void; getSnapshot: () => T }) {
  return function useSelector<S>(sel: (s: T) => S): S {
    return sel(useSyncExternalStore(inst.subscribe, inst.getSnapshot))
  }
}

/** Key-echoing translate that also shows its parameters. */
export function t(key: string, params?: Record<string, unknown>): string {
  return params === undefined ? key : `${key}(${Object.entries(params).map(([k, v]) => `${k}=${String(v)}`).join(',')})`
}

/** Flush page reads that resolved since the last render, then React's work. */
export async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

/** What one tab record's harness hands a spec. Named so the helper's declaration stays portable. */
export interface Harness {
  /** The live store instance both components read. */
  instance: ReturnType<TextStore['create']>
  /** The face bound to the scripted read. */
  face: TextInjected
  /** The scripted paged read. */
  read: Mock<ReadWorkspaceFilePage>
  /** The complete byte reader. */
  bytes: Mock<ReadDocumentBytes>
  /** The tab record's lifetime. */
  controller: AbortController
  /** Current file metadata. */
  readonly file: WorkspaceFileStat | undefined
  /** The scripted `useResource`. */
  useResource: Mock<() => ResourceSnapshot<WorkspaceFileStat>>
  /** The conversation face one viewer selection is committed through. */
  insertSelection: Mock<(text: string) => boolean>
  /** Composed props for one navigation state. */
  props: (navigation?: { params?: unknown; revision: number }) => TextPreviewProps
  /** The tab record's actions, as recording mocks. */
  readonly tabActions: { readonly openResource: Mock<(address: string, options?: unknown) => void> }
  /** Script what one offset resolves to from now on. */
  script(offset: number, result: RemoteResult<WorkspaceFileText>): void
  /** Publish another metadata version without acknowledging any tab's content. */
  setVersion(version: string | undefined): void
  /** Script the next render's `useResource` as failed with `failure`, or live again with `undefined`. */
  setFailure(failure: RemoteFailure | undefined): void
}

/**
 * One tab record's harness.
 * @param script - the page each offset resolves to; an unscripted offset fails `not-found`.
 * @param tabId - owning tab record.
 * @param address - the tab's resource address and navigation address.
 * @param title - the chip title the registry captured.
 * @returns the store, the scripted faces, and a props builder.
 */
export function harness(
  script: Record<number, RemoteResult<WorkspaceFileText>> = {},
  tabId = TAB_ID,
  address = ADDRESS,
  title = 'notes.md',
): Harness {
  const instance = createTextStore().create()
  const pages: Record<number, RemoteResult<WorkspaceFileText>> = { ...script }
  const read = vi.fn<ReadWorkspaceFilePage>((_session, _path, offset) =>
    Promise.resolve(pages[offset] ?? failure('workspace-file/not-found', { path: PATH })))
  const bytes = vi.fn<ReadDocumentBytes>()
  const face = textFace(read, bytes, createResources())(SESSION, instance.actions)
  const current = { version: 'v1' as string | undefined, failure: undefined as RemoteFailure | undefined, snapshot: meta('v1', undefined) }
  const refresh = (): void => { current.snapshot = meta(current.version, current.failure) }
  const useResource = vi.fn<() => ResourceSnapshot<WorkspaceFileStat>>(() => current.snapshot)
  const insertSelection = vi.fn<(text: string) => boolean>(() => true)
  const controller = new AbortController()
  onTestFinished(() => { controller.abort() })
  const tabActions = { openResource: vi.fn(), openTab: vi.fn(), close: vi.fn(), replace: vi.fn() }
  const definitions = [rowDefinition]
  const renderSlot: TextPreviewProps['renderSlot'] = (key: string, owner: unknown) => {
    if (key === 'sidebar.right.tab.document') {
      return createElement(FixtureRows, { content: (owner as DocumentPreviewProps).content })
    }
    if (key === 'sidebar.right.tab.document.action') return null
    return createElement('div', {
      'data-slot': key,
      'data-slot-path': (owner as { absolutePath: string }).absolutePath,
    })
  }
  const props = (navigation: { params?: unknown; revision: number } = { revision: 1 }) => ({
    useTabInfo: () => ({
      sidebar: { expanded: true, fullscreen: false },
      panel: { id: 'pane-1', isFloating: false },
      tab: {
        id: tabId, kind: 'text', contentId: address, title, visible: true,
        navigation: { address, params: navigation.params, revision: navigation.revision },
        signal: controller.signal,
        actions: tabActions,
      },
    }),
    sessionId: SESSION,
    useResource,
    useStore: hookOf(instance),
    actions: instance.actions,
    loadPage: face.loadPage,
    reloadPages: face.reloadPages,
    prepareRenderer: face.prepareRenderer, loadAll: face.loadAll,
    reloadAll: face.reloadAll,
    addResource: face.addResource, setResources: face.setResources,
    useDocumentPreviews: () => definitions,
    renderSlot,
    renderFactorySlot: () => null,
    useContextMenu: contextMenuHook(),
    t,
    insertSelection,
  }) as TextPreviewProps
  return {
    instance,
    face,
    read,
    bytes,
    controller,
    tabActions,
    get file() { return current.snapshot.value },
    useResource,
    insertSelection,
    props,
    script(offset, result) { pages[offset] = result },
    setVersion(version) { current.version = version; refresh() },
    setFailure(failure) { current.failure = failure; refresh() },
  }
}

/** A DOM-based renderer exercises the document owner's source-row navigation without mounting CodeMirror. */
export function FixtureRows({ content }: Pick<DocumentPreviewProps, 'content'>) {
  if (content.kind !== 'text') return null
  return content.pages.flatMap((page) => {
    if (page.lines === 0) return []
    return page.text.split('\n').map((line, index) => createElement('div', {
      key: page.offset + index, 'data-textpreview-line': page.offset + index,
    }, line + '\n'))
  })
}

export const rowDefinition = {
  id: CODE_BODY_ID, extensions: [], priority: 'builtin', title: () => 'Code', loading: 'text-pages', wrap: true,
} as const
