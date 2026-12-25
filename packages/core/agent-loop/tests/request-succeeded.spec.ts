import { describe, expect, it } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import AgentRegistry from '@qilin-agent/agent'
import AgentLoop from '@qilin-agent/agent-loop'
import SessionProjectionRegistry from '@qilin-agent/session-projection'
import LlmRuntime, { createUserMessage } from '@qilin-agent/llm'
import type { FinishReason, StreamChunk } from '@qilin-agent/llm'
import SessionStore, { SessionId } from '@qilin-agent/session'
import SystemPrompt from '@qilin-agent/system-prompt'
import ToolRuntime from '@qilin-agent/tools'
import { MockAdapter } from './mock-adapter.ts'

async function harness(adapter: MockAdapter): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(AgentLoop, { agents: [] })
  ctx.llm.registerAdapter(['mock'], adapter)
  return ctx
}

/** A text reply that ends at the given finish reason, with an optional lowered cap reported on `max-tokens`. */
function cutResponse(text: string, reason: FinishReason): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    ...Array.from(text, (char): StreamChunk => ({ type: 'text-delta', index: 0, text: char })),
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: text.length } },
    { type: 'finish', reason },
  ]
}

describe('agent/request-succeeded', () => {
  it('fires once per successful model request with the finish reason and the attempt call config', async () => {
    const adapter = new MockAdapter([cutResponse('ok', { kind: 'stop' })])
    const ctx = await harness(adapter)
    const agent = await ctx.agentLoop.create(SessionId('succeeded-payload'), { provider: 'mock', model: 'mock' })
    const seen: { provider: string; model: string; reason: FinishReason }[] = []
    ctx.on('agent/request-succeeded', async ({ agent: subject, config, reason }) => {
      expect(subject).toBe(agent)
      seen.push({ provider: config.provider, model: config.model, reason })
      return undefined
    })

    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
    await agent.whenIdle()

    expect(seen).toEqual([{ provider: 'mock', model: 'mock', reason: { kind: 'stop' } }])
  })

  it('lands the assistant message and ends the turn when no listener retries', async () => {
    const adapter = new MockAdapter([cutResponse('partial', { kind: 'max-tokens' })])
    const ctx = await harness(adapter)
    const agent = await ctx.agentLoop.create(SessionId('succeeded-no-retry'), { provider: 'mock', model: 'mock' })

    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
    await agent.whenIdle()

    const events = agent.session.snapshotEvents()
    expect(events.some(event => event.type === 'assistant/message')).toBe(true)
  })

  it('keeps a finished reply when cancellation lands during the decision', async () => {
    const adapter = new MockAdapter([cutResponse('complete answer', { kind: 'stop' })])
    const ctx = await harness(adapter)
    const agent = await ctx.agentLoop.create(SessionId('succeeded-abort-during-decision'), { provider: 'mock', model: 'mock' })
    ctx.on('agent/request-succeeded', async ({ agent: subject }) => {
      subject.cancel({ kind: 'user' })
      return undefined
    })

    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
    await agent.whenIdle()

    const events = agent.session.snapshotEvents()
    // The reply finished streaming before cancellation: it is durably recorded.
    expect(events.filter(event => event.type === 'assistant/message')).toHaveLength(1)
    expect(events.some(event => event.type === 'assistant/attempt')).toBe(false)
  })

  it('settles a retried cut reply as an attempt, runs beforeResend, and resends over the unchanged surface', async () => {
    const adapter = new MockAdapter([
      cutResponse('cut', { kind: 'max-tokens', maxTokens: 1_024 }),
      cutResponse('complete answer', { kind: 'stop' }),
    ])
    const ctx = await harness(adapter)
    const agent = await ctx.agentLoop.create(SessionId('succeeded-retry'), { provider: 'mock', model: 'mock' })
    const reasons: FinishReason[] = []
    let compacted = false
    ctx.on('agent/request-succeeded', async ({ reason }) => {
      reasons.push(reason)
      if (reason.kind === 'max-tokens' && reason.maxTokens !== undefined) {
        return {
          kind: 'retry' as const,
          beforeResend: async () => { compacted = true },
        }
      }
      return undefined
    })

    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
    await agent.whenIdle()

    expect(reasons).toEqual([{ kind: 'max-tokens', maxTokens: 1_024 }, { kind: 'stop' }])
    expect(compacted).toBe(true)
    const events = agent.session.snapshotEvents()
    // The cut reply never becomes model-visible history: it settles as an attempt.
    expect(events.filter(event => event.type === 'assistant/message')).toHaveLength(1)
    expect(events.filter(event => event.type === 'assistant/attempt')).toHaveLength(1)
    expect(events.filter(event => event.type === 'turn/end')).toHaveLength(1)
    // The resend reads the same user input, with no cut assistant message between.
    expect(adapter.requests[1]?.messages.filter(message => message.role === 'user')).toHaveLength(1)
    expect(adapter.requests[1]?.messages.some(message => message.role === 'assistant')).toBe(false)
  })
})
