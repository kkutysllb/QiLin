/**
 * Foreground commands through attached background jobs: the call registers the
 * command `attached: true`, stays invisible to `job_list` until promotion,
 * removes a settled record with its own foreground result, and promotes a
 * timed-out command into the background roster with one consuming read.
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { ToolCallId } from '@qilin-agent/llm'
import { TOOL_ABORTED } from '@qilin-agent/tools'
import SystemPrompt from '@qilin-agent/system-prompt'
import ToolRuntime from '@qilin-agent/tools'
import AgentRegistry from '@qilin-agent/agent'
import type { Agent } from '@qilin-agent/agent'
import { SessionId } from '@qilin-agent/session'
import { JobId } from '@qilin-agent/jobs'
import LocalJobRegistry from '@qilin-agent/jobs-local'
import * as ToolJobs from '@qilin-agent/tool-jobs'
import { LocalSubprocessRuntime } from '@qilin-agent/subprocess-local'
import { LocalBashExecutor } from '@qilin-agent/bash-local'
import * as BashEnvPlugin from '@qilin-agent/shell-env'
import * as ToolBash from '@qilin-agent/tool-bash'

const testToolSignal = new AbortController().signal

const spillDir = mkdtempSync(join(tmpdir(), 'qilin-tool-bash-attach-'))

afterAll(() => {
  rmSync(spillDir, { recursive: true, force: true })
})

/** Full harness: job runtime + controller + executor + the bash tool. */
async function setup(config: Record<string, unknown> = {}) {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(LocalJobRegistry, config)
  await ctx.plugin(ToolJobs)
  await ctx.plugin(LocalSubprocessRuntime)
  ;(ctx.subprocess as LocalSubprocessRuntime).internals = { spillDir }
  await ctx.plugin(BashEnvPlugin)
  await ctx.plugin(LocalBashExecutor, { timeoutMs: 10_000, graceMs: 200 })
  await ctx.plugin(ToolBash)
  return ctx
}

let callCounter = 0
function call(ctx: Context, args: unknown, agent?: Agent, signal = testToolSignal) {
  return ctx.tools.execute({ signal, callId: ToolCallId(`call-${++callCounter}`), name: 'bash', arguments: args, ...agent ? { agent } : {} })
}

function text(result: { content: { type: string; text?: string }[] }): string {
  return result.content.filter(block => block.type === 'text').map(block => block.text).join('')
}

async function registerFakeAgent(ctx: Context, sessionId: string): Promise<Agent> {
  const scopeFiber = ctx.plugin(() => {})
  const id = SessionId(sessionId)
  const agent = {} as Agent
  Object.assign(agent, { id, ctx: scopeFiber.ctx, session: { id, header: { version: 0, id, createdAt: 0 } } })
  await ctx.agents.register(agent)
  onDispose(ctx, scopeFiber.dispose)
  return agent
}

function onDispose(ctx: Context, dispose: () => Promise<void>): void {
  ctx.effect(() => dispose, 'test agent scope cleanup')
}

describe('foreground commands through attached background jobs', () => {
  it('registers attached, returns the ordinary foreground result, and removes the settled record', async () => {
    const ctx = await setup()
    const agent = await registerFakeAgent(ctx, 'attach-settled')
    const result = await call(ctx, { command: 'printf attached-ok', description: 'echo' }, agent)
    expect(result.isError).toBe(false)
    expect(result.value).toMatchObject({ kind: 'foreground', exitCode: 0 })
    expect(text(result)).toContain('attached-ok')
    // The settled record left with the call: nothing stays listed or attached.
    expect(ctx.jobs.list(agent.id)).toEqual([])
  })

  it('keeps the attached job out of job_list until promotion', async () => {
    const ctx = await setup()
    const agent = await registerFakeAgent(ctx, 'attach-hidden')
    const pending = call(ctx, { command: 'sleep 5', description: 'wait', timeoutMs: 10_000 }, agent)
    await vi.waitFor(() => { expect(ctx.jobs.list(agent.id)).toHaveLength(1) })
    // The roster tool hides attached jobs; the registry view carries the flag.
    expect(ctx.jobs.list(agent.id)[0]?.attached).toBe(true)
    expect(ctx.jobs.get(ctx.jobs.list(agent.id)[0]!.id, agent.id).attached).toBe(true)
    const listed = await ctx.tools.execute({
      signal: testToolSignal, callId: ToolCallId('call-job-list'), name: 'job_list', arguments: {}, ...agent ? { agent } : {},
    })
    expect(text(listed)).not.toContain('sleep 5')
    ctx.jobs.kill(ctx.jobs.list(agent.id)[0]!.id, agent.id, 'test cleanup')
    await pending
  }, 20_000)

  it('promotes a command that outlives its timeout and embeds one consuming read', async () => {
    const ctx = await setup()
    const agent = await registerFakeAgent(ctx, 'attach-promote')
    const result = await call(ctx, { command: 'printf promoted-output; sleep 5', description: 'wait', timeoutMs: 300 }, agent)
    expect(result.isError).toBe(false)
    expect(result.value).toMatchObject({ kind: 'promoted', timeoutMs: 300 })
    expect(text(result)).toContain('promoted-output')
    expect(text(result)).toContain('[still running after 300ms; moved to background job bash-')
    const jobId = JobId((result.value as { jobId: string }).jobId)
    const job = ctx.jobs.get(jobId, agent.id)
    expect(job.status === 'running' || job.status === 'stopping').toBe(true)
    expect(job.attached).toBeUndefined()
    // The promotion was one consuming read: the next read repeats nothing.
    expect(ctx.jobs.read(jobId, agent.id).chunks).toEqual([])
    expect(ctx.jobs.kill(jobId, agent.id, 'test cleanup')).toBe('requested')
  }, 20_000)

  it('kills and removes the job when the caller aborts a live foreground wait', async () => {
    const ctx = await setup()
    const agent = await registerFakeAgent(ctx, 'attach-abort')
    const controller = new AbortController()
    const pending = call(ctx, { command: 'sleep 5', description: 'wait', timeoutMs: 10_000 }, agent, controller.signal)
    await vi.waitFor(() => { expect(ctx.jobs.list(agent.id)).toHaveLength(1) })
    controller.abort()
    const result = await pending
    expect(result.isError).toBe(true)
    expect(result.error).toMatchObject({
      message: 'tool call aborted',
      info: { name: 'AbortError', code: TOOL_ABORTED },
    })
    // The command goes with the call: the record is gone once the kill settles.
    await vi.waitFor(() => { expect(ctx.jobs.list(agent.id)).toHaveLength(0) })
  }, 20_000)

  it('falls back to the deadline kill when the registry refuses the registration', async () => {
    const ctx = await setup({ maxConcurrentJobsPerOwner: 1 })
    const agent = await registerFakeAgent(ctx, 'attach-refused')
    // Pre-fill the owner's only admission slot so the attached registration is refused.
    const blocker = await call(ctx, { command: 'sleep 30', description: 'blocker', run_in_background: true }, agent)
    expect(blocker.isError).toBe(false)
    const result = await call(ctx, { command: 'printf refused-ok', description: 'echo', timeoutMs: 5000 }, agent)
    expect(result.isError).toBe(false)
    expect(result.value).toMatchObject({ kind: 'foreground', exitCode: 0 })
    expect(text(result)).toContain('refused-ok')
    const listedId = ctx.jobs.list(agent.id).at(-1)?.id
    if (listedId !== undefined) ctx.jobs.kill(listedId, agent.id, 'test cleanup')
  }, 20_000)

  it('keeps the deadline kill when no job registry is composed', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(AgentRegistry)
    await ctx.plugin(LocalSubprocessRuntime)
    ;(ctx.subprocess as LocalSubprocessRuntime).internals = { spillDir }
    await ctx.plugin(BashEnvPlugin)
    await ctx.plugin(LocalBashExecutor, { timeoutMs: 10_000, graceMs: 200 })
    await ctx.plugin(ToolBash)
    const result = await call(ctx, { command: 'printf nojobs-ok', description: 'echo', timeoutMs: 5000 })
    expect(result.isError).toBe(false)
    expect(result.value).toMatchObject({ kind: 'foreground', exitCode: 0 })
    expect(text(result)).toContain('nojobs-ok')
  }, 20_000)
})

import { vi } from 'vitest'
