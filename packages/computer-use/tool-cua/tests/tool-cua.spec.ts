/** Real Loader composition of the preset-scoped Computer use row. */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, expect, it } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import Loader from '@qilin-agent/kylin-plugin-loader'
import Include from '@qilin-agent/kylin-plugin-include'
import * as Llm from '@qilin-agent/llm'
import * as Session from '@qilin-agent/session'
import { SessionId } from '@qilin-agent/session/types'
import * as SessionProjection from '@qilin-agent/session-projection'
import * as SystemPrompt from '@qilin-agent/system-prompt'
import * as Tools from '@qilin-agent/tools'
import * as Agent from '@qilin-agent/agent'
import * as AgentLoop from '@qilin-agent/agent-loop'
import * as Skill from '@qilin-agent/skill'
import * as ComputerUse from '@qilin-agent/computer-use'
import * as SubprocessLocal from '@qilin-agent/subprocess-local'
import * as AgentPresets from '@qilin-agent/agent-presets'
import * as Cua from '@qilin-agent/cua'
import * as ToolCua from '../src/index.ts'

const TOOL_CUA_SOURCE = new URL('../src/index.ts', import.meta.url).href

const PROGRAM_GUIDANCE = 'PROGRAM_GUIDANCE_FIXTURE'
const RAW_GUIDANCE = 'RAW_GUIDANCE_FIXTURE'

const cuaProvider = {
  name: 'test-tool-cua-provider',
  inject: ['computerUse', 'subprocess', 'tools', 'systemPrompt', 'agents'],
  Config: Cua.CuaConfig,
  apply(ctx: Context, config: Cua.CuaConfig) {
    Cua.installCua(ctx, config, {
      helperPath: '/unused-cua-helper',
      createChannel() { throw new Error('Composition tests must not start a native helper') },
      permissionParameters: () => ({}),
      getGuidance: kind => kind === 'raw' ? RAW_GUIDANCE : PROGRAM_GUIDANCE,
      capabilities: {
        platform: 'macos', methods: ['getCapabilities'], systemInput: true, appLevelAccessibility: true,
        keyboard: ['app'], browser: false, coordinateSpace: 'screenshot-pixels',
      },
    })
  },
}

const modules = new Map<string, unknown>([
  ['@qilin-agent/llm', Llm],
  ['@qilin-agent/session', Session],
  ['@qilin-agent/session-projection', SessionProjection],
  ['@qilin-agent/system-prompt', SystemPrompt],
  ['@qilin-agent/tools', Tools],
  ['@qilin-agent/agent', Agent],
  ['@qilin-agent/agent-loop', AgentLoop],
  ['@qilin-agent/skill', Skill],
  ['@qilin-agent/computer-use', ComputerUse],
  ['@qilin-agent/subprocess-local', SubprocessLocal],
  ['@qilin-agent/agent-presets', AgentPresets],
  ['@qilin-agent/tool-cua', ToolCua],
  ['@test/cua-provider', cuaProvider],
])

let root: string | undefined
let ctx: Context | undefined

afterEach(async () => {
  await ctx?.fiber.dispose()
  ctx = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

/** Boot one test cordis.yml through the real Loader with the module map above. */
async function compose(): Promise<Context> {
  root = await mkdtemp(join(tmpdir(), 'qilin-tool-cua-'))
  const configPath = join(root, 'cordis.yml')
  const presetsRoot = join(root, 'presets')
  const row = (config: string): string => [
    '- id: tool-cua',
    '  name: ' + JSON.stringify(TOOL_CUA_SOURCE),
    '  config:',
    config,
    '',
  ].join('\n')
  await mkdir(join(presetsRoot, 'cua-program'), { recursive: true })
  await mkdir(join(presetsRoot, 'cua-raw'), { recursive: true })
  await mkdir(join(presetsRoot, 'plain'), { recursive: true })
  await mkdir(join(presetsRoot, 'cua-disabled'), { recursive: true })
  await writeFile(join(presetsRoot, 'cua-program', 'agent.cordis.yml'), row('    exposedTool: cua_run_code'))
  await writeFile(join(presetsRoot, 'cua-raw', 'agent.cordis.yml'), row('    exposedTool: cua'))
  await writeFile(join(presetsRoot, 'plain', 'agent.cordis.yml'), '[]\n')
  await writeFile(join(presetsRoot, 'cua-disabled', 'agent.cordis.yml'), [
    '- id: tool-cua',
    '  name: ' + JSON.stringify(TOOL_CUA_SOURCE),
    '  disabled: true',
    '  config:',
    '    exposedTool: cua_run_code',
    '',
  ].join('\n'))
  await writeFile(configPath, [
    "- name: '@qilin-agent/llm'",
    "- name: '@qilin-agent/session'",
    "- name: '@qilin-agent/session-projection'",
    "- name: '@qilin-agent/system-prompt'",
    '  config:',
    "    personaPrefix: ''",
    "- name: '@qilin-agent/tools'",
    "- name: '@qilin-agent/agent'",
    "- name: '@qilin-agent/agent-loop'",
    '  config:',
    '    agents: []',
    "- name: '@qilin-agent/skill'",
    "- name: '@qilin-agent/computer-use'",
    "- name: '@qilin-agent/subprocess-local'",
    "- name: '@qilin-agent/agent-presets'",
    '  config:',
    '    default: plain',
    '    roots:',
    '      - path: ' + JSON.stringify(presetsRoot),
    '        trust: user',
    '    includeShippedRoot: false',
    '    includeUserRoot: false',
    "- name: '@test/cua-provider'",
    '',
  ].join('\n'))
  const booted = new Context()
  booted.baseUrl = pathToFileURL(root).href + '/'
  await booted.use(Loader)
  booted.loader.builtins.include = Include
  booted.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (modules.has(specifier)) return modules.get(specifier)
      if (specifier.startsWith('file:') || specifier.startsWith('/')) {
        const loaded: unknown = await import(specifier)
        return loaded
      }
      throw new Error(`unexpected Loader import: ${specifier}`)
    },
  } as never
  await booted.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await booted.loader.await()
  ctx = booted
  return booted
}

/** Tool names visible to one Agent. */
function toolNames(context: Context, scope: unknown): string[] {
  return context.tools.schemas(scope as never).map(schema => schema.name).sort()
}

/** Resolved Computer use prompt section for one scope, or the empty string. */
async function cuaSection(context: Context, scope: unknown): Promise<string> {
  const assembly = await context.systemPrompt.assemble({ scope: scope as never })
  return assembly.sections.find(section => section.name === 'computer-use:dsh-cua')?.text ?? ''
}

it('mounts the program tool, guidance and skill only on the preset that opts in', async () => {
  const context = await compose()
  const program = await context.agents.create({
    sessionId: SessionId('tool-cua-program'),
    setup: async (agentCtx) => { await context.agentPresets.mount(agentCtx, 'cua-program') },
  })
  const raw = await context.agents.create({
    sessionId: SessionId('tool-cua-raw'),
    setup: async (agentCtx) => { await context.agentPresets.mount(agentCtx, 'cua-raw') },
  })
  const plain = await context.agents.create({
    sessionId: SessionId('tool-cua-plain'),
    setup: async (agentCtx) => { await context.agentPresets.mount(agentCtx, 'plain') },
  })
  const disabled = await context.agents.create({
    sessionId: SessionId('tool-cua-disabled'),
    setup: async (agentCtx) => { await context.agentPresets.mount(agentCtx, 'cua-disabled') },
  })

  expect(toolNames(context, program.agent)).toEqual(['cua_run_code'])
  expect(await cuaSection(context, program.agent)).toContain(PROGRAM_GUIDANCE)
  expect(await context.skills.list({ scope: program.agent })).toHaveLength(1)

  expect(toolNames(context, raw.agent)).toEqual(['cua'])
  expect(await cuaSection(context, raw.agent)).toContain(RAW_GUIDANCE)

  expect(toolNames(context, plain.agent)).toEqual([])
  expect(await cuaSection(context, plain.agent)).toBe('')
  expect(await context.skills.list({ scope: plain.agent })).toEqual([])

  expect(toolNames(context, disabled.agent)).toEqual([])
  expect(await cuaSection(context, disabled.agent)).toBe('')
})

it('gives an Agent without a preset the default program tool and drops it on preset selection', async () => {
  const context = await compose()
  const handle = await context.agents.create({ sessionId: SessionId('tool-cua-uncomposed') })

  expect(toolNames(context, handle.agent)).toEqual(['cua_run_code'])
  expect(await cuaSection(context, handle.agent)).toContain(PROGRAM_GUIDANCE)

  await context.agentPresets.select(handle.agent, 'plain')

  expect(toolNames(context, handle.agent)).toEqual([])
  expect(await cuaSection(context, handle.agent)).toBe('')
})

it('rejects an unknown config field so a misplaced disable switch fails loud', async () => {
  const context = await compose()
  await expect(context.use(ToolCua, { exposedTool: 'cua', bogus: true } as never))
    .rejects.toThrow(/Unknown tool-cua config field "bogus"/)
})
