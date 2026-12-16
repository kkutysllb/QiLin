/** Reference observation through Cordis services without a platform shell or CLI process. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@qilin-agent/kylin'
import AgentRegistry from '@qilin-agent/agent'
import AgentLoop from '@qilin-agent/agent-loop'
import LlmRuntime, { ToolCallId } from '@qilin-agent/llm'
import { pluginRecordOf, SessionId } from '@qilin-agent/session'
import ShellExecutor from '@qilin-agent/shell'
import type { ShellExecRequest, ShellExecSpec, ShellRunResult } from '@qilin-agent/shell'
import * as ShellEnv from '@qilin-agent/shell-env'
import SystemPrompt from '@qilin-agent/system-prompt'
import ToolRuntime from '@qilin-agent/tools'
import type { ToolExecution, ToolExecutionResult, ToolExecutionToken } from '@qilin-agent/tools'
import { bench, pullUrl } from './fixtures.ts'

const contexts: Context[] = []
const releases: (() => void)[] = []

afterEach(async () => {
  for (const release of releases.splice(0)) release()
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

function output(overrides: Partial<ShellRunResult> = {}): ShellRunResult {
  return {
    exitCode: 0, signal: null, timedOut: false, aborted: false, timeoutMs: 1_234,
    stdout: { text: `${pullUrl(9)}\n`, truncated: false },
    stderr: { text: '', truncated: false },
    ...overrides,
  }
}

class LookupShell extends ShellExecutor {
  resolve(request: ShellExecRequest): ShellExecSpec {
    return {
      ...request,
      workdir: request.workdir ?? process.cwd(), timeoutMs: request.timeoutMs ?? 1_234,
      stdoutMaxBytes: 64_000, sandboxPolicy: request.sandboxPolicy,
    }
  }

  async run(): Promise<ShellRunResult> {
    return output()
  }

  async start(): Promise<never> {
    throw new Error('the reference lookup never starts a background process')
  }
}

async function fixture() {
  const b = await bench({ discoveryTimeoutMs: 1_234 })
  const { ctx } = b
  contexts.push(ctx)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(AgentLoop, { agents: [] })
  await ctx.plugin(ShellEnv, { qilinHome: process.cwd() })
  await ctx.plugin(LookupShell)
  const { agent } = await ctx.agents.create({ sessionId: SessionId('reference-observer'), meta: { cwd: process.cwd() } })
  const controller = new AbortController()
  const exec: ToolExecution = {
    name: 'bash', agent,
    callId: ToolCallId('reference'), rootCallId: ToolCallId('reference'), token: Symbol('reference') as ToolExecutionToken,
    arguments: { command: 'gh pr view 9 -R octo/demo --json number' }, signal: controller.signal,
  }
  const result: ToolExecutionResult = {
    isError: false, content: [{ type: 'text', text: '{"number":9}' }],
    value: { kind: 'foreground', cwd: process.cwd(), exitCode: 0, signal: null, timedOut: false, aborted: false },
  }
  const records = () => agent.session.snapshotEvents().flatMap((event) => {
    const record = pluginRecordOf(event)
    return record?.type === 'plugin:forge-session/binding' ? [record.data] : []
  })
  const run = vi.spyOn(ctx.shell, 'run')
  const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
  const emit = (call: ToolExecution = exec, outcome: ToolExecutionResult = result) => { ctx.emit('tools/result', call, outcome) }
  return { ...b, agent, exec, result, controller, records, run, warn, emit }
}

describe('PR reference lookup', () => {
  it('records the resolved URL with the caller cwd and environment, without restoring a dismissed binding', async () => {
    const f = await fixture()
    const resolve = vi.spyOn(f.ctx.shell, 'resolve')
    f.emit()
    await vi.waitFor(() => { expect(f.records()).toEqual([{ action: 'reference', url: pullUrl(9) }]) })
    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({
      command: 'env gh pr view 9 --repo octo/demo --json url --jq .url', workdir: process.cwd(), timeoutMs: 1_234,
      qilinEnv: f.ctx.shellEnv.collect(f.exec),
    }))
    f.ctx.forgeSession.dismiss(f.agent.session, pullUrl(9))
    f.emit()
    expect(f.run).toHaveBeenCalledTimes(2)
    const returned = f.run.mock.results[1]
    if (returned?.type !== 'return') throw new Error('missing second lookup')
    await returned.value
    await f.service.dispose()
    expect(f.records()).toEqual([{ action: 'reference', url: pullUrl(9) }, { action: 'dismiss', url: pullUrl(9) }])
    expect(f.warn).not.toHaveBeenCalled()
  })

  it.each([
    ['failed exit', { exitCode: 1 }],
    ['signal', { signal: 'SIGTERM' }],
    ['timeout', { timedOut: true }],
    ['abort result', { aborted: true }],
    ['truncated output', { stdout: { text: '{', truncated: true } }],
    ['invalid JSON', { stdout: { text: '{', truncated: false } }],
    ['missing URL', { stdout: { text: '{}', truncated: false } }],
    ['non-PR URL', { stdout: { text: '{"url":"https://fake.test/octo/demo/issues/9"}', truncated: false } }],
  ] satisfies [string, Partial<ShellRunResult>][])('reports %s without changing bindings or the completed tool result', async (_label, overrides) => {
    const f = await fixture()
    f.run.mockResolvedValue(output(overrides))
    f.emit()
    await vi.waitFor(() => { expect(f.warn).toHaveBeenCalledWith(expect.stringContaining('change request reference lookup failed')) })
    expect(f.records()).toEqual([])
    expect(f.result.isError).toBe(false)
  })

  it('resolves a relative lookup workdir against the Session workspace', async () => {
    const f = await fixture()
    const resolve = vi.spyOn(f.ctx.shell, 'resolve')
    f.emit({ ...f.exec, arguments: { command: 'gh pr view 9 -R octo/demo --json number', workdir: 'packages/demo' } })
    await vi.waitFor(() => { expect(f.records()).toEqual([{ action: 'reference', url: pullUrl(9) }]) })
    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({
      workdir: `${process.cwd()}/packages/demo`,
    }))
  })

  it('keeps an absolute lookup workdir as the model supplied it', async () => {
    const f = await fixture()
    const resolve = vi.spyOn(f.ctx.shell, 'resolve')
    f.emit({ ...f.exec, arguments: { command: 'gh pr view 9 -R octo/demo --json number', workdir: '/tmp/elsewhere' } })
    await vi.waitFor(() => { expect(f.records()).toEqual([{ action: 'reference', url: pullUrl(9) }]) })
    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({ workdir: '/tmp/elsewhere' }))
  })

  it('reports a shell preparation rejection that is not an Error', async () => {
    const f = await fixture()
    f.run.mockRejectedValue('unavailable')
    f.emit()
    await vi.waitFor(() => { expect(f.warn).toHaveBeenCalledWith(expect.stringContaining('unavailable')) })
    expect(f.records()).toEqual([])
  })

  it.each(['caller', 'service'] as const)('joins pending preparation after %s cancellation and ignores its late result', async (owner) => {
    const f = await fixture()
    const pending = Promise.withResolvers<ShellRunResult>()
    const started = Promise.withResolvers<ShellExecSpec>()
    releases.push(() => { pending.resolve(output()) })
    f.run.mockImplementation((spec) => { started.resolve(spec); return pending.promise })
    f.emit()
    const spec = await started.promise
    const aborted = Promise.withResolvers<undefined>()
    spec.signal!.addEventListener('abort', () => { aborted.resolve(undefined) }, { once: true })
    if (owner === 'caller') f.controller.abort()
    let disposed = false
    const disposal = f.service.dispose().then(() => { disposed = true })
    await aborted.promise
    expect(disposed).toBe(false)
    pending.resolve(output())
    await disposal
    expect(f.records()).toEqual([])
    expect(f.warn).not.toHaveBeenCalled()
  })

  it('joins a cancelled preparation rejection without warning', async () => {
    const f = await fixture()
    const pending = Promise.withResolvers<ShellRunResult>()
    const started = Promise.withResolvers<undefined>()
    releases.push(() => { pending.resolve(output()) })
    f.run.mockImplementation(() => { started.resolve(undefined); return pending.promise })
    f.emit()
    await started.promise
    f.controller.abort()
    pending.reject(new Error('cancelled during preparation'))
    await f.service.dispose()
    expect(f.records()).toEqual([])
    expect(f.warn).not.toHaveBeenCalled()
  })

  it('skips unsupported, unsuccessful, already identified, or cancelled calls', async () => {
    const f = await fixture()
    f.emit({ ...f.exec, name: 'pwsh' })
    const { agent: _agent, ...withoutAgent } = f.exec
    f.emit(withoutAgent)
    f.emit(f.exec, { isError: true, error: { message: 'failed' }, content: [] })
    f.emit({ ...f.exec, arguments: {} })
    f.emit(f.exec, { isError: false, value: { kind: 'background' }, content: [] })
    f.emit({ ...f.exec, arguments: { command: 'ls' } }, { ...f.result, content: [{ type: 'reasoning', text: 'thinking' }] })
    f.emit({ ...f.exec, arguments: { command: 'gh pr view 9 -R fake.test/octo/demo' } })
    f.emit(f.exec, { ...f.result, content: [{ type: 'text', text: JSON.stringify({ url: pullUrl(9) }) }] })
    f.controller.abort()
    f.emit()
    await f.service.dispose()
    expect(f.run).not.toHaveBeenCalled()
    expect(f.records()).toEqual([])
    expect(f.warn).not.toHaveBeenCalled()
  })

  it('queues a nested call until its enclosing call settles', async () => {
    const f = await fixture()
    f.emit({ ...f.exec, token: Symbol('nested') as ToolExecutionToken, parent: f.exec.token })
    expect(f.run).not.toHaveBeenCalled()
    f.emit(f.exec, { ...f.result, content: [{ type: 'text', text: JSON.stringify({ url: pullUrl(9) }) }] })
    expect(f.run).toHaveBeenCalledTimes(1)
  })
})
