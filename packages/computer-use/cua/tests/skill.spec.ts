/** A native CUA provider registers the packaged computer-use skill in a mounted skill registry while `offerSkill` is on. */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Context, FiberState } from '@qilin-agent/kylin'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@qilin-agent/agent-loop-testkit'
import type { Agent } from '@qilin-agent/agent'
import { SessionId } from '@qilin-agent/session/types'
import ComputerUseRegistry from '@qilin-agent/computer-use'
import SkillRegistry from '@qilin-agent/skill'
import Subprocess from '@qilin-agent/subprocess'
import { expect, it, onTestFinished } from 'vitest'
import * as Cua from '../src/index.ts'
import { COMPUTER_USE_SKILL_DESCRIPTION } from '../src/skill.ts'

const SUMMARY = {
  name: 'computer-use',
  description: COMPUTER_USE_SKILL_DESCRIPTION,
  invocation: { modelInvocable: true, userInvocable: true },
  provider: 'dsh-cua',
  source: 'runtime',
}

const provider = {
  name: 'test-cua-skill',
  inject: ['computerUse', 'subprocess', 'tools', 'systemPrompt', 'agents'],
  Config: Cua.CuaConfig,
  apply(ctx: Context, config: Cua.CuaConfig) {
    Cua.installCua(ctx, config, {
      helperPath: resolve('unused-cua-helper'),
      createChannel() { throw new Error('Skill tests must not start a native helper') },
      permissionParameters: () => ({}),
      getGuidance: () => 'Fixture CUA guidance',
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
  return { ctx, create: async (id: string) => await harness.create(SessionId(id)) }
}

it('registers the packaged rules by default for an Agent without a preset', async () => {
  const { ctx, create } = await host()
  const entry = ctx.use(provider, {})
  await entry
  const agent = await create('skill-default')

  expect(entry.state).toBe(FiberState.ACTIVE)
  expect(await ctx.skills.list({ scope: agent })).toEqual([SUMMARY])
  const packaged = await readFile(new URL('../assets/computer-use.md', import.meta.url), 'utf8')
  expect(await ctx.skills.get('computer-use', { scope: agent })).toEqual({ ...SUMMARY, content: packaged.trimEnd() })
})

it('registers no skill while offerSkill is off', async () => {
  const { ctx, create } = await host()
  const entry = ctx.use(provider, { offerSkill: false })
  await entry
  const agent = await create('skill-off')

  expect(entry.state).toBe(FiberState.ACTIVE)
  expect(await ctx.skills.list({ scope: agent })).toEqual([])
  expect(await ctx.skills.get('computer-use', { scope: agent })).toBeUndefined()
})

it('lists the skill while offerSkill is on, loads the packaged rules, and withdraws both with the provider', async () => {
  const { ctx, create } = await host()
  const entry = ctx.use(provider, { offerSkill: true })
  await entry
  const agent = await create('skill-withdraw')

  expect(await ctx.skills.list({ scope: agent })).toEqual([SUMMARY])
  const packaged = await readFile(new URL('../assets/computer-use.md', import.meta.url), 'utf8')
  expect(await ctx.skills.get('computer-use', { scope: agent })).toEqual({ ...SUMMARY, content: packaged.trimEnd() })

  await entry.dispose()
  expect(await ctx.skills.list({ scope: agent })).toEqual([])
  expect(await ctx.skills.get('computer-use', { scope: agent })).toBeUndefined()
})
