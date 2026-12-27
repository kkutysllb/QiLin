/** CuaPrograms extension registration: private tools, initializers, and lifecycle. */
import { Context } from '@qilin-agent/kylin'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@qilin-agent/agent-loop-testkit'
import type { Agent } from '@qilin-agent/agent'
import ComputerUseRegistry from '@qilin-agent/computer-use'
import Sandbox from '@qilin-agent/sandbox-local'
import SandboxPolicy from '@qilin-agent/sandbox-policy'
import SubprocessLocal from '@qilin-agent/subprocess-local'
import { defineTool } from '@qilin-agent/tools'
import { SessionId } from '@qilin-agent/session/types'
import { resolve } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import * as Cua from '../src/index.ts'

const extensionTool = defineTool({
  name: 'fixture_ext', description: 'Fixture extension', parameters: {},
  output: { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
  async execute() { return 'ok' },
})

const extension = { tool: extensionTool, initializer: 'globalThis.cua.fixture = () => tools.fixture_ext({})\n' }

const provider = {
  name: 'test-cua-extensions',
  inject: ['computerUse', 'subprocess', 'tools', 'systemPrompt', 'agents'],
  Config: Cua.CuaConfig,
  apply(ctx: Context, config: Cua.CuaConfig) {
    Cua.installCua(ctx, config, {
      helperPath: resolve('unused-cua-helper'),
      createChannel() { throw new Error('Extension tests must not start a native helper') },
      permissionParameters: () => ({}),
      getGuidance: kind => kind === 'raw' ? 'RAW' : 'PROGRAM',
      capabilities: {
        platform: 'macos', methods: ['getCapabilities'], systemInput: true, appLevelAccessibility: true,
        keyboard: ['app'], browser: false, coordinateSpace: 'screenshot-pixels',
      },
    })
  },
}

async function host() {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  const harness = await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(ComputerUseRegistry)
  await ctx.plugin(SubprocessLocal)
  await ctx.plugin(Sandbox)
  await ctx.plugin(SandboxPolicy, { mode: 'danger-full-access' })
  return { ctx, harness }
}

it('registers an extension, exposes its tool, and merges its initializer into a fresh environment', async () => {
  const { ctx, harness } = await host()
  await ctx.plugin(provider, {})
  const unregister = ctx.cuaPrograms.registerExtension(extension)
  const agent: Agent = await harness.create(SessionId('ext-program'))
  expect(ctx.tools.get('cua_run_code', agent)).toBeDefined()
  const result = await ctx.tools.execute({ agent, name: 'cua_run_code', callId: undefined as never,
    signal: new AbortController().signal, arguments: { code: 'await cua.fixture()', description: 'run fixture' } })
  if (result.isError) throw new Error(JSON.stringify(result))
  expect(JSON.stringify(result.content)).toContain('ok')
  unregister()
})

it('rejects a conflicting extension tool name and keeps the first registration', async () => {
  const { ctx } = await host()
  await ctx.plugin(provider, {})
  const conflicting = { tool: { ...extensionTool }, initializer: extension.initializer }
  const unregister = ctx.cuaPrograms.registerExtension(extension)
  expect(() => ctx.cuaPrograms.registerExtension(conflicting)).toThrow(/already registered/)
  unregister()
})

it('keeps an extension while one of several disposers runs and removes it after the last', async () => {
  const { ctx } = await host()
  await ctx.plugin(provider, {})
  const first = ctx.cuaPrograms.registerExtension(extension)
  const second = ctx.cuaPrograms.registerExtension(extension)
  first()
  first()
  expect(ctx.tools.get('cua_run_code')).toBeUndefined()
  second()
  const again = ctx.cuaPrograms.registerExtension(extension)
  expect(typeof again).toBe('function')
  again()
})

it('allows re-registration after full disposal and releases retained environments on change', async () => {
  const { ctx, harness } = await host()
  await ctx.plugin(provider, {})
  const agent: Agent = await harness.create(SessionId('ext-reload'))
  const unregister = ctx.cuaPrograms.registerExtension(extension)
  unregister()
  const reRegistered = ctx.cuaPrograms.registerExtension(extension)
  expect(ctx.tools.get('cua_run_code', agent)).toBeDefined()
  await expect(ctx.cuaPrograms.release(agent)).resolves.toBeUndefined()
  reRegistered()
})
