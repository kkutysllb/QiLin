/** Package metadata queries share the active profile resolution generation. */

import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { getEnvironmentData } from 'node:worker_threads'
import { Context } from '@qilin-agent/kylin'
import { afterEach, describe, expect, it } from 'vitest'
import { PluginPackages } from '../src/profile-resolution/service.ts'
import {
  createRuntimeResolution, initProfile, loadProfileDirectory, type RuntimeResolution,
} from '../src/profile.ts'

const roots: string[] = []
const contexts: Context[] = []

afterEach(async () => {
  for (const context of contexts.splice(0).reverse()) await context.fiber.dispose()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

it.each(['installation', 'bundle'] as const)('exposes installed optional dependencies from %s and skips absent ones', async (scope) => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'qilin-optional-resolution-')))
  roots.push(root)
  const installAnchor = join(root, 'install', 'package.json')
  file(installAnchor, JSON.stringify({ name: 'installation', version: '1.0.0' }))
  const profileDir = join(root, 'profiles', 'test')
  initProfile(profileDir, ['optional-bundle'])
  const bundleDir = join(profileDir, 'node_modules', 'optional-bundle')
  const bundleManifest = { name: 'optional-bundle', version: '1.0.0', qilin: { bundle: { patch: './cordis.patch.yml' } } }
  file(join(bundleDir, 'package.json'), JSON.stringify(bundleManifest))
  file(join(bundleDir, 'cordis.patch.yml'), '[]\n')
  const anchor = scope === 'installation' ? installAnchor : join(bundleDir, 'package.json')
  file(anchor, JSON.stringify({ ...JSON.parse(readFileSync(anchor, 'utf8')) as object,
    optionalDependencies: { 'metadata-lib': '*', 'absent-platform': '*' },
  }))
  const optionalDir = join(dirname(anchor), 'node_modules', 'metadata-lib')
  pkg(optionalDir, '1.0.0')
  const active = await createRuntimeResolution({
    installAnchor, home: root, profile: loadProfileDirectory('qilin', profileDir, installAnchor),
  })
  expect(active.entries).toContainEqual(expect.objectContaining({ name: 'metadata-lib', packageDir: optionalDir }))
  expect(active.entries.some(entry => entry.name === 'absent-platform')).toBe(false)
})

function file(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

function pkg(dir: string, version: string, name = 'metadata-lib'): string {
  file(join(dir, 'package.json'), JSON.stringify({
    name,
    version,
    type: 'module',
    exports: { '.': { import: './index.js', require: './index.cjs' }, './locale/*.json': './locale/*.json' },
  }))
  file(join(dir, 'index.js'), `export const version = ${JSON.stringify(version)}\n`)
  file(join(dir, 'index.cjs'), `exports.version = ${JSON.stringify(version)}\n`)
  return join(dir, 'package.json')
}

function generation(
  profilesDir: string, profileDir: string, packageDir: string, declarer: string, version: string,
): RuntimeResolution {
  return {
    profilesDir,
    profileDir,
    localPackageNames: [],
    entries: [{ name: 'metadata-lib', packageDir, version, declarer, scope: 'installation' }],
    linkedRoots: [],
  }
}

describe('profile package metadata service', () => {
  it('resolves module URLs and package metadata through the current generation', async () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-profile-package-service-'))
    roots.push(root)
    const profilesDir = join(root, 'profiles')
    const profileDir = join(profilesDir, 'test')
    const first = join(root, 'first')
    const firstAnchor = pkg(first, '1.0.0')
    file(join(first, 'locale', 'en.json'), '{"meta":{"title":"Profile feature"}}')
    file(join(profileDir, 'entry.mjs'), '')
    const parentURL = pathToFileURL(join(profileDir, 'entry.mjs')).href

    const ctx = new Context()
    contexts.push(ctx)
    ctx.baseUrl = pathToFileURL(profileDir).href + '/'
    await ctx.plugin(PluginPackages, {
      generation: generation(profilesDir, profileDir, first, firstAnchor, '1.0.0'),
    })

    expect(ctx.pluginPackages.packageOf('metadata-lib/private', parentURL)).toMatchObject({
      name: 'metadata-lib',
      version: '1.0.0',
      dir: first,
    })
    const require = createRequire(join(profileDir, 'entry.cjs'))
    expect(require.resolve('metadata-lib')).toBe(realpathSync(join(first, 'index.cjs')))
    expect(ctx.pluginPackages.packageOf('node:fs', parentURL)).toBeUndefined()
    expect(ctx.pluginPackages.packageOf('./local.js', parentURL)).toBeUndefined()
    // Display metadata follows the published generation, so a renamed package never reads the native one.
    expect(ctx.pluginPackages.metaOf('metadata-lib', parentURL)).toEqual({ title: { en: 'Profile feature' } })

    await ctx.fiber.dispose()
    contexts.pop()
    expect(() => { require.resolve('metadata-lib') }).toThrow(/Cannot find module/u)
  })

  it('reads translated display metadata without importing the plugin entry', async () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-localized-package-service-'))
    roots.push(root)
    const packageDir = join(root, 'node_modules', 'localized')
    file(join(packageDir, 'package.json'), JSON.stringify({
      name: 'localized',
      type: 'module',
      exports: { './private': './index.js', './private/locale/*.json': './locale/*.json' },
    }))
    file(join(packageDir, 'index.js'), 'throw new Error("metadata must not execute the plugin")\n')
    file(join(packageDir, 'locale', 'en.json'), '{"meta":{"title":"Local plugin"}}')
    file(join(packageDir, 'locale', 'zh.json'), '{"meta":{"title":"本地插件"}}')
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(PluginPackages)
    const parent = pathToFileURL(join(root, 'entry.mjs')).href

    expect(ctx.pluginPackages.metaOf('localized/private', parent)).toEqual({ title: { en: 'Local plugin', zh: '本地插件' } })
    expect(ctx.pluginPackages.metaOf('node:fs', parent)).toBeUndefined()
    expect(ctx.pluginPackages.metaOf('unconfigured', parent)).toBeUndefined()
    file(join(root, 'node_modules', 'invalid', 'package.json'), '{')
    expect(ctx.pluginPackages.metaOf('invalid', parent)?.error).toContain('invalid')
  })

  it('uses native package lookup without a registration and caches parsed metadata', async () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-native-package-service-'))
    roots.push(root)
    const packageDir = join(root, 'node_modules', '@scope', 'metadata')
    file(join(packageDir, 'package.json'), JSON.stringify({ name: '@scope/metadata' }))
    const parentURL = pathToFileURL(join(root, 'entry.mjs')).href
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(PluginPackages)
    // Native lookup keeps no published generation: disk changes already move every answer.
    expect(ctx.pluginPackages.resolution).toBeUndefined()

    const first = ctx.pluginPackages.packageOf('@scope/metadata/subpath', parentURL)
    expect(first).toMatchObject({ name: '@scope/metadata', version: undefined, dir: packageDir })
    expect(ctx.pluginPackages.packageOf('@scope/metadata', parentURL)).toBe(first)
    expect(ctx.pluginPackages.packageOf('missing-package', parentURL)).toBeUndefined()
    expect(ctx.pluginPackages.packageOf('@scope', parentURL)).toBeUndefined()
    expect(() => { ctx.pluginPackages.replace({
      profilesDir: join(root, 'profiles'), profileDir: undefined, localPackageNames: [], entries: [], linkedRoots: [],
    }) }).toThrow(/runtime resolution is not installed/u)
  })

  it('rejects malformed package metadata selected by the resolver', async () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-invalid-package-service-'))
    roots.push(root)
    const anonymous = join(root, 'node_modules', 'anonymous')
    file(join(anonymous, 'package.json'), '{}')
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(PluginPackages)
    const parentURL = pathToFileURL(join(root, 'entry.mjs')).href
    expect(ctx.pluginPackages.packageOf('missing', parentURL)).toBeUndefined()
    expect(ctx.pluginPackages.packageOf('anonymous', parentURL)).toMatchObject({
      name: 'anonymous',
      version: undefined,
      dir: anonymous,
    })
  })

  it('returns undefined when a selected package directory has no manifest', async () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-missing-package-service-'))
    roots.push(root)
    const profilesDir = join(root, 'profiles')
    const profileDir = join(profilesDir, 'test')
    const missing = join(root, 'missing')
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(PluginPackages, {
      generation: generation(profilesDir, profileDir, missing, join(root, 'owner.json'), '1.0.0'),
    })
    expect(ctx.pluginPackages.packageOf(
      'metadata-lib', pathToFileURL(join(profileDir, 'entry.mjs')).href,
    )).toBeUndefined()
  })

  it('does not revive a stale disk fallback after the runtime generation misses', async () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-stale-package-service-'))
    roots.push(root)
    const profilesDir = join(root, 'profiles')
    const profileDir = join(profilesDir, 'test')
    pkg(join(profilesDir, 'node_modules', 'stale-metadata'), '0.9.0', 'stale-metadata')
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(PluginPackages, {
      generation: { profilesDir, profileDir, localPackageNames: [], entries: [], linkedRoots: [] },
    })

    expect(ctx.pluginPackages.packageOf(
      'stale-metadata', pathToFileURL(join(profileDir, 'entry.mjs')).href,
    )).toBeUndefined()
  })

  it('publishes additive generations to the process and future Workers', async () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-package-service-generation-'))
    roots.push(root)
    const profilesDir = join(root, 'profiles')
    const profileDir = join(profilesDir, 'test')
    const first = join(root, 'first')
    const firstAnchor = pkg(first, '1.0.0')
    const initial = generation(profilesDir, profileDir, first, firstAnchor, '1.0.0')
    mkdirSync(join(profilesDir, 'node_modules'), { recursive: true })
    symlinkSync(
      first,
      join(profilesDir, 'node_modules', 'metadata-lib'),
      process.platform === 'win32' ? 'junction' : 'dir',
    )
    const key = '@qilin-agent/app-boot/profile-resolution'
    const previous = getEnvironmentData(key)
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(PluginPackages, { generation: initial, behavior: 'verify' })
    expect(ctx.pluginPackages.resolution).toBe(initial)
    const initialWorkerData = getEnvironmentData(key) as {
      generation: RuntimeResolution
      behavior: string
    }
    expect(initialWorkerData).toEqual({ generation: initial, behavior: 'verify' })

    const added = join(root, 'added')
    const addedAnchor = pkg(added, '2.0.0', 'added-metadata')
    symlinkSync(
      added,
      join(profilesDir, 'node_modules', 'added-metadata'),
      process.platform === 'win32' ? 'junction' : 'dir',
    )
    const next = {
      ...initial,
      entries: [...initial.entries, {
        name: 'added-metadata', packageDir: added, version: '2.0.0',
        declarer: addedAnchor, scope: 'installation' as const,
      }],
    }
    ctx.pluginPackages.replace(next)
    expect(ctx.pluginPackages.resolution).toBe(next)
    expect(getEnvironmentData(key)).toEqual({
      generation: next,
      behavior: 'verify',
    })
    expect(ctx.pluginPackages.packageOf(
      'added-metadata', pathToFileURL(join(profileDir, 'entry.mjs')).href,
    )).toMatchObject({ name: 'added-metadata', version: '2.0.0', dir: added })

    await ctx.fiber.dispose()
    contexts.pop()
    expect(getEnvironmentData(key)).toBe(previous)
  })

  it('refreshes to a recomputed generation, refuses one without a recompute, and skips native lookup', async () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-package-refresh-service-'))
    roots.push(root)
    const profilesDir = join(root, 'profiles')
    const profileDir = join(profilesDir, 'test')
    const installed = join(root, 'installed')
    const installedAnchor = pkg(installed, '1.0.0')
    const removed = join(root, 'removed')
    file(join(removed, 'package.json'), JSON.stringify({ name: 'removed-lib', version: '0.1.0' }))
    file(join(profileDir, 'entry.mjs'), '')
    const parentURL = pathToFileURL(join(profileDir, 'entry.mjs')).href
    const withProfileEntry = (): RuntimeResolution => ({
      profilesDir, profileDir,
      localPackageNames: [],
      linkedRoots: [],
      entries: [
        { name: 'metadata-lib', packageDir: installed, version: '1.0.0', declarer: installedAnchor, scope: 'installation' },
        { name: 'removed-lib', packageDir: removed, version: '0.1.0', declarer: join(profileDir, 'package.json'), scope: 'profile' },
      ],
    })
    const afterRemoval = (): RuntimeResolution => ({
      profilesDir, profileDir,
      localPackageNames: [],
      linkedRoots: [],
      entries: [{ name: 'metadata-lib', packageDir: installed, version: '1.0.0', declarer: installedAnchor, scope: 'installation' }],
    })

    // A service without runtime resolution answers through native lookup, which disk changes already move.
    const native = new Context()
    contexts.push(native)
    await native.plugin(PluginPackages)
    await expect(native.pluginPackages.refresh()).resolves.toBeUndefined()

    const stale = new Context()
    contexts.push(stale)
    await stale.plugin(PluginPackages, { generation: withProfileEntry() })
    await expect(stale.pluginPackages.refresh()).rejects.toThrow(/cannot be recomputed/u)

    const initial = withProfileEntry()
    const recomputed = afterRemoval()
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(PluginPackages, { generation: initial, recompute: async () => recomputed })
    expect(ctx.pluginPackages.resolution).toBe(initial)
    expect(ctx.pluginPackages.packageOf('removed-lib', parentURL)).toMatchObject({ name: 'removed-lib', dir: removed })
    await ctx.pluginPackages.refresh()
    // A refresh publishes the recomputed generation, so consumers compare loaded modules with the current mappings.
    expect(ctx.pluginPackages.resolution).toBe(recomputed)
    expect(ctx.pluginPackages.packageOf('removed-lib', parentURL)).toBeUndefined()
    expect(ctx.pluginPackages.packageOf('metadata-lib', parentURL)).toMatchObject({ version: '1.0.0', dir: installed })
  })
})
