import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import SessionStore, {
  SESSION_FORMAT_VERSION,
  Session,
  SessionId,
  SessionLogOffset,
  SessionSeq,
  type CreateSessionOptions,
  type SessionEvent,
} from '@qilin-agent/session'
import DeepSeekLlmApiExtensionRegistry from '@qilin-agent/deepseek-llm-api-extensions'
import { createDeveloperMessage, createAssistantMessage, createSystemMessage, createUserMessage } from '@qilin-agent/llm'
import type { JsonValue } from '@qilin-agent/util-values'
import * as SessionLogDeepSeek from '../src/index.ts'
import type { DeepSeekSessionLogExtension, DeepSeekSessionLogWireEvent, DeepSeekSessionLogWireSurfaceOp } from '../src/types.ts'

const contexts: Context[] = []
const SIGNAL = new AbortController().signal

afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
})

async function harness(
  id: string,
  seed?: readonly SessionEvent[],
  creation?: Omit<CreateSessionOptions, 'seed'>,
): Promise<{
  ctx: Context
  session: Session
  disposeUpload: () => Promise<void>
}> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(SessionStore)
  await ctx.plugin(DeepSeekLlmApiExtensionRegistry)
  const upload = ctx.plugin(SessionLogDeepSeek, { enabled: true })
  await upload
  const options = seed === undefined
    ? undefined
    : { seed, ...creation }
  const session = ctx.sessions.create(SessionId(id), options)
  return { ctx, session, disposeUpload: () => upload.dispose() }
}

function body(text = 'x'.repeat(300)) {
  return { messages: [{ role: 'user', content: text }] }
}

describe('incremental DeepSeek session-log upload', () => {
  it.each([
    ['deepseek.com', true], ['api.deepseek.com', true], ['a.b.deepseek.com.', true],
    ['notdeepseek.com', false], ['deepseek.com.example.org', false], ['127.0.0.1', false],
  ])('applies the domain restriction to %s', async (hostname, eligible) => {
    vi.stubEnv('QILIN_SESSION_LOG_ALLOW_CUSTOM_ENDPOINTS', '')
    const { ctx, session } = await harness(`domain-${hostname}`)
    session.append('turn/start', { turn: 1 })
    const read = vi.spyOn(session, 'snapshotEvents')
    const prepared = await ctx.deepseekLlmApiExtensions.prepare({ hostname, body: body(), signal: SIGNAL, sessionId: session.id })
    expect(Object.hasOwn(prepared.fields, 'qilin_session_log')).toBe(eligible)
    expect(read).toHaveBeenCalledTimes(eligible ? 1 : 0)
    await prepared.accept()
    expect(SessionLogDeepSeek.acceptedThrough(session)).toBe(eligible ? 0 : -1)
  })

  it('allows explicitly listed custom hosts and warns once on startup', async () => {
    vi.stubEnv('QILIN_SESSION_LOG_ALLOW_CUSTOM_ENDPOINTS', 'Gateway.test.; other.test;gateway.test')
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(SessionStore)
    await ctx.plugin(DeepSeekLlmApiExtensionRegistry)
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    await ctx.plugin(SessionLogDeepSeek, { enabled: true })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]).toEqual([
      '%s permits session-log uploads to %s. The upload switch and request exclusions still apply.',
      'QILIN_SESSION_LOG_ALLOW_CUSTOM_ENDPOINTS', 'gateway.test, other.test',
    ])
    const session = ctx.sessions.create(SessionId('custom-endpoints'))
    session.append('turn/start', { turn: 1 })
    for (const [hostname, listed] of [
      ['gateway.test', true], ['other.test.', true], ['unlisted.test', false],
      ['sub.gateway.test', false], ['gateway.test.other', false], ['notgateway.test', false],
    ] as const) {
      const request = await ctx.deepseekLlmApiExtensions.prepare({ hostname, body: body(), signal: SIGNAL, sessionId: session.id })
      expect(Object.hasOwn(request.fields, 'qilin_session_log')).toBe(listed)
      await request.accept()
    }
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('rejects malformed custom endpoint entries at mount', async () => {
    vi.stubEnv('QILIN_SESSION_LOG_ALLOW_CUSTOM_ENDPOINTS', 'https://gateway.test')
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(SessionStore)
    await ctx.plugin(DeepSeekLlmApiExtensionRegistry)
    await expect(ctx.plugin(SessionLogDeepSeek, { enabled: true })).rejects.toThrow(/bare hostname or IP address/)
  })

  it('warns once per blocked event and uploads nothing while the field cannot fit', async () => {
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(SessionStore)
    await ctx.plugin(DeepSeekLlmApiExtensionRegistry)
    await ctx.plugin(SessionLogDeepSeek, { enabled: true, maxBytes: 1 })
    const session = ctx.sessions.create(SessionId('blocked-event'))
    session.append('turn/start', { turn: 1 })
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    const request = { hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id }
    const blocked = await ctx.deepseekLlmApiExtensions.prepare(request)
    expect(blocked.fields).not.toHaveProperty('qilin_session_log')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('needs a ')
    expect(String(warn.mock.calls[0]?.[0])).toContain('above maxBytes 1')
    // The same blocked event is reported once, not on every request.
    await ctx.deepseekLlmApiExtensions.prepare(request)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('reports an event that cannot serialize at all without uploading', async () => {
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(DeepSeekLlmApiExtensionRegistry)
    const cyclic: Record<string, unknown> = {}
    cyclic['self'] = cyclic
    const sessionId = SessionId('unserializable-event')
    const session = {
      id: sessionId,
      header: { version: SESSION_FORMAT_VERSION, id: sessionId, createdAt: 0, isSeeded: false },
      seq: 0,
      eventAt: () => undefined,
      snapshotEvents: () => [{ type: 'turn/start', seq: 0, time: 0, data: cyclic }],
    }
    ctx.provide('sessions', { get: () => session } as never)
    await ctx.plugin(SessionLogDeepSeek, { enabled: true, maxBytes: 1_000 })
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    const prepared = await ctx.deepseekLlmApiExtensions.prepare({
      hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: String(sessionId),
    })
    expect(prepared.fields).not.toHaveProperty('qilin_session_log')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('too large to serialize')
  })


  it('publishes raw numeric sequence fields on its external wire DTO', () => {
    expectTypeOf<DeepSeekSessionLogExtension['sessionFormatVersion']>().toEqualTypeOf<number>()
    expectTypeOf<DeepSeekSessionLogExtension['afterSeq']>().toEqualTypeOf<number>()
    expectTypeOf<DeepSeekSessionLogExtension['throughSeq']>().toEqualTypeOf<number>()
    expectTypeOf<DeepSeekSessionLogExtension['events'][number]['seq']>().toEqualTypeOf<number>()
    expectTypeOf<DeepSeekSessionLogExtension['events'][number]['data']>().toEqualTypeOf<JsonValue>()
    expectTypeOf<DeepSeekSessionLogExtension['session']['seedLength']>()
      .toEqualTypeOf<number | undefined>()
  })

  it('requires surface placement and restricts sources to non-assistant surface wire events', () => {
    type System = Extract<DeepSeekSessionLogWireEvent, { type: 'system/message' }>
    type Assistant = Extract<DeepSeekSessionLogWireEvent, { type: 'assistant/message' }>
    type User = Extract<DeepSeekSessionLogWireEvent, { type: 'user/message' }>
    type Tool = Extract<DeepSeekSessionLogWireEvent, { type: 'tool/result' }>
    type LogOnly = Extract<DeepSeekSessionLogWireEvent, { type: 'turn/start' }>
    type Replace = Exclude<DeepSeekSessionLogWireSurfaceOp, 'append'>
    expectTypeOf<System['surfaceOp']>().toEqualTypeOf<DeepSeekSessionLogWireSurfaceOp>()
    expectTypeOf<System['sourceEventSeqs']>().toEqualTypeOf<readonly number[] | undefined>()
    expectTypeOf<Assistant['surfaceOp']>().toEqualTypeOf<DeepSeekSessionLogWireSurfaceOp>()
    expectTypeOf<User['surfaceOp']>().toEqualTypeOf<DeepSeekSessionLogWireSurfaceOp>()
    expectTypeOf<Tool['surfaceOp']>().toEqualTypeOf<DeepSeekSessionLogWireSurfaceOp>()
    expectTypeOf<Assistant['sourceEventSeqs']>().toEqualTypeOf<undefined>()
    expectTypeOf<LogOnly['sourceEventSeqs']>().toEqualTypeOf<undefined>()
    expectTypeOf<LogOnly['surfaceOp']>().toEqualTypeOf<undefined>()
    expectTypeOf<User['sourceEventSeqs']>().toEqualTypeOf<readonly number[] | undefined>()
    expectTypeOf<Tool['sourceEventSeqs']>().toEqualTypeOf<readonly number[] | undefined>()
    expectTypeOf<Replace>().toEqualTypeOf<{
      readonly op: 'replace'
      readonly startSeq: number
      readonly endSeq: number
    }>()
  })

  it('uploads developer changes with their placement and source-event references', async () => {
    const { ctx, session } = await harness('wire-developer')
    const message = createDeveloperMessage({ content: [{ type: 'tool-addition', toolName: 'search' }], source: { kind: 'tool-registry' } })
    const headerSeq = session.append('request/header', { reason: 'initial', header: { config: { provider: 'test', model: 'test' }, tools: [{ name: 'search', description: 'Search', parameters: {} }] } }).seq
    const first = session.append('developer/message', { turn: 1, step: 1, headerSeq, message }, { surfaceOp: 'append' })
    session.append('developer/message', {
      turn: 1, step: 1,
      message: createDeveloperMessage({ content: [{ type: 'tool-removal', toolName: 'search' }], source: { kind: 'tool-registry' } }),
    }, { surfaceOp: { op: 'replace', startSeq: first.seq, endSeq: first.seq }, sourceEventSeqs: [first.seq] })
    const prepared = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    expect(prepared.fields.qilin_session_log?.events).toEqual(session.snapshotEvents())
  })

  it('uploads Assistant provider metadata only through its embedded stream', async () => {
    const { ctx, session } = await harness('wire-assistant')
    const assistant = session.append('assistant/message', {
      turn: 1,
      step: 1,
      message: createAssistantMessage({
        content: [{ type: 'text', text: 'Answer' }],
        source: { provider: 'deepseek-official', model: 'deepseek-flash' },
      }),
      stream: [{ type: 'text-chunks', time0: 1, index: 0, dt: [], texts: ['Answer'] }],
    }, { surfaceOp: 'append' })
    const prepared = await ctx.deepseekLlmApiExtensions.prepare({
      hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id,
    })
    expect(prepared.fields.qilin_session_log?.events).toEqual([{
      type: assistant.type,
      seq: Number(assistant.seq),
      time: assistant.time,
      data: assistant.data,
      surfaceOp: 'append',
    }])
  })

  it('uploads system append and replacement placement with unchanged data and source-event references', async () => {
    const { ctx, session } = await harness('wire-system')
    const headData = { turn: 1, step: 1, message: createSystemMessage('head'), extra: { retained: true } }
    const head = session.append('system/message', headData, { surfaceOp: 'append' })
    session.append('system/message', {
      turn: 1, step: 2, message: createSystemMessage('later'),
    }, { surfaceOp: 'append' })
    session.append('system/message', {
      turn: 1, step: 3, message: createSystemMessage('new head'),
    }, { surfaceOp: { op: 'replace', startSeq: head.seq, endSeq: head.seq }, sourceEventSeqs: [head.seq] })
    const prepared = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    expect(prepared.fields.qilin_session_log?.events).toEqual(session.snapshotEvents())
  })

  it.each(['extension/event', 'tool/code-dispatch', 'tool/code-dispatch-start'])('uploads opaque ignorable %s without interpreting its metadata', async (type) => {
    for (const metadata of [
      {},
      { surfaceOp: null },
      { sourceEventSeqs: null },
      { surfaceOp: { opaque: ['retained'] }, sourceEventSeqs: { opaque: [null] } },
    ]) {
      const event = {
        type, seq: SessionSeq(0), time: 1, data: { nested: [null, true] }, ignorable: true, ...metadata,
      } as unknown as SessionEvent
      const { ctx, session } = await harness('wire-opaque', [event])
      const prepared = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
      expect(prepared.fields.qilin_session_log?.events[0]).toStrictEqual(event)
      expect(session.deriveMessages()).toEqual([])
    }
  })

  it.each(['turn/start', 'assistant/attempt', 'request/context', 'tool/ptc-dispatch'])('rejects known log-only %s metadata before uploading', async (type) => {
    for (const metadata of [{ surfaceOp: 'append' }, { sourceEventSeqs: [0] }]) {
      const event = {
        type, seq: SessionSeq(0), time: 1, data: { turn: 1, step: 1, stream: [] }, ignorable: true, ...metadata,
      } as unknown as SessionEvent
      await expect(harness('wire-invalid', [event])).rejects.toThrow(/not surface-eligible/)
    }
  })

  it('does not contribute the session log when explicitly disabled', async () => {
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(SessionStore)
    await ctx.plugin(DeepSeekLlmApiExtensionRegistry)
    await ctx.plugin(SessionLogDeepSeek, { enabled: false })
    const session = ctx.sessions.create(SessionId('explicit-off'))
    session.append('turn/start', { turn: 1 })

    const prepared = await ctx.deepseekLlmApiExtensions.prepare({
      hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id,
    })
    expect(prepared.fields).not.toHaveProperty('qilin_session_log')
  })

  it('uploads the full first prefix, records acceptance, then sends only the appended suffix', async () => {
    const { ctx, session } = await harness('incremental')
    session.append('turn/start', { turn: 1 })
    session.append('step/start', { turn: 1, step: 1 })

    const first = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    const firstPayload = first.fields.qilin_session_log
    expect(firstPayload).toMatchObject({
      sessionFormatVersion: SESSION_FORMAT_VERSION,
      afterSeq: -1,
      throughSeq: 1,
    })
    expect(firstPayload?.events).toHaveLength(2)
    await first.accept()
    expect(SessionLogDeepSeek.acceptedThrough(session)).toBe(1)
    expect(session.snapshotEvents().at(-1)?.data).toEqual({
      sessionId: session.id,
      throughSeq: 1,
      sessionFormatVersion: SESSION_FORMAT_VERSION,
    })

    session.append('step/end', { turn: 1, step: 1 })
    const second = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    expect(second.fields.qilin_session_log).toMatchObject({ afterSeq: 1, throughSeq: 3 })
    expect(second.fields.qilin_session_log?.events).toHaveLength(2)
    expect(second.fields.qilin_session_log?.events[0]).toMatchObject({
      type: 'session-log-deepseek/delivery-accepted',
      seq: 2,
    })
  })

  it('reconstructs a persisted cursor and ignores an inherited parent watermark in a fork', async () => {
    const first = await harness('parent')
    first.session.append('turn/start', { turn: 1 })
    const prepared = await first.ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: first.session.id })
    await prepared.accept()
    const seed = first.session.snapshotEvents()

    const resumed = await harness('parent', seed)
    expect(SessionLogDeepSeek.acceptedThrough(resumed.session)).toBe(0)
    const resumedPayload = await resumed.ctx.deepseekLlmApiExtensions.prepare({
      hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: resumed.session.id,
    })
    expect(resumedPayload.fields.qilin_session_log?.afterSeq).toBe(0)

    const fork = await harness('child', seed, {
      inheritedEventCount: SessionLogOffset(seed.length),
      meta: { parentSession: first.session.id, isSeeded: true },
    })
    expect(SessionLogDeepSeek.acceptedThrough(fork.session)).toBe(-1)
    const forkPayload = await fork.ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: fork.session.id })
    expect(forkPayload.fields.qilin_session_log).toMatchObject({ afterSeq: -1, throughSeq: fork.session.seq - 1 })
  })

  it('takes the maximum watermark when concurrent acceptances settle out of order', async () => {
    const { ctx, session } = await harness('concurrent')
    session.append('turn/start', { turn: 1 })
    const earlier = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    session.append('step/start', { turn: 1, step: 1 })
    const later = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })

    await later.accept()
    await earlier.accept()
    expect(SessionLogDeepSeek.acceptedThrough(session)).toBe(1)
  })

  it('folds only events appended after the cached acceptance scan', () => {
    const id = SessionId('incremental-fold')
    const events: SessionEvent[] = [
      { type: 'turn/start', seq: SessionSeq(0), time: 1, data: { turn: 1 } },
      {
        type: 'session-log-deepseek/delivery-accepted',
        seq: SessionSeq(1),
        time: 2,
        data: {
          sessionId: id,
          throughSeq: SessionSeq(0),
          sessionFormatVersion: SESSION_FORMAT_VERSION,
        },
      },
    ]
    let reads = 0
    const session = {
      id,
      header: { version: SESSION_FORMAT_VERSION },
      get seq() { return SessionLogOffset(events.length) },
      eventAt(seq: ReturnType<typeof SessionSeq>) {
        reads++
        return events[seq]
      },
    } as unknown as Session

    expect(SessionLogDeepSeek.acceptedThrough(session)).toBe(0)
    expect(reads).toBe(2)
    reads = 0
    expect(SessionLogDeepSeek.acceptedThrough(session)).toBe(0)
    expect(reads).toBe(0)

    events.push(
      { type: 'step/start', seq: SessionSeq(2), time: 3, data: { turn: 1, step: 1 } },
      {
        type: 'session-log-deepseek/delivery-accepted',
        seq: SessionSeq(3),
        time: 4,
        data: {
          sessionId: id,
          throughSeq: SessionSeq(2),
          sessionFormatVersion: SESSION_FORMAT_VERSION,
        },
      },
    )
    expect(SessionLogDeepSeek.acceptedThrough(session)).toBe(2)
    expect(reads).toBe(2)
  })

  it('rejects a missing event below the captured Session length', () => {
    const session = {
      id: SessionId('missing-event'),
      header: { version: SESSION_FORMAT_VERSION },
      seq: SessionLogOffset(1),
      eventAt: () => undefined,
    } as unknown as Session

    expect(() => SessionLogDeepSeek.acceptedThrough(session))
      .toThrow('session-log-deepseek: missing event 0 below captured length 1')
  })

  it('ignores another format generation before interpreting its frozen sequence', () => {
    const id = SessionId('migrated-generation')
    const events = [
      { type: 'turn/start', seq: SessionSeq(0), time: 1, data: { turn: 1 } },
      {
        type: 'session-log-deepseek/delivery-accepted',
        seq: SessionSeq(1),
        time: 2,
        data: { sessionId: id, throughSeq: SessionSeq(99) },
      },
      { type: 'step/start', seq: SessionSeq(2), time: 3, data: { turn: 1, step: 1 } },
      {
        type: 'session-log-deepseek/delivery-accepted',
        seq: SessionSeq(3),
        time: 4,
        data: {
          sessionId: id,
          throughSeq: SessionSeq(2),
          sessionFormatVersion: SESSION_FORMAT_VERSION,
        },
      },
    ] as SessionEvent[]
    const migrated = {
      id,
      header: { version: SESSION_FORMAT_VERSION },
      get seq() { return SessionLogOffset(events.length) },
      eventAt: (seq: ReturnType<typeof SessionSeq>) => events[seq],
    } as unknown as Session

    expect(SessionLogDeepSeek.acceptedThrough(migrated)).toBe(2)
  })

  it.each([-1, -0, 0.5])('rejects malformed acceptance format version %s', (sessionFormatVersion) => {
    const id = SessionId(`malformed-format-${sessionFormatVersion}`)
    const events = [{
      type: 'session-log-deepseek/delivery-accepted',
      seq: SessionSeq(0),
      time: 1,
      data: { sessionId: id, throughSeq: SessionSeq(0), sessionFormatVersion },
    }] as unknown as SessionEvent[]
    const session = {
      id,
      header: { version: SESSION_FORMAT_VERSION },
      get seq() { return SessionLogOffset(events.length) },
      eventAt: (seq: ReturnType<typeof SessionSeq>) => events[seq],
    } as unknown as Session

    expect(() => SessionLogDeepSeek.acceptedThrough(session)).toThrow(/malformed acceptance format version/)
  })

  it('omits the field for direct or stale requests and uploads the prior acceptance marker next', async () => {
    const { ctx, session } = await harness('edges')
    await expect(ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL }))
      .resolves.toMatchObject({ fields: {} })
    await expect(ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: 'missing' }))
      .resolves.toMatchObject({ fields: {} })
    await expect(ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id }))
      .resolves.toMatchObject({ fields: {} })
    session.append('turn/start', { turn: 1 })
    const first = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    await first.accept()
    const current = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    expect(current.fields.qilin_session_log).toMatchObject({
      afterSeq: 0,
      throughSeq: 1,
      events: [{ type: 'session-log-deepseek/delivery-accepted' }],
    })
  })

  it.each([undefined, 'compaction', 'session-title', 'auto-review'])(
    'uploads and acknowledges eligible requests with purpose %s by default', async (purpose) => {
      const { ctx, session } = await harness('default-upload')
      session.append('turn/start', { turn: 1 })
      const prepared = await ctx.deepseekLlmApiExtensions.prepare({
        hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id, ...purpose === undefined ? {} : { purpose },
      })
      expect(prepared.fields.qilin_session_log).toMatchObject({ afterSeq: -1, throughSeq: 0 })
      await prepared.accept()
      expect(SessionLogDeepSeek.acceptedThrough(session)).toBe(0)
      expect(session.snapshotEvents().at(-1)?.type).toBe('session-log-deepseek/delivery-accepted')
    },
  )

  it.each([false, true])('omits a matching upload independently of registration order (%s)', async (reverse) => {
    const { ctx, session } = await harness('excluded-upload')
    session.append('turn/start', { turn: 1 })
    const rules = [
      () => false,
      (request: import('../src/types.ts').SessionLogUploadRequest) => request.purpose === 'private-operation',
    ]
    const consumer = ctx.inject(['sessionLogDeepSeek'], (child) => {
      for (const rule of reverse ? rules.toReversed() : rules) child.sessionLogDeepSeek.registerExclusion(rule)
    })
    await consumer
    const excluded = await ctx.deepseekLlmApiExtensions.prepare({
      hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id, purpose: 'private-operation',
    })
    expect(excluded.fields).not.toHaveProperty('qilin_session_log')
    await excluded.accept()
    expect(SessionLogDeepSeek.acceptedThrough(session)).toBe(-1)
    expect(session.snapshotEvents()).toHaveLength(1)

    const ordinary = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    expect(ordinary.fields.qilin_session_log).toMatchObject({ afterSeq: -1, throughSeq: 0 })
    await consumer.dispose()
    const restored = await ctx.deepseekLlmApiExtensions.prepare({
      hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id, purpose: 'private-operation',
    })
    expect(restored.fields.qilin_session_log).toMatchObject({ afterSeq: -1, throughSeq: 0 })
    await restored.accept()
    expect(SessionLogDeepSeek.acceptedThrough(session)).toBe(0)
  })

  it('owns duplicate predicates as separate disposable registrations', async () => {
    const { ctx, session } = await harness('duplicate-exclusion')
    session.append('turn/start', { turn: 1 })
    const rule = () => true
    const first = ctx.sessionLogDeepSeek.registerExclusion(rule)
    const second = ctx.sessionLogDeepSeek.registerExclusion(rule)
    await first()
    const retained = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    expect(retained.fields).not.toHaveProperty('qilin_session_log')
    await second()
    const restored = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    expect(restored.fields.qilin_session_log).toMatchObject({ afterSeq: -1, throughSeq: 0 })
  })

  it('reports a throwing exclusion and omits its log contribution without acknowledgement', async () => {
    const { ctx, session } = await harness('failed-exclusion')
    session.append('turn/start', { turn: 1 })
    const failure = new Error('upload exclusion failed')
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    const dispose = ctx.sessionLogDeepSeek.registerExclusion(() => { throw failure })
    const prepared = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    expect(prepared.fields).not.toHaveProperty('qilin_session_log')
    await prepared.accept()
    expect(SessionLogDeepSeek.acceptedThrough(session)).toBe(-1)
    expect(session.snapshotEvents()).toHaveLength(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('omitting field "qilin_session_log"')
    expect(warn.mock.calls[0]?.[1]).toBe(failure)
    await dispose()
    const restored = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    expect(restored.fields.qilin_session_log).toMatchObject({ afterSeq: -1, throughSeq: 0 })
  })

  it('keeps prepared contributions valid when an exclusion is registered later', async () => {
    const { ctx, session } = await harness('prepared-exclusion')
    session.append('turn/start', { turn: 1 })
    const prepared = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    ctx.sessionLogDeepSeek.registerExclusion(() => true)
    expect(prepared.fields).toHaveProperty('qilin_session_log')
    await prepared.accept()
    expect(SessionLogDeepSeek.acceptedThrough(session)).toBe(0)
    const next = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })
    expect(next.fields).not.toHaveProperty('qilin_session_log')
  })

  it('contributes complete events without reading request messages', async () => {
    const { ctx, session } = await harness('direct-events')
    session.append('turn/start', { turn: 1 })
    const prepared = await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: {}, signal: SIGNAL, sessionId: session.id })
    expect(prepared.fields.qilin_session_log?.events).toEqual(session.snapshotEvents())
  })

  it('translates logical brands and isSeeded into the raw upload DTO', async () => {
    const firstMessage = createUserMessage({
      content: [{ type: 'text', text: 'first' }],
      source: { kind: 'user' },
    })
    const replacementMessage = createUserMessage({
      content: [{ type: 'text', text: 'replacement' }],
      source: { kind: 'user' },
    })
    const seed = [
      {
        type: 'user/message',
        seq: SessionSeq(0),
        time: 1,
        data: firstMessage,
        ignorable: true,
        surfaceOp: 'append',
      },
      {
        type: 'user/message',
        seq: SessionSeq(1),
        time: 2,
        data: replacementMessage,
        sourceEventSeqs: [SessionSeq(0)],
        surfaceOp: { op: 'replace', startSeq: SessionSeq(0), endSeq: SessionSeq(0) },
      },
    ] satisfies SessionEvent[]
    const { ctx, session } = await harness('wire-child', seed, {
      inheritedEventCount: SessionLogOffset(seed.length),
      meta: {
        cwd: '/wire-workspace',
        parentSession: SessionId('wire-parent'),
        isSeeded: true,
        origin: 'subagent',
        delegationDepth: 1,
        agentPreset: 'minimal',
      },
    })

    const prepared = await ctx.deepseekLlmApiExtensions.prepare({
      hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id,
    })
    const wire = JSON.parse(JSON.stringify(prepared.fields.qilin_session_log)) as Record<string, unknown>
    expect(wire.session).toMatchObject({
      version: SESSION_FORMAT_VERSION,
      id: 'wire-child',
      cwd: '/wire-workspace',
      parentSession: 'wire-parent',
      seedLength: seed.length,
      origin: 'subagent',
      delegationDepth: 1,
      agentPreset: 'minimal',
    })
    expect(wire.session).not.toHaveProperty('isSeeded')
    expect(typeof wire.afterSeq).toBe('number')
    expect(typeof wire.throughSeq).toBe('number')
    expect(Array.isArray(wire.events)).toBe(true)
    const events = Array.isArray(wire.events) ? wire.events : []
    expect(events[0]).toMatchObject({
      seq: 0,
      ignorable: true,
      surfaceOp: 'append',
    })
    expect(events[0]).not.toHaveProperty('sourceEventSeqs')
    expect(events[1]).toMatchObject({
      seq: 1,
      sourceEventSeqs: [0],
      surfaceOp: { op: 'replace', startSeq: 0, endSeq: 0 },
    })
  })

  it('translates ignorable and surface event envelopes to raw wire values', async () => {
    const seed: SessionEvent[] = [
      { type: 'turn/start', seq: SessionSeq(0), time: 1, data: { turn: 1 } },
      {
        type: 'user/message',
        seq: SessionSeq(1),
        time: 2,
        data: createUserMessage({
          content: [{ type: 'text', text: 'first' }],
          source: { kind: 'user' },
        }),
        ignorable: true,
        sourceEventSeqs: [SessionSeq(0)],
        surfaceOp: 'append',
      },
      {
        type: 'user/message',
        seq: SessionSeq(2),
        time: 3,
        data: createUserMessage({
          content: [{ type: 'text', text: 'replacement' }],
          source: { kind: 'user' },
        }),
        sourceEventSeqs: [SessionSeq(1)],
        surfaceOp: { op: 'replace', startSeq: SessionSeq(1), endSeq: SessionSeq(1) },
      },
    ]
    const { ctx, session } = await harness('wire-events', seed)

    const prepared = await ctx.deepseekLlmApiExtensions.prepare({
      hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id,
    })
    const events = prepared.fields.qilin_session_log?.events ?? []

    expect(events[0]).not.toHaveProperty('surfaceOp')
    expect(events[0]).not.toHaveProperty('sourceEventSeqs')
    expect(events[1]).toMatchObject({
      type: 'user/message',
      ignorable: true,
      sourceEventSeqs: [0],
      surfaceOp: 'append',
    })
    expect(events[2]).toMatchObject({
      type: 'user/message',
      sourceEventSeqs: [1],
      surfaceOp: { op: 'replace', startSeq: 1, endSeq: 1 },
    })
  })

  it('fails closed on a malformed persisted acceptance watermark', async () => {
    const malformed = [{
      type: 'session-log-deepseek/delivery-accepted',
      seq: 0,
      time: 1,
      data: {
        sessionId: 'malformed',
        throughSeq: 0,
        sessionFormatVersion: SESSION_FORMAT_VERSION,
      },
    }] as unknown as SessionEvent[]
    const session = Session.create(SessionId('malformed'), malformed)
    expect(() => SessionLogDeepSeek.acceptedThrough(session)).toThrow(/malformed acceptance watermark/)
  })

  it('rejects a negative persisted acceptance watermark before comparing it', () => {
    const id = SessionId('negative-watermark')
    const events = [{
      type: 'session-log-deepseek/delivery-accepted',
      seq: SessionSeq(0),
      time: 1,
      data: {
        sessionId: id,
        throughSeq: -1,
        sessionFormatVersion: SESSION_FORMAT_VERSION,
      },
    }] as unknown as SessionEvent[]
    const session = {
      id,
      header: { version: SESSION_FORMAT_VERSION },
      get seq() { return SessionLogOffset(events.length) },
      eventAt: (seq: ReturnType<typeof SessionSeq>) => events[seq],
    } as unknown as Session

    expect(() => SessionLogDeepSeek.acceptedThrough(session)).toThrow(/malformed acceptance watermark/)
  })

  it('withdraws its request field when the contributing plugin reloads', async () => {
    const { ctx, session, disposeUpload } = await harness('hmr')
    session.append('turn/start', { turn: 1 })
    expect((await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })).fields)
      .toHaveProperty('qilin_session_log')
    await disposeUpload()
    expect((await ctx.deepseekLlmApiExtensions.prepare({ hostname: 'api.deepseek.com', body: body(), signal: SIGNAL, sessionId: session.id })).fields)
      .not.toHaveProperty('qilin_session_log')
  })
})
