// @vitest-environment jsdom
/** DOM bindings installed by the composer: draft-height observation, submitted collapse, and mobile focus transfer. */
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createEditor } from 'lexical'
import { $createParagraphNode, $createTextNode, $getRoot } from 'lexical'
import { installDraftKeyboardDismissal, installDraftSubmittedCollapse, observeDraftHeight } from '../src/client/input/editor/view-binding.ts'
import { DRAFT_SUBMITTED_TAG } from '../src/client/input/editor/runtime.ts'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

function makeEditor() {
  const root = document.createElement('div')
  root.contentEditable = 'true'
  root.tabIndex = 0
  document.body.append(root)
  const editor = createEditor({ onError: (error) => { throw error } })
  editor.setRootElement(root)
  onTestFinished(() => { editor.setRootElement(null); root.remove() })
  return { editor, root }
}

describe('observeDraftHeight', () => {
  function stubObserver() {
    let target: Element | null = null
    let callback: ResizeObserverCallback | null = null
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: ResizeObserverCallback) { callback = cb }
      observe(element: Element) { target = element }
      unobserve() {}
      disconnect() { disconnect() }
    })
    return {
      target: () => target,
      deliver: (height: number) => {
        const entry: ResizeObserverEntry = {
          target: target as Element,
          contentRect: { width: 0, height, top: 0, left: 0, bottom: height, right: 0, x: 0, y: 0, toJSON: () => ({}) },
          borderBoxSize: [{ blockSize: height, inlineSize: 0 }],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
        }
        callback?.([entry], {} as ResizeObserver)
      },
      disconnect,
    }
  }

  it('toggles the third-line marker and publishes the content height, then cleans up', () => {
    const observer = stubObserver()
    const scroll = document.createElement('div')
    const content = document.createElement('div')
    content.style.lineHeight = '24px'
    scroll.append(content)
    const cleanup = observeDraftHeight({ current: scroll })
    expect(observer.target()).toBe(content)
    observer.deliver(72)
    expect(scroll.hasAttribute('data-draft-over-two-lines')).toBe(true)
    expect(scroll.style.getPropertyValue('--qilin-composer-content-height')).toBe('72px')
    observer.deliver(72)
    expect(scroll.hasAttribute('data-draft-over-two-lines')).toBe(true)
    observer.deliver(48)
    expect(scroll.hasAttribute('data-draft-over-two-lines')).toBe(false)
    expect(scroll.style.getPropertyValue('--qilin-composer-content-height')).toBe('48px')
    cleanup?.()
    expect(observer.disconnect).toHaveBeenCalledOnce()
    expect(scroll.hasAttribute('data-draft-over-two-lines')).toBe(false)
    expect(scroll.style.getPropertyValue('--qilin-composer-content-height')).toBe('')
  })

  it('returns nothing when the scrollport or its content is absent', () => {
    stubObserver()
    expect(observeDraftHeight({ current: null })).toBeUndefined()
    expect(observeDraftHeight({ current: document.createElement('div') })).toBeUndefined()
  })
})

describe('submitted draft listeners', () => {
  it('notifies collapse only when a submitted update leaves the draft empty', () => {
    const { editor } = makeEditor()
    const cleared = vi.fn()
    onTestFinished(installDraftSubmittedCollapse(editor, cleared))
    editor.update(() => { $getRoot().append($createParagraphNode().append($createTextNode('draft'))) }, { discrete: true })
    editor.update(() => { $getRoot().markDirty() }, { discrete: true, tag: [DRAFT_SUBMITTED_TAG] })
    expect(cleared).not.toHaveBeenCalled()
    editor.update(() => { $getRoot().clear() }, { discrete: true })
    expect(cleared).not.toHaveBeenCalled()
    editor.update(() => { $getRoot().clear() }, { discrete: true, tag: [DRAFT_SUBMITTED_TAG] })
    expect(cleared).toHaveBeenCalledOnce()
  })

  it('transfers focus from an emptied mobile editor to the composer card', () => {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (Linux; Android 14) Mobile' })
    const { editor, root } = makeEditor()
    const destination = document.createElement('div')
    destination.tabIndex = -1
    document.body.append(destination)
    onTestFinished(() => { destination.remove() })
    onTestFinished(installDraftKeyboardDismissal(editor, { current: destination }))
    root.focus()
    editor.update(() => { $getRoot().append($createParagraphNode().append($createTextNode('draft'))) }, { discrete: true })
    editor.update(() => { $getRoot().clear() }, { discrete: true, tag: [DRAFT_SUBMITTED_TAG] })
    expect(document.activeElement).toBe(destination)
    // A non-empty submitted update keeps the keyboard.
    root.focus()
    editor.update(() => { $getRoot().append($createParagraphNode().append($createTextNode('kept'))) }, { discrete: true, tag: [DRAFT_SUBMITTED_TAG] })
    expect(document.activeElement).toBe(root)
  })
})
