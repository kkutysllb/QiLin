import { mountWorkingDirectoryFixture } from '../../subagent/tests/working-directory-fixture.ts'
/** Default-off Host settings read at each delegation and discovery call. */

import { describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@qilin-agent/kylin'
import { ToolCallId } from '@qilin-agent/llm'
import { Session, SessionId } from '@qilin-agent/session'
import type { SessionEvent } from '@qilin-agent/session'
import JsonlSessionPersistence from '@qilin-agent/session-persistence-jsonl'
import { bindScopeParent, createScope, scopeOf, scopeTarget } from '@qilin-agent/scope'
import { liveConfig } from '../../../settings/settings/tests/live-config.ts'
import AgentLoop from '@qilin-agent/agent-loop'
import { mountAgentLoopTestDependencies } from '@qilin-agent/agent-loop-testkit'
import type { AgentOptions } from '@qilin-agent/agent'
import { ReasoningEffortId } from '@qilin-agent/llm'
import SubagentRuntime from '@qilin-agent/subagent'
import * as SubagentSpawn from '@qilin-agent/subagent-spawn-in-process'
import { MockAdapter, textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import * as tool from '../src/index.ts'
import SubagentModelSelectionConfig from '../src/model-selection-settings.ts'
import { callSubagent, ownContext, text } from './harness.ts'

const ALLOWED_MODELS = [{ provider: 'alpha', model: 'fast-model' }]

const selectionConfigs = new WeakMap<Context, Awaited<ReturnType<typeof liveConfig>>>()
const subagentConfigs = new WeakMap<Context, Awaited<ReturnType<typeof liveConfig>>>()

/** Read whether one Agent's delegation definition contains route fields and discovery. */
function selectable(ctx: Context, agent: Awaited<ReturnType<Context['agents']['create']>>['agent']): boolean {
  const schema = ctx.tools.schemas(agent).find(candidate => candidate.name === 'subagent')
  const properties = (schema?.parameters as { properties?: Record<string, unknown> } | undefined)?.properties
  return properties?.['provider'] !== undefined
    && properties['model'] !== undefined
    && properties['reasoning_effort'] !== undefined
    && ctx.tools.schemas(agent).some(candidate => candidate.name === 'list_subagent_models')
}

const modelSelectionPresets = new WeakMap<Context, ReturnType<typeof createScope>>()

/** Mount the real settings, Agent, provider, and optional preset tool services. */
async function boot(withPreset = true): Promise<Context> {
  const ctx = ownContext(new Context())
  selectionConfigs.set(ctx, await liveConfig(ctx, SubagentModelSelectionConfig))
  await mountAgentLoopTestDependencies(ctx)
  await ctx.use(AgentLoop, { agents: [] })
  await mountWorkingDirectoryFixture(ctx)
  subagentConfigs.set(ctx, await liveConfig(ctx, SubagentRuntime))
  await ctx.use(SubagentSpawn, { providerName: 'spawn' })
  if (withPreset) {
    const preset = createScope(ctx, { preset: 'model-selection-test' })
    await preset.ctx.use(tool, {
      provider: 'spawn',
      modelSelectionSettings: true,
    })
    modelSelectionPresets.set(ctx, preset)
  }
  return ctx
}

/** Create one Agent joined to the test's standing preset. */
async function createAgent(ctx: Context, id: string, options: {
  meta?: { parentSession: SessionId; origin: 'subagent' }
  seed?: readonly SessionEvent[]
  agentOptions?: AgentOptions
} = {}) {
  const preset = modelSelectionPresets.get(ctx)
  if (preset === undefined) throw new Error('context has no model-selection preset')
  const { agentOptions, ...rest } = options
  const handle = await ctx.agents.create({
    sessionId: SessionId(id),
    ...rest,
    ...agentOptions === undefined ? {} : { agentOptions },
    setup: (agentCtx) => {
      bindScopeParent(scopeOf(agentCtx)!, scopeOf(preset.ctx)!)
    },
  })
  return handle.agent
}

/** Delegate one explicit route from an Agent and return the tool result. */
function delegate(ctx: Context, agent: Awaited<ReturnType<typeof createAgent>>, id: string, model = 'fast-model') {
  return ctx.tools.execute({
    signal: new AbortController().signal,
    callId: ToolCallId(id),
    name: 'subagent',
    arguments: { description: 'routed work', prompt: 'do it', provider: 'alpha', model },
    agent,
  })
}

describe('SubagentModelSelectionConfig', () => {
  it('uses the composed default without a settings provider', async () => {
    const ctx = ownContext(new Context())
    await ctx.use(SubagentModelSelectionConfig, { enabled: true, allowedModels: ALLOWED_MODELS })

    const routes = ctx.subagentModelSelection.allowedRoutes()
    expect(routes).toEqual(ALLOWED_MODELS)
    routes!.pop()
    expect(ctx.subagentModelSelection.allowedRoutes()).toEqual(ALLOWED_MODELS)
    expect(ctx.subagentModelSelection.defaultRoute()).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('defaults off and reads the current user layer at each call', async () => {
    const ctx = ownContext(new Context())
    selectionConfigs.set(ctx, await liveConfig(ctx, SubagentModelSelectionConfig))

    expect(ctx.subagentModelSelection.allowedRoutes()).toBeUndefined()
    await selectionConfigs.get(ctx)!.update({ enabled: true, allowedModels: ALLOWED_MODELS })
    const routes = ctx.subagentModelSelection.allowedRoutes()
    expect(routes).toEqual(ALLOWED_MODELS)
    expect(routes).not.toBe(ALLOWED_MODELS)
    await selectionConfigs.get(ctx)!.update({ enabled: false })
    expect(ctx.subagentModelSelection.allowedRoutes()).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('adds the live default and the optional parent without turning them into manual grants', async () => {
    const ctx = ownContext(new Context())
    const settings = await liveConfig(ctx, SubagentModelSelectionConfig)
    const parent = { provider: 'beta', model: 'parent' }
    const fixed = { provider: 'alpha', model: 'standard' }
    const routes = () => ctx.subagentModelSelection.allowedRoutes(parent)

    await settings.update({ enabled: true, allowedModels: ALLOWED_MODELS, defaultModel: fixed })
    expect(routes()).toEqual(ALLOWED_MODELS)
    await settings.update({ allowParentModel: false })
    expect(routes()).toEqual([...ALLOWED_MODELS, fixed])
    await settings.update({ allowParentModel: true })
    expect(routes()).toEqual([...ALLOWED_MODELS, fixed, parent])
    await settings.update({ allowedModels: [parent, fixed] })
    expect(routes()).toEqual([parent, fixed])
    await settings.update({ allowedModels: [], allowParentModel: false })
    expect(routes()).toEqual([fixed])
    await settings.update({ defaultModel: undefined })
    expect(routes()).toEqual([parent])
    expect(ctx.subagentModelSelection.allowedRoutes()).toEqual([])
    await settings.update({ enabled: false })
    expect(routes()).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('discovers and authorizes the same parent at each call alongside the fixed default', async () => {
    const ctx = ownContext(new Context())
    const root = mkdtempSync(join(tmpdir(), 'qilin-p6-allow-parent-'))
    try {
      const settings = await liveConfig(ctx, SubagentModelSelectionConfig)
      await mountAgentLoopTestDependencies(ctx)
      await ctx.use(JsonlSessionPersistence, { root })
      await ctx.use(AgentLoop, { agents: [] })
      await mountWorkingDirectoryFixture(ctx)
      await ctx.use(SubagentRuntime)
      await ctx.use(SubagentSpawn, { providerName: 'spawn' })
      await ctx.use(tool, { provider: 'spawn', modelSelectionSettings: true })
      const fixed = { provider: 'alpha', model: 'fixed' }
      await settings.update({ enabled: true, defaultModel: fixed, allowedModels: [], allowParentModel: true })
      ctx.llm.registerAdapter(['alpha'], new MockAdapter(
        Array.from({ length: 8 }, () => textResponse('ok')),
        { efforts: [{ id: ReasoningEffortId('high'), name: 'High' }], defaultEffort: ReasoningEffortId('high') },
      ))
      const agent = (await ctx.agents.create({
        sessionId: SessionId('parent-allowance'),
        agentOptions: { provider: 'alpha', model: 'parent-model' },
      })).agent
      const discover = (model: string) => ctx.tools.execute({
        signal: new AbortController().signal,
        callId: ToolCallId(`discover-${model}`),
        name: 'list_subagent_models',
        arguments: { provider: 'alpha', model },
        agent,
      })
      const start = (model: string) => ctx.tools.execute({
        signal: new AbortController().signal,
        callId: ToolCallId(`start-${model}`),
        name: 'subagent',
        arguments: { description: 'selected model', prompt: 'do it', provider: 'alpha', model },
        agent,
      })
      expect((await discover('parent-model')).isError).toBe(false)
      expect((await start('parent-model')).isError).toBe(false)
      agent.session.append('request/header', {
        header: { config: { provider: 'alpha', model: 'next-parent' } },
        reason: 'initial',
      })
      expect((await discover('parent-model')).error?.info).toMatchObject({ code: 'MODEL_ROUTE_NOT_ALLOWED' })
      expect((await start('parent-model')).error?.info).toMatchObject({ code: 'MODEL_ROUTE_NOT_ALLOWED' })
      for (const model of ['next-parent', 'fixed']) {
        expect((await discover(model)).isError).toBe(false)
        expect((await start(model)).isError).toBe(false)
      }
    } finally {
      await ctx.fiber.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('reads the default route live and independently of the enabled switch', async () => {
    const ctx = ownContext(new Context())
    selectionConfigs.set(ctx, await liveConfig(ctx, SubagentModelSelectionConfig))
    expect(ctx.subagentModelSelection.defaultRoute()).toBeUndefined()
    await selectionConfigs.get(ctx)!.update({ defaultModel: ALLOWED_MODELS[0] })
    const route = ctx.subagentModelSelection.defaultRoute()
    expect(route).toEqual(ALLOWED_MODELS[0])
    expect(route).not.toBe(ALLOWED_MODELS[0])
    await selectionConfigs.get(ctx)!.update({ enabled: false, defaultModel: undefined })
    expect(ctx.subagentModelSelection.defaultRoute()).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('ignores disabled routes and rejects duplicate or empty routes only while enabled', async () => {
    const ctx = ownContext(new Context())
    selectionConfigs.set(ctx, await liveConfig(ctx, SubagentModelSelectionConfig))
    await selectionConfigs.get(ctx)!.update({ allowedModels: [...ALLOWED_MODELS, ...ALLOWED_MODELS] })
    expect(ctx.subagentModelSelection.allowedRoutes()).toBeUndefined()
    await selectionConfigs.get(ctx)!.update({ enabled: true })
    expect(() => ctx.subagentModelSelection.allowedRoutes()).toThrow(expect.objectContaining({
      name: 'SubagentError',
      code: 'INVALID_MODEL_SELECTION_SETTINGS',
      message: 'subagent model selection repeats route "alpha/fast-model"',
    }))
    await selectionConfigs.get(ctx)!.update({ enabled: true, allowedModels: [] })
    expect(() => ctx.subagentModelSelection.allowedRoutes())
      .toThrow(expect.objectContaining({ name: 'SubagentError', code: 'INVALID_MODEL_SELECTION_SETTINGS' }))
    await selectionConfigs.get(ctx)!.update({ enabled: false })
    expect(ctx.subagentModelSelection.allowedRoutes()).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('applies setting edits to the next delegation in existing parent and child Sessions', async () => {
    const ctx = await boot()
    const parent = await createAgent(ctx, 'live-parent')
    const child = await createAgent(ctx, 'live-child', { meta: { parentSession: parent.id, origin: 'subagent' } })
    for (const agent of [parent, child]) {
      const denied = await delegate(ctx, agent, `${agent.id}-before`)
      expect(text(denied)).toContain('explicit selection is limited to the parent route')
      expect(denied.error?.info).toEqual({ name: 'SubagentError', code: 'MODEL_ROUTE_NOT_ALLOWED' })
    }

    await selectionConfigs.get(ctx)!.update({ enabled: true, allowedModels: ALLOWED_MODELS })
    for (const agent of [parent, child]) {
      const allowed = await delegate(ctx, agent, `${agent.id}-enabled`)
      expect(allowed.error?.info).not.toMatchObject({ code: 'MODEL_ROUTE_NOT_ALLOWED' })
      const other = await delegate(ctx, agent, `${agent.id}-other`, 'other-model')
      expect(other.error?.info).toEqual({ name: 'SubagentError', code: 'MODEL_ROUTE_NOT_ALLOWED' })
    }

    await selectionConfigs.get(ctx)!.update({ enabled: false })
    const disabled = await delegate(ctx, parent, 'live-parent-disabled')
    expect(disabled.error?.info).toEqual({ name: 'SubagentError', code: 'MODEL_ROUTE_NOT_ALLOWED' })
    for (const agent of [parent, child]) {
      expect(agent.session.snapshotEvents().some(event => event.type === 'subagent/model-selection-policy')).toBe(false)
    }
    await ctx.fiber.dispose()
  })

  it('ignores a policy recorded in a resumed Session', async () => {
    const ctx = await boot()
    const seed = Session.create(SessionId('legacy-seed'))
    seed.append('subagent/model-selection-policy', { allowedModels: ALLOWED_MODELS })
    const resumed = await createAgent(ctx, 'legacy-resumed', { seed: seed.snapshotEvents() })
    const result = await delegate(ctx, resumed, 'legacy-route')
    expect(text(result)).toContain('explicit selection is limited to the parent route')
    expect(result.error?.info).toEqual({ name: 'SubagentError', code: 'MODEL_ROUTE_NOT_ALLOWED' })
    await ctx.fiber.dispose()
  })

  it('installs a direct Agent setup before Agent publication', async () => {
    const ctx = await boot(false)
    await selectionConfigs.get(ctx)!.update({ enabled: true, allowedModels: ALLOWED_MODELS })
    let prepared: Awaited<ReturnType<Context['agents']['create']>>['agent'] | undefined
    let visibleAtSessionCreated = false
    ctx.on('session/created', () => {
      visibleAtSessionCreated = prepared !== undefined && selectable(ctx, prepared)
    })

    const handle = await ctx.agents.create({
      sessionId: SessionId('direct-agent-setup'),
      setup: async (agentCtx, agent) => {
        prepared = agent
        const fiber = agentCtx.inject(tool.inject, (runtimeCtx) => {
          tool.apply(runtimeCtx, {
            provider: 'spawn',
            modelSelectionSettings: true,
          })
        })
        await fiber.await()
      },
    })

    expect(visibleAtSessionCreated).toBe(true)
    expect(selectable(ctx, handle.agent)).toBe(true)
    await handle.dispose()
    await ctx.fiber.dispose()
  })

  it('rejects a forced route outside the current setting before child creation', async () => {
    const ctx = await boot()
    await selectionConfigs.get(ctx)!.update({ enabled: true, allowedModels: ALLOWED_MODELS })
    const agent = await createAgent(ctx, 'enforced')

    const result = await ctx.tools.execute({
      signal: new AbortController().signal,
      callId: ToolCallId('disallowed-session-route'),
      name: 'subagent',
      arguments: {
        description: 'forced route',
        prompt: 'do it',
        provider: 'alpha',
        model: 'other-model',
      },
      agent,
    })

    expect(result.isError).toBe(true)
    expect(text(result)).toContain('is not allowed by the current subagent model selection setting')
    expect(result.error?.info).toEqual({ name: 'SubagentError', code: 'MODEL_ROUTE_NOT_ALLOWED' })
    await ctx.fiber.dispose()
  })

  it('shares definitions across Agents and updates visibility when selecting another preset', async () => {
    const ctx = await boot()
    const preset = modelSelectionPresets.get(ctx)!
    const other = createScope(ctx, { preset: 'minimal' })
    let binding: ReturnType<typeof bindScopeParent> | undefined
    const createComposed = async (id: string) => ctx.agents.create({
      sessionId: SessionId(id),
      setup: (agentCtx) => {
        binding = bindScopeParent(scopeOf(agentCtx)!, scopeOf(preset.ctx)!)
      },
    })

    const agent = (await createComposed('preset-agent')).agent
    expect(selectable(ctx, agent)).toBe(true)
    binding!.rebind(scopeOf(other.ctx)!)
    ctx.emit(scopeTarget({}, scopeOf(preset.ctx)), 'tools/change')
    await vi.waitFor(() => { expect(selectable(ctx, agent)).toBe(false) })
    binding!.rebind(scopeOf(preset.ctx)!)
    ctx.emit(scopeTarget({}, scopeOf(preset.ctx)), 'tools/change')
    await vi.waitFor(() => { expect(selectable(ctx, agent)).toBe(true) })
    await ctx.fiber.dispose()
  })

  it('requires the settings service to expose its live methods across edits', async () => {
    const ctx = await boot()
    expect(selectionConfigs.get(ctx)).toBeDefined()
    expect(subagentConfigs.get(ctx)).toBeDefined()
    await selectionConfigs.get(ctx)!.update({ enabled: true, allowedModels: ALLOWED_MODELS })
    expect(ctx.subagentModelSelection.allowedRoutes()).toEqual(ALLOWED_MODELS)
    expect(ctx.subagentModelSelection.defaultRoute()).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('reads the saved default depth at each delegation without remounting the tool', async () => {
    const ctx = await boot(false)
    const depths: Array<number | undefined> = []
    try {
      ctx.subagents.registerProvider({
        name: 'capture-depth',
        capabilities: { agentOptions: true, outputSchema: true, depthLimit: true, toolFilter: true, persona: true },
        inheritsParentContext: false,
        start: async (request) => {
          depths.push(request.maxDepth)
          return { id: SessionId(`depth-${depths.length}`), localAgent: undefined,
            result: Promise.resolve({ output: [], stopReason: 'completed' as const }), dispose: async () => {} }
        },
      })
      await ctx.use(tool, { provider: 'capture-depth' })
      await callSubagent(ctx, { description: 'first', prompt: 'work' })
      await subagentConfigs.get(ctx)!.update({ maxDepth: 5 })
      await callSubagent(ctx, { description: 'second', prompt: 'work' })
      await subagentConfigs.get(ctx)!.update({ maxDepth: 0 })
      await callSubagent(ctx, { description: 'disabled', prompt: 'work' })
      expect(depths).toEqual([1, 5, 0])
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
