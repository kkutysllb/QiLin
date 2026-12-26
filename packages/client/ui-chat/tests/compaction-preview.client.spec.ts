/** compactionRows binds preview availability to the documentPreviews service lifetime. */
import { describe, expect, it } from 'vitest'
import { compactionRows } from '../src/client/chat/compaction-preview.ts'

function makeCtx() {
  const effects: Array<() => () => void> = []
  const ctx = {
    inject(_names: readonly string[], build: (scope: { effect: (fn: () => () => void) => () => void }) => unknown) {
      build({ effect: (fn: () => () => void) => { effects.push(fn); return fn() } })
    },
  }
  return { ctx: ctx as never, effects }
}

describe('compactionRows', () => {
  it('reports the preview host live while documentPreviews is injected and dead after its cleanup', () => {
    const { ctx, effects } = makeCtx()
    const rows = compactionRows(ctx)
    const injected = rows('s1' as never)
    expect(injected.hooks.compactionPreview.getSnapshot()).toBe(true)
    expect(injected.openCompaction).toBeUndefined()
    for (const dispose of effects.map(effect => effect())) dispose()
    expect(injected.hooks.compactionPreview.getSnapshot()).toBe(false)
  })

  it('keeps one shared availability store across sessions', () => {
    const { ctx } = makeCtx()
    const rows = compactionRows(ctx)
    const a = rows('a' as never)
    const b = rows('b' as never)
    expect(a.hooks.compactionPreview.getSnapshot()).toBe(b.hooks.compactionPreview.getSnapshot())
  })
})
