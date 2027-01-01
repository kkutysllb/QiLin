// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useSyncExternalStore, type ComponentProps } from 'react'
import { DockLayout, DockSurface } from '../src/components/DockSurface.tsx'
import { FloatLayer } from '../src/components/FloatLayer.tsx'
import { TabLayout } from '../src/components/TabLayout.tsx'
import { DockController } from '../src/engine/controller.ts'
import { getNode, getPane } from '../src/engine/tree.ts'
import type { PaneCallbacks } from '../src/components/render.ts'
import type { TabId } from '../src/contract/types.ts'
import { followPointer } from '../src/components/pointer.ts'
import { seededController, TEST_LABELS } from './fixtures.client.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function mounted(controller = seededController(), options: Partial<ComponentProps<typeof TabLayout>> = {}) {
  const callbacks: PaneCallbacks = {
    onFocusTab: (id) => { controller.focusTab(id); redraw() },
    onFocusPane: (id) => { controller.focusPane(id); redraw() },
    onSplitPane: vi.fn(), onAddTab: vi.fn(), onCloseTab: vi.fn(), onTabPressed: vi.fn(), onDividerPressed: vi.fn(),
    splitBlock: () => undefined, canAddTab: () => true, canCloseTab: () => true,
    dropTarget: undefined, draggingTabId: undefined, labels: TEST_LABELS,
    renderTab: tab => <input data-body={tab.id} defaultValue={tab.title} />,
    renderTabTitle: undefined, renderTabIcon: undefined, renderTabBadge: undefined, renderTabMenuItems: undefined,
    chromePaneId: getPane(controller.getSnapshot().state, controller.getSnapshot().state.rootId).id,
    chrome: undefined,
  }
  const props = () => ({ state: controller.getSnapshot().state, callbacks, intents: controller, preview: undefined, ...options })
  const view = render(<TabLayout {...props()} />)
  function redraw(next: typeof options = {}) {
    options = { ...options, ...next }
    view.rerender(<TabLayout {...props()} />)
  }
  const node = (selector: string): HTMLElement => {
    const element = view.container.querySelector<HTMLElement>(selector)
    if (element === null) throw new Error(`missing ${selector}`)
    return element
  }
  return { controller, view, redraw, callbacks, node, body: (id: TabId) => node(`[data-body="${id}"]`) }
}

/** A yes-or-no answer about tabs behind a subscription of its own, as an embedder's hook supplies it; at most one tab answers yes. */
function tabFlag() {
  let flagged: TabId | undefined
  const listeners = new Set<() => void>()
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }
  return {
    useFlag: (tabId: TabId) => useSyncExternalStore(subscribe, () => flagged === tabId),
    flag: (tabId: TabId | undefined) => {
      act(() => {
        flagged = tabId
        for (const listener of listeners) listener()
      })
    },
  }
}

it('keeps a hidden body only while its own subscription retains the tab', () => {
  const { useFlag: useTabKeepMounted, flag: retain } = tabFlag()
  const controller = seededController()
  controller.setExpanded(true)
  const first = getPane(controller.getSnapshot().state, controller.getSnapshot().state.rootId).tabs[0]!
  const second = controller.openContent({ kind: 'file', contentId: 'file:b', title: 'B' })
  const h = mounted(controller, { keepMounted: () => false, useTabKeepMounted })
  const body = h.body(second)
  retain(second)
  fireEvent.click(h.node(`[data-dockkit-tab="${first}"]`))
  expect(h.body(second)).toBe(body)
  h.redraw({ active: false })
  expect(h.body(second)).toBe(body)
  expect(h.view.container.querySelector(`[data-body="${first}"]`)).toBeNull()
  // The layout itself does not change, so only the subscription can unmount the body.
  retain(undefined)
  expect(body.isConnected).toBe(false)
})

/** What an embedder passes for `controller`'s current layout. */
function surfaceProps(controller: DockController) {
  return { state: controller.getSnapshot().state, canSplit: true, intents: controller, labels: TEST_LABELS, renderTab: () => null }
}

const marked = () => [...document.querySelectorAll('[data-dockkit-tab-dirty]')]
/** The tabs whose accessible name says they hold unsaved changes. */
const announced = () => screen.queryAllByRole('tab', { name: new RegExp(TEST_LABELS.unsavedTab, 'u') })

it.each([
  { name: 'DockSurface', Layout: DockSurface },
  { name: 'DockLayout', Layout: DockLayout },
])('marks a tab with unsaved changes on its chip in a $name, closable or not, without rendering the other chips again', ({ Layout }) => {
  const { useFlag: useTabDirty, flag } = tabFlag()
  const controller = seededController()
  controller.setExpanded(true)
  const background = getPane(controller.getSnapshot().state, controller.getSnapshot().state.rootId).tabs[0]!
  controller.openContent({ kind: 'file', contentId: 'file:b', title: 'B' })
  const closeTab = vi.spyOn(controller, 'closeTab').mockReturnValue()
  flag(background)
  const { unmount } = render(<Layout {...surfaceProps(controller)} />)
  expect(marked()).toEqual([])
  unmount()

  flag(undefined)
  const renderTabTitle = vi.fn<NonNullable<PaneCallbacks['renderTabTitle']>>(tab => tab.title)
  const props = { ...surfaceProps(controller), renderTabTitle, useTabDirty }
  const view = render(<Layout {...props} />)
  expect(marked()).toEqual([])
  expect(announced()).toEqual([])
  renderTabTitle.mockClear()
  flag(background)
  expect(renderTabTitle.mock.calls.map(([tab]) => tab.id)).toEqual([background])
  const chip = view.container.querySelector<HTMLElement>(`[data-dockkit-tab="${background}"]`)!
  expect(marked()).toEqual([chip])
  expect(announced()).toEqual([chip])
  expect(chip.getAttribute('data-dockkit-tab-dirty')).toBe(background)
  expect(chip.querySelectorAll('[data-dockkit-tab-close] > [aria-hidden="true"]')).toHaveLength(2)
  fireEvent.click(within(chip).getByRole('button', { name: TEST_LABELS.closeTab }))
  expect(closeTab).toHaveBeenCalledExactlyOnceWith(background)

  view.rerender(<Layout {...props} canCloseTab={() => false} />)
  expect(marked()).toEqual([chip])
  expect(announced()).toEqual([chip])
  expect(chip.querySelector('[data-dockkit-tab-close]')).toBeNull()
  expect(chip.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1)
  flag(undefined)
  expect(marked()).toEqual([])
  expect(announced()).toEqual([])
  expect(chip.querySelector('[aria-hidden="true"]')).toBeNull()
})

it.each([
  { name: 'DockLayout', Layout: DockLayout },
  { name: 'FloatLayer', Layout: FloatLayer },
])('marks a floating tab with unsaved changes in its header in a $name', ({ Layout }) => {
  const { useFlag: useTabDirty, flag } = tabFlag()
  const controller = seededController()
  const tab = controller.openContent({ kind: 'file', contentId: 'file:a', title: 'A' })
  controller.floatTab(tab)
  flag(tab)
  const { unmount } = render(<Layout {...surfaceProps(controller)} />)
  expect(marked()).toEqual([])
  unmount()

  render(<Layout {...surfaceProps(controller)} useTabDirty={useTabDirty} />)
  expect(marked().map(mark => [mark.getAttribute('data-dockkit-tab-dirty'), mark.closest('[data-dockkit-float-grip]') !== null]))
    .toEqual([[tab, true]])
  const title = document.querySelector<HTMLElement>('[data-dockkit-float-title]')!
  expect(within(title).getByText(TEST_LABELS.unsavedTab).closest('[aria-hidden="true"]')).toBeNull()
  flag(undefined)
  expect(marked()).toEqual([])
  expect(title.textContent).toBe('A')
})

it('retains visited bodies and hands keyboard focus to the newly selected strip', () => {
  const controller = seededController()
  controller.setExpanded(true)
  const first = getPane(controller.getSnapshot().state, controller.getSnapshot().state.rootId).tabs[0]!
  const second = controller.openContent({ kind: 'file', contentId: 'file:b', title: 'B' })
  controller.focusTab(first)
  const h = mounted(controller, { keepMounted: () => true })
  const original = h.body(first)
  expect(h.view.container.querySelector(`[data-body="${second}"]`)).toBeNull()
  const chip = h.node(`[data-dockkit-tab="${second}"]`)
  chip.focus()
  fireEvent.click(chip)
  expect(document.activeElement).toBe(h.node(`[data-dockkit-content="${second}"] [data-dockkit-tab="${second}"]`))
  expect(h.body(first)).toBe(original)
  expect(original.closest('[data-dockkit-host]')).toHaveProperty('hidden', true)
  fireEvent.click(h.node(`[data-dockkit-content="${second}"] [data-dockkit-tab="${second}"]`))
  const body = h.body(second)
  body.focus()
  h.redraw({ active: false })
  expect(body.closest('[data-dockkit-content]')).toHaveProperty('inert', true)
  expect(document.activeElement).not.toBe(body)
  fireEvent.focus(body)
  h.redraw({ active: true })
  expect(h.body(second)).toBe(body)
  expect(body.closest('[data-dockkit-content]')).toHaveProperty('inert', false)
  act(() => { controller.setExpanded(false); h.redraw() })
  expect(h.body(second)).toBe(body)
})

it('keeps body ancestors through pane moves, floating, raising and docking', () => {
  const controller = seededController()
  controller.setExpanded(true)
  const tab = controller.openContent({ kind: 'file', contentId: 'file:a', title: 'A' })
  const h = mounted(controller, { keepMounted: () => true })
  const body = h.body(tab)
  const host = body.closest('[data-dockkit-host]')!
  act(() => { controller.splitPane(); h.redraw() })
  expect(h.view.container.querySelectorAll('[data-dockkit-pane]')).toHaveLength(2)
  const state = controller.getSnapshot().state
  const split = getNode(state, state.rootId)
  if (split.kind !== 'split') throw new Error('expected a split')
  h.redraw({ preview: { splitId: split.id, sizes: [0.3, 0.7] } })
  expect(h.node('[data-dockkit-split]').style.gridTemplateColumns).toContain('0.3fr')
  fireEvent.pointerDown(h.node('[data-dockkit-divider]'), { button: 0, pointerId: 1 })
  expect(h.callbacks.onDividerPressed).toHaveBeenCalledOnce()
  h.redraw({ preview: undefined })
  const secondPane = getPane(state, split.children[1]!).id
  fireEvent.click(h.node(`[data-dockkit-content="${tab}"] [data-dockkit-tab="${tab}"]`))
  expect(controller.getSnapshot().state.activePaneId).toBe(split.children[0])
  act(() => { controller.focusPane(secondPane); h.redraw() })
  fireEvent.focus(body)
  expect(controller.getSnapshot().state.activePaneId).toBe(split.children[0])
  act(() => { controller.focusPane(secondPane); h.redraw() })
  fireEvent.pointerDown(h.node(`[data-dockkit-content="${tab}"]`), { button: 0, pointerId: 1 })
  fireEvent.click(body)
  fireEvent.focus(body)
  expect(controller.getSnapshot().state.activePaneId).toBe(getPane(state, split.children[0]!).id)
  act(() => { controller.placeTab(tab, secondPane, 0); h.redraw() })
  expect(h.body(tab)).toBe(body)
  expect(body.closest('[data-dockkit-host]')).toBe(host)
  act(() => { controller.floatTab(tab); h.redraw() })
  const floating = controller.getSnapshot().state.floats[0]!
  expect(body.closest('[data-dockkit-host]')).toBe(host)
  expect(host.getAttribute('data-dockkit-host')).toBe('float')
  act(() => { controller.setExpanded(false); h.redraw() })
  expect(body.closest('[data-dockkit-content]')?.getAttribute('aria-hidden')).toBeNull()
  fireEvent.pointerDown(h.node(`[data-dockkit-float="${floating}"]`), { pointerId: 1, button: 0 })
  fireEvent.click(h.node(`[data-dockkit-float="${floating}"]`))
  fireEvent.focus(body)
  const resize = h.node('[data-dockkit-float-resize]')
  fireEvent.pointerDown(resize, { pointerId: 2, button: 0, clientX: 500, clientY: 400 })
  fireEvent.pointerMove(window, { pointerId: 2, clientX: 540, clientY: 440 })
  fireEvent.pointerUp(window, { pointerId: 2, clientX: 540, clientY: 440 })
  act(() => { h.redraw(); controller.unfloatPane(floating); h.redraw() })
  expect(h.body(tab)).toBe(body)
  expect(body.closest('[data-dockkit-host]')).toBe(host)
})

it('does not re-render a docked or floating body while a float gesture redraws the layout', () => {
  const controller = seededController()
  controller.setExpanded(true)
  const tab = controller.openContent({ kind: 'file', contentId: 'file:a', title: 'A' })
  controller.openContent({ kind: 'file', contentId: 'file:b', title: 'B' })
  controller.floatTab(tab, { x: 100, y: 80, width: 300, height: 200 })
  const h = mounted(controller, { keepMounted: () => true })
  const renderTab = vi.fn(h.callbacks.renderTab)
  h.redraw({ callbacks: { ...h.callbacks, renderTab } })
  const rendered = renderTab.mock.calls.length
  expect(rendered).toBeGreaterThan(0)
  const floating = controller.getSnapshot().state.floats[0]!
  fireEvent.pointerDown(h.node(`[data-dockkit-float="${floating}"] [data-dockkit-float-grip]`),
    { pointerId: 3, button: 0, clientX: 150, clientY: 90 })
  for (const x of [170, 190, 210]) fireEvent.pointerMove(window, { pointerId: 3, clientX: x, clientY: 90 })
  expect(h.node(`[data-dockkit-float="${floating}"]`).style.left).toBe('160px')
  expect(renderTab).toHaveBeenCalledTimes(rendered)
  fireEvent.pointerUp(window, { pointerId: 3, clientX: 210, clientY: 90 })
  // A new renderer is how an embedder refreshes its bodies.
  const next = vi.fn(h.callbacks.renderTab)
  h.redraw({ callbacks: { ...h.callbacks, renderTab: next } })
  expect(next).toHaveBeenCalledTimes(rendered)
})

it('unmounts unretained bodies and restores focus to their replacement strip', () => {
  const controller = seededController()
  controller.setExpanded(true)
  const first = getPane(controller.getSnapshot().state, controller.getSnapshot().state.rootId).tabs[0]!
  const second = controller.openContent({ kind: 'file', contentId: 'file:b', title: 'B' })
  controller.focusTab(first)
  const h = mounted(controller)
  const original = h.body(first)
  fireEvent.click(h.node(`[data-dockkit-tab="${second}"]`))
  expect(original.isConnected).toBe(false)
  h.redraw({ active: false })
  expect(h.view.container.querySelector('[data-body]')).toBeNull()
  h.redraw({ active: true })
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  fireEvent.click(h.node(`[data-dockkit-tab="${first}"]`))
  expect(focus).toHaveBeenCalled()
})

it.for(['new-control', 'origin-control', 'document', 'no-focus'] as const)('transfers tab focus without overriding a new owner: %s', (kind, test) => {
  const controller = seededController()
  controller.setExpanded(true)
  const first = getPane(controller.getSnapshot().state, controller.getSnapshot().state.rootId).tabs[0]!
  const second = controller.openContent({ kind: 'file', contentId: 'file:b', title: 'B' })
  controller.focusTab(first)
  const h = mounted(controller)
  const control = document.createElement('button')
  document.body.append(control)
  test.onTestFinished(() => { control.remove() })
  if (kind === 'origin-control') control.focus()
  vi.spyOn(h.callbacks, 'onFocusTab').mockImplementation((id) => {
    if (kind === 'new-control') control.focus()
    if (kind === 'document' || kind === 'no-focus') {
      vi.spyOn(document, 'activeElement', 'get').mockReturnValue(kind === 'document' ? document.documentElement : null)
    }
    controller.focusTab(id)
    h.redraw()
  })
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  fireEvent.click(h.node(`[data-dockkit-tab="${second}"]`))
  if (kind === 'new-control') expect(document.activeElement).toBe(control)
  else expect(focus).toHaveBeenCalledWith({ preventScroll: true })
})

it('does not require a docked strip when a selected tab becomes floating in the same update', () => {
  const controller = seededController()
  controller.setExpanded(true)
  const first = getPane(controller.getSnapshot().state, controller.getSnapshot().state.rootId).tabs[0]!
  const second = controller.openContent({ kind: 'file', contentId: 'file:b', title: 'B' })
  controller.focusTab(first)
  const h = mounted(controller)
  vi.spyOn(h.callbacks, 'onFocusTab').mockImplementation((id) => {
    controller.focusTab(id)
    controller.floatTab(id)
    h.redraw()
  })
  fireEvent.click(h.node(`[data-dockkit-tab="${second}"]`))
  expect(h.node(`[data-dockkit-content="${second}"]`).hasAttribute('data-dockkit-float')).toBe(true)
})

it('renders an empty pane and rejects unsupported docked trees', () => {
  const controller = new DockController()
  controller.setExpanded(true)
  const h = mounted(controller)
  expect(h.node('[data-dockkit-empty]')).toBeDefined()
  controller.openContent({ kind: 'file', contentId: 'file:a', title: 'A' })
  controller.splitPane()
  const state = controller.getSnapshot().state
  const root = getNode(state, state.rootId)
  if (root.kind !== 'split') throw new Error('expected a split')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const suppress = (event: ErrorEvent): void => {
    if (event.error instanceof Error && event.error.message === 'DockLayout requires one pane or two horizontally split panes') {
      event.preventDefault()
    }
  }
  window.addEventListener('error', suppress)
  try {
    expect(() =>{  h.redraw({ state: { ...state, nodes: { ...state.nodes, [root.id]: { ...root, axis: 'column' } } } }) })
      .toThrow('two horizontally split panes')
  } finally {
    window.removeEventListener('error', suppress)
  }
})

it('keeps the newer drag shield when an older follower detaches', () => {
  const element = document.createElement('div')
  const followers = { move: vi.fn(), up: vi.fn(), cancel: vi.fn() }
  const first = followPointer(element, 1, followers)
  const older = document.body.lastElementChild!
  const second = followPointer(element, 2, followers)
  const newer = document.body.lastElementChild!
  try {
    first()
    expect(older.isConnected).toBe(false)
    expect(newer.isConnected).toBe(true)
    fireEvent.lostPointerCapture(element, { pointerId: 2 })
    fireEvent.pointerUp(newer, { pointerId: 1 })
    expect(newer.isConnected).toBe(true)
    fireEvent.pointerUp(newer, { pointerId: 2 })
    expect(newer.isConnected).toBe(false)
    expect(followers.up).toHaveBeenCalledOnce()
  } finally {
    first()
    second()
  }
})

it('cancels a floating drag on window blur and removes the shield before the next press', () => {
  const controller = seededController()
  const id = controller.openContent({ contentId: 'file:example', title: 'Example', kind: 'file' })
  const pane = controller.floatTab(id, { x: 100, y: 80, width: 360, height: 240 })
  const h = mounted(controller)
  const grip = h.node('[data-dockkit-float-grip]')
  const before = controller.getSnapshot()
  fireEvent.pointerDown(grip, { pointerId: 1, button: 0, clientX: 150, clientY: 100 })
  fireEvent.pointerMove(window, { pointerId: 1, clientX: 250, clientY: 180 })
  const shield = document.body.lastElementChild!
  expect(h.node(`[data-dockkit-float="${pane}"]`).style.left).toBe('200px')
  fireEvent.blur(window)
  expect(shield.isConnected).toBe(false)
  expect(h.node(`[data-dockkit-float="${pane}"]`).style.left).toBe('')
  fireEvent.pointerUp(window, { pointerId: 1, clientX: 250, clientY: 180 })
  expect(controller.getSnapshot()).toBe(before)
})
it.each([
  { active: false, targetControl: false },
  { active: true, targetControl: false },
  { active: false, targetControl: true },
  { active: true, targetControl: true },
])('closes a tab by middle click without selecting it first (active: $active, close control: $targetControl)', ({ active, targetControl }) => {
  const controller = seededController()
  const first = controller.openContent({ kind: 'file', contentId: 'file:a', title: 'A' })
  const second = controller.openContent({ kind: 'file', contentId: 'file:b', title: 'B' })
  const h = mounted(controller)
  const focus = vi.spyOn(h.callbacks, 'onFocusTab')
  const close = vi.spyOn(h.callbacks, 'onCloseTab').mockImplementation((id) => {
    controller.closeTab(id)
    h.redraw()
  })
  const target = active ? second : first
  const chip = h.node(`[data-dockkit-tab="${target}"]${targetControl ? ' [data-dockkit-tab-close]' : ''}`)
  fireEvent.pointerDown(chip, { button: 1, pointerId: 7 })
  expect(fireEvent.mouseDown(chip, { button: 1 })).toBe(false)
  expect(close).not.toHaveBeenCalled()
  expect(h.callbacks.onTabPressed).not.toHaveBeenCalled()
  fireEvent.pointerUp(chip, { button: 1, pointerId: 7 })
  fireEvent.mouseUp(chip, { button: 1 })
  expect(fireEvent(chip, new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }))).toBe(false)
  expect(close).toHaveBeenCalledExactlyOnceWith(target)
  expect(focus).not.toHaveBeenCalled()
  expect(h.view.container.querySelector(`[data-dockkit-tab="${target}"]`)).toBeNull()
  expect(h.node(`[data-dockkit-tab="${active ? first : second}"]`).getAttribute('aria-selected')).toBe('true')
})

it('keeps an unclosable tab on middle click', () => {
  const h = mounted()
  vi.spyOn(h.callbacks, 'canCloseTab').mockReturnValue(false)
  h.redraw()
  const chip = h.node('[data-dockkit-tab]')
  fireEvent(chip, new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }))
  expect(h.callbacks.onCloseTab).not.toHaveBeenCalled()
  expect(h.node('[data-dockkit-tab]')).toBe(chip)
})

it('does not treat a middle click inside the tab menu as a click on the tab title', () => {
  const h = mounted()
  fireEvent.contextMenu(h.node('[data-dockkit-tab]'))
  const item = h.view.getByRole('menuitem', { name: TEST_LABELS.closeTab })
  fireEvent(item, new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }))
  expect(h.callbacks.onCloseTab).not.toHaveBeenCalled()
})

it('keeps primary selection and secondary menus separate from middle-click closing', () => {
  const h = mounted()
  const chip = h.node('[data-dockkit-tab]')
  for (const button of [0, 2]) {
    expect(fireEvent.mouseDown(chip, { button })).toBe(true)
    fireEvent.pointerDown(chip, { button, pointerId: 7 })
    expect(fireEvent(chip, new MouseEvent('auxclick', { button, bubbles: true, cancelable: true }))).toBe(true)
  }
  expect(h.callbacks.onTabPressed).toHaveBeenCalledTimes(1)
  expect(h.callbacks.onCloseTab).not.toHaveBeenCalled()
})
