import { Context } from '@qilin-agent/kylin'
import { CordisInspectRegistryService } from '@qilin-agent/kylin-host-runner'
import { ToolCallId } from '@qilin-agent/llm'
import SystemPrompt from '@qilin-agent/system-prompt'
import ToolRegistry from '@qilin-agent/tools'
import { describe, expect, it } from 'vitest'
import * as CordisInspectProviders from '../src/host.ts'
import * as CordisInspectTools from '../src/index.ts'

/**
 * The Host inspect providers are one process-global set: the host entry
 * registers them beside the registry, and the per-session tool rows only read
 * them. Mounting several presets that carry `tool-kylin` over the shared
 * registry is covered by the web agent-preset e2e suite.
 */

async function host(): Promise<Context> {
  const ctx = new Context()
  // The tool registry injects `systemPrompt`; nothing under test registers a prompt section.
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRegistry)
  await ctx.plugin(CordisInspectRegistryService, 10_000)
  return ctx
}

describe('the cordis-inspect-providers host entry', () => {
  it('registers the first-party Host providers and withdraws them on disposal', async () => {
    const ctx = await host()
    const fiber = ctx.plugin(CordisInspectProviders)
    await fiber

    expect(ctx.cordisInspect.list().map(provider => provider.id)).toEqual(['Service', 'Event', 'Config', 'Builtin', 'Tool'])

    await fiber.dispose()
    expect(ctx.cordisInspect.list()).toEqual([])
  })
})

describe('the cordis inspect tools', () => {
  it('declares the read-only inspection tool parallel-safe for both directory and query calls', async () => {
    const ctx = await host()
    const fiber = ctx.plugin(CordisInspectTools)
    await fiber
    expect(ctx.tools.get('cordis_inspect')?.isConcurrencySafe?.({})).toBe(true)
    expect(ctx.tools.get('cordis_inspect')?.isConcurrencySafe?.({ query: { platform: 'host', provider: 'Service', method: 'listService' } })).toBe(true)
    await fiber.dispose()
  })

  it('adds no system prompt section of its own', () => {
    // The model-facing inspection and plugin-authoring guidance lives in the
    // coding preset's qilin-harness-doc skill, not in a registered prompt section.
    expect(CordisInspectTools.inject).toEqual(['tools', 'cordisInspect'])
  })

  it('reports a calling-agent requirement when executed without an Agent', async () => {
    const ctx = await host()
    const fiber = ctx.plugin(CordisInspectTools)
    await fiber
    const outcome = await ctx.tools.execute({
      signal: new AbortController().signal, callId: ToolCallId('no-agent'), name: 'cordis_inspect', arguments: {},
    })
    // The tool needs the initiating Agent only when a query runs; the provider
    // directory itself is Agent-free, so this call lists providers.
    expect(outcome.isError).toBe(false)
    const queried = await ctx.tools.execute({
      signal: new AbortController().signal, callId: ToolCallId('no-agent-query'), name: 'cordis_inspect',
      arguments: { query: { platform: 'host', provider: 'Service', method: 'listService' } },
    })
    expect(queried.isError).toBe(true)
    expect(queried.error?.info?.code).toBe('TOOL_CONTEXT_UNAVAILABLE')
    await fiber.dispose()
  })
})
