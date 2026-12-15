import { join } from 'node:path'
import { Context } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import { expect, it } from 'vitest'
import NodeRuntime from '../src/index.ts'
import type { Config } from '../src/index.ts'
import { mountRuntime } from './setup.ts'

it.each<Config>([{}, { executionMode: 'per-call' }])('starts fresh state for each call with configuration %j', async (config) => {
  const { runtime } = await mountRuntime(new Context(), config)
  const stateOwner = {}
  const run = (program: string) => runtime.run(runtime.resolve({ program, bindings: [], stateOwner }))
  expect(runtime.programFormat).toBe('function-body')
  expect(runtime.sandboxMode).toBe('danger-full-access')
  expect((await run('globalThis.retained = 17; return retained;')).value).toBe(17)
  expect((await run('return typeof retained;')).value).toBe('undefined')
  await runtime.release(stateOwner)
})

it.each(['in-memory', 'durable', 'fresh-process', 'persistent-repl'])('rejects unsupported execution mode %s at configuration parsing', (executionMode) => {
  expect(() => z.resolve({ executionMode }, NodeRuntime.Config, {})).toThrow()
})

it('clears retained state when a provider is reloaded with another execution mode', async () => {
  const ctx = new Context()
  const owner = {}
  const { runtime: memory, fiber: memoryFiber } = await mountRuntime(ctx, { executionMode: 'persistent-in-memory' })
  const first = await memory.run(memory.resolve({ program: 'let retained = 17;', bindings: [], stateOwner: owner }))
  expect(first.error).toBeUndefined()
  expect(memory.programFormat).toBe('repl')
  expect(memory.sandboxMode).toBe('danger-full-access')
  await memoryFiber.dispose()
  const { runtime: perCall, fiber: perCallFiber } = await mountRuntime(ctx, { executionMode: 'per-call' })
  expect(perCall.programFormat).toBe('function-body')
  expect(perCall.sandboxMode).toBe('danger-full-access')
  expect((await perCall.run(perCall.resolve({ program: 'return typeof retained;', bindings: [], stateOwner: owner }))).value).toBe('undefined')
  await perCallFiber.dispose()
  const { runtime: resumed } = await mountRuntime(ctx, { executionMode: 'persistent-in-memory' })
  expect((await resumed.run(resumed.resolve({ program: 'typeof retained', bindings: [], stateOwner: owner }))).value).toBe('undefined')
})

it('rejects mode-specific switches in incompatible execution modes at load', async () => {
  await expect(mountRuntime(new Context(), { executionMode: 'per-call', scriptPersistence: true })).rejects.toThrow('scriptPersistence requires executionMode: vm-script')
  await expect(mountRuntime(new Context(), { executionMode: 'vm-script', replScoped: true })).rejects.toThrow('replScoped requires executionMode: persistent-in-memory')
  await expect(mountRuntime(new Context(), { executionMode: 'per-call', disableNodeApi: true })).rejects.toThrow('disableNodeApi is not supported with executionMode: per-call')
})

it('retains vm-script state only when scriptPersistence is enabled', async () => {
  const fresh = await mountRuntime(new Context(), { executionMode: 'vm-script' })
  expect(fresh.runtime.programFormat).toBe('script')
  expect(fresh.runtime.executionInstructions).toContain('The program contains TypeScript script statements')
  expect((await fresh.runtime.run(fresh.runtime.resolve({ program: 'let value = 1', bindings: [] }))).value).toBeUndefined()
  expect((await fresh.runtime.run(fresh.runtime.resolve({ program: 'typeof value', bindings: [] }))).value).toBe('undefined')
  const persistent = await mountRuntime(new Context(), { executionMode: 'vm-script', scriptPersistence: true })
  const owner = {}
  await persistent.runtime.run(persistent.runtime.resolve({ program: 'let value = 1', bindings: [], stateOwner: owner }))
  expect((await persistent.runtime.run(persistent.runtime.resolve({ program: 'value + 1', bindings: [], stateOwner: owner }))).value).toBe(2)
})

it.each<NonNullable<Config['executionMode']>>(['per-call', 'persistent-in-memory'])('resolves omitted cwd from the configured workspace in %s mode', async (executionMode) => {
  const workspaceRoot = join(process.cwd(), 'configured-workspace')
  const { runtime } = await mountRuntime(new Context(), { executionMode }, { workspaceRoot })
  expect(runtime.resolve({ program: '', bindings: [] }).cwd).toBe(workspaceRoot)
  expect(runtime.resolve({ program: '', bindings: [], cwd: process.cwd() }).cwd).toBe(process.cwd())
})
