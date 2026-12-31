/** CordisError compatibility alias (QiLin V30) and the FiberError codes behind it. */
import { Context, CordisError, FiberError } from '@qilin-agent/kylin'
import { describe, expect, it, onTestFinished } from 'vitest'

function root() {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  return ctx
}

describe('CordisError compatibility alias (QiLin V30)', () => {
  it('is the FiberError class itself and preserves its error codes', () => {
    // oxlint-disable-next-line typescript/no-deprecated -- pins the CordisError compatibility alias.
    expect(CordisError).toBe(FiberError)
    expect(FiberError.messages.NOT_LIVE).toBe('fiber is not live')
    expect(FiberError.messages.DISPOSED).toBe('fiber has been disposed')
  })

  it('constructs, catches and brands errors through both names', () => {
    // oxlint-disable-next-line typescript/no-deprecated -- pins the CordisError compatibility alias.
    const error = new CordisError('NOT_LIVE')
    expect(error).toBeInstanceOf(FiberError)
    // oxlint-disable-next-line typescript/no-deprecated -- pins the CordisError compatibility alias.
    expect(error).toBeInstanceOf(CordisError)
    expect(error.code).toBe('NOT_LIVE')
    expect(error.name).toBe('FiberError')
    expect(FiberError.is(error)).toBe(true)
    // oxlint-disable-next-line typescript/no-deprecated -- pins the CordisError compatibility alias.
    expect(CordisError.is(error)).toBe(true)
    expect(FiberError.is(new Error('NOT_LIVE'))).toBe(false)
  })

  it('keeps the deprecated uid getter and assertActive() alias', async () => {
    const ctx = root()
    const fiber = ctx.use(() => {})
    await fiber
    // oxlint-disable-next-line typescript/no-deprecated -- pins the deprecated uid getter.
    expect(fiber.uid).toBe(fiber.id)
    // oxlint-disable-next-line typescript/no-deprecated -- pins the deprecated assertActive alias.
    expect(() => { fiber.assertActive() }).not.toThrow()
    await fiber.dispose()
    // oxlint-disable-next-line typescript/no-deprecated -- pins the deprecated uid getter.
    expect(fiber.uid).toBeNull()
    // oxlint-disable-next-line typescript/no-deprecated -- pins the deprecated assertActive alias.
    expect(() => { fiber.assertActive() }).toThrow(FiberError)
    try {
      // oxlint-disable-next-line typescript/no-deprecated -- pins the deprecated assertActive alias.
      fiber.assertActive()
    } catch (error) {
      expect(FiberError.is(error)).toBe(true)
      expect((error as FiberError).code).toBe('NOT_LIVE')
    }
  })

  it('rejects restart of a disposed fiber with DISPOSED', async () => {
    const ctx = root()
    const fiber = ctx.use(() => {})
    await fiber
    await fiber.dispose()
    const rejection = await fiber.restart().then(() => undefined, (error: unknown) => error)
    expect(FiberError.is(rejection)).toBe(true)
    expect((rejection as FiberError).code).toBe('DISPOSED')
  })
})
