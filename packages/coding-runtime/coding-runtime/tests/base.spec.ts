import { Context } from '@qilin-agent/kylin'
import { expect, it, onTestFinished } from 'vitest'
import { CodingInspectableValue, CodingRuntime, type CodingRunRequest, type CodingRunResult, type CodingRunSpec } from '../src/index.ts'

class MinimalRuntime extends CodingRuntime {
  readonly language = 'typescript'
  readonly isolation = 'test'
  resolve(request: CodingRunRequest): CodingRunSpec {
    return { ...request, cwd: request.cwd ?? '/', timeoutMs: request.timeoutMs ?? null }
  }
  run(_spec: CodingRunSpec): Promise<CodingRunResult> {
    return Promise.resolve({ logs: [] })
  }
}

it('exposes the base runtime defaults for stateless providers', async () => {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  const runtime = new MinimalRuntime(ctx)
  expect(runtime.programFormat).toBe('function-body')
  expect(runtime.executionInstructions).toBe('')
  expect(runtime.sandboxMode).toBeUndefined()
  expect(runtime.timeout).toBeUndefined()
  const owner = {}
  await expect(runtime.release(owner)).resolves.toBeUndefined()
})

it('freezes inspectable values and exports the program format vocabulary', () => {
  const value = { path: '/a.txt' }
  const inspectable = new CodingInspectableValue(value, 'HOST')
  expect(inspectable.value).toBe(value)
  expect(inspectable.text).toBe('HOST')
  expect(Object.isFrozen(inspectable)).toBe(true)
})
