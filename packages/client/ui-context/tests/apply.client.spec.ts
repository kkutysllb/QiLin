/** Context plugin registration and dictionary parity over a minimal Client context. */
import { describe, expect, it } from 'vitest'
import type { Context } from '@qilin-agent/kylin'
import { ContextPanelCard } from '../src/client/ContextPanelCard.tsx'
import { ContextView } from '../src/client/ContextView.tsx'
import { apply as nodeApply } from '../src/index.ts'
import { apply, inject } from '../src/client/index.ts'
import { en, NS, zh } from '../src/client/locales.ts'

/** Fixtures deliberately omit fields the subject never reads; cast once at this named point. */
function fixture<T extends object>(value: object): T { return value as T }

function fakeContext() {
  const disposers: (() => void)[] = []
  const dictionaries: { ns: string; dicts: unknown }[] = []
  const views: { options: Record<string, unknown>; component: unknown }[] = []
  const opened: { sessionId: string; view: string; focus: string | undefined }[] = []
  const ctx = {
    uiConversation: {
      openView(sessionId: string, view: string, focus?: string) {
        opened.push({ sessionId, view, focus })
      },
    },
    effect(callback: () => (() => void) | undefined) {
      const dispose = callback()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    locale: {
      register(ns: string, dicts: unknown) {
        dictionaries.push({ ns, dicts })
        return () => {}
      },
      bind(ns: string) {
        return (key: keyof typeof zh) => ns === NS ? zh[key] ?? key : key
      },
    },
    slots: {
      inject(_name: string, callback: () => () => void) {
        return callback()
      },
      register(options: Record<string, unknown>, component: unknown) {
        const dispose = () => {}
        disposers.push(dispose)
        views.push({ options, component })
        return dispose
      },
    },
  }
  return { ctx: fixture<Context>(ctx), disposers, dictionaries, views, opened }
}

describe('ui-context plugin', () => {
  it('declares the slot, locale, and Conversation services it reads', () => {
    expect(inject).toEqual(['slots', 'locale', 'uiConversation'])
  })

  it('registers the Context dictionaries, the View after Trajectory, and the Environment section', () => {
    const { ctx, dictionaries, views, opened } = fakeContext()
    apply(ctx)
    expect(dictionaries).toEqual([{ ns: NS, dicts: { zh, en } }])
    expect(views).toHaveLength(2)
    const section = views[1]!
    expect(section.component).toBe(ContextPanelCard)
    expect(section.options).toMatchObject({ name: 'conversation.session.panel.section', id: 'context', order: 10, locale: NS })
    const face = (section.options.inject as (sessionId: string) => { openContext: (focus: string) => void })('s1')
    face.openContext('timeline')
    expect(opened).toEqual([{ sessionId: 's1', view: 'context', focus: 'timeline' }])
    const view = views[0]!
    expect(view.component).toBe(ContextView)
    expect(view.options).toMatchObject({ name: 'conversation.view', id: 'context', order: 15, locale: NS })
    expect(view.options.order).toBeGreaterThan(10)
    expect(view.options.order).toBeLessThan(20)
    const label = view.options.label as () => string
    expect(label()).toBe(zh['view.context'])
  })

  it('keeps the node-half entry a no-op Loader row', () => {
    expect(() => { nodeApply() }).not.toThrow()
  })

  it('keeps Chinese and English dictionaries key-identical', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort())
  })
})
