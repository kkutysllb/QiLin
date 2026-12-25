/** Local result capture: the diagnostic for how the accounting turn ended. */

import { describe, expect, it } from 'vitest'
import { SessionLogOffset, type SessionEvent, type TurnEndReason } from '@qilin-agent/session'
import { captureLocalResult, type LocalActivation } from '../src/activation.ts'

/** Fixtures deliberately omit fields the subject never reads; cast once at this named point. */
function fixture<T extends object>(value: object): T { return value as T }

/** The fields result capture reads. */
function activation(events: readonly SessionEvent[], failureAt?: SessionLogOffset): LocalActivation {
  return fixture<LocalActivation>({
    kind: 'local',
    handle: {
      agent: {
        session: {
          seq: SessionLogOffset(events.length),
          snapshotEvents: (from: SessionLogOffset = SessionLogOffset(0)) =>
            events.slice(Number(from)),
        },
      },
    },
    outputStart: SessionLogOffset(0),
    structured: undefined,
    failureAt,
  })
}

/** One turn that entered a model step and then ended with `reason`. */
function turn(reason: TurnEndReason): SessionEvent[] {
  return [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'step/start', data: { turn: 1, step: 1 } },
    { type: 'step/end', data: { turn: 1, step: 1 } },
    { type: 'turn/end', data: { turn: 1, reason } },
  ] as SessionEvent[]
}

describe('local result failure diagnostic', () => {
  it('names the code and HTTP status of the failure that ended the turn, without its message', () => {
    const subject = activation(turn({
      kind: 'error',
      error: { message: 'raw provider body', code: 'RATE_LIMIT', status: 429 },
    }))

    expect(captureLocalResult(subject)).toEqual({
      output: [],
      stopReason: 'error',
      diagnostic: 'Subagent failure (code: RATE_LIMIT; HTTP status: 429)',
    })
  })

  it('omits the HTTP status a failure did not record', () => {
    const subject = activation(turn({
      kind: 'error',
      error: { message: 'disk full', code: 'UNKNOWN' },
    }))

    expect(captureLocalResult(subject)).toEqual({
      output: [],
      stopReason: 'error',
      diagnostic: 'Subagent failure (code: UNKNOWN)',
    })
  })

  it('says when the user stopped the turn', () => {
    const subject = activation(turn({ kind: 'aborted', reason: { kind: 'user' } }))

    expect(captureLocalResult(subject)).toEqual({
      output: [],
      stopReason: 'aborted',
      diagnostic: 'The user stopped this subagent.',
    })
  })

  it('adds no diagnostic to other endings or to a live failure without a committed turn ending', () => {
    const truncated = activation(turn({ kind: 'max-tokens' }))
    const stoppedByParent = activation(turn({ kind: 'aborted', reason: { kind: 'parent' } }))
    const live = activation(turn({
      kind: 'error',
      error: { message: 'raw provider body', code: 'RATE_LIMIT', status: 429 },
    }), SessionLogOffset(0))

    expect(captureLocalResult(truncated)).toEqual({ output: [], stopReason: 'max-tokens' })
    expect(captureLocalResult(stoppedByParent)).toEqual({ output: [], stopReason: 'aborted' })
    expect(captureLocalResult(live)).toEqual({ output: [], stopReason: 'error' })
  })
})
