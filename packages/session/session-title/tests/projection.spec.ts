import { describe, expect, it } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { createUserMessage } from '@qilin-agent/llm'
import SessionStore, { SessionId, SessionLogOffset, SessionSeq } from '@qilin-agent/session'
import type { Session, SessionSeq as SessionSeqType } from '@qilin-agent/session'
import SessionProjectionRegistry from '@qilin-agent/session-projection'
import SessionTitleService, { SessionTitleProviderId } from '@qilin-agent/session-title'

const CONFIG = { fallbackMaxWords: 8, fallbackMaxBytes: 64, maxTitleBytes: 256 }

async function harness(withTitleService: boolean): Promise<{ ctx: Context; session: Session }> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  if (withTitleService) await ctx.plugin(SessionTitleService, CONFIG)
  return { ctx, session: ctx.sessions.create(SessionId('titled')) }
}

function appendTitle(session: Session, title: string): SessionSeqType {
  const messageSeq = session.snapshotEvents().find(event =>
    event.type === 'user/message' && event.data.source.kind === 'user')?.seq
    ?? session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'Title source' }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' }).seq
  return session.append('session/title', {
    title, messageSeqs: [messageSeq], source: { kind: 'fallback' },
  }).seq
}

describe('title projection unit', () => {
  it('serves null before the first title event', async () => {
    const { ctx, session } = await harness(true)
    const snapshot = ctx.sessionProjections.snapshot(session)
    expect(snapshot.values.title).toBeNull()
    expect(ctx.sessionProjections.checkpoint(session).title).toEqual({ ver: 1, seq: -1, val: null })
  })

  it('serves the latest title last-wins and notifies the change feed with the causing seq', async () => {
    const { ctx, session } = await harness(true)
    const changes: { key: string; value: unknown; seq: SessionSeqType }[] = []
    ctx.sessionProjections.onChanged((_session, key, value, seq) => {
      changes.push({ key, value, seq })
    })
    const firstSeq = appendTitle(session, 'First title')
    const secondSeq = appendTitle(session, 'Second title')
    session.append('turn/start', { turn: 1 })
    expect(changes.filter(change => change.key === 'title')).toEqual([
      // The first driven event (the appended user/message) publishes the initial null view once.
      { key: 'title', value: null, seq: SessionSeq(firstSeq - 1) },
      { key: 'title', value: 'First title', seq: firstSeq },
      { key: 'title', value: 'Second title', seq: secondSeq },
    ])
    const snapshot = ctx.sessionProjections.snapshot(session)
    expect(snapshot.values.title).toBe('Second title')
    expect(snapshot.asOfSeq).toBe(session.seq - 1)
  })

  it('round-trips a provider source with and without its model', async () => {
    const { ctx, session } = await harness(true)
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'Title source' }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    session.append('session/title', {
      title: 'Provider title',
      messageSeqs: [SessionSeq(0)],
      source: {
        kind: 'provider',
        provider: SessionTitleProviderId('native-flash'),
        model: { provider: 'deepseek', model: 'flash' },
      },
    })
    expect(ctx.sessionProjections.checkpoint(session).titleSnapshot).toMatchObject({
      val: {
        source: {
          kind: 'provider',
          provider: 'native-flash',
          model: { provider: 'deepseek', model: 'flash' },
        },
      },
    })
    // A provider source without a model keeps no model key at all.
    session.append('session/title', {
      title: 'Provider title without model',
      messageSeqs: [SessionSeq(0)],
      source: { kind: 'provider', provider: SessionTitleProviderId('native-flash') },
    })
    expect(ctx.sessionProjections.checkpoint(session).titleSnapshot).toMatchObject({
      val: { source: { kind: 'provider', provider: 'native-flash' } },
    })
    const withoutModel = ctx.sessionProjections.checkpoint(session).titleSnapshot as
      { val?: { source?: Record<string, unknown> } } | undefined
    expect(withoutModel?.val?.source).not.toHaveProperty('model')
  })

  it('restores provider title sources with and without a model through the checkpoint view', async () => {
    const { ctx, session } = await harness(true)
    const version = ctx.sessionProjections.checkpoint(session).titleSnapshot?.ver
    expect(version).toBeDefined()
    const base = { title: 'Provider title', messageSeqs: [SessionSeq(0)], eventSeq: SessionSeq(1), updatedAt: 1 }
    const withModel = {
      ...base,
      source: { kind: 'provider', provider: 'native-flash', model: { provider: 'deepseek', model: 'flash' } },
    }
    expect(ctx.sessionProjections.viewCheckpoint({
      titleSnapshot: { ver: version!, seq: 0, val: withModel },
    } as never)).toMatchObject({
      titleSnapshot: { source: { kind: 'provider', provider: 'native-flash', model: { provider: 'deepseek', model: 'flash' } } },
    })
    // A provider source without a model restores without a model key.
    const bare = { ...base, title: 'Bare provider', source: { kind: 'provider', provider: 'native-flash' } }
    const restored = ctx.sessionProjections.viewCheckpoint({
      titleSnapshot: { ver: version!, seq: 0, val: bare },
    } as never)
    expect(restored.titleSnapshot).toMatchObject({ source: { kind: 'provider', provider: 'native-flash' } })
    expect(restored.titleSnapshot?.source).not.toHaveProperty('model')
  })

  it('folds the rich title snapshot into the cache-facing projection', async () => {
    const { ctx, session } = await harness(true)
    expect(ctx.sessionProjections.checkpoint(session).titleSnapshot).toEqual({ ver: 1, seq: -1, val: null })
    appendTitle(session, 'Rich title')
    const value = ctx.sessionProjections.snapshot(session).values.titleSnapshot
    expect(value).toMatchObject({
      title: 'Rich title',
      source: { kind: 'fallback' },
      messageSeqs: [SessionSeq(0)],
      eventSeq: SessionSeq(1),
    })
    expect(value?.updatedAt).toBeGreaterThan(0)
  })

  it('reads the version-1 string checkpoint format used by existing title caches', async () => {
    const { ctx } = await harness(true)

    expect(ctx.sessionProjections.viewCheckpoint({
      title: { ver: 1, seq: SessionSeq(8), val: 'Cached title' },
    })).toEqual({ title: 'Cached title' })
  })

  it('folds titles already in the log when the service mounts late (lazy cell build)', async () => {
    const { ctx, session } = await harness(false)
    appendTitle(session, 'Pre-mount title')
    await ctx.plugin(SessionTitleService, CONFIG)
    expect(ctx.sessionProjections.snapshot(session).values.title).toBe('Pre-mount title')
  })

  it('has no title key without the title service, and drops it when the service unloads (HMR safety)', async () => {
    const { ctx, session } = await harness(false)
    expect('title' in ctx.sessionProjections.snapshot(session).values).toBe(false)
    const fiber = await ctx.plugin(SessionTitleService, CONFIG)
    appendTitle(session, 'Ephemeral')
    expect(ctx.sessionProjections.snapshot(session).values.title).toBe('Ephemeral')
    await fiber.dispose()
    expect('title' in ctx.sessionProjections.snapshot(session).values).toBe(false)
  })

  it('keeps thousands of title inputs as a bounded aggregate and checkpoints it', async () => {
    const { ctx, session } = await harness(false)
    session.append('turn/start', { turn: 1 })
    for (let index = 0; index < 5_000; index++) {
      session.append('user/message', createUserMessage({
        content: [{ type: 'text', text: `message ${String(index)}` }],
        source: { kind: 'user' },
      }), { surfaceOp: 'append' })
    }
    await ctx.plugin(SessionTitleService, CONFIG)

    const state = ctx.sessionProjections.stateOf(session, 'titleInput')
    expect(state?.count).toBe(5_000)
    expect(state?.first?.text).toBe('message 0')
    expect(state?.lastSeq).toBe(session.seq - 1)
    expect(ctx.sessionProjections.checkpoint(session).titleInput).toBeDefined()
  })

  it('rejects a version-matching checkpoint with inconsistent title input counters', async () => {
    const { ctx, session } = await harness(true)
    const checkpoint = ctx.sessionProjections.checkpoint(session)
    const row = checkpoint.titleInput
    expect(row).toBeDefined()
    const invalidStates = [
      { first: null, count: 1, lastSeq: null },
      { first: { seq: 1, text: 'first' }, count: 1, lastSeq: null },
      { first: { seq: 1, text: 'first' }, count: 0, lastSeq: 1 },
      { first: { seq: 2, text: 'first' }, count: 1, lastSeq: 1 },
    ]
    for (const state of invalidStates) {
      const malformed = {
        ...checkpoint,
        titleInput: { ...row!, val: state },
      }
      expect(() => ctx.sessionProjections.restore(
        malformed, [], SessionLogOffset(0), session.header, session.inheritedEventCount,
      ))
        .toThrow(/title input state must pair its count with first and last message seqs/)
    }

    expect(() => ctx.sessionProjections.restore({
      ...checkpoint,
      titleInput: {
        ...row!,
        val: { first: { seq: 1, text: 'first' }, count: 1, lastSeq: 1 },
      },
    }, [], SessionLogOffset(0), session.header, session.inheritedEventCount)).not.toThrow()
  })
})
