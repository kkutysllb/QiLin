/** Fork cut resolution: stored-only boundaries, unavailable messages, and cold-closer trimming. */

import { SessionSeq } from '@qilin-agent/session'
import type { SessionEvent, SessionId } from '@qilin-agent/session'
import { createUserMessage, MessageId } from '@qilin-agent/llm'
import { describe, expect, it } from 'vitest'
import { forkUnavailableMessage, resolveForkBoundary } from '../src/fork-cut.ts'

const sid = (id: string): SessionId => id as SessionId

let nextTime = 1
function event(type: string, seq: number, data: Record<string, unknown>, surfaceOp?: 'append'): SessionEvent {
  return { type, seq: SessionSeq(seq), time: nextTime++, data, ...(surfaceOp === undefined ? {} : { surfaceOp }) } as SessionEvent
}

/** A stored log whose last turn opened and never closed: the crashed-writer shape. */
function crashedStoredEvents(): SessionEvent[] {
  return [
    event('turn/start', 0, { turn: 1 }),
    event('user/message', 1, createUserMessage({ content: [{ type: 'text', text: 'done' }], source: { kind: 'user' } }), 'append'),
    event('turn/end', 2, { turn: 1, reason: { kind: 'completed' } }),
    event('turn/start', 3, { turn: 2 }),
  ]
}

describe('resolveForkBoundary', () => {
  const stored = crashedStoredEvents()

  it('resolves an exact cut only at a stored event', () => {
    expect(resolveForkBoundary(stored, { kind: 'exact', seq: SessionSeq(2) })).toBe(2)
    expect(resolveForkBoundary(stored, { kind: 'exact', seq: SessionSeq(3) })).toBe(3)
    expect(resolveForkBoundary(stored, { kind: 'exact', seq: SessionSeq(4) })).toBeUndefined()
  })

  it('resolves the latest completed turn through its standalone tail', () => {
    expect(resolveForkBoundary(stored, { kind: 'latest-completed-turn' })).toBe(2)
    const withTitle = [...stored]
    withTitle.splice(3, 0, event('session/title', 3, { title: 'T', messageSeqs: [], source: { kind: 'user' } }))
    const shifted = withTitle.map((item, index) => ({ ...item, seq: SessionSeq(index) }))
    expect(resolveForkBoundary(shifted, { kind: 'latest-completed-turn' })).toBe(3)
    expect(resolveForkBoundary([stored[0]!], { kind: 'latest-completed-turn' })).toBeUndefined()
  })

  it('resolves the latest started turn to the last stored event', () => {
    expect(resolveForkBoundary(stored, { kind: 'latest-started' })).toBe(3)
    expect(resolveForkBoundary([stored[1]!], { kind: 'latest-started' })).toBeUndefined()
  })

  it('resolves message-before without inheriting the turn opening or context snapshots', () => {
    const open = [
      event('turn/start', 0, { turn: 1 }),
      event('step/start', 1, { turn: 1, step: 1 }),
      event('user/message', 2, { id: MessageId('m-context'), source: { kind: 'user', form: 'snapshot' } }, 'append'),
      event('user/message', 3, { id: MessageId('m-first'), source: { kind: 'user' } }, 'append'),
    ]
    expect(resolveForkBoundary(open, { kind: 'message-before', messageId: MessageId('m-first') })).toBeUndefined()
    const completed = [
      ...open,
      event('step/end', 4, { turn: 1, step: 1 }),
      event('turn/end', 5, { turn: 1, reason: { kind: 'completed' } }),
      event('turn/start', 6, { turn: 2 }),
      event('step/start', 7, { turn: 2, step: 1 }),
      event('user/message', 8, { id: MessageId('m-second'), source: { kind: 'user' } }, 'append'),
      event('user/message', 9, { id: MessageId('m-later'), source: { kind: 'user' } }, 'append'),
    ]
    expect(resolveForkBoundary(completed, { kind: 'message-before', messageId: MessageId('m-second') })).toBe(5)
    expect(resolveForkBoundary(completed, { kind: 'message-before', messageId: MessageId('m-later') })).toBe(8)
    expect(resolveForkBoundary(completed, { kind: 'message-before', messageId: MessageId('m-missing') })).toBeUndefined()
  })
})

describe('forkUnavailableMessage', () => {
  const stored = crashedStoredEvents()

  it('names the missing event, the source, and no completed or started turn', () => {
    expect(forkUnavailableMessage(sid('s'), stored, { kind: 'exact', seq: SessionSeq(9) }))
      .toBe('event 9 does not exist in session "s" (last seq: 3)')
    expect(forkUnavailableMessage(sid('s'), [], { kind: 'exact', seq: SessionSeq(0) }))
      .toBe('event 0 does not exist in session "s" (last seq: none)')
    expect(forkUnavailableMessage(sid('s'), stored, { kind: 'latest-completed-turn' }))
      .toBe('session "s" has no completed turn to fork from')
    expect(forkUnavailableMessage(sid('s'), [stored[1]!], { kind: 'latest-started' }))
      .toBe('session "s" has no started turn to fork from')
    expect(forkUnavailableMessage(sid('s'), stored, { kind: 'message-before', messageId: MessageId('m') }))
      .toBe('session "s" has no stored cut before message "m"')
  })
})
