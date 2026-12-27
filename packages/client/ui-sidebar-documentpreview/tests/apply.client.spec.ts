/**
 * The plugin's registrations, and their removal when the plugin goes.
 *
 * The registry is real, because "registered" means what it says a type is; the
 * slot, locale, and Remote faces are recorders, because what matters here is
 * what was handed to them — one body seat under the type's kind with its store
 * and face — and that every registration is gone after dispose, which is what
 * makes a reload safe.
 */
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { SidebarRightTabRegistry } from '@qilin-agent/client-ui-sidebar-right/src/client/tab-registry.ts'
import { TEXTPREVIEW_ID, TEXTPREVIEW_KIND } from '../src/client/definition.ts'
import { apply, inject } from '../src/client/index.ts'
import { OfficeBody, OfficeNativeAction } from '../src/client/office/OfficeBody.tsx'
import { TextPreview } from '../src/client/TextPreview.tsx'
import type { TextPreviewInjected } from '../src/client/TextPreview.tsx'
import { TextTitle } from '../src/client/TextTitle.tsx'
import { TextBody } from '../src/client/text/TextBody.tsx'
import { PLAIN_BODY_ID } from '../src/client/text/index.ts'
import { MarkdownBody } from '../src/client/markdown/MarkdownBody.tsx'
import { MARKDOWN_BODY_ID } from '../src/client/markdown/index.ts'
import { HtmlBody } from '../src/client/html/HtmlBody.tsx'
import { HTML_BODY_ID } from '../src/client/html/index.ts'
import { ImageBody } from '../src/client/image/ImageBody.tsx'
import { IMAGE_BODY_ID } from '../src/client/image/index.ts'
import { LazyPdfBody } from '../src/client/pdf/LazyPdfBody.tsx'
import { PDF_BODY_ID } from '../src/client/pdf/index.ts'
import { CodeBody } from '../src/client/code/CodeBody.tsx'
import { SettingsRow } from '../src/client/code/SettingsRow.tsx'
import { LazyExcelBody } from '../src/client/excel/LazyExcelBody.tsx'
import { VideoBody } from '../src/client/video/VideoBody.tsx'
import { en, zh } from '../src/client/locales.ts'
import { RemoteError, stubConfigForm } from '@qilin-agent/client-test-runtime'
import { createSnapshotStore } from '@qilin-agent/client-store'
import type { textFace } from '../src/client/face.ts'
import type { TextStore } from '../src/client/store.ts'
import { FILE, SESSION, TAB_ID, createResources, page } from './fixtures.client.ts'

interface Recorded {
  name: string
  key: string
  id?: string
  locale?: string
  store?: unknown
  inject?: unknown
  component: unknown
}

async function boot() {
  const ctx = new Context()
  ctx.provide('resources', createResources())
  ctx.provide('configForms', {
    developerTools: { enabled: createSnapshotStore(true) },
    get: () => stubConfigForm<{ newFilePreview: boolean }>().scope,
    whileServed: (_namespaces: readonly string[], register: (served: ReadonlySet<string>) => () => void) =>
      register(new Set(['ui-sidebar-documentpreview'])),
  } as never)
  const tabs = new SidebarRightTabRegistry(ctx)
  const registered: Recorded[] = []
  const slots = {
    inject: vi.fn((_name: string, register: () => () => void) => register()),
    register: vi.fn((options: Omit<Recorded, 'component'>, component: unknown) => {
      const entry: Recorded = { ...options, component }
      registered.push(entry)
      return () => { registered.splice(registered.indexOf(entry), 1) }
    }),
  }
  const dictionaries = new Map<string, unknown>()
  const locale = {
    bind: () => (key: string) => key,
    register: vi.fn((ns: string, dicts: unknown) => {
      dictionaries.set(ns, dicts)
      return () => { dictionaries.delete(ns) }
    }),
  }
  const workspaceFiles = {
    read: vi.fn().mockResolvedValue(page(1, ['first'], true)),
    readAll: vi.fn().mockResolvedValue({
      ok: true, value: { absolutePath: '/workspace/notes.md', version: 'v1', offset: 0, data: 'AAH/', eof: true },
    }),
  }
  ctx.provide('sidebarRightTabs', tabs as never)
  ctx.provide('slots', slots as never)
  ctx.provide('locale', locale as never)
  ctx.provide('remote', { workspaceFiles } as never)
  ctx.provide('remote:workspaceFiles', workspaceFiles as never)
  const drafts: { sessionId: string; text: string }[] = []
  ctx.provide('uiConversation', {
    insertDraft: vi.fn((sessionId: string, text: string) => { drafts.push({ sessionId, text }); return true }),
  } as never)
  const fiber = ctx.plugin({ inject: [...inject], apply })
  onTestFinished(async () => { await fiber.dispose() })
  await fiber.await()
  return { tabs, registered, dictionaries, fiber, workspaceFiles, drafts }
}

describe('ui-sidebar-documentpreview apply', () => {
  it('registers the type, its dictionaries, and the body and title seats under the type\'s id, the body with a store and a face', async () => {
    const { tabs, registered, dictionaries } = await boot()
    expect(tabs.get(TEXTPREVIEW_KIND)?.priority).toBe('fallback')
    expect(tabs.get(TEXTPREVIEW_KIND)?.id).toBe(TEXTPREVIEW_ID)
    expect(dictionaries.get('sidebarDocumentPreview')).toEqual({ zh, en })
    // The seat key is the implementation's id, not the kind: an extension may
    // take the kind over, and the seat must still find this body.
    expect(registered.map(entry => [entry.name, entry.key ?? entry.id, entry.locale, entry.component])).toEqual([
      ['sidebar.right.pane.tab', TEXTPREVIEW_ID, 'sidebarDocumentPreview', TextPreview],
      ['sidebar.right.pane.tab.title', TEXTPREVIEW_ID, undefined, TextTitle],
      ['sidebar.right.tab.document', PLAIN_BODY_ID, undefined, TextBody],
      ['sidebar.right.tab.document', MARKDOWN_BODY_ID, 'documentMarkdown', MarkdownBody],
      ['sidebar.right.tab.document', HTML_BODY_ID, 'documentHtml', HtmlBody],
      ['sidebar.right.tab.document', IMAGE_BODY_ID, 'sidebarImage', ImageBody],
      ['sidebar.right.tab.document', PDF_BODY_ID, 'sidebarPdf', LazyPdfBody],
      ['sidebar.right.tab.document', '@qilin-agent/client-ui-sidebar-documentpreview/code', 'sidebarCodePreview', CodeBody],
      ['settings.general.item', 'new-file-preview', 'sidebarCodePreview', SettingsRow],
      ['sidebar.right.tab.document', '@qilin-agent/client-ui-sidebar-documentpreview/office', 'sidebarOffice', OfficeBody],
      ['sidebar.right.tab.document.office.spreadsheet', '@qilin-agent/client-ui-sidebar-documentpreview/office', 'sidebarExcel', LazyExcelBody],
      ['sidebar.right.tab.document.office.pdf', '@qilin-agent/client-ui-sidebar-documentpreview/office', 'sidebarPdf', LazyPdfBody],
      ['sidebar.right.tab.document.action', '@qilin-agent/client-ui-sidebar-documentpreview/office', 'sidebarOffice', OfficeNativeAction],
      ['sidebar.right.tab.document', '@qilin-agent/client-ui-sidebar-documentpreview/excel', 'sidebarExcel', LazyExcelBody],
      ['sidebar.right.tab.document', '@qilin-agent/client-ui-sidebar-documentpreview/video', 'sidebarVideo', VideoBody],
    ])
    expect(registered[0]?.store).toBeDefined()
    expect(typeof registered[0]?.inject).toBe('function')
  })

  it('takes every registration back when the plugin is disposed', async () => {
    const { tabs, registered, dictionaries, fiber } = await boot()
    await fiber.dispose()
    expect(tabs.get(TEXTPREVIEW_KIND)).toBeUndefined()
    expect(registered).toEqual([])
    expect(dictionaries.size).toBe(0)
  })

  it('injects ordinary Remote reads independently of resource metadata', async () => {
    const { registered, workspaceFiles } = await boot()
    const registration = registered.find(entry => entry.component === TextPreview)
    if (registration === undefined) throw new Error('missing preview registration')
    const instance = (registration.store as TextStore).create()
    const face = (registration.inject as ReturnType<typeof textFace>)(SESSION, instance.actions)
    const controller = new AbortController()
    onTestFinished(() => { controller.abort() })
    face.loadPage(TAB_ID, FILE, 1, controller.signal, 'v1')
    await workspaceFiles.read.mock.results[0]?.value
    expect(workspaceFiles.read).toHaveBeenCalledExactlyOnceWith(FILE.sessionId, { path: FILE.path }, { offset: 1 }, controller.signal)
    expect(instance.getSnapshot().byTab[TAB_ID]?.pages[1]?.text).toBe('first')
    face.loadAll(TAB_ID, FILE, controller.signal, 'v1')
    await workspaceFiles.readAll.mock.results[0]?.value
    expect(workspaceFiles.readAll).toHaveBeenCalledExactlyOnceWith(FILE.sessionId, { path: FILE.path }, expect.any(AbortSignal))
    await expect.poll(() => instance.getSnapshot().byTab[TAB_ID]?.complete?.data).toEqual(new Uint8Array([0, 1, 255]))
    const failure = new RemoteError('workspace-file/not-found', 'File missing', { path: FILE.path })
    workspaceFiles.readAll.mockResolvedValueOnce({ ok: false, error: failure })
    face.reloadAll(TAB_ID, FILE, controller.signal, 'v2')
    await expect.poll(() => instance.getSnapshot().byTab[TAB_ID]?.failure).toBe(failure)
    expect(instance.getSnapshot().byTab[TAB_ID]?.complete).toBeUndefined()
  })

  it('routes a viewer selection into the conversation assembly of its own Session', async () => {
    const { registered, drafts } = await boot()
    const registration = registered.find(entry => entry.component === TextPreview)
    if (registration === undefined) throw new Error('missing preview registration')
    const instance = (registration.store as TextStore).create()
    const injectPreview = registration.inject as
      (sessionId: typeof SESSION, actions: typeof instance.actions) => TextPreviewInjected
    const face = injectPreview(SESSION, instance.actions)
    expect(face.insertSelection('```notes.md:2\nbeta\n```')).toBe(true)
    expect(drafts).toEqual([{ sessionId: SESSION, text: '```notes.md:2\nbeta\n```' }])
  })
})
