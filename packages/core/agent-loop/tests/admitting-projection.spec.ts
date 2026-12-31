import { createUserMessage } from '@qilin-agent/llm'
import { Session, SessionId } from '@qilin-agent/session'
import type { SessionEvent, SessionEventMap } from '@qilin-agent/session'
import { describe, expect, it } from 'vitest'
import { admittingProjectionDefinition as admitting, type AdmittingProjectionState } from '../src/inbox.ts'

function message(id: string, rpcId?: string) {
  return createUserMessage({
    content: [{ type: 'text', text: id }],
    source: rpcId === undefined ? { kind: 'user' } : { kind: 'user', rpcId: rpcId as never },
  })
}

function spliceEvent(
  type: 'agent/inbox/spliced',
  data: SessionEventMap['agent/inbox/spliced'],
  seq: number,
): SessionEvent {
  return { seq: seq as never, time: seq, type, data }
}

function fold(events: readonly SessionEvent[], initial: AdmittingProjectionState = admitting.init()): AdmittingProjectionState {
  return events.reduce((current, event) => admitting.apply(current, event), initial)
}

describe('admitting projection', () => {
  it('reuses the admitting wire view across pure queue insertions and in-place edits', () => {
    const a = message('a')
    const edited = { ...a, content: [{ type: 'text' as const, text: 'a edited' }] }
    const initial = admitting.init()
    const queued = admitting.apply(initial, spliceEvent('agent/inbox/spliced', {
      target: 'next-turn', start: 0, inserted: [a],
    }, 0))
    expect(admitting.wire.view(queued)).toBe(admitting.wire.view(initial))
    const replaced = admitting.apply(queued, spliceEvent('agent/inbox/spliced', {
      target: 'next-turn', start: 0, removedCount: 1, inserted: [edited], outcome: 'canceled',
    }, 1))
    expect(admitting.wire.view(replaced)).toBe(admitting.wire.view(initial))
  })

  it('tracks step claims, committed settlements, returns, canceled settlements, and the 16-entry cap', () => {
    const session = Session.create(SessionId('admitting-settled-cap'))
    const items = Array.from({ length: 18 }, (_, i) => message(`m${i}`, `rpc-${i}`))
    for (const item of items) {
      session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [item] })
      session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
      session.append('user/message', item, { surfaceOp: 'append' })
    }
    const c = message('c')
    session.append('user/message', c, { surfaceOp: 'append' })
    const folded = fold(session.snapshotEvents())
    expect(folded.view.admitting).toEqual([])
    expect(folded.view.settled).toHaveLength(16)
    expect(folded.view.settled[0]).toMatchObject({ id: items[2]!.id, rpcId: 'rpc-2', outcome: 'committed' })
    expect(folded.view.settled[15]).toMatchObject({ id: items[17]!.id, rpcId: 'rpc-17', outcome: 'committed' })
    expect(admitting.stateSchema.parse(JSON.parse(JSON.stringify(folded)))).toEqual(folded)

    const b = message('b')
    session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [b] })
    session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
    session.append('user/message', c, { surfaceOp: 'append' })
    expect(fold(session.snapshotEvents()).view.admitting).toEqual([b])
    session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [b] })
    expect(fold(session.snapshotEvents()).view.admitting).toEqual([])
    session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [], outcome: 'canceled' })

    const a = message('a')
    session.append('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: [a] })
    const cancel = session.append('agent/inbox/spliced', {
      target: 'next-step', start: 0, removedCount: 1, inserted: [], outcome: 'canceled',
    })
    const afterCancel = fold(session.snapshotEvents())
    expect(afterCancel.view.settled.at(-1)).toEqual({ id: a.id, outcome: 'canceled', seq: cancel.seq })
    session.append('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: [a] })
    expect(fold(session.snapshotEvents()).view.settled.some(entry => entry.id === a.id)).toBe(false)
    const resumeSeed = session.append('session/end-seed', {})
    expect(admitting.apply(afterCancel, resumeSeed)).toBe(afterCancel)
    session.append('session/end-seed', { inherited: true })
    const cleared = fold(session.snapshotEvents())
    expect(cleared.view).toEqual({ admitting: [], settled: [] })
    const secondInherited = session.append('session/end-seed', { inherited: true })
    expect(admitting.apply(cleared, secondInherited)).toBe(cleared)
  })

  it('cancels admitting messages at request/context, step/end, and turn/end boundaries', () => {
    const session = Session.create(SessionId('admitting-boundaries'))
    for (const [type, data] of [
      ['request/context', { messages: [] }],
      ['step/end', { turn: 1, step: 1 }],
      ['turn/end', { turn: 1, reason: { kind: 'completed' } }],
    ] as const) {
      const item = message(type)
      session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [item] })
      session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
      expect(fold(session.snapshotEvents()).view.admitting).toEqual([item])
      const boundary = session.append(type, data as never)
      const state = fold(session.snapshotEvents())
      expect(state.view.admitting).toEqual([])
      expect(state.view.settled.at(-1)).toMatchObject({ id: item.id, outcome: 'canceled', seq: boundary.seq })
    }
  })

  it('reuses state across no-op splices and empty-admitting boundaries and validates its wire schema', () => {
    const session = Session.create(SessionId('noop-admitting'))
    const noopSplice = session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [] })
    const emptyTurnEnd = session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    const initial = admitting.init()
    expect(admitting.apply(initial, noopSplice).view).toBe(initial.view)
    expect(admitting.apply(initial, emptyTurnEnd)).toBe(initial)
    const wire = admitting.wire.view(initial)
    expect(admitting.wire.view(initial)).toBe(wire)
    expect(admitting.wire.viewSchema.parse(wire)).toEqual(wire)
  })
})
