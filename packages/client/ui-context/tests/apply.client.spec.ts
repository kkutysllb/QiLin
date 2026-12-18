/** Context plugin registration and dictionary parity over a minimal Client context. */
import { describe, expect, it } from 'vitest'
import type { Context } from '@qilin-agent/kylin'
import { ContextView } from '../src/client/ContextView.tsx'
import { apply as nodeApply } from '../src/index.ts'
import { apply, inject } from '../src/client/index.ts'
import { en, NS, zh } from '../src/client/locales.ts'

function fakeContext() {
  const disposers: (() => void)[] = []
  const dictionaries: { ns: string; dicts: unknown }[] = []
  const views: { options: Record<string, unknown>; component: unknown }[] = []
  const ctx = {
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
  return { ctx: ctx as unknown as Context, disposers, dictionaries, views }
}

describe('ui-context plugin', () => {
  it('declares only the slot and locale services it reads', () => {
    expect(inject).toEqual(['slots', 'locale'])
  })

  it('registers the Context dictionaries and the View after Trajectory', () => {
    const { ctx, dictionaries, views } = fakeContext()
    apply(ctx)
    expect(dictionaries).toEqual([{ ns: NS, dicts: { zh, en } }])
    expect(views).toHaveLength(1)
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
