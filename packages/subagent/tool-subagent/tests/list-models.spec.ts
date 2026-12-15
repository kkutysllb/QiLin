import { mountWorkingDirectoryFixture } from '../../subagent/tests/working-directory-fixture.ts'
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import LlmRuntime, {
  ToolCallId,
  LlmAdapter,
  ReasoningEffortId,
} from '@qilin-agent/llm'
import type {
  GenerateOptions,
  LlmModelInfo,
  LlmResolvedModelInfo,
  StreamChunk,
} from '@qilin-agent/llm'
import ToolRuntime from '@qilin-agent/tools'
import SystemPrompt from '@qilin-agent/system-prompt'
import SubagentRuntime from '@qilin-agent/subagent'
import { Session, SessionId } from '@qilin-agent/session'
import type { Agent } from '@qilin-agent/agent'
import { liveConfig } from '../../../settings/settings/tests/live-config.ts'
import SubagentModelSelectionConfig from '../src/model-selection-settings.ts'
import * as tool from '../src/index.ts'
import { registerListSubagentModels } from '../src/list-models.ts'
import { testToolSignal, text } from './harness.ts'

class CatalogAdapter extends LlmAdapter {
  constructor(private readonly empty = false) {
    super()
  }

  override providerInfo(provider: string) {
    return { id: provider, name: `${provider.toUpperCase()} API` }
  }

  override listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    if (this.empty) return Promise.resolve([])
    return Promise.resolve([
      { provider, id: 'fast', name: 'Fast', description: 'Focused work.' },
      { provider, id: 'plain', name: 'Plain' },
    ])
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    if (model === 'plain') return Promise.resolve({ provider, id: model, name: 'Plain' })
    return Promise.resolve({
      provider,
      id: model,
      name: 'Fast',
      description: 'Focused work.',
      reasoning: {
        efforts: [
          { id: ReasoningEffortId('low'), name: 'Low' },
          { id: ReasoningEffortId('high'), name: 'High', description: 'Quality first.' },
        ],
        defaultEffort: ReasoningEffortId('high'),
      },
    })
  }

  stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    return (async function* () { yield { type: 'finish' as const, reason: { kind: 'stop' as const } } })()
  }
}

async function setupListTool(routes = [
  { provider: 'alpha', model: 'fast' },
  { provider: 'alpha', model: 'plain' },
  { provider: 'beta', model: 'fast' },
  { provider: 'beta', model: 'plain' },
], enabled = true) {
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(SubagentModelSelectionConfig, { enabled, allowedModels: routes })
  registerListSubagentModels(ctx)
  return ctx
}

async function setupLiveListTool(routes: { provider: string; model: string }[]) {
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  const config = await liveConfig(ctx, SubagentModelSelectionConfig, {
    enabled: true,
    allowedModels: routes,
  })
  registerListSubagentModels(ctx)
  return { ctx, config }
}

async function setupAllowedListTool() {
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(SubagentModelSelectionConfig, {
    enabled: true,
    allowedModels: [
      { provider: 'alpha', model: 'fast' },
      { provider: 'alpha', model: 'unlisted' },
      { provider: 'missing', model: 'hidden' },
    ],
  })
  registerListSubagentModels(ctx)
  return ctx
}

let counter = 0
let parentCounter = 0

function callingAgent(options: Agent['options'] = { provider: 'alpha', model: 'fast' }): Agent {
  const id = SessionId(`list-parent-${++parentCounter}`)
  return { id, session: Session.create(id), options } as Partial<Agent> as Agent
}

function call(ctx: Context, args: unknown, agent?: Agent) {
  return ctx.tools.execute({
    signal: testToolSignal,
    callId: ToolCallId(`list-models-${++counter}`),
    name: 'list_subagent_models',
    arguments: args,
    ...agent === undefined ? {} : { agent },
  })
}

describe('list_subagent_models', () => {
  it('is omitted unless its delegation-tool instance owns discovery', async () => {
    const ctx = new Context()
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await mountWorkingDirectoryFixture(ctx)
    await ctx.plugin(SubagentRuntime)
    await ctx.plugin(tool, { provider: 'unused' })
    expect(ctx.tools.get('list_subagent_models')).toBeUndefined()
  })

  it('stays registered without the optional LLM service and rejects discovery calls', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await mountWorkingDirectoryFixture(ctx)
    await ctx.plugin(SubagentRuntime)
    registerListSubagentModels(ctx)
    const result = await call(ctx, {}, callingAgent())
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('`llm` service is unavailable')
  })

  it('requires a calling agent and a parent route when the setting is absent', async () => {
    const ctx = await setupListTool([{ provider: 'alpha', model: 'fast' }], false)
    ctx.llm.registerAdapter(['alpha'], new CatalogAdapter())
    const missingAgent = await call(ctx, {})
    expect(missingAgent.isError).toBe(true)
    expect(text(missingAgent)).toContain('requires a calling agent')
    const missingRoute = await call(ctx, {}, callingAgent({}))
    expect(missingRoute.isError).toBe(true)
    expect(text(missingRoute)).toContain('without a parent provider and model')
  })

  it('rejects two discovery-owning instances in one tool scope', async () => {
    const ctx = await setupListTool()
    expect(() => {
      registerListSubagentModels(ctx)
    }).toThrow('tool "list_subagent_models" is already registered')
  })

  it('classifies discovery as concurrency-safe', async () => {
    const ctx = await setupListTool()
    expect(ctx.tools.executionMode({
      signal: testToolSignal,
      callId: ToolCallId('list-models-mode'),
      name: 'list_subagent_models',
      arguments: {},
    })).toEqual({ kind: 'parallel' })
  })

  it('lists registered providers and follows live registration changes', async () => {
    const ctx = await setupListTool()
    const empty = await call(ctx, {}, callingAgent())
    expect(empty.isError).toBe(false)
    expect(text(empty)).toBe('(no LLM providers)')

    const registration = ctx.llm.registerAdapter(['alpha'], new CatalogAdapter())
    const providers = await call(ctx, {}, callingAgent())
    expect(providers.isError).toBe(false)
    expect(text(providers)).toBe('alpha — ALPHA API')

    registration.replace(['beta'])
    const changed = await call(ctx, {}, callingAgent())
    expect(text(changed)).toBe('beta — BETA API')

    const tools = ctx.tools
    await ctx.fiber.dispose()
    expect(tools.get('list_subagent_models')).toBeUndefined()
  })

  it("lists one provider's advertised models without treating the catalog as a whitelist", async () => {
    const ctx = await setupListTool()
    ctx.llm.registerAdapter(['alpha'], new CatalogAdapter())
    const result = await call(ctx, { provider: 'alpha' }, callingAgent())
    expect(result.isError).toBe(false)
    expect(text(result)).toBe('alpha/fast — Fast: Focused work.\nalpha/plain — Plain')
  })

  it('intersects provider and model discovery with the live allowlist', async () => {
    const ctx = await setupAllowedListTool()
    ctx.llm.registerAdapter(['alpha', 'beta'], new CatalogAdapter())

    expect(text(await call(ctx, {}, callingAgent()))).toBe('alpha — ALPHA API')
    expect(text(await call(ctx, { provider: 'alpha' }, callingAgent())))
      .toBe('alpha/fast — Fast: Focused work.')
    expect(text(await call(ctx, { provider: 'alpha', model: 'unlisted' }, callingAgent())))
      .toContain('alpha/unlisted — Fast')

    const denied = await call(ctx, { provider: 'alpha', model: 'plain' }, callingAgent())
    expect(denied.isError).toBe(true)
    expect(text(denied)).toContain('is not allowed by the current subagent model selection setting')
  })

  it('lists only the parent route while the setting is disabled', async () => {
    const ctx = await setupListTool([{ provider: 'alpha', model: 'fast' }], false)
    ctx.llm.registerAdapter(['alpha', 'beta'], new CatalogAdapter())
    const parent = callingAgent({ provider: 'alpha', model: 'fast' })

    expect(text(await call(ctx, {}, parent))).toBe('alpha — ALPHA API')
    const models = await call(ctx, { provider: 'alpha' }, parent)
    expect(models.isError).toBe(false)
    expect(text(models)).toBe('alpha/fast — Fast: Focused work.')
    expect(text(await call(ctx, { provider: 'alpha', model: 'fast' }, parent)))
      .toContain('alpha/fast — Fast')

    const deniedProvider = await call(ctx, { provider: 'beta' }, parent)
    expect(deniedProvider.isError).toBe(true)
    expect(text(deniedProvider)).toContain('is not allowed by the current subagent model selection setting')
    const deniedModel = await call(ctx, { provider: 'alpha', model: 'plain' }, parent)
    expect(deniedModel.isError).toBe(true)
    expect(text(deniedModel)).toContain('is not allowed by the current subagent model selection setting')
  })

  it('applies setting edits to the next discovery call and rejects invalid enabled settings', async () => {
    const { ctx, config } = await setupLiveListTool([{ provider: 'alpha', model: 'fast' }])
    ctx.llm.registerAdapter(['alpha', 'beta'], new CatalogAdapter())
    const parent = callingAgent({ provider: 'alpha', model: 'fast' })

    expect(text(await call(ctx, {}, parent))).toBe('alpha — ALPHA API')
    await config.update({ enabled: false })
    expect(text(await call(ctx, {}, parent))).toBe('alpha — ALPHA API')
    const denied = await call(ctx, { provider: 'beta' }, parent)
    expect(denied.isError).toBe(true)
    expect(text(denied)).toContain('is not allowed by the current subagent model selection setting')

    await config.update({ enabled: true, allowedModels: [{ provider: 'beta', model: 'plain' }] })
    expect(text(await call(ctx, {}, parent))).toBe('beta — BETA API')
    await config.update({ enabled: true, allowedModels: [] })
    const invalid = await call(ctx, { provider: 'alpha' }, parent)
    expect(invalid.isError).toBe(true)
    expect(text(invalid)).toContain('enabled subagent model selection requires at least one allowed model')
    expect(invalid.error?.info).toEqual({ name: 'SubagentError', code: 'INVALID_MODEL_SELECTION_SETTINGS' })
  })

  it('rejects an unauthorized provider before calling its adapter catalog', async () => {
    const ctx = await setupListTool([{ provider: 'alpha', model: 'fast' }])
    const adapter = new CatalogAdapter()
    const listModels = vi.spyOn(adapter, 'listModels')
    ctx.llm.registerAdapter(['alpha', 'secret'], adapter)

    const result = await call(ctx, { provider: 'secret' }, callingAgent())

    expect(result.isError).toBe(true)
    expect(text(result)).toContain('provider "secret" is not allowed by the current subagent model selection setting')
    expect(listModels).not.toHaveBeenCalled()
  })

  it('renders an empty advertised model list', async () => {
    const ctx = await setupListTool([{ provider: 'alpha', model: 'fast' }])
    ctx.llm.registerAdapter(['alpha'], new CatalogAdapter(true))
    const result = await call(ctx, { provider: 'alpha' }, callingAgent())
    expect(result.isError).toBe(false)
    expect(text(result)).toBe('(no advertised models for alpha)')
  })

  it('inspects exact-model efforts, descriptions, and defaults', async () => {
    const ctx = await setupListTool()
    ctx.llm.registerAdapter(['alpha', 'secret'], new CatalogAdapter())
    const result = await call(ctx, { provider: 'alpha', model: 'fast' }, callingAgent())
    expect(result.isError).toBe(false)
    expect(text(result)).toBe(
      'alpha/fast — Fast: Focused work.\nReasoning efforts:\n'
      + 'low — Low\nhigh (default) — High: Quality first.',
    )
  })

  it('renders exact models without reasoning metadata', async () => {
    const ctx = await setupListTool()
    ctx.llm.registerAdapter(['alpha'], new CatalogAdapter())
    const result = await call(ctx, { provider: 'alpha', model: 'plain' }, callingAgent())
    expect(result.isError).toBe(false)
    expect(text(result)).toBe('alpha/plain — Plain\nReasoning efforts:\n(no advertised reasoning efforts)')
  })

  it.each([
    { args: { model: 'fast' }, expected: '`model` requires `provider`' },
    { args: { provider: '' }, expected: '`provider` must be non-empty' },
    { args: { provider: 'missing' }, expected: 'is not allowed by the current subagent model selection setting' },
  ])('rejects incomplete or unavailable provider requests', async ({ args, expected }) => {
    const ctx = await setupListTool()
    const result = await call(ctx, args, callingAgent())
    expect(result.isError).toBe(true)
    expect(text(result)).toContain(expected)
  })

  it('rejects an empty exact model after resolving the provider', async () => {
    const ctx = await setupListTool()
    ctx.llm.registerAdapter(['alpha'], new CatalogAdapter())
    const result = await call(ctx, { provider: 'alpha', model: '' }, callingAgent())
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('`model` must be non-empty')
  })

  it('reports registered alternatives for an unavailable provider', async () => {
    const ctx = await setupListTool([
      { provider: 'alpha', model: 'fast' },
      { provider: 'missing', model: 'fast' },
    ])
    ctx.llm.registerAdapter(['alpha'], new CatalogAdapter())
    const result = await call(ctx, { provider: 'missing' }, callingAgent())
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('available providers: alpha')
    expect(text(result)).not.toContain('secret')
  })

  it('reports no available provider when the authorized registry intersection is empty', async () => {
    const ctx = await setupListTool([{ provider: 'missing', model: 'fast' }])
    const result = await call(ctx, { provider: 'missing' }, callingAgent())
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('available providers: (none)')
  })
})
