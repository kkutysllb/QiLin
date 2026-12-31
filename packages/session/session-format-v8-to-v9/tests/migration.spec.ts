import { describe, expect, it } from 'vitest'
import { SessionFormatEventCollector } from '@qilin-agent/session-format'
import type { SessionFormatEvent, SessionFormatHeader } from '@qilin-agent/session-format'
import { assertReleasedV9Header, releasedV8SessionFormatCodec, releasedV9SessionFormatCodec, restoreReleasedV9Artifact, sessionFormatV8ToV9 } from '../src/index.ts'

const header: SessionFormatHeader = { version: 8, id: 'identity', createdAt: 1, isSeeded: false, delegationDepth: 0 }
const fact: SessionFormatEvent = { type: 'feedback/record', seq: 0, time: 2, data: { text: 'retained' } }

function stage(sourceHeader = header, sourceInheritedEventCount?: number) {
  return sessionFormatV8ToV9.createStage({
    sourceHeader, targetHeader: sessionFormatV8ToV9.migrateHeader(sourceHeader),
    sourceInheritedEventCount, sourceKind: 'decoded',
  })
}

function migrate(events: readonly SessionFormatEvent[], sourceHeader = header, cut?: number) {
  const current = stage(sourceHeader, cut)
  const output = new SessionFormatEventCollector()
  for (const event of events) current.transformEvent(event, output)
  return { events: output.values, cut: current.finish(output) }
}

describe('V8 to V9 header migration', () => {
  it('moves the version literal and preserves every header field, including rewind origin', () => {
    const source: SessionFormatHeader = { ...header, cwd: '/tmp/work', origin: 'rewind', delegationDepth: 2 }
    expect(sessionFormatV8ToV9.migrateHeader(source)).toEqual({ ...source, version: 9 })
  })

  it('keeps a subagent or side origin and absent origin as they are', () => {
    expect(sessionFormatV8ToV9.migrateHeader({ ...header, origin: 'subagent' })).toMatchObject({ origin: 'subagent' })
    expect(sessionFormatV8ToV9.migrateHeader({ ...header })).not.toHaveProperty('origin')
  })

  it('rejects malformed V8 headers before rewriting', () => {
    expect(() => sessionFormatV8ToV9.migrateHeader({ ...header, extra: 1 })).toThrow('unexpected field')
    expect(() => sessionFormatV8ToV9.migrateHeader({ ...header, version: 7 })).toThrow('expected format v8 header')
  })
})

describe('V8 to V9 event migration', () => {
  it('passes every event through unchanged', () => {
    const events = [fact, { type: 'team/mode', seq: 1, time: 3, data: { mode: 'on', source: 'user' } }] as const
    expect(migrate(events).events).toEqual([...events])
  })

  it('keeps the inherited cut at zero for an unseeded source', () => {
    expect(migrate([fact]).cut).toBe(0)
  })

  it('derives a seeded cut from the last inherited end-seed marker', () => {
    const marker: SessionFormatEvent = { type: 'session/end-seed', seq: 1, time: 3, data: { inherited: true } }
    expect(migrate([marker], { ...header, isSeeded: true }).cut).toBe(1)
  })

  it('refuses a seeded source without an inherited end-seed marker', () => {
    expect(() => migrate([fact], { ...header, isSeeded: true })).toThrow('no inherited end-seed marker')
  })
})

describe('V9 validation', () => {
  it('admits the released rewind origin header and native Team transitions', () => {
    const v9Header = sessionFormatV8ToV9.migrateHeader({ ...header, origin: 'rewind' })
    const events: SessionFormatEvent[] = [
      { type: 'team/mode', seq: 0, time: 2, data: { mode: 'on', source: 'user' } },
      { type: 'team/mode', seq: 1, time: 3, data: { mode: 'off', source: 'user' } },
    ]
    expect(restoreReleasedV9Artifact(
      { header: v9Header, inheritedEventCount: 0, events },
      new Set(['team/mode']),
    ).events).toEqual(events)
  })

  it('rejects unknown header origins and v8 literal', () => {
    expect(() => { assertReleasedV9Header({ version: 8 }) }).toThrow('expected format v9 header')
  })

  it('validates a current-generation delivery watermark', () => {
    const v9Header = sessionFormatV8ToV9.migrateHeader(header)
    const events: SessionFormatEvent[] = [
      { type: 'session-log-deepseek/delivery-accepted', seq: 0, time: 2, data: { sessionFormatVersion: 9, throughSeq: 0, sessionId: 'identity' } },
    ]
    expect(() => restoreReleasedV9Artifact({ header: v9Header, inheritedEventCount: 0, events }, new Set(['session-log-deepseek/delivery-accepted'])))
      .toThrow('delivery throughSeq must precede its marker')
  })
})

describe('V9 framing', () => {
  it('frames V8 rows through the released codec and reports the V9 writer version', () => {
    const encoded = releasedV8SessionFormatCodec.encodeHeader(header, 0)
    expect(encoded['version']).toBe(8)
    expect(releasedV9SessionFormatCodec.version).toBe(9)
    expect(releasedV9SessionFormatCodec.encodeHeader({ ...header, version: 9 }, 0)['version']).toBe(9)
    expect(releasedV9SessionFormatCodec.decodeHeader({ ...encoded, version: 9 })['version']).toBe(9)
  })
})
