import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@qilin-agent/kylin'
import { CodingInspectableValue, type CodingBindingFunction, type CodingBindingNamespace } from '@qilin-agent/coding-runtime'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import NodeRuntime from '../src/index.ts'
import type { Config } from '../src/index.ts'
import { mountRuntime } from './setup.ts'

async function setup(config: Config) {
  const root = await mkdtemp(join(homedir(), '.qilin-node-runtime-ext-'))
  const cwd = join(root, 'workspace')
  await mkdir(cwd)
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose(); await rm(root, { recursive: true, force: true }) })
  const { runtime } = await mountRuntime(ctx, config, { mode: 'danger-full-access', workspaceRoot: cwd })
  const run = (program: string, extra: { stateOwner?: object; bindings?: CodingBindingNamespace[]; timeoutMs?: number | null } = {}) =>
    runtime.run(runtime.resolve({ program, bindings: extra.bindings ?? [], cwd, ...extra }))
  const tools = (functions: Record<string, CodingBindingFunction>): CodingBindingNamespace[] => [{ global: 'tools', functions }]
  return { ctx, runtime, run, tools }
}

describe('scoped REPL', () => {
  it('copies earlier top-level bindings into later programs and allows redeclaration', async () => {
    const { runtime, run } = await setup({ executionMode: 'persistent-in-memory', replScoped: true })
    expect(runtime.programFormat).toBe('scoped-repl')
    const owner = {}
    expect(await run('const box = { n: 1 }; let count = box.n; box', { stateOwner: owner })).toMatchObject({ value: { n: 1 } })
    expect(await run('count += 1; box.n += 1; count', { stateOwner: owner })).toMatchObject({ value: 2 })
    expect(await run('count', { stateOwner: owner })).toMatchObject({ value: 2 })
    expect(await run('const count = 10; count', { stateOwner: owner })).toMatchObject({ value: 10 })
    expect(await run('count', { stateOwner: owner })).toMatchObject({ value: 10 })
    expect(await run('box.n', { stateOwner: owner })).toMatchObject({ value: 2 })
  })

  it('runs in strict mode and reports errors thrown by the program', async () => {
    const { run } = await setup({ executionMode: 'persistent-in-memory', replScoped: true })
    const owner = {}
    expect((await run('undeclaredName = 1', { stateOwner: owner })).error?.kind).toBe('exception')
    expect((await run('throw new Error("boom")', { stateOwner: owner })).error?.message).toContain('boom')
  })

  it('rejects reserved scoped REPL binding globals', async () => {
    const { run, tools } = await setup({ executionMode: 'persistent-in-memory', replScoped: true })
    await expect(run('1', { bindings: [{ global: '__$binding_tools', functions: {} }] })).rejects.toThrow('not a usable identifier')
    expect((await run('await tools.echo({})', { bindings: tools({ echo: async args => args as never }) })).error).toBeUndefined()
  })
})

describe('vm-script', () => {
  it('runs scripts with top-level await and awaits a final expression', async () => {
    const { runtime, run } = await setup({ executionMode: 'vm-script' })
    expect(runtime.programFormat).toBe('script')
    expect(runtime.executionInstructions).toContain('The program contains TypeScript script statements')
    const result = await run('const n = await Promise.resolve(21); n * 2')
    expect(result.error).toBeUndefined()
    expect(result.value).toBe(42)
  })

  it('starts fresh each call without scriptPersistence and retains with an owner when enabled', async () => {
    const fresh = await setup({ executionMode: 'vm-script' })
    const owner = {}
    expect((await fresh.run('let value = 3; value', { stateOwner: owner })).value).toBe(3)
    expect((await fresh.run('typeof value', { stateOwner: owner })).value).toBe('undefined')

    const retained = await setup({ executionMode: 'vm-script', scriptPersistence: true })
    const retainedOwner = {}
    expect((await retained.run('let kept = 4; kept', { stateOwner: retainedOwner })).value).toBe(4)
    expect((await retained.run('kept += 1; kept', { stateOwner: retainedOwner })).value).toBe(5)
    await retained.runtime.release(retainedOwner)
    expect((await retained.run('typeof kept', { stateOwner: retainedOwner })).value).toBe('undefined')
  })

  it.each([
    { executionMode: 'persistent-in-memory', replScoped: false },
    { executionMode: 'persistent-in-memory', replScoped: true },
    { executionMode: 'vm-script' },
    { executionMode: 'vm-script', scriptPersistence: true },
  ] as const)('supports await import for retained modes in %j', async (config) => {
    const { run } = await setup(config)
    const expression = 'const { basename } = await import("node:path"); basename("/a/b")'
    const result = await run(expression, { stateOwner: {} })
    expect(result.error).toBeUndefined()
    expect(result.value).toBe('b')
  })

  it('reports unhandled asynchronous errors instead of crashing the evaluation', async () => {
    const { run } = await setup({ executionMode: 'vm-script' })
    const result = await run('setTimeout(() => { throw new Error("late-failure") }, 0); await new Promise(resolve => setTimeout(resolve, 30))')
    expect(result.error?.kind).toBe('exception')
    expect(result.error?.message).toContain('late-failure')
  })
})

describe('disableNodeApi', () => {
  it('rejects per-call execution mode at load', () => {
    expect(() => NodeRuntime.Config({ executionMode: 'per-call', disableNodeApi: true })).not.toThrow()
    const ctx = new Context()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    expect(() => new NodeRuntime(ctx, { executionMode: 'per-call', disableNodeApi: true })).toThrow('disableNodeApi is not supported')
  })

  it.each([
    { executionMode: 'persistent-in-memory', replScoped: false },
    { executionMode: 'persistent-in-memory', replScoped: true },
    { executionMode: 'vm-script' },
  ] as const)('restricts Node and module access in %j while keeping built-ins, inspect, console and bindings', async (config) => {
    const { run, tools } = await setup({ ...config, disableNodeApi: true })
    const result = await run(`
      const values = {
        process: typeof process,
        require: typeof require,
        module: typeof module,
        Buffer: typeof Buffer,
        fetch: typeof fetch,
        timers: typeof setTimeout,
        array: [1, 2].map(n => n * 2),
      };
      inspect(values);
      console.log('console works');
      inspect(await tools.echo({ ok: true }));
      values
    `, { bindings: tools({ echo: async args => args as never }) })
    expect(result.error).toBeUndefined()
    expect(result.value).toEqual({ process: 'undefined', require: 'undefined', module: 'undefined', Buffer: 'undefined', fetch: 'undefined', timers: 'function', array: [2, 4] })
    const logs = result.logs.join('')
    expect(logs).toContain('process: \'undefined\'')
    expect(logs).toContain('console works')
    expect(logs).toContain('ok: true')
  })

  it.each([
    { executionMode: 'persistent-in-memory', replScoped: false },
    { executionMode: 'persistent-in-memory', replScoped: true },
    { executionMode: 'vm-script' },
  ] as const)('rejects dynamic import in %j', async (config) => {
    const { run } = await setup({ ...config, disableNodeApi: true })
    expect((await run('await import("node:fs")')).error?.kind).toBe('exception')
  })

  it.each([
    { executionMode: 'persistent-in-memory', replScoped: true },
    { executionMode: 'vm-script' },
  ] as const)('rejects eval and Function in %j', async (config) => {
    const { run } = await setup({ ...config, disableNodeApi: true })
    expect((await run('eval("1 + 1")')).error?.kind).toBe('exception')
    expect((await run('new Function("return 1")()')).error?.kind).toBe('exception')
  })
})

describe('inspect and binding inspection', () => {
  const modes = [
    { executionMode: 'per-call' },
    { executionMode: 'persistent-in-memory', replScoped: false },
    { executionMode: 'persistent-in-memory', replScoped: true },
    { executionMode: 'vm-script' },
    { executionMode: 'vm-script', scriptPersistence: true },
  ] as const

  it.each(modes)('renders values and host inspection text in %j', async (config) => {
    const { run, tools } = await setup(config)
    const data = { path: '/a.txt', lines: [{ number: 1, text: 'alpha' }], totalLines: 1 }
    const text = '<path>/a.txt</path>\n1: alpha'
    const program = config.executionMode === 'per-call'
      ? `
        const first = await tools.read({});
        inspect(first);
        inspect(await tools.scalar({}));
        inspect({ nested: [1, 2] });
        return first
      `
      : `
        const first = await tools.read({});
        inspect(first);
        inspect(await tools.scalar({}));
        inspect({ nested: [1, 2] });
        first;
      `
    const result = await run(program, { bindings: tools({
      read: async () => new CodingInspectableValue(data, text),
      scalar: async () => 42,
    }) })
    expect(result.error).toBeUndefined()
    const logs = result.logs.join('')
    expect(logs).toContain(text + '\n')
    expect(logs).toContain('42\n')
    expect(logs).toContain('nested: [ 1, 2 ]')
    expect(result.value).toEqual(data)
  })

  it('does not reuse host inspection text after the value changes', async () => {
    const { run, tools } = await setup({ executionMode: 'persistent-in-memory', replScoped: true })
    const result = await run(`
      const first = await tools.read({});
      first.lines[0].text = 'changed';
      inspect(first);
    `, { bindings: tools({ read: async () => new CodingInspectableValue({ lines: [{ text: 'alpha' }] }, 'HOST TEXT') }) })
    expect(result.error).toBeUndefined()
    expect(result.logs.join('')).not.toContain('HOST TEXT')
    expect(result.logs.join('')).toContain("text: 'changed'")
  })
})

describe('binding abort signal', () => {
  it('aborts the signal passed to a binding on normal completion', async () => {
    const { run, tools } = await setup({ executionMode: 'per-call' })
    let observed: AbortSignal | undefined
    let abortedDuringCall = true
    const result = await run('await tools.wait({}); return 5', { bindings: tools({
      wait: async (_args, signal) => {
        observed = signal
        abortedDuringCall = signal?.aborted ?? true
        return 1
      },
    }) })
    expect(result.value).toBe(5)
    expect(abortedDuringCall).toBe(false)
    expect(observed?.aborted).toBe(true)
  })

  it('aborts the signal on timeout and cancellation', async () => {
    const timeout = await setup({ executionMode: 'persistent-in-memory', replScoped: true })
    const owner = {}
    // Warm the retained process so the binding starts well before the deadline under parallel load.
    expect((await timeout.run('0', { stateOwner: owner })).error).toBeUndefined()
    let timedOut: AbortSignal | undefined
    const result = await timeout.run('await tools.wait({})', { stateOwner: owner, timeoutMs: 500, bindings: timeout.tools({
      wait: async (_args, signal) => {
        timedOut = signal
        await new Promise(() => {})
        return 1
      },
    }) })
    expect(result.error?.kind).toBe('timeout')
    expect(timedOut?.aborted).toBe(true)

    const canceled = await setup({ executionMode: 'vm-script' })
    const controller = new AbortController()
    let canceledSignal: AbortSignal | undefined
    const started = vi.fn()
    const pending = canceled.runtime.run(canceled.runtime.resolve({
      program: 'await tools.wait({})',
      bindings: canceled.tools({
        wait: async (_args, signal) => {
          canceledSignal = signal
          started()
          await new Promise(() => {})
          return 1
        },
      }),
      signal: controller.signal,
    }))
    await vi.waitFor(() => { expect(started).toHaveBeenCalled() })
    controller.abort('stop')
    const canceledResult = await pending
    expect(canceledResult.error?.kind).toBe('abort')
    expect(canceledSignal?.aborted).toBe(true)
  })

  it('aborts the signal when the runtime is disposed', async () => {
    const disposed = await setup({ executionMode: 'persistent-in-memory', replScoped: true })
    let observed: AbortSignal | undefined
    const started = vi.fn()
    const inFlight = disposed.runtime.run(disposed.runtime.resolve({
      program: 'await tools.wait({})',
      bindings: disposed.tools({
        wait: async (_args, signal) => {
          observed = signal
          started()
          await new Promise(() => {})
          return 1
        },
      }),
    }))
    await vi.waitFor(() => { expect(started).toHaveBeenCalled() })
    await disposed.ctx.fiber.dispose()
    expect((await inFlight).error?.kind).toBe('abort')
    expect(observed?.aborted).toBe(true)
  })
})
