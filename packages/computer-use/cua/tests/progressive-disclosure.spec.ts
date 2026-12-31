/** Progressive disclosure moves CUA API guidance from the system prompt into the `computer-use` skill. */
import { resolve } from 'node:path'
import { Context } from '@qilin-agent/kylin'
import type { ScopeKey } from '@qilin-agent/scope'
import { SessionId } from '@qilin-agent/session/types'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@qilin-agent/agent-loop-testkit'
import type { Agent } from '@qilin-agent/agent'
import ComputerUseRegistry from '@qilin-agent/computer-use'
import SkillRegistry from '@qilin-agent/skill'
import * as SkillTool from '@qilin-agent/tool-skill'
import Subprocess from '@qilin-agent/subprocess'
import { expect, it, onTestFinished } from 'vitest'
import * as Cua from '../src/index.ts'

const RAW_GUIDANCE = 'Fixture CUA guidance with an API catalog entry: cua.listApps() lists applications.'
const PROGRAM_GUIDANCE = 'Fixture CUA program guidance for cua_run_code programs.'

const provider = {
  name: 'test-cua-disclosure',
  inject: ['computerUse', 'subprocess', 'tools', 'systemPrompt', 'agents'],
  Config: Cua.CuaConfig,
  apply(ctx: Context, config: Cua.CuaConfig) {
    Cua.installCua(ctx, config, {
      helperPath: resolve('unused-cua-helper'),
      createChannel() { throw new Error('Disclosure tests must not start a native helper') },
      permissionParameters: () => ({}),
      getGuidance: kind => kind === 'raw' ? RAW_GUIDANCE : PROGRAM_GUIDANCE,
      capabilities: {
        platform: 'macos', methods: ['getCapabilities'], systemInput: true, appLevelAccessibility: true,
        keyboard: ['app'], browser: false, coordinateSpace: 'screenshot-pixels',
      },
    })
  },
}

async function host(): Promise<{ ctx: Context; create: (id: string) => Promise<Agent> }> {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  const harness = await mountAgentLoopTestHarness(ctx)
  await ctx.use(ComputerUseRegistry)
  await ctx.use(Subprocess, [])
  await ctx.use(SkillRegistry)
  await ctx.use(SkillTool)
  const create = async (id: string) => {
    return await harness.create(SessionId(id))
  }
  return { ctx, create }
}

async function cuaSection(ctx: Context, scope: ScopeKey): Promise<string> {
  const assembly = await ctx.systemPrompt.assemble({ scope })
  const section = assembly.sections.find(section => section.name === 'computer-use:dsh-cua')
  return section === undefined ? '' : section.text
}

it('discloses API guidance through the skill and reduces the prompt to a load hint', async () => {
  const { ctx, create } = await host()
  await ctx.use(provider, {})
  const agent = await create('disclose-on')

  const section = await cuaSection(ctx, agent)
  expect(section).toContain('Use cua_run_code (with preinstalled global cua)')
  expect(section).toContain('MUST call skill({ name: "computer-use" })')
  expect(section).not.toContain(PROGRAM_GUIDANCE)

  const [listed] = await ctx.skills.list({ scope: agent })
  expect(listed?.name).toBe('computer-use')
  expect(listed?.description).toContain('Provides the CUA API reference, initialization, platform rules')
  const loaded = await ctx.skills.get('computer-use', { scope: agent })
  expect(loaded?.content).toContain('CUA API reference and platform rules')
  expect(loaded?.content).toContain(PROGRAM_GUIDANCE)
  expect(loaded?.content).toContain('Use the least disruptive action')
})

it('keeps the full guidance in the prompt while progressive disclosure is off', async () => {
  const { ctx, create } = await host()
  await ctx.use(provider, { progressiveDisclosure: false })
  const agent = await create('disclose-off')

  expect(await cuaSection(ctx, agent)).toContain(PROGRAM_GUIDANCE)
  const [listed] = await ctx.skills.list({ scope: agent })
  expect(listed?.description).toContain('Defines rules for minimizing disruption')
  expect(await cuaSection(ctx, agent)).toContain(PROGRAM_GUIDANCE)
})

it('discloses API-only guidance while offerSkill is off', async () => {
  const { ctx, create } = await host()
  await ctx.use(provider, { offerSkill: false })
  const agent = await create('disclose-api-only')

  expect(await cuaSection(ctx, agent)).toContain('Use cua_run_code (with preinstalled global cua)')
  const [listed] = await ctx.skills.list({ scope: agent })
  expect(listed?.description).toContain('Provides the CUA API reference, initialization, and platform rules')
  expect(listed?.invocation).toEqual({ modelInvocable: true, userInvocable: false })
  const loaded = await ctx.skills.get('computer-use', { scope: agent })
  expect(loaded?.content).toContain(PROGRAM_GUIDANCE)
  expect(loaded?.content).not.toContain('Use the least disruptive action')
})

it('falls back to the full prompt when the skill tool is unavailable to the Agent', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  const harness = await mountAgentLoopTestHarness(ctx)
  await ctx.use(ComputerUseRegistry)
  await ctx.use(Subprocess, [])
  await ctx.use(SkillRegistry)
  await ctx.use(provider, {})
  const agent = await harness.create(SessionId('disclose-no-skill-tool'))

  expect(await cuaSection(ctx, agent)).toContain(PROGRAM_GUIDANCE)
})

it('uses the program guidance hint for cua_run_code Agents', async () => {
  const { ctx, create } = await host()
  await ctx.use(provider, { agentPreset: 'raw-only' })
  const agent = await create('disclose-program')

  expect(await cuaSection(ctx, agent)).toContain('before calling cua_run_code')
  expect(await cuaSection(ctx, agent)).toContain('skill({ name: "computer-use" })')
  const loaded = await ctx.skills.get('computer-use', { scope: agent })
  expect(loaded?.content).toContain(PROGRAM_GUIDANCE)
})

it('registers no global skill, and mounts one per Agent scope while agentPreset is false', async () => {
  const { ctx, create } = await host()
  await ctx.use(provider, { agentPreset: false })
  expect(await ctx.skills.list()).toEqual([])
  const agent = await create('disclose-raw-default')
  const listed = await ctx.skills.list({ scope: agent })
  expect(listed).toHaveLength(1)
  expect(listed[0]?.provider).toBe('dsh-cua')
  expect(ctx.tools.get('cua', agent)).toBeDefined()
  expect(ctx.tools.get('cua_run_code', agent)).toBeUndefined()

  const off = new Context()
  onTestFinished(() => off.fiber.dispose())
  await mountAgentLoopTestDependencies(off)
  const offHarness = await mountAgentLoopTestHarness(off)
  await off.use(ComputerUseRegistry)
  await off.use(Subprocess, [])
  await off.use(SkillRegistry)
  await off.use(provider, { agentPreset: false, offerSkill: false, progressiveDisclosure: false })
  const offAgent = await offHarness.create(SessionId('disclose-raw-off'))
  expect(await off.skills.list({ scope: offAgent })).toEqual([])
})

it('inlines the full guidance when disclosure cannot resolve the skill', async () => {
  const { ctx, create } = await host()
  await ctx.use(provider, {})
  const agent = await create('disclose-fallback')
  // Remove the skill registration so the assemble waterfall cannot resolve the provider entry.
  const revoke = ctx.skills.register({ name: 'shadow', description: 'Placeholder', source: 'runtime', content: 'Placeholder' })
  onTestFinished(revoke)
  expect(await cuaSection(ctx, agent)).toContain('MUST call skill({ name: "computer-use" })')
})
