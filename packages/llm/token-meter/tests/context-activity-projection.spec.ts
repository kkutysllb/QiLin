/** Integration and pure-fold tests for the contextActivity session projection. */
import { describe, expect, it } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import SessionStore from '@qilin-agent/session'
import type { SessionEvent } from '@qilin-agent/session'
import SessionProjectionRegistry from '@qilin-agent/session-projection'
import TokenMeter from '@qilin-agent/token-meter'
import type { ContextActivityProjection } from '@qilin-agent/token-meter/client'
import { contextActivityProjectionDefinition } from '../src/activity-projection.ts'

function event(type: string, time: number, data: unknown = {}): SessionEvent {
  return { seq: 1, time, type, data } as unknown as SessionEvent
}

function usageEvent(time: number, usage: unknown): SessionEvent {
  return event('assistant/message', time, { usage })
}

function apply(state: ReturnType<typeof contextActivityProjectionDefinition.init>, next: SessionEvent) {
  return contextActivityProjectionDefinition.apply(state, next)
}

function run(events: readonly SessionEvent[]) {
  let state = contextActivityProjectionDefinition.init()
  for (const next of events) state = apply(state, next)
  return contextActivityProjectionDefinition.wire.view(state)
}

describe('contextActivity projection', () => {
  it('counts the first prompt in full, later growth, and ignores decreases', () => {
    const model = run([
      event('step/start', 1_000, { turn: 1, step: 1 }),
      usageEvent(61_000, { inputTokens: 100, cacheReadTokens: 20, cacheWriteTokens: 5, outputTokens: 50 }),
      usageEvent(121_000, { inputTokens: 120, cacheReadTokens: 25, cacheWriteTokens: 5, outputTokens: 20 }),
      usageEvent(181_000, { inputTokens: 70, cacheReadTokens: 10, outputTokens: 5 }),
      usageEvent(241_000, { inputTokens: 80, cacheReadTokens: 20, outputTokens: 5 }),
      event('session/title', 301_000, {}),
    ])
    expect(model).toEqual({
      bucketMs: 60_000,
      buckets: [
        { start: 0, addedTokens: 0 },
        { start: 60_000, addedTokens: 125 },
        { start: 120_000, addedTokens: 25 },
        { start: 180_000, addedTokens: 0 },
        { start: 240_000, addedTokens: 20 },
      ],
    })
  })

  it('reads stream usage when the settled event carries none and merges same-minute growth', () => {
    const usage = { inputTokens: 30, cacheReadTokens: 2, outputTokens: 1 }
    const stream = [{ type: 'chunk', time: 0, chunk: { type: 'usage', usage } }]
    const model = run([
      event('assistant/message', 1_000, { stream }),
      usageEvent(2_000, { inputTokens: 40, outputTokens: 1 }),
    ])
    expect(model.buckets).toEqual([{ start: 0, addedTokens: 40 }])
  })

  it('keeps out-of-order active buckets sorted and ignores non-finite times', () => {
    const later = event('user/message', 600_000, {})
    const earlier = event('user/message', 1_000, {})
    const initial = contextActivityProjectionDefinition.init()
    const afterLater = apply(initial, later)
    const afterEarlier = apply(afterLater, earlier)
    const state = apply(afterEarlier, usageEvent(1_000, { inputTokens: 10, outputTokens: 1 }))
    expect(contextActivityProjectionDefinition.wire.view(state).buckets).toEqual([
      { start: 0, addedTokens: 10 },
      { start: 600_000, addedTokens: 0 },
    ])
    const unchanged = apply(state, event('user/message', Number.NaN, {}))
    expect(unchanged).toBe(state)
    const noPrompt = apply(state, event('assistant/message', 700_000, {}))
    expect(contextActivityProjectionDefinition.wire.view(noPrompt).buckets.at(-1)).toEqual({
      start: 660_000, addedTokens: 0,
    })
  })

  it('coarsens active buckets by doubling the interval past the bound', () => {
    let state = contextActivityProjectionDefinition.init()
    for (let minute = 0; minute < 721; minute++) {
      state = apply(state, event('step/start', minute * 60_000 + 1_000, { turn: 1, step: minute + 1 }))
    }
    const view = contextActivityProjectionDefinition.wire.view(state)
    expect(view.bucketMs).toBe(120_000)
    expect(view.buckets.length).toBeLessThanOrEqual(720)
    expect(view.buckets.at(-1)?.start).toBe(Math.floor((720 * 60_000) / 120_000) * 120_000)
  })

  it('registers the view on TokenMeter and publishes it through the session projection registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(TokenMeter)
    const session = ctx.sessions.create()
    const value = ctx.sessionProjections.snapshot(session).values.contextActivity as ContextActivityProjection | undefined
    expect(value).toEqual({ bucketMs: 60_000, buckets: [] })
  })
})
