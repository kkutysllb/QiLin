// @vitest-environment jsdom
/**
 * The editor body against a scripted tree, read, and write.
 *
 * What is asserted is the reader's and writer's contract: the tab's file is
 * read whole on mount and shown ready; tree rows open through the owner; the
 * dirty dot, save, reload, wrap, and the conflict banner follow the store;
 * reload with unsaved changes asks first; and a record that is gone leaves no
 * bucket behind. The CodeMirror surface itself is the adapter's suite.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent } from '@testing-library/react'
import { RemoteError } from '@qilin-agent/client-test-runtime'
import { EditorView } from '@codemirror/view'
import { fileAddressFor } from '@qilin-agent/util-workspace-path'
import { ADDRESS, PATH, ROOT, SESSION, TAB, mountFileBody } from './mount-file.client.tsx'
import type { DirLevel } from '../src/client/store.ts'
import { zh } from '../src/client/locales.ts'

afterEach(() => { cleanup() })

const READ = { ok: true as const, value: { text: 'one\ntwo', version: 'v1' } }
const ROOT_LEVEL: DirLevel = {
  entries: [{ name: 'src', type: 'directory' }, { name: 'README.md', type: 'file', size: 3 }],
  truncated: false,
}
const SRC_LEVEL: DirLevel = { entries: [{ name: 'a.ts', type: 'file', size: 7 }], truncated: false }

async function settled(cwd: string | null = ROOT) {
  const mounted = mountFileBody(cwd)
  await act(() => Promise.all([
    mounted.edits.settleRead(READ),
    mounted.script.settle({ ok: true, value: ROOT_LEVEL }),
  ]))
  return mounted
}

describe('FileBody', () => {
  it('says so when the session has no workspace directory, and asks for nothing', () => {
    const { view, script, edits } = mountFileBody(null)
    expect(view.container.querySelector('[data-file-state="no-workspace"]')?.textContent).toBe(zh.noWorkspace)
    expect(script.list).not.toHaveBeenCalled()
    expect(edits.readWhole).not.toHaveBeenCalled()
  })

  it('mounts no surface for a ready bucket while the session has no workspace', () => {
    const { view, instance } = mountFileBody(null)
    // The bucket outlives the workspace: it is ready, but there is no
    // directory to draw, so the host element never exists to mount into.
    act(() => {
      instance.actions.editRead(TAB)
      instance.actions.editLoaded(TAB, 'one', 'v1')
    })
    expect(view.container.querySelector('[data-file-state="no-workspace"]')).not.toBeNull()
    expect(view.container.querySelector('.cm-editor')).toBeNull()
  })

  it('reads the tab\'s file whole on mount, seeds the tree, and shows the surface when ready', async () => {
    const { view, edits, script, controller } = await settled()
    expect(edits.readWhole).toHaveBeenCalledWith(SESSION, `${ROOT}/${PATH}`, controller.signal)
    expect(script.list).toHaveBeenCalledWith(SESSION, ROOT, expect.any(AbortSignal))
    expect(view.container.querySelector('[data-file-state="ready"]')).not.toBeNull()
    expect(view.container.querySelector('[data-file-host] .cm-editor')).not.toBeNull()
    // The toolbar shortens the workspace root for display; the tooltip keeps the full path.
    expect(view.container.querySelector('[data-file-path]')?.textContent).toBe(PATH)
    expect(view.container.querySelector('[data-file-path]')?.getAttribute('title')).toBe(`${ROOT}/${PATH}`)
    // The tree pane lists the workspace root.
    expect(view.container.querySelector(`[data-files-path="${ROOT}/src"]`)).not.toBeNull()
  })

  it('a tree row opens its session file address through the owner', async () => {
    const { view, script, tabActions } = await settled()
    act(() => { fireEvent.click(view.container.querySelector(`[data-files-path="${ROOT}/src"] > button`)!) })
    await act(() => script.settle({ ok: true, value: SRC_LEVEL }))
    const row = view.container.querySelector(`[data-files-path="${ROOT}/src/a.ts"] > button`)!
    fireEvent.click(row)
    expect(tabActions.openResource).toHaveBeenCalledWith(fileAddressFor(SESSION, ROOT, `${ROOT}/src/a.ts`))
    expect(tabActions.openResource).toHaveBeenCalledWith(ADDRESS)
  })

  it('a renderable document row opens on the preview viewer, not the code view', async () => {
    const { view, script, tabActions } = await settled()
    act(() => { fireEvent.click(view.container.querySelector(`[data-files-path="${ROOT}/src"] > button`)!) })
    await act(() => script.settle({ ok: true, value: { entries: [{ name: 'report.html', type: 'file', size: 9 }], truncated: false } }))
    fireEvent.click(view.container.querySelector(`[data-files-path="${ROOT}/src/report.html"] > button`)!)
    expect(tabActions.openResource).toHaveBeenCalledWith(
      fileAddressFor(SESSION, ROOT, `${ROOT}/src/report.html`),
      { kind: 'text' },
    )
  })

  it('preview opens the tab\'s address on the text viewer in this session', async () => {
    const { view, sidebarRight } = await settled()
    const button = view.container.querySelector('[data-file-preview]')!
    expect(button.getAttribute('aria-label')).toBe(zh['file.preview'])
    fireEvent.click(button)
    expect(sidebarRight.openResource).toHaveBeenCalledWith(ADDRESS, { kind: 'text' })
  })

  it('the tree pane toggle hides and restores the pane', async () => {
    const { view } = await settled()
    expect(view.container.querySelector('[data-file-tree-open]')).not.toBeNull()
    act(() => { fireEvent.click(view.container.querySelector('[data-file-tree-toggle]')!) })
    expect(view.container.querySelector('[data-file-tree-open]')).toBeNull()
    act(() => { fireEvent.click(view.container.querySelector('[data-file-tree-toggle]')!) })
    expect(view.container.querySelector('[data-file-tree-open]')).not.toBeNull()
  })

  it('a dirty draft shows the dot, a save writes against the read version, and success lands the saved state', async () => {
    const { view, instance, edits } = await settled()
    expect(view.container.querySelector('[data-file-dirty]')).toBeNull()
    // Type into the surface: the adapter's update listener carries the whole
    // document into the store, which is what the toolbar reads.
    const surface = EditorView.findFromDOM(view.container.querySelector('.cm-editor')!)!
    act(() => { surface.dispatch({ changes: { from: surface.state.doc.length, insert: '!' } }) })
    expect(view.container.querySelector('[data-file-dirty]')).not.toBeNull()
    expect(instance.getSnapshot().edits[TAB]!.draft).toBe('one\ntwo!')
    fireEvent.click(view.container.querySelector('[data-file-save]')!)
    expect(edits.write).toHaveBeenCalledWith(SESSION, { path: `${ROOT}/${PATH}` }, 'one\ntwo!', { baseVersion: 'v1' }, expect.any(AbortSignal))
    await act(() => edits.settleWrite({ ok: true, value: { absolutePath: '/work/a.ts', version: 'v2' } }))
    expect(view.container.querySelector('[data-file-dirty]')).toBeNull()
    expect(view.container.querySelector('[data-file-status]')?.textContent).toBe(zh['file.saved'])
  })

  it('marks the tab dirty while edits are pending, and asks before closing an unsaved tab', async () => {
    const { view, edits, dirty } = await settled()
    const releaseMark = vi.fn()
    const releaseTrack = vi.fn()
    dirty.markDirty.mockImplementation(() => releaseMark)
    dirty.trackUnsaved.mockImplementation((_tabId, setAsking) => {
      dirty.askClose = (asking) => { act(() => { setAsking(asking) }) }
      return releaseTrack
    })
    const surface = EditorView.findFromDOM(view.container.querySelector('.cm-editor')!)!
    act(() => { surface.dispatch({ changes: { from: surface.state.doc.length, insert: '!' } }) })
    expect(dirty.markDirty).toHaveBeenCalledWith(TAB)
    expect(dirty.trackUnsaved).toHaveBeenCalledWith(TAB, expect.any(Function))
    expect(releaseMark).not.toHaveBeenCalled()

    dirty.askClose(true)
    expect(view.container.querySelector('[data-file-close-confirm]')?.textContent).toContain(zh['file.closeDirty'])
    fireEvent.click(view.container.querySelector('[data-file-close-confirm-cancel]')!)
    expect(dirty.answerUnsaved).toHaveBeenLastCalledWith(TAB, false)
    expect(view.container.querySelector('[data-file-close-confirm]')).toBeNull()
    dirty.askClose(true)
    fireEvent.click(view.container.querySelector('[data-file-close-confirm-discard]')!)
    expect(dirty.answerUnsaved).toHaveBeenLastCalledWith(TAB, true)

    // A save in flight still holds the tab dirty; the settled save releases both holds.
    fireEvent.click(view.container.querySelector('[data-file-save]')!)
    expect(releaseMark).not.toHaveBeenCalled()
    await act(() => edits.settleWrite({ ok: true, value: { absolutePath: '/work/a.ts', version: 'v2' } }))
    expect(releaseMark).toHaveBeenCalledOnce()
    expect(releaseTrack).toHaveBeenCalledOnce()
  })

  it('Mod-s in the editor runs the same save', async () => {
    const { view, instance, edits } = await settled()
    act(() => { instance.actions.editDraft(TAB, 'typed') })
    const content = view.container.querySelector('.cm-content')!
    fireEvent(content, new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true }))
    expect(edits.write).toHaveBeenCalledWith(SESSION, { path: `${ROOT}/${PATH}` }, 'typed', { baseVersion: 'v1' }, expect.any(AbortSignal))
  })

  it('a stale save raises the conflict banner; overwrite drops the version, reload discards the draft', async () => {
    const { view, instance, edits } = await settled()
    act(() => { instance.actions.editDraft(TAB, 'mine') })
    fireEvent.click(view.container.querySelector('[data-file-save]')!)
    const stale = new RemoteError('workspace-file/stale', 'moved on', { path: PATH })
    await act(() => edits.settleWrite({ ok: false, error: stale }))
    const banner = view.container.querySelector('[data-file-conflict-banner]')!
    expect(banner).not.toBeNull()
    expect(banner.textContent).toContain(zh['file.conflict'])
    // The draft survives the refusal.
    expect(instance.getSnapshot().edits[TAB]).toMatchObject({ draft: 'mine', conflict: true })
    edits.write.mockClear()
    fireEvent.click(view.container.querySelector('[data-file-conflict-overwrite]')!)
    expect(edits.write).toHaveBeenCalledWith(SESSION, { path: `${ROOT}/${PATH}` }, 'mine', {}, expect.any(AbortSignal))
    await act(() => edits.settleWrite({ ok: true, value: { absolutePath: '/work/a.ts', version: 'v9' } }))
    expect(view.container.querySelector('[data-file-conflict-banner]')).toBeNull()
    expect(instance.getSnapshot().edits[TAB]).toMatchObject({ text: 'mine', version: 'v9' })
  })

  it('the conflict\'s reload reads the disk again and drops the draft', async () => {
    const { view, instance, edits } = await settled()
    act(() => { instance.actions.editDraft(TAB, 'mine') })
    fireEvent.click(view.container.querySelector('[data-file-save]')!)
    await act(() => edits.settleWrite({ ok: false, error: new RemoteError('workspace-file/stale', 'moved on', { path: PATH }) }))
    edits.readWhole.mockClear()
    fireEvent.click(view.container.querySelector('[data-file-conflict-reload]')!)
    expect(edits.readWhole).toHaveBeenCalledTimes(1)
    await act(() => edits.settleRead(READ))
    expect(instance.getSnapshot().edits[TAB]).toMatchObject({ draft: undefined, dirty: false, text: 'one\ntwo' })
  })

  it('a navigation carrying a line lands the selection there, clamped into the file', async () => {
    const { view, navigate } = await settled()
    const surface = () => EditorView.findFromDOM(view.container.querySelector('.cm-editor')!)!
    expect(surface().state.selection.main.head).toBe(0)
    navigate({ line: 2 })
    expect(surface().state.selection.main.head).toBe(surface().state.doc.line(2).from)
    // Beyond the end clamps to the last line; before the first clamps up.
    navigate({ line: 99 })
    expect(surface().state.selection.main.head).toBe(surface().state.doc.line(2).from)
    navigate({ line: 0 })
    expect(surface().state.selection.main.head).toBe(0)
  })

  it('a line carried by the opening navigation answers when the surface mounts', async () => {
    const { view, edits } = mountFileBody(ROOT, { line: 2 })
    // Still reading: nothing to land on yet, and nothing answered.
    expect(view.container.querySelector('.cm-editor')).toBeNull()
    await act(() => edits.settleRead(READ))
    const surface = EditorView.findFromDOM(view.container.querySelector('.cm-editor')!)!
    expect(surface.state.selection.main.head).toBe(surface.state.doc.line(2).from)
  })

  it('one navigation revision is answered once; a params-only navigation lands nothing', async () => {
    const { view, instance, navigate } = await settled()
    navigate({ line: 2 })
    const surface = () => EditorView.findFromDOM(view.container.querySelector('.cm-editor')!)!
    expect(surface().state.selection.main.head).toBe(surface().state.doc.line(2).from)
    // The reader moves elsewhere; the answered revision must not re-jump them.
    act(() => { surface().dispatch({ selection: { anchor: 0 } }) })
    act(() => { instance.actions.editDraft(TAB, 'one\ntwo!') })
    expect(surface().state.selection.main.head).toBe(0)
    // Params without a line navigate quietly.
    navigate({})
    expect(surface().state.selection.main.head).toBe(0)
  })

  it('Mod-s while a save is in flight does not double-save', async () => {
    const { view, edits } = await settled()
    fireEvent.click(view.container.querySelector('[data-file-save]')!)
    const content = view.container.querySelector('.cm-content')!
    fireEvent(content, new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true }))
    expect(edits.write).toHaveBeenCalledTimes(1)
    await act(() => edits.settleWrite({ ok: true, value: { absolutePath: '/work/a.ts', version: 'v2' } }))
  })

  it('a save gesture before the file is ready does nothing', async () => {
    const mounted = mountFileBody()
    await act(() => mounted.edits.settleRead({ ok: false, error: new RemoteError('workspace-file/not-found', 'gone', { path: PATH }) }))
    // The toolbar is up while the read failed; saving refuses quietly.
    fireEvent.click(mounted.view.container.querySelector('[data-file-save]')!)
    expect(mounted.edits.write).not.toHaveBeenCalled()
  })

  it('reload with unsaved changes asks first; confirmed, it discards; clean, it just reads', async () => {
    const { view, instance, edits } = await settled()
    // Clean: reload reads at once (the second read; the mount did the first).
    fireEvent.click(view.container.querySelector('[data-file-reload]')!)
    expect(edits.readWhole).toHaveBeenCalledTimes(2)
    await act(() => edits.settleRead(READ))
    // Dirty: reload asks.
    act(() => { instance.actions.editDraft(TAB, 'keep me') })
    fireEvent.click(view.container.querySelector('[data-file-reload]')!)
    expect(view.container.querySelector('[data-file-confirm]')?.textContent).toContain(zh['file.reloadDirty'])
    expect(edits.readWhole).toHaveBeenCalledTimes(2)
    fireEvent.click(view.container.querySelector('[data-file-confirm-cancel]')!)
    expect(view.container.querySelector('[data-file-confirm]')).toBeNull()
    expect(instance.getSnapshot().edits[TAB]!.draft).toBe('keep me')
    fireEvent.click(view.container.querySelector('[data-file-reload]')!)
    fireEvent.click(view.container.querySelector('[data-file-confirm-reload]')!)
    expect(edits.readWhole).toHaveBeenCalledTimes(3)
    await act(() => edits.settleRead(READ))
    expect(instance.getSnapshot().edits[TAB]).toMatchObject({ draft: undefined, dirty: false })
  })

  it('a failed read names its code; reload recovers; a failed save shows its line', async () => {
    const mounted = mountFileBody()
    await act(() => mounted.edits.settleRead({ ok: false, error: new RemoteError('workspace-file/not-found', 'gone', { path: PATH }) }))
    const failed = mounted.view.container.querySelector('[data-file-row="failed"]')!
    expect(failed.getAttribute('data-file-code')).toBe('workspace-file/not-found')
    expect(failed.textContent).toBe(zh['file.error.notFound'])
    // A clean reload reads again without asking: nothing to discard.
    fireEvent.click(mounted.view.container.querySelector('[data-file-reload]')!)
    await act(() => mounted.edits.settleRead(READ))
    expect(mounted.view.container.querySelector('[data-file-state="ready"]')).not.toBeNull()
    act(() => { mounted.instance.actions.editDraft(TAB, 'x') })
    fireEvent.click(mounted.view.container.querySelector('[data-file-save]')!)
    await act(() => mounted.edits.settleWrite({ ok: false, error: new RemoteError('workspace-file/not-regular-file', 'dir', { path: PATH, kind: 'directory' }) }))
    expect(mounted.view.container.querySelector('[data-file-status]')?.textContent).toBe(zh['file.error.notRegularFile'])
  })

  it('a save in flight disables the controls', async () => {
    const { view, edits } = await settled()
    fireEvent.click(view.container.querySelector('[data-file-save]')!)
    expect((view.container.querySelector('[data-file-save]') as HTMLButtonElement).disabled).toBe(true)
    expect((view.container.querySelector('[data-file-reload]') as HTMLButtonElement).disabled).toBe(true)
    expect((view.container.querySelector('[data-file-wrap]') as HTMLButtonElement).disabled).toBe(true)
    expect(view.container.querySelector('[data-file-status]')?.textContent).toBe(zh['file.saving'])
    await act(() => edits.settleWrite({ ok: true, value: { absolutePath: '/work/a.ts', version: 'v2' } }))
    expect((view.container.querySelector('[data-file-save]') as HTMLButtonElement).disabled).toBe(false)
  })

  it('the wrap toggle flips the store and reaches the surface', async () => {
    const { view, instance } = await settled()
    const wrap = view.container.querySelector('[data-file-wrap]')!
    expect(wrap.getAttribute('aria-pressed')).toBe('true')
    act(() => { fireEvent.click(wrap) })
    expect(wrap.getAttribute('aria-pressed')).toBe('false')
    expect(instance.getSnapshot().edits[TAB]!.wrap).toBe(false)
  })

  it('a failed save\'s status yields to the conflict banner, and a fresh edit clears it', async () => {
    const { view, instance, edits } = await settled()
    fireEvent.click(view.container.querySelector('[data-file-save]')!)
    await act(() => edits.settleWrite({ ok: false, error: new RemoteError('workspace-file/stale', 'moved on', { path: PATH }) }))
    // Stale is the banner's business: no duplicated status line.
    expect(view.container.querySelector('[data-file-status]')).toBeNull()
    act(() => { instance.actions.editDraft(TAB, 'again') })
    expect(view.container.querySelector('[data-file-status]')).toBeNull()
    expect(view.container.querySelector('[data-file-confirm]')).toBeNull()
  })

  it('an aborted record is forgotten and not re-read while the body is still mounted', async () => {
    const { view, instance, controller, edits } = await settled()
    act(() => { controller.abort() })
    expect(instance.getSnapshot().edits[TAB]).toBeUndefined()
    expect(instance.getSnapshot().byTab[TAB]).toBeUndefined()
    expect(view.container.querySelector('[data-file-state="loading"]')).not.toBeNull()
    expect(edits.readWhole).toHaveBeenCalledTimes(1)
  })
})

describe('FileBody tree mutations', () => {
  /** Right-click one row of the tree pane. */
  function rowMenu(view: ReturnType<typeof mountFileBody>['view'], path: string): void {
    act(() => {
      fireEvent.contextMenu(view.container.querySelector(`[data-files-path="${path}"] > button`)!, { clientX: 5, clientY: 6 })
    })
  }

  it('dispatches create, rename, delete, and the dismissal through the shared face', async () => {
    const mounted = await settled()
    const { view, instance, script, mutations, tabs, controller } = mounted
    act(() => { fireEvent.click(view.container.querySelector(`[data-files-path="${ROOT}/src"] > button`)!) })
    await act(() => script.settle({ ok: true, value: SRC_LEVEL }))

    rowMenu(view, `${ROOT}/src`)
    fireEvent.click(view.getByRole('menuitem', { name: zh['menu.newFile'] }))
    fireEvent.change(view.getByRole('dialog').querySelector('[data-files-create-name]')!, { target: { value: 'note.md' } })
    fireEvent.click(view.getByRole('dialog').querySelector('[data-files-create-confirm]')!)
    expect(mutations.createFile.mock).toHaveBeenCalledWith(SESSION, `${ROOT}/src/note.md`, controller.signal)

    rowMenu(view, `${ROOT}/README.md`)
    fireEvent.click(view.getByRole('menuitem', { name: zh['menu.rename'] }))
    const box = view.container.querySelector<HTMLInputElement>('[data-files-name-input]')!
    fireEvent.change(box, { target: { value: 'GUIDE.md' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(mutations.move.mock).toHaveBeenCalledWith(SESSION, `${ROOT}/README.md`, `${ROOT}/GUIDE.md`, controller.signal)
    await act(() => mutations.move.settle({ ok: true, value: undefined }))
    expect(tabs.tabsIn).toHaveBeenCalledWith(SESSION)
    // The directory that held the entry is read again before its rows come back.
    await act(() => script.settle({ ok: true, value: ROOT_LEVEL }))

    rowMenu(view, `${ROOT}/README.md`)
    fireEvent.click(view.getByRole('menuitem', { name: zh['menu.delete'] }))
    fireEvent.click(view.getByRole('dialog').querySelector('[data-files-delete-confirm]')!)
    expect(mutations.remove.mock).toHaveBeenCalledWith(SESSION, `${ROOT}/README.md`, false, controller.signal)

    act(() => {
      instance.actions.mutationFailed(TAB, new RemoteError('workspace-file/exists', 'taken', { path: ROOT }))
    })
    expect(view.container.querySelector('[data-files-row="mutation-failed"]')?.textContent).toContain(zh['error.exists'])
    fireEvent.click(view.container.querySelector('[data-files-mutation-dismiss]')!)
    expect(view.container.querySelector('[data-files-row="mutation-failed"]')).toBeNull()
    expect(instance.getSnapshot().byTab[TAB]!.mutation).toEqual({ kind: 'idle' })
  })
})
