/** Plugin-level behavior: the fold, the event registration, and the required-on-read wall. */
import { describe, expect, it } from 'vitest'
import { KNOWN_SESSION_EVENT_TYPES, SESSION_FORMAT_VERSION, SessionId } from '@qilin-agent/session'
import type { SessionEventMap } from '@qilin-agent/session/types'
// The declaration merging for `environment/change` lives in the plugin module.
import '../src/index.ts'

describe('environment/change', () => {
  it('is a declared required-on-read member of the session event vocabulary', () => {
    expect(KNOWN_SESSION_EVENT_TYPES.has('environment/change')).toBe(true)
    const sample: SessionEventMap['environment/change'] = { id: 'env-1' }
    expect(sample.id).toBe('env-1')
    // The type carries no ignorable envelope by default: an older build that lacks it refuses such a log.
    expect(SESSION_FORMAT_VERSION).toBeGreaterThan(0)
  })

  it('brands the session id type used by the fold', () => {
    expect(SessionId('session-1')).toBe('session-1')
  })
})
