import { Duplex, PassThrough } from 'node:stream'
import { expect, it, onTestFinished } from 'vitest'
import { JsonChannel } from '../src/channel.ts'
import { runPersistentMain } from '../src/persistent-process.ts'
import { decodePtcJsonWire, encodePtcJsonWire } from '../src/json-wire.ts'
import type { ProgramBootData } from '../src/protocol.ts'

async function setup(limit = 4096, chdir: (cwd: string) => void = () => {}) {
  const first = new PassThrough()
  const second = new PassThrough()
  const child = Duplex.from({ readable: first, writable: second })
  const host = Duplex.from({ readable: second, writable: first })
  child.on('error', () => {})
  host.on('error', () => {})
  const listeners = new Map<'unhandledRejection' | 'uncaughtException', Set<(error: unknown) => void>>()
  const state = {
    env: { FIXTURE_SECRET: 'test', PATH: '/native' } as NodeJS.ProcessEnv, stdout: { write: () => true }, stderr: { write: () => true }, chdir,
    on: (event: 'unhandledRejection' | 'uncaughtException', listener: (error: unknown) => void) => {
      let set = listeners.get(event)
      if (!set) { set = new Set(); listeners.set(event, set) }
      set.add(listener)
    },
    off: (event: 'unhandledRejection' | 'uncaughtException', listener: (error: unknown) => void) => {
      listeners.get(event)?.delete(listener)
    },
    emitProcessError: (event: 'unhandledRejection' | 'uncaughtException', error: unknown) => {
      for (const listener of listeners.get(event) ?? []) listener(error)
    },
  }
  const nativeEnvironment = state.env
  const ready = Promise.withResolvers<true>()
  const pending = new Map<number, ReturnType<typeof Promise.withResolvers<Record<string, unknown>>>>()
  const seen: Record<string, unknown>[] = []
  let sequence = 0
  let onCall: (id: number, payload: Record<string, unknown>) => void = (_id, payload) => {
    void peer.send({ type: 'reply', id: payload.id, ok: true, value: encodePtcJsonWire(42) })
  }
  const peer = new JsonChannel(host, limit, (raw) => {
    const message = raw as { type?: string; id: number; payload: Record<string, unknown> }
    if (message.type === 'ready') { ready.resolve(true); return }
    seen.push(message.payload)
    if (message.payload.type === 'call') onCall(message.id, message.payload)
    if (message.payload.type === 'done') pending.get(message.id)?.resolve(message.payload)
  }, () => {})
  const main = runPersistentMain(child, limit, state)
  const close = async () => { peer.close(); host.destroy(); child.destroy(); await main }
  onTestFinished(close)
  await ready.promise
  const run = (code: string, namespaces: ProgramBootData['namespaces'] = [], maxOutputBytes = 1024, extra: Partial<ProgramBootData> = {}) => {
    const id = ++sequence
    const result = Promise.withResolvers<Record<string, unknown>>()
    pending.set(id, result)
    void peer.send({ type: 'run', id, cwd: '/', data: { code, namespaces, maxOutputBytes, ...extra } })
    return result.promise
  }
  return { state, nativeEnvironment, run, seen, peer, main, close, host, setCall: (handler: typeof onCall) => { onCall = handler } }
}

it('keeps an injected process local to the REPL while it runs and after it closes', async () => {
  const hostProcess = globalThis.process
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'process')!
  try {
    const h = await setup()
    expect(globalThis.process === hostProcess).toBe(true)
    expect(decodePtcJsonWire((await h.run('Object.keys(process.env)')).value)).toEqual([])
    expect(globalThis.process === hostProcess).toBe(true)
    await h.close()
    expect(globalThis.process === hostProcess).toBe(true)
  } finally {
    Object.defineProperty(globalThis, 'process', descriptor)
  }
})

it('keeps an environment while capturing each evaluation and binding replies separately', async () => {
  const h = await setup()
  const declarations = [{ global: 'tools', names: ['echo'], errorClass: { name: 'ToolCallError', memberNameProperty: 'toolName' } }]
  expect(await h.run('let count = 1; const saved = tools.echo;', declarations)).toEqual({ type: 'done' })
  const result = await h.run('count++; process.stdout.write("raw"); console.log("value", count); await saved({})', declarations)
  expect(decodePtcJsonWire(result.value)).toBe(42)
  expect(h.seen.filter(item => item.type === 'log').map(item => item.text)).toEqual(['raw', 'value 2'])
  expect(h.state.env).toEqual({})
  expect(h.nativeEnvironment).toEqual({ PATH: '/native' })
  const failed = await h.run('throw new Error("failed")')
  expect(failed).toMatchObject({ error: { kind: 'exception' } })
  expect((failed.error as { message: string }).message).toContain('failed')
  expect(await h.run('const =')).toMatchObject({ error: { kind: 'exception' } })
  expect(decodePtcJsonWire((await h.run('count')).value)).toBe(2)
})

it('does not let an old asynchronous exception finish a later evaluation', async () => {
  const h = await setup()
  const declarations = [{ global: 'tools', names: ['echo'] }]
  const first = await h.run('let count = 1; let resume; const pause = new Promise(resolve => { resume = resolve }); setImmediate(() => { throw new Error("async failure") }); await pause; count', declarations)
  expect(first).toMatchObject({ error: { kind: 'exception' } })
  const second = await h.run('resume(); await tools.echo({})', declarations)
  expect(decodePtcJsonWire(second.value)).toBe(42)
  expect(decodePtcJsonWire((await h.run('count')).value)).toBe(1)
  expect(h.seen.filter(item => item.type === 'done')).toHaveLength(3)
})

it('treats leading braces as a statement block with reusable local declarations', async () => {
  const h = await setup()
  await h.run('let count = 0;')
  const block = '{ const local = await Promise.resolve(2); count += local; }'
  await h.run(block)
  await h.run(block)
  expect(decodePtcJsonWire((await h.run('({ count, local: typeof local })')).value)).toEqual({ count: 4, local: 'undefined' })
})

it('contains directory failures and output overflow in the active evaluation', async () => {
  const badDirectory = await setup(4096, () => {
    const error = new Error('directory missing')
    error.stack = 'Error: directory missing'
    throw error
  })
  const failed = await badDirectory.run('1')
  expect(failed).toMatchObject({ error: { kind: 'exception' } })
  expect((failed.error as { message: string }).message).toContain('directory missing')
  const h = await setup()
  await h.run('console.log("x".repeat(100))', [], 20)
  expect(h.seen.some(item => item.type === 'output-limit')).toBe(true)
})

it('refuses overlapping host evaluations and settles transport shutdown', async () => {
  const h = await setup()
  h.setCall(() => { void h.peer.send({ type: 'run', id: 2, cwd: '/', data: { code: '1', namespaces: [], maxOutputBytes: 1000 } }) })
  void h.run('await tools.echo({})', [{ global: 'tools', names: ['echo'] }])
  await h.main
})

it('closes the process channel when a terminal result cannot fit its write budget', async () => {
  const h = await setup(1024)
  void h.run('"x".repeat(2000)', [], 8000)
  await h.main
})

it('ignores output and rejects tool calls from a completed evaluation', async () => {
  const h = await setup()
  const declarations = [{ global: 'tools', names: ['echo'] }]
  await h.run('let finish; let old; const trigger = new Promise(resolve => { finish = resolve }); void trigger.then(async () => { console.log("late"); try { await tools.echo({}) } catch (error) { old = error.message } });', declarations)
  const result = await h.run('finish(); await new Promise(resolve => setImmediate(resolve)); old', declarations)
  expect(decodePtcJsonWire(result.value)).toContain('evaluation has ended')
  expect(h.seen.some(item => item.type === 'log' || item.type === 'call')).toBe(false)
  expect(decodePtcJsonWire((await h.run('await tools.echo({})', declarations)).value)).toBe(42)
  expect(h.seen.find(item => item.type === 'call')?.id).toBe(1)
})

it('rejects unfinished binding waits when a program returns', async () => {
  const h = await setup()
  h.setCall(() => {})
  await h.run('let rejected; void tools.echo({}).catch(error => { rejected = error.message });', [{ global: 'tools', names: ['echo'] }])
  expect(decodePtcJsonWire((await h.run('rejected')).value)).toContain('ended before the binding completed')
})

it('rejects switching evaluator format within one persistent process', async () => {
  const h = await setup()
  await h.run('1')
  const failed = await h.run('1', [], 1024, { programFormat: 'script' })
  expect(failed).toMatchObject({ error: { kind: 'exception' } })
  expect((failed.error as { message: string }).message).toContain('cannot switch from repl to script')
})

it('runs a disableNodeApi REPL without exposing process', async () => {
  const h = await setup()
  const result = await h.run('[typeof process, typeof setTimeout]', [], 1024, { disableNodeApi: true })
  expect(result.error).toBeUndefined()
  expect(decodePtcJsonWire(result.value)).toEqual(['undefined', 'function'])
})

it('routes process-level async failures to idle or active evaluations without crashing', async () => {
  const h = await setup()
  const logs = () => h.seen.filter(item => item.type === 'log').map(item => item.text as string).join('')
  h.state.emitProcessError('uncaughtException', new Error('\"\n'.repeat(3000)))
  h.state.emitProcessError('uncaughtException', new Error('overflow-dropped'))
  expect(decodePtcJsonWire((await h.run('1 + 1', [], 8192)).value)).toBe(2)
  expect(logs()).toContain('[background async error]')
  expect(logs()).not.toContain('overflow-dropped')

  const pending = h.run('await new Promise(() => {})')
  await new Promise(resolve => setImmediate(resolve))
  h.state.emitProcessError('unhandledRejection', new Error('active process rejection'))
  expect(((await pending).error as { message: string }).message).toContain('active process rejection')

  const alsActive = await h.run('setImmediate(() => process.emitProcessError("unhandledRejection", new Error("als active"))); await new Promise(() => {})')
  expect((alsActive.error as { message: string }).message).toContain('als active')

  await h.run('let fire; new Promise(r => { fire = r }).then(() => process.emitProcessError("unhandledRejection", new Error("als completed"))); globalThis.__fire = () => fire();')
  await h.run('globalThis.__fire(); await new Promise(r => setImmediate(r))')
  const after = await h.run('42')
  expect(after.error).toBeUndefined()
  expect(decodePtcJsonWire(after.value)).toBe(42)
  expect(logs()).toContain('als completed')
})

it('formats idle async failures safely and renders inspect output', async () => {
  const h = await setup()
  const noStack = new Error('no stack')
  Object.defineProperty(noStack, 'stack', { value: undefined })
  h.state.emitProcessError('uncaughtException', noStack)
  h.state.emitProcessError('uncaughtException', { toString() { throw new Error('unrenderable') } })
  const result = await h.run('inspect({ nested: [1, 2] })')
  expect(result.error).toBeUndefined()
  const logs = h.seen.filter(item => item.type === 'log').map(item => item.text as string).join('')
  expect(logs).toContain('no stack')
  expect(logs).toContain('program threw an unrenderable value')
  expect(logs).toContain('nested: [ 1, 2 ]')
})

it.each([0, 1.5, 4294967296])('rejects an invalid control limit %s', async (limit) => {
  const stream = new PassThrough()
  try {
    await expect(runPersistentMain(stream, limit, { env: {}, stdout: { write: () => true }, stderr: { write: () => true }, chdir: () => {} })).rejects.toThrow('invalid control message limit')
  } finally { stream.destroy() }
})

it('shuts down an idle REPL without creating an evaluation', async () => {
  const h = await setup()
  await h.close()
  expect(h.seen).toEqual([])
})
