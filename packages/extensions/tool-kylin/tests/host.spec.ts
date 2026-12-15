import { Context } from '@qilin-agent/kylin'
import { CordisInspectRegistryService } from '@qilin-agent/kylin-host-runner'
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
})
