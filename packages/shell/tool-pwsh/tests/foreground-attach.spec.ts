/**
 * Foreground pwsh commands through attached background jobs: the call
 * registers the command `attached: true`, stays hidden from `job_list` until
 * promotion, removes a settled record with its own foreground result, and
 * promotes a timed-out command into the background roster with one consuming
 * read. Admission refusal falls back to the executor's deadline kill.
 */

import { describe, expect, it, vi } from 'vitest'
import { ToolCallId } from '@qilin-agent/llm'
import { TOOL_ABORTED } from '@qilin-agent/tools'
import type { Agent } from '@qilin-agent/agent'
import type { ShellExecRequest, ShellExecSpec, ShellProcess, ShellRunResult } from '@qilin-agent/shell'

const testToolSignal = new AbortController().signal
let callCounter = 0

/** Scriptable harness reusing the shared fake executor over one fresh root. */
async function setup(options: { jobsConfig?: Record<string, unknown> } = {}) {
  const { ctx, bash } = await harnessWithJobs(options.jobsConfig)
  return { ctx, bash }
}

// The shared fake-executor harness lives in tools.spec.ts; vitest treats spec
// files independently, so the minimal subset is re-created here.
import { Context } from '@qilin-agent/kylin'
import SystemPrompt from '@qilin-agent/system-prompt'
import ToolRuntime from '@qilin-agent/tools'
import LocalJobRegistry from '@qilin-agent/jobs-local'
import * as ToolJobs from '@qilin-agent/tool-jobs'
import AgentRegistry from '@qilin-agent/agent'
import { SessionId } from '@qilin-agent/session'
import { JobId } from '@qilin-agent/jobs'
import * as BashEnvPlugin from '@qilin-agent/shell-env'
import { ShellExecutor } from '@qilin-agent/shell'
import * as ToolPwsh from '@qilin-agent/tool-pwsh'

class FakeBash extends ShellExecutor {
  startCalls = 0
  handler: (spec: ShellExecSpec) => ShellRunResult = () => runResult('')
  backgroundHandler: (spec: ShellExecSpec) => ShellProcess = () => fakeProcess('bg-ok\n')

  override resolve(request: ShellExecRequest): ShellExecSpec {
    return {
      command: request.command,
      workdir: request.workdir ?? process.cwd(),
      timeoutMs: request.timeoutMs ?? 60_000,
      stdoutMaxBytes: request.stdoutMaxBytes ?? 64_000,
      ...request.signal ? { signal: request.signal } : {},
      ...request.stdin !== undefined ? { stdin: request.stdin } : {},
      ...request.env !== undefined ? { env: request.env } : {},
      ...request.qilinEnv !== undefined ? { qilinEnv: request.qilinEnv } : {},
      sandboxPolicy: request.sandboxPolicy,
    }
  }

  override async run(spec: ShellExecSpec): Promise<ShellRunResult> {
    return this.handler(spec)
  }

  override async start(spec: ShellExecSpec): Promise<ShellProcess> {
    this.startCalls++
    return this.backgroundHandler(spec)
  }
}

function runResult(stdout: string, overrides?: Partial<ShellRunResult>): ShellRunResult {
  return {
    exitCode: 0,
    signal: null,
    timedOut: false,
    aborted: false,
    timeoutMs: 60_000,
    stdout: { text: stdout, truncated: false },
    stderr: { text: '', truncated: false },
    ...overrides,
  }
}

function fakeProcess(delta = 'bg-ok\n'): ShellProcess {
  let consumed = false
  return {
    status: 'completed',
    exitCode: 0,
    signal: null,
    done: Promise.resolve(),
    readOutput: () => {
      if (consumed) return { delta: '', lossy: false }
      consumed = true
      return { delta, lossy: false }
    },
    kill: () => false,
  }
}

/** A running background handle whose kill() settles it as killed. */
function killableProcess(): ShellProcess {
  let resolveDone: () => void = () => {}
  const done = new Promise<void>((resolve) => { resolveDone = resolve })
  const proc: ShellProcess = {
    status: 'running',
    exitCode: null,
    signal: null,
    done,
    readOutput: () => ({ delta: '', lossy: false }),
    kill: () => {
      proc.status = 'killed'
      proc.signal = 'SIGTERM'
      resolveDone()
      return true
    },
  }
  return proc
}

async function harnessWithJobs(jobsConfig: Record<string, unknown> = {}) {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(LocalJobRegistry, jobsConfig)
  await ctx.plugin(ToolJobs)
  await ctx.plugin(BashEnvPlugin)
  await ctx.plugin(FakeBash)
  await ctx.plugin(ToolPwsh)
  const bash = ctx.shell as InstanceType<typeof FakeBash>
  return { ctx, bash }
}

async function registerFakeAgent(ctx: Context, sessionId: string): Promise<Agent> {
  const scopeFiber = ctx.plugin(() => {})
  const id = SessionId(sessionId)
  const agent = {} as Agent
  Object.assign(agent, { id, ctx: scopeFiber.ctx, session: { id, header: { version: 0, id, createdAt: 0 } } })
  await ctx.agents.register(agent)
  return agent
}

function renderedText(result: { content: { type: string; text?: string }[] }): string {
  return result.content.filter(block => block.type === 'text').map(block => block.text ?? '').join('')
}

function call(ctx: Context, args: unknown, agent?: Agent, signal = testToolSignal) {
  return ctx.tools.execute({ signal, callId: ToolCallId(`call-${++callCounter}`), name: 'pwsh', arguments: args, ...agent ? { agent } : {} })
}

describe('foreground pwsh commands through attached background jobs', () => {
  it('registers attached, returns the ordinary foreground result, and removes the settled record', async () => {
    const { ctx, bash } = await setup()
    bash.backgroundHandler = () => fakeProcess('attached-ok\n')
    const agent = await registerFakeAgent(ctx, 'attach-settled')
    const result = await call(ctx, { command: 'Write-Output attached-ok', description: 'echo' }, agent)
    expect(result.isError).toBe(false)
    expect(result.value).toMatchObject({ kind: 'foreground', exitCode: 0 })
    expect(renderedText(result)).toContain('attached-ok')
    // The settled record left with the call: nothing stays listed or attached.
    expect(ctx.jobs.list(agent.id)).toEqual([])
  })

  it('promotes a command that outlives its timeout with one consuming read', async () => {
    const { ctx, bash } = await setup()
    bash.backgroundHandler = () => killableProcess()
    const agent = await registerFakeAgent(ctx, 'attach-promote')
    const result = await call(ctx, { command: 'Start-Sleep 5', description: 'wait', timeoutMs: 300 }, agent)
    expect(result.isError).toBe(false)
    expect(result.value).toMatchObject({ kind: 'promoted', timeoutMs: 300 })
    expect(renderedText(result)).toContain('[still running after 300ms; moved to background job pwsh-')
    const jobId = JobId((result.value as { jobId: string }).jobId)
    const job = ctx.jobs.get(jobId, agent.id)
    expect(job.attached).toBeUndefined()
    // The promotion was one consuming read: the next read repeats nothing.
    expect(ctx.jobs.read(jobId, agent.id).chunks).toEqual([])
    ctx.jobs.kill(jobId, agent.id, 'test cleanup')
  })

  it('kills and removes the job when the caller aborts a live foreground wait', async () => {
    const { ctx, bash } = await setup()
    bash.backgroundHandler = () => killableProcess()
    const agent = await registerFakeAgent(ctx, 'attach-abort')
    const controller = new AbortController()
    const pending = call(ctx, { command: 'Start-Sleep 5', description: 'wait', timeoutMs: 60_000 }, agent, controller.signal)
    await vi.waitFor(() => { expect(ctx.jobs.list(agent.id)).toHaveLength(1) })
    controller.abort()
    const result = await pending
    expect(result.isError).toBe(true)
    expect(result.error).toMatchObject({
      message: 'tool call aborted',
      info: { name: 'AbortError', code: TOOL_ABORTED },
    })
    await vi.waitFor(() => { expect(ctx.jobs.list(agent.id)).toHaveLength(0) })
  })

  it('falls back to the deadline kill when the registry refuses the registration', async () => {
    const { ctx, bash } = await setup({ jobsConfig: { maxConcurrentJobsPerOwner: 1 } })
    bash.handler = () => runResult('refused-ok\n')
    const agent = await registerFakeAgent(ctx, 'attach-refused')
    // Pre-fill the owner's only admission slot so the attached registration is refused.
    bash.backgroundHandler = () => killableProcess()
    const blocker = await call(ctx, { command: 'Start-Sleep 30', description: 'blocker', run_in_background: true }, agent)
    expect(blocker.isError).toBe(false)
    const result = await call(ctx, { command: 'Write-Output refused-ok', description: 'echo', timeoutMs: 5000 }, agent)
    expect(result.isError).toBe(false)
    expect(result.value).toMatchObject({ kind: 'foreground', exitCode: 0 })
    expect(renderedText(result)).toContain('refused-ok')
    const listedId = ctx.jobs.list(agent.id).at(-1)?.id
    if (listedId !== undefined) ctx.jobs.kill(listedId, agent.id, 'test cleanup')
  })

  it('keeps the deadline kill when no job registry is composed', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(AgentRegistry)
    await ctx.plugin(BashEnvPlugin)
    await ctx.plugin(FakeBash)
    await ctx.plugin(ToolPwsh)
    const bash = ctx.shell as InstanceType<typeof FakeBash>
    bash.handler = () => runResult('nojobs-ok\n')
    const result = await ctx.tools.execute({
      signal: testToolSignal, callId: ToolCallId('call-nojobs'), name: 'pwsh',
      arguments: { command: 'Write-Output nojobs-ok', description: 'echo', timeoutMs: 5000 },
    })
    expect(result.isError).toBe(false)
    expect(result.value).toMatchObject({ kind: 'foreground', exitCode: 0 })
    expect(renderedText(result)).toContain('nojobs-ok')
  })
})
