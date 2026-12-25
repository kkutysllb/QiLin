/**
 * The shipped presets are this package's own, not an assembly fact each app
 * must patch in: a roster configured with nothing still supplies the built-in
 * compositions, prepended so they always mount and win a duplicate id.
 * `includeShippedRoot: false` is how a deployment supplying purely its own
 * presets — or an embedder using the roster as bare machinery — opts out.
 *
 * `$QILIN_HOME` is repointed per test for the same reason as the user-root
 * suite: the derived writable root is resolved in the constructor.
 */

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@qilin-agent/kylin'
import Loader from '@qilin-agent/kylin-plugin-loader'
import Include, { parseEntryYaml } from '@qilin-agent/kylin-plugin-include'
import SessionProjectionRegistry from '@qilin-agent/session-projection'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import AgentPresets, { SHIPPED_PRESET_ROOT, type PresetRoot } from '@qilin-agent/agent-presets'

/** The plugin-config input face the roster accepts from a composition row. */
type RosterInput = {
  default?: string
  roots?: PresetRoot[]
  includeShippedRoot?: boolean
  includeUserRoot?: boolean
}

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const SYSTEM_ROOT = join(FIXTURES, 'system')

let home: string
let previousHome: string | undefined

beforeEach(async () => {
  previousHome = process.env.QILIN_HOME
  home = await mkdtemp(join(tmpdir(), 'qilin-shipped-root-'))
  process.env.QILIN_HOME = home
})

afterEach(async () => {
  if (previousHome === undefined) delete process.env.QILIN_HOME
  else process.env.QILIN_HOME = previousHome
  await rm(home, { recursive: true, force: true })
})

/** Boot a roster with the shipped root left to the plugin's default. */
async function roster(config: RosterInput = {}): Promise<Context> {
  const ctx = new Context()
  ctx.baseUrl = pathToFileURL(FIXTURES).href + '/'
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentPresets, {
    default: 'coding',
    roots: [],
    includeShippedRoot: true,
    includeUserRoot: true,
    ...config,
  })
  return ctx
}

interface ShippedEntry {
  id?: unknown
  disabled?: unknown
  config?: unknown
}

/** Find one entry through the shipped composition's nested groups. */
function findEntry(entries: unknown[], id: string): ShippedEntry | undefined {
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null) continue
    const candidate = entry as ShippedEntry
    if (candidate.id === id) return candidate
    if (Array.isArray(candidate.config)) {
      const nested = findEntry(candidate.config, id)
      if (nested !== undefined) return nested
    }
  }
  return undefined
}

/** Read and validate one shipped preset's Cordis entry list. */
async function shippedEntries(id: string): Promise<unknown[]> {
  const source = await readFile(join(SHIPPED_PRESET_ROOT, id, 'agent.cordis.yml'), 'utf8')
  const entries: unknown = parseEntryYaml(source)
  if (!Array.isArray(entries)) throw new TypeError(`${id} preset must contain a Cordis entry list`)
  return entries.map((entry: unknown) => entry)
}

describe('the shipped preset root', () => {
  it('supplies the built-in presets from a bare roster, healthy and system-trusted', async () => {
    const ctx = await roster({ includeUserRoot: false })

    const listed = await ctx.agentPresets.list()
    expect(listed.map(preset => preset.id).sort()).toEqual(['coding', 'standard'])
    expect(listed.every(preset => preset.trust === 'system')).toBe(true)
    // Not `broken === undefined`: health asks whether each row's package is
    // installed above the base, and the shipped rows name packages the
    // deployment installs beside the roster. This fixture base is not that
    // install, so unresolved rows are the only reason it can report here —
    // malformed would be a different one, and this asserts there is none.
    expect(listed.map(preset => preset.broken)
      .filter(reason => reason !== undefined && !reason.includes('cannot be resolved'))).toEqual([])
  })

  it('prepends the shipped root before configured roots and the derived user root', async () => {
    const ctx = await roster({ roots: [{ path: SYSTEM_ROOT, trust: 'user' }] })

    expect(ctx.agentPresets.roots.map(root => root.path)).toEqual([
      SHIPPED_PRESET_ROOT,
      SYSTEM_ROOT,
      expect.stringContaining('.agent-presets'),
    ])
    expect(ctx.agentPresets.roots[0]).toEqual({ path: SHIPPED_PRESET_ROOT, trust: 'system' })
  })

  it('wins a duplicate id a configured root claims', async () => {
    const claiming = join(home, 'claiming-root', 'coding')
    await mkdir(claiming, { recursive: true })
    await writeFile(join(claiming, 'agent.cordis.yml'), '[]\n')
    const ctx = await roster({ roots: [{ path: join(home, 'claiming-root'), trust: 'user' }] })

    const ptc = (await ctx.agentPresets.list()).find(preset => preset.id === 'coding')
    expect(ptc?.path.startsWith(SHIPPED_PRESET_ROOT)).toBe(true)
  })

  it('mounts a roster without the shipped set when includeShippedRoot is false', async () => {
    const ctx = await roster({
      includeShippedRoot: false,
      includeUserRoot: false,
      roots: [{ path: SYSTEM_ROOT, trust: 'system' }],
    })

    expect(ctx.agentPresets.roots).toEqual([{ path: SYSTEM_ROOT, trust: 'system' }])
    const minimal = (await ctx.agentPresets.list()).find(preset => preset.id === 'minimal')
    expect(minimal?.path.startsWith(SYSTEM_ROOT)).toBe(true)
  })

  it('orders both shipped presets and publishes their display names', async () => {
    const ctx = await roster({ includeUserRoot: false })
    const listed = await ctx.agentPresets.list()

    // Standard (order 1) is the ordinary mode; ptc (order 2) is the coding
    // mode that adds the runtime-authoring capability.
    expect(listed.map(preset => [preset.id, preset.name, preset.order])).toEqual([
      ['standard', '普通模式', 1],
      ['coding', '编码模式', 2],
    ])
  })

  it('enables web_fetch in each tool-bearing Web app preset', async () => {
    for (const id of ['standard', 'coding']) {
      const entries = await shippedEntries(id)
      const toolWeb: unknown = entries.find((entry: unknown) =>
        typeof entry === 'object' && entry !== null && 'id' in entry && entry.id === 'tool-web')
      if (typeof toolWeb !== 'object' || toolWeb === null || !('config' in toolWeb)
        || typeof toolWeb.config !== 'object' || toolWeb.config === null || !('fetch' in toolWeb.config)) {
        throw new TypeError(`${id} preset must configure tool-web.fetch`)
      }
      expect(toolWeb.config.fetch, id).toBe(true)
    }
  })

  it('omits the general workflow tool and its unused engine', async () => {
    const entries = await shippedEntries('coding')
    expect(findEntry(entries, 'tool-workflow')?.disabled).toBe(true)
    expect(findEntry(entries, 'workflow-coding')?.disabled).toBe(true)
  })

  it('carries the runtime-authoring rows the coding preset owns', async () => {
    const entries = await shippedEntries('coding')
    expect(findEntry(entries, 'tool-kylin')).toBeDefined()
    expect(findEntry(entries, 'tool-plugin-manager')?.disabled).not.toBe(true)
    const skillRoot = findEntry(entries, 'skill-filesystem')
    expect(skillRoot?.config).toMatchObject({ customSkillDirs: [expect.anything()] })
  })

  it('presents the ordinary preset natively, without the authoring surface', async () => {
    const entries = await shippedEntries('standard')
    // No registry row at all: the agent inherits the deployment's tool
    // presentation (native on the Web surface), and `run_code` never appears.
    expect(findEntry(entries, 'tool-presentation')).toBeUndefined()
    expect(findEntry(entries, 'tool-registry-ptc')).toBeUndefined()
    expect(findEntry(entries, 'tool-kylin')).toBeUndefined()
    expect(findEntry(entries, 'tool-plugin-manager')?.disabled).toBe(true)
    expect(findEntry(entries, 'skill-filesystem')?.config).toBeUndefined()
    // The general workflow tool is available here: it is the model-authored
    // orchestration surface `run_code` replaces under coding.
    expect(findEntry(entries, 'tool-workflow')?.disabled).not.toBe(true)
    expect(findEntry(entries, 'workflow-coding')?.disabled).not.toBe(true)
  })

  it('declares the coding presentation through the direct tool-registry-ptc row', async () => {
    const entries = await shippedEntries('coding')
    expect(findEntry(entries, 'tool-registry-ptc')).toMatchObject({ name: '@qilin-agent/tool-registry-ptc' })
    // The deprecated selector row is gone from the shipped composition; the
    // package itself remains mountable for user presets.
    expect(findEntry(entries, 'tool-presentation')).toBeUndefined()
  })

  it('mounts brief progress updates for both shipped presets', async () => {
    for (const id of ['standard', 'coding']) {
      expect(findEntry(await shippedEntries(id), 'progress-updates'), id)
        .toMatchObject({ name: '@qilin-agent/progress-updates' })
    }
  })

  it('keeps the ralph tool out of the shipped preset root', async () => {
    // The ralph capability moved to an experimental package: the shipped presets
    // declare no row for it, so enabling it takes an explicit installation.
    for (const id of ['standard', 'coding']) {
      expect(findEntry(await shippedEntries(id), 'tool-ralph'), id).toBeUndefined()
    }
  })
})
