import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionId } from '@qilin-agent/session'
import { cleanupFailure } from '../src/cleanup-failure.ts'
import { harness } from './harness.ts'
import { MemoryMediaPool } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'

const NOW = '2026-09-16T00:00:00.000Z'
const tests: Awaited<ReturnType<typeof harness>>[] = []
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(NOW)) })
afterEach(async () => {
  await Promise.allSettled(tests.splice(0).map(test => test.ctx.fiber.dispose()))
  vi.useRealTimers()
})

describe('cleanup after a failure', () => {
  it('keeps the original failure when the remaining cleanup succeeds', async () => {
    const failure = new Error('original failure')
    const cleanup = vi.fn(async () => {})
    await expect(cleanupFailure(failure, cleanup)).resolves.toBe(failure)
    expect(cleanup).toHaveBeenCalledOnce()
  })

  it('reports both failures when the remaining cleanup also fails', async () => {
    const failure = new Error('original failure')
    const cleanupFailureReason = new Error('cleanup failure')
    const reported = await cleanupFailure(failure, async () => { throw cleanupFailureReason })
    expect(reported).toBeInstanceOf(AggregateError)
    expect((reported as AggregateError).errors).toEqual([failure, cleanupFailureReason])
  })

  it('names a rejection that carries no Error', async () => {
    const reported = await cleanupFailure('plain rejection', async () => {})
    expect(reported).toBeInstanceOf(Error)
    expect(reported.message).toBe('plain rejection')
  })

  it('closes storage when a queued change notice fails', async () => {
    const pool = new MemoryMediaPool()
    let closed = 0
    const test = await harness({
      pool,
      beforeService: async (_ctx, facility) => {
        const open = facility.open.bind(facility)
        facility.open = async (descriptor: Parameters<typeof open>[0]) => {
          const domain = await open(descriptor)
          const close = domain.close.bind(domain)
          domain.close = async (): Promise<void> => { closed += 1; await close() }
          return domain
        }
        // The facility no longer closes the Schedule domain, so only the
        // Schedule service's own teardown can close it.
        facility.closeAll = async () => {}
      },
    })
    tests.push(test)
    const target = SessionId('notice-target')
    // The notice reads the target Session's Agent after the two target checks
    // that arming the task already made.
    let reads = 0
    const get = vi.spyOn(test.ctx.agents, 'get').mockImplementation((sessionId) => {
      if (sessionId === target) {
        reads += 1
        if (reads > 2) throw new Error('agent lookup failed')
      }
      return undefined
    })
    await test.service.create({
      prompt: 'Notice', title: 'Notice', timing: { kind: 'after', after_seconds: 60 },
      target: { kind: 'session', sessionId: target },
    }, SessionId('notice-actor'))
    get.mockRestore()
    const error = vi.spyOn(test.ctx.logger, 'error').mockImplementation(() => {})
    await test.ctx.fiber.dispose()
    // The failed notice is reported, and the storage it owned still closes.
    expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('agent lookup failed')
    expect(closed).toBe(1)
  })
})
