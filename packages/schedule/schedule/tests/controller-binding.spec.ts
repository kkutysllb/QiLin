import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FiberState, type Fiber } from '@qilin-agent/kylin'
import { agentFor, harness } from './harness.ts'

const NOW = '2026-09-16T00:00:00.000Z'
const tests: Awaited<ReturnType<typeof harness>>[] = []
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(NOW)) })
afterEach(async () => {
  await Promise.allSettled(tests.splice(0).map(test => test.ctx.fiber.dispose()))
  vi.useRealTimers()
})

describe('Web Session controller binding', () => {
  it('awaits the current controller binding before restoring a Session', async () => {
    const fibers: Fiber[] = []
    const test = await harness({ onContext: (ctx) => { ctx.on('internal/plugin', (fiber) => { fibers.push(fiber) }) } })
    tests.push(test)
    const agent = agentFor(test.ctx, 'restarted-controller')
    await test.ctx.agents.register(agent)
    test.resolve.mockResolvedValue({ agent })
    const sessionId = agent.session.id
    const record = await test.service.create({
      prompt: 'Later', title: 'Later', timing: { kind: 'after', after_seconds: 60 },
      target: { kind: 'session', sessionId },
    }, sessionId)
    const child = fibers.find(fiber => fiber.parent.fiber === test.fiber && Object.hasOwn(fiber.inject, 'sessionController'))
    if (child === undefined) throw new Error('Schedule must own its controller injection')
    await child.await()
    const entered = Promise.withResolvers<undefined>()
    const release = Promise.withResolvers<undefined>()
    child.ctx.effect(() => async () => { entered.resolve(undefined); await release.promise })
    const restarting = child.restart()
    const joined = Promise.withResolvers<undefined>()
    const awaitChild = child.await.bind(child)
    const joining = vi.spyOn(child, 'await').mockImplementation(() => {
      joined.resolve(undefined)
      return awaitChild()
    })
    let delivery: Promise<unknown> | undefined
    try {
      await entered.promise
      expect(child.state).toBe(FiberState.UNLOADING)
      // Global provider visibility does not settle this dependency's owned binding.
      expect(test.ctx.get('sessionController')).toBeDefined()
      delivery = test.service.run({ id: record.id })
      // The restoration waits for the binding instead of refusing the Session.
      expect(await Promise.race([joined.promise.then(() => 'joined'), delivery.then(() => 'delivered', () => 'failed')]))
        .toBe('joined')
      expect(test.resolve).not.toHaveBeenCalled()
      release.resolve(undefined)
      await restarting
      await expect(delivery).resolves.toMatchObject({ id: record.id })
      expect(test.resolve).toHaveBeenCalledExactlyOnceWith(sessionId)
      expect(agent.followup).toHaveBeenCalledOnce()
    } finally {
      release.resolve(undefined)
      await Promise.allSettled([restarting, delivery])
      joining.mockRestore()
    }
  })
})
