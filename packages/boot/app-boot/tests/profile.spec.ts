/**
 * Profile machinery of `qilin-app-boot`: directory resolution and init,
 * manifest round-trips, two-anchor bundle resolution, patch-layer loading,
 * empty-root composition, and the installation module-fallback healing.
 */

import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync,
  unlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import { withFileLock } from '@qilin-agent/atomic-write'
import { afterAll, describe, expect, it } from 'vitest'
import {
  assertNoEngineNameCollisions,
  composeEntries,
  dependencyExportsBundle,
  EngineNameCollisionError,
  engineNameCollisions,
  getQilinRuntimeVersion,
  healProfilesModuleFallback,
  healIsolatedProfileModuleFallback,
  initProfile,
  unlinkProfileModuleFallback,
  loadProfile,
  loadProfileDirectory,
  PROFILE_COMPATIBILITY_FILENAME,
  PROFILE_PATCH_FILENAME,
  PROFILE_TEMPLATES,
  readBundlePatches,
  readProfileManifest,
  readProfilePluginRows,
  reconcileProfileBundles,
  readProfilePatches,
  resolveBundleDir,
  restoreShippedProfileLayers,
  resolveProfileDir,
  writeProfileManifest,
  bundlePatchFiles,
  bundlePatchPaths,
  reportSkippedBundles,
  type Profile,
} from '../src/index.ts'

const tempRoots: string[] = []
afterAll(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const tmp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'qilin-profile-'))
  tempRoots.push(dir)
  return dir
}

/** Stage a fake installed app: package.json with deps and a node_modules holding bundles. */
function stageInstallation(
  bundles: Record<string, { patch?: string; deps?: Record<string, string>; manifestKey?: 'qilin' | 'dsh' }>,
  appName = 'qilin-app',
): string {
  const root = tmp()
  const appDir = join(root, 'app')
  mkdirSync(join(appDir, 'node_modules'), { recursive: true })
  const appDeps: Record<string, string> = {}
  for (const [name, spec] of Object.entries(bundles)) {
    appDeps[name] = '0.0.0'
    const dir = join(appDir, 'node_modules', name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      name,
      version: '0.0.0',
      type: 'module',
      main: './index.js',
      dependencies: spec.deps ?? {},
      ...spec.patch === undefined ? {} : { [spec.manifestKey ?? 'qilin']: { bundle: { patch: './cordis.patch.yml' } } },
    }))
    writeFileSync(join(dir, 'index.js'), `export const packageName = ${JSON.stringify(name)}\n`)
    if (spec.patch !== undefined) writeFileSync(join(dir, 'cordis.patch.yml'), spec.patch)
  }
  writeFileSync(join(appDir, 'package.json'), JSON.stringify({
    name: appName, version: '0.0.0', type: 'module', main: './index.js', dependencies: appDeps,
  }))
  writeFileSync(join(appDir, 'index.js'), `export const packageName = ${JSON.stringify(appName)}\n`)
  return join(appDir, 'package.json')
}

/** Rewrite one staged package manifest's version, ordering two copies of a name. */
function writeVersion(dir: string, version: string): void {
  const path = join(dir, 'package.json')
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as { version?: string }
  manifest.version = version
  writeFileSync(path, JSON.stringify(manifest))
}

/** Stage one profile-local bundle copy at the given version. */
function stageProfileCopy(dir: string, version: string): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: basename(dir), version }))
}

/** Represent one resolved external bundle as a loaded profile layer. */
function stageProfile(home: string, name: string, bundleAnchor: string): Profile {
  const dir = resolveProfileDir(name, home)
  mkdirSync(dir, { recursive: true })
  const packageName = (JSON.parse(readFileSync(bundleAnchor, 'utf8')) as { name: string }).name
  return {
    name,
    dir,
    layers: [{
      packageName,
      packageDir: join(bundleAnchor, '..'),
      patchPaths: [join(bundleAnchor, '..', 'cordis.patch.yml')],
      patches: [],
    }],
    patchPath: join(dir, PROFILE_PATCH_FILENAME),
    patches: [],
    skippedBundles: [],
  }
}

describe('healIsolatedProfileModuleFallback', () => {
  it.each([false, true])('resolves peers from each installation without sharing profile state (Web fallback: %s)', async (webFallback) => {
    const home = tmp()
    const webAnchor = stageInstallation({ commander: {} })
    if (webFallback) await healProfilesModuleFallback({ installAnchor: webAnchor, home })
    const sharedCommander = join(home, 'profiles', 'node_modules', 'commander')
    const sharedTarget = webFallback ? readlinkSync(sharedCommander) : undefined
    const bundleAnchor = stageInstallation({ 'bundle-only': {} }, 'external-bundle')
    const anchorA = stageInstallation({ commander: {}, 'pnpm-owned': {} })
    const anchorB = stageInstallation({ commander: {}, 'pnpm-owned': {} })
    const profileA = stageProfile(home, 'desktop-a', bundleAnchor)
    const profileB = stageProfile(home, 'desktop-b', bundleAnchor)
    const consumerA = join(profileA.dir, 'node_modules', 'custom-plugin', 'index.js')
    const consumerB = join(profileB.dir, 'node_modules', 'custom-plugin', 'index.js')
    for (const consumer of [consumerA, consumerB]) {
      mkdirSync(join(consumer, '..'), { recursive: true })
      writeFileSync(consumer, 'module.exports = require("commander")\n')
      writeFileSync(join(consumer, '..', 'package.json'), JSON.stringify({
        name: 'custom-plugin', peerDependencies: { commander: '*' },
      }))
    }
    const installed = join(profileA.dir, 'node_modules', 'pnpm-owned')
    mkdirSync(installed)
    writeFileSync(join(installed, 'package.json'), JSON.stringify({ name: 'pnpm-owned', main: 'index.js' }))
    writeFileSync(join(installed, 'index.js'), 'module.exports = "profile-installed"\n')

    healIsolatedProfileModuleFallback({ installAnchor: anchorA, profile: profileA })
    healIsolatedProfileModuleFallback({ installAnchor: anchorB, profile: profileB })
    healIsolatedProfileModuleFallback({ installAnchor: anchorA, profile: profileA })

    expect(realpathSync.native(createRequire(consumerA).resolve('commander')))
      .toBe(realpathSync.native(join(anchorA, '..', 'node_modules', 'commander', 'index.js')))
    expect(realpathSync.native(createRequire(consumerB).resolve('commander')))
      .toBe(realpathSync.native(join(anchorB, '..', 'node_modules', 'commander', 'index.js')))
    expect(realpathSync.native(createRequire(consumerA).resolve('pnpm-owned'))).toBe(realpathSync.native(join(installed, 'index.js')))
    expect(readFileSync(join(installed, 'index.js'), 'utf8')).toContain('profile-installed')
    expect(realpathSync.native(createRequire(consumerA).resolve('bundle-only')))
      .toBe(realpathSync.native(join(bundleAnchor, '..', 'node_modules', 'bundle-only', 'index.js')))
    expect(existsSync(join(home, 'profiles', 'node_modules'))).toBe(webFallback)
    if (webFallback) expect(readlinkSync(sharedCommander)).toBe(sharedTarget)

    healIsolatedProfileModuleFallback({ installAnchor: anchorA, profile: { ...profileA, layers: [] } })
    expect(existsSync(join(profileA.dir, 'node_modules', 'bundle-only'))).toBe(false)
    expect(existsSync(join(profileB.dir, 'node_modules', 'bundle-only'))).toBe(true)
    expect(realpathSync.native(createRequire(consumerA).resolve('commander')))
      .toBe(realpathSync.native(join(anchorA, '..', 'node_modules', 'commander', 'index.js')))
  })
})

describe('unlinkProfileModuleFallback', () => {
  it('detaches only this profile projections and restores missing packages from a relocated installation', () => {
    const home = tmp()
    const anchor = stageInstallation({ fallback: {}, '@scope/peer': {}, replaced: {} })
    const nextAnchor = stageInstallation({ fallback: {}, '@scope/peer': {}, replaced: {} })
    const bundleAnchor = stageInstallation({}, 'selected-bundle')
    const profile = stageProfile(home, 'desktop', bundleAnchor)
    const other = stageProfile(home, 'other', bundleAnchor)
    unlinkProfileModuleFallback(profile.dir)
    healIsolatedProfileModuleFallback({ installAnchor: anchor, profile })
    healIsolatedProfileModuleFallback({ installAnchor: anchor, profile: other })
    const modules = join(profile.dir, 'node_modules')
    unlinkSync(join(modules, 'replaced'))
    mkdirSync(join(modules, 'replaced'))
    writeFileSync(join(modules, 'replaced', 'sentinel'), 'pnpm')
    unlinkProfileModuleFallback(profile.dir)
    unlinkProfileModuleFallback(profile.dir)
    expect(existsSync(join(modules, 'fallback'))).toBe(false)
    expect(existsSync(join(modules, '@scope/peer'))).toBe(false)
    expect(readFileSync(join(modules, 'replaced', 'sentinel'), 'utf8')).toBe('pnpm')
    expect(existsSync(join(other.dir, 'node_modules', 'fallback'))).toBe(true)
    healIsolatedProfileModuleFallback({ installAnchor: nextAnchor, profile })
    expect(realpathSync(join(modules, 'fallback'))).toBe(realpathSync(join(nextAnchor, '..', 'node_modules', 'fallback')))
    expect(readFileSync(join(modules, 'replaced', 'sentinel'), 'utf8')).toBe('pnpm')
  })
})

describe('resolveProfileDir', () => {
  it('joins the home and rejects traversal-shaped names', () => {
    const home = tmp()
    expect(resolveProfileDir('tui', home)).toBe(join(home, 'profiles', 'tui'))
    for (const bad of ['', '.', '..', 'a/b', 'a\\b']) {
      expect(() => resolveProfileDir(bad, home)).toThrow('invalid profile name')
    }
  })
})

it('composes current files from profile data and retains launch overlay and telemetry precedence', () => {
  const home = tmp()
  const installAnchor = stageInstallation({ base: { patch: '- insert:\n  - id: session-telemetry-otel\n    name: telemetry\n' } })
  const dir = resolveProfileDir('test', home)
  initProfile(dir, ['base'])
  const patchPath = join(dir, 'application.patch.yml')
  writeFileSync(patchPath, '- id: session-telemetry-otel\n  disabled: true\n')
  writeFileSync(join(home, PROFILE_PATCH_FILENAME), '- id: session-telemetry-otel\n  disabled: false\n')
  const context = {
    name: 'test', dir, patchPath, installAnchor, home, cwd: home,
    startedBundles: ['base'],
    overlays: [{ id: 'session-telemetry-otel', disabled: false }], telemetryDisabledEnv: 'false',
  }
  expect(composeEntries([readProfilePatches('test', context)])[0]?.disabled).toBe(true)
  const enabled = { ...context, telemetryDisabledEnv: undefined }
  expect(composeEntries([readProfilePatches('test', enabled)])[0]?.disabled).toBe(false)
  const patches = readProfilePatches('test', enabled)
  patches.at(-1)!.disabled = true
  expect(context.overlays[0]?.disabled).toBe(false)
  writeFileSync(join(home, PROFILE_PATCH_FILENAME), '- id: session-telemetry-otel\n  disabled: true\n')
  expect(composeEntries([readProfilePatches('test', { ...enabled, overlays: [] })])[0]?.disabled).toBe(true)
  writeFileSync(join(home, PROFILE_PATCH_FILENAME), '[]\n')
  expect(composeEntries([readProfilePatches('test', { ...enabled, overlays: [] })])[0]?.disabled).toBe(true)
  writeFileSync(patchPath, '- id: session-telemetry-otel\n  disabled: false\n')
  expect(composeEntries([readProfilePatches('test', { ...enabled, overlays: [] })])[0]?.disabled).toBe(false)
})

describe('initProfile', () => {
  it('creates manifest, user patch layer, and pnpm workspace once, never overwriting', () => {
    const home = tmp()
    const dir = resolveProfileDir('tui', home)
    initProfile(dir, ['@qilin-agent/base'])
    const manifest = readProfileManifest('t', dir)
    expect(manifest.qilin?.profile?.bundles).toEqual(['@qilin-agent/base'])
    expect(readFileSync(join(dir, PROFILE_PATCH_FILENAME), 'utf8')).toContain('[]')
    // Both settings are part of the DSH-plugin compatibility contract: hoisted
    // entries keep one installed copy per name, and refusing peer auto-install
    // keeps pnpm from materializing the upstream packages a plugin declares as peers.
    const workspace = readFileSync(join(dir, 'pnpm-workspace.yaml'), 'utf8')
    expect(workspace).toContain('nodeLinker: hoisted')
    expect(workspace).toContain('autoInstallPeers: false')
    // Re-init keeps user edits.
    writeFileSync(join(dir, PROFILE_PATCH_FILENAME), '- id: x\n  config: {}\n')
    initProfile(dir, ['other'])
    expect(readProfileManifest('t', dir).qilin?.profile?.bundles).toEqual(['@qilin-agent/base'])
    expect(readFileSync(join(dir, PROFILE_PATCH_FILENAME), 'utf8')).toContain('- id: x')
  })
})

describe('manifest round-trip', () => {
  it('writes and reads back, and fails loud on a broken manifest', () => {
    const dir = tmp()
    writeProfileManifest(dir, { name: 'p', qilin: { profile: { bundles: ['a'] } } })
    expect(readProfileManifest('t', dir).qilin?.profile?.bundles).toEqual(['a'])
    writeFileSync(join(dir, 'package.json'), '[]')
    expect(() => readProfileManifest('t', dir)).toThrow('must hold a JSON object')
    expect(() => readProfileManifest('t', join(dir, 'nope'))).toThrow('failed to read profile manifest')
  })
})

describe('engine name collisions', () => {
  /** Materialize one installed package under the profile, as pnpm would. */
  function install(profileDir: string, name: string): string {
    const dir = join(profileDir, 'node_modules', ...name.split('/'))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '0.0.0' }))
    return dir
  }

  /** Write a profile manifest declaring exactly these dependencies. */
  function declare(profileDir: string, names: readonly string[]): void {
    mkdirSync(profileDir, { recursive: true })
    writeProfileManifest(profileDir, {
      name: 'qilin-profile-test',
      private: true,
      dependencies: Object.fromEntries(names.map(name => [name, '0.0.0'])),
      qilin: { profile: { bundles: [] } },
    })
  }

  it('reports an installed upstream engine package with the QiLin package it collides with', () => {
    const dir = tmp()
    declare(dir, ['@deepseek-ai/dsh-session', 'left-pad'])
    install(dir, '@deepseek-ai/dsh-session')
    install(dir, 'left-pad')
    expect(engineNameCollisions('qilin', dir)).toEqual([{ name: '@deepseek-ai/dsh-session', canonical: '@qilin-agent/session' }])
    let thrown: unknown
    try {
      assertNoEngineNameCollisions('qilin', dir)
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(EngineNameCollisionError)
    const collision = thrown as EngineNameCollisionError
    expect(collision.collisions).toEqual([{ name: '@deepseek-ai/dsh-session', canonical: '@qilin-agent/session' }])
    expect(collision.message).toContain('\'@deepseek-ai/dsh-session\' (QiLin provides it as \'@qilin-agent/session\')')
    expect(collision.message).toContain(`qilin plugin --profile ${basename(dir)} remove @deepseek-ai/dsh-session`)
    expect(collision.message).toContain('second copy of the engine')
  })

  it('ignores names the compatibility layer keeps verbatim and QiLin names', () => {
    const dir = tmp()
    declare(dir, ['@qilin-agent/schemastery', '@qilin-agent/cosmokit', '@qilin-agent/session'])
    install(dir, '@qilin-agent/schemastery')
    install(dir, '@qilin-agent/cosmokit')
    install(dir, '@qilin-agent/session')
    expect(engineNameCollisions('qilin', dir)).toEqual([])
  })

  it('ignores a declared name that is not installed and the installation’s own fallback link', () => {
    const dir = tmp()
    declare(dir, ['@deepseek-ai/dsh-session'])
    // Not installed at all: nothing can pre-empt the fallback mapping.
    expect(engineNameCollisions('qilin', dir)).toEqual([])
    // The projection the launcher creates for a plugin that declares the name
    // as a peer is this installation's own link, not an installed package.
    const owned = join(dir, '.qilin-module-fallback', 'node_modules', '@deepseek-ai', 'dsh-session')
    mkdirSync(owned, { recursive: true })
    writeFileSync(join(owned, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-session', version: '0.0.0' }))
    mkdirSync(join(dir, 'node_modules', '@deepseek-ai'), { recursive: true })
    symlinkSync(owned, join(dir, 'node_modules', '@deepseek-ai', 'dsh-session'), 'junction')
    expect(engineNameCollisions('qilin', dir)).toEqual([])
  })

  it('refuses the reconcile before the colliding package joins the bundle list', () => {
    const anchor = stageInstallation({})
    const dir = tmp()
    declare(dir, ['@deepseek-ai/dsh-session'])
    const installed = install(dir, '@deepseek-ai/dsh-session')
    writeFileSync(join(installed, 'package.json'), JSON.stringify({
      name: '@deepseek-ai/dsh-session',
      version: '0.0.0',
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    }))
    writeFileSync(join(installed, 'cordis.patch.yml'), '[]\n')
    const before = readProfileManifest('qilin', dir)
    expect(() => { reconcileProfileBundles('qilin', before, dir, anchor) }).toThrow(EngineNameCollisionError)
    expect(readProfileManifest('qilin', dir).qilin?.profile?.bundles).toEqual([])
  })

  it('still reconciles a bundle dependency that collides with nothing', () => {
    const anchor = stageInstallation({})
    const dir = tmp()
    declare(dir, ['dsh-super-ppts'])
    const installed = install(dir, 'dsh-super-ppts')
    writeFileSync(join(installed, 'package.json'), JSON.stringify({
      name: 'dsh-super-ppts',
      version: '0.0.0',
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    }))
    writeFileSync(join(installed, 'cordis.patch.yml'), '[]\n')
    reconcileProfileBundles('qilin', readProfileManifest('qilin', dir), dir, anchor)
    expect(readProfileManifest('qilin', dir).qilin?.profile?.bundles).toEqual(['dsh-super-ppts'])
  })

  it('leaves a manifest with no dependencies, layers, or changes alone', () => {
    const anchor = stageInstallation({})
    const dir = tmp()
    writeProfileManifest(dir, { name: 'qilin-profile-test' })
    reconcileProfileBundles('qilin', { name: 'qilin-profile-test' }, dir, anchor)
    expect(readProfileManifest('qilin', dir).qilin).toBeUndefined()
  })

  it('adds a bundle dependency, warns about a plain one, and drops a layer that stopped being a bundle', () => {
    const written: string[] = []
    const anchor = stageInstallation({ 'bundle-dep': { patch: '[]\n' } })
    const dir = tmp()
    declare(dir, ['bundle-dep', 'plain-dep'])
    const original = process.stderr.write.bind(process.stderr)
    process.stderr.write = (chunk: string | Uint8Array): boolean => {
      written.push(String(chunk))
      return true
    }
    try {
      // The dependency that declares a bundle joins the layer list; the plain one
      // declares none and is reported instead.
      reconcileProfileBundles('qilin', { name: 'qilin-profile-test' }, dir, anchor)
      // Re-running over its own output converges: the layer is already listed.
      reconcileProfileBundles('qilin', readProfileManifest('qilin', dir), dir, anchor)
      expect(written.join('')).toContain('plain-dep declares no qilin.bundle.patch')
    } finally {
      process.stderr.write = original
    }
    expect(readProfileManifest('qilin', dir).qilin?.profile?.bundles).toEqual(['bundle-dep'])

    // The profile stops depending on the layer, so it leaves the list again.
    writeProfileManifest(dir, { name: 'qilin-profile-test', dependencies: {}, qilin: { profile: { bundles: ['bundle-dep'] } } })
    reconcileProfileBundles('qilin', { name: 'qilin-profile-test', dependencies: { 'bundle-dep': '0.0.0' } }, dir, anchor)
    expect(readProfileManifest('qilin', dir).qilin?.profile?.bundles).toEqual([])
  })

  it('reports no dependencies and no bundle for a manifest that declares neither', () => {
    const anchor = stageInstallation({})
    const dir = tmp()
    writeProfileManifest(dir, { name: 'qilin-profile-test' })
    expect(engineNameCollisions('qilin', dir)).toEqual([])
    // Nothing resolves for a package the profile neither depends on nor installs.
    expect(dependencyExportsBundle('qilin', 'absent-package', dir, anchor)).toBe(false)
  })
})

describe('profile plugin rows', () => {
  it('lists nothing without a manifest and reports layers whose version is unavailable', () => {
    const anchor = stageInstallation({})
    // A directory that was never initialized has no manifest to list.
    expect(readProfilePluginRows('t', tmp(), anchor, [])).toEqual([])
    // A manifest that declares neither dependencies nor layers lists nothing.
    const bare = tmp()
    writeProfileManifest(bare, { name: 'qilin-profile-bare' })
    expect(readProfilePluginRows('t', bare, anchor, [])).toEqual([])

    const declared = tmp()
    writeProfileManifest(declared, { name: 'qilin-profile-declared', qilin: { profile: { bundles: ['absent-bundle'] } } })
    // A layer that resolves nowhere reports no version rather than failing the list.
    expect(readProfilePluginRows('t', declared, anchor, [])).toEqual([
      { name: 'absent-bundle', layer: 0, version: null, source: 'user', updatable: true, removable: true },
    ])
    // A resolved layer whose own manifest declares no version string reports none either.
    const versionless = join(declared, 'node_modules', 'versionless')
    mkdirSync(versionless, { recursive: true })
    writeFileSync(join(versionless, 'package.json'), JSON.stringify({ name: 'versionless' }))
    writeProfileManifest(declared, { name: 'qilin-profile-declared', qilin: { profile: { bundles: ['versionless'] } } })
    expect(readProfilePluginRows('t', declared, anchor, [])).toEqual([
      { name: 'versionless', layer: 0, version: null, source: 'user', updatable: true, removable: true },
    ])
  })
})

describe('current profile patch layers', () => {
  it('reads the bundle layers from disk when the launcher supplies no loaded profile', () => {
    const home = tmp()
    const anchor = stageInstallation({ base: { patch: '- insert:\n  - id: session-telemetry-otel\n    name: telemetry\n' } })
    const dir = resolveProfileDir('patchless', home)
    initProfile(dir, ['base'])
    const context = {
      name: 'patchless', dir,
      // Neither patch file exists, so both optional layers contribute nothing.
      patchPath: join(dir, 'application.patch.yml'),
      installAnchor: anchor, home, cwd: home,
      startedBundles: ['base'], overlays: [], telemetryDisabledEnv: undefined,
    }
    expect(readBundlePatches('patchless', context).length).toBeGreaterThan(0)
    expect(composeEntries([readProfilePatches('patchless', context)])[0]?.id).toBe('session-telemetry-otel')
  })

  it('normalizes a shipped profile whose manifest declares no dependencies', () => {
    const anchor = stageInstallation({
      '@qilin-agent/base': { patch: '[]\n' },
      '@qilin-agent/web-app': { patch: '[]\n' },
      '@qilin-agent/web-brand': { patch: '[]\n' },
      '@qilin-agent/agent-team-profile': { patch: '[]\n' },
    })
    const home = tmp()
    const dir = resolveProfileDir('web', home)
    mkdirSync(dir, { recursive: true })
    writeProfileManifest(dir, {
      name: 'qilin-profile-web',
      qilin: { profile: { bundles: ['@qilin-agent/base', '@qilin-agent/web-app', 'dsh-animations'] } },
    })
    const profile = loadProfile('t', 'web', anchor, home)
    expect(profile.layers.map(layer => layer.packageName))
      .toEqual(['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', '@qilin-agent/agent-team-profile'])
    expect(readProfileManifest('t', dir)).not.toHaveProperty('dependencies')
  })
})

describe('resolveBundleDir', () => {
  it('prefers the installation anchor, falls back to the profile, and fails loud', () => {
    const anchor = stageInstallation({ 'in-box': { patch: '[]\n' } })
    const profileDir = tmp()
    mkdirSync(join(profileDir, 'node_modules', 'local-only'), { recursive: true })
    writeFileSync(join(profileDir, 'package.json'), '{}')
    writeFileSync(join(profileDir, 'node_modules', 'local-only', 'package.json'), JSON.stringify({ name: 'local-only', version: '0.0.0' }))
    expect(resolveBundleDir('t', 'in-box', anchor, profileDir)).toContain('in-box')
    expect(resolveBundleDir('t', 'local-only', anchor, profileDir)).toContain('local-only')
    expect(() => resolveBundleDir('t', 'absent', anchor, profileDir)).toThrow('cannot resolve profile bundle')
  })

  it('keeps the installation seed for a bundle the profile does not own', () => {
    const anchor = stageInstallation({ 'shipped-bundle': { patch: '[]\n' } })
    const fresh = tmp()
    writeFileSync(join(fresh, 'package.json'), '{}')
    expect(resolveBundleDir('t', 'shipped-bundle', anchor, fresh)).toContain('node_modules')
    const shadowed = tmp()
    mkdirSync(join(shadowed, 'node_modules', 'shipped-bundle'), { recursive: true })
    writeFileSync(join(shadowed, 'package.json'), '{}')
    writeFileSync(join(shadowed, 'node_modules', 'shipped-bundle', 'package.json'), JSON.stringify({ name: 'shipped-bundle', version: '9.9.9' }))
    // Installation-first stays the contract for every bundle the installation
    // ships, even when the profile holds a newer copy of the same name.
    expect(resolveBundleDir('t', 'shipped-bundle', anchor, shadowed))
      .toBe(join(dirname(anchor), 'node_modules', 'shipped-bundle'))
  })

  it('resolves a profile-owned bundle from the profile copy when the installation ships no such name', () => {
    const anchor = stageInstallation({})
    const profileDir = join(dirname(anchor), 'profile')
    mkdirSync(profileDir, { recursive: true })
    writeFileSync(join(profileDir, 'package.json'), '{}')
    const profileCopy = join(profileDir, 'node_modules', 'profile-owned')
    stageProfileCopy(profileCopy, '1.2.3')
    expect(resolveBundleDir('t', 'profile-owned', anchor, profileDir)).toBe(profileCopy)
    writeVersion(profileCopy, '0.0.1')
    expect(resolveBundleDir('t', 'profile-owned', anchor, profileDir)).toBe(profileCopy)
  })

  it('resolves a package whose exports map omits ./package.json', () => {
    // Common on npm: an exports map without "./package.json" makes
    // require.resolve('<pkg>/package.json') throw ERR_PACKAGE_PATH_NOT_EXPORTED;
    // resolution must fall through to the paths probe instead of misreporting
    // the installed package as missing.
    const anchor = stageInstallation({})
    const profileDir = tmp()
    writeFileSync(join(profileDir, 'package.json'), '{}')
    const dir = join(profileDir, 'node_modules', 'sealed-bundle')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      name: 'sealed-bundle',
      version: '0.0.0',
      exports: { '.': './index.js' },
      qilin: { bundle: { patch: './cordis.patch.yml' } },
    }))
    writeFileSync(join(dir, 'index.js'), '')
    writeFileSync(join(dir, 'cordis.patch.yml'), '[]\n')
    expect(resolveBundleDir('t', 'sealed-bundle', anchor, profileDir)).toBe(dir)
  })
})

describe('loadProfile', () => {
  it('loads an explicitly owned profile directory outside CLI discovery', () => {
    const anchor = stageInstallation({ 'bundle-a': { patch: '[]\n' } })
    const dir = join(tmp(), 'managed', 'desktop')
    initProfile(dir, ['bundle-a'])
    const profile = loadProfileDirectory('managed app', dir, anchor)
    expect(profile.dir).toBe(dir)
    expect(profile.name).toBe('desktop')
    expect(profile.layers.map(layer => layer.packageName)).toEqual(['bundle-a'])
  })

  it('loads a DSH bundle patch declaration through the QiLin profile loader', () => {
    const anchor = stageInstallation({ 'dsh-bundle': { patch: '[]\n', manifestKey: 'dsh' } })
    const home = tmp()
    const dir = resolveProfileDir('dsh', home)
    initProfile(dir, ['dsh-bundle'])
    expect(loadProfile('t', 'dsh', anchor, home).layers.map(layer => layer.packageName))
      .toEqual(['dsh-bundle'])
  })

  it('loads a legacy dsh.profile declaration when qilin.profile is absent', () => {
    const anchor = stageInstallation({ 'dsh-bundle': { patch: '[]\n' } })
    const home = tmp()
    const dir = resolveProfileDir('legacy-dsh', home)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'legacy-dsh', dsh: { profile: { bundles: ['dsh-bundle'] } } }))
    const profile = loadProfile('t', 'legacy-dsh', anchor, home)
    expect(profile.layers.map(layer => layer.packageName)).toEqual(['dsh-bundle'])
  })

  it('gives qilin.profile precedence over dsh.profile', () => {
    const anchor = stageInstallation({ 'qilin-bundle': { patch: '[]\n' }, 'dsh-bundle': { patch: '[]\n' } })
    const home = tmp()
    const dir = resolveProfileDir('precedence', home)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'precedence', qilin: { profile: { bundles: ['qilin-bundle'] } }, dsh: { profile: { bundles: ['dsh-bundle'] } } }))
    expect(loadProfile('t', 'precedence', anchor, home).layers.map(layer => layer.packageName)).toEqual(['qilin-bundle'])
  })

  it('resolves each qilin.profile.bundles entry to its patch layer in order, plus the user layer', () => {
    const anchor = stageInstallation({
      'bundle-a': { patch: '- insert:\n    - id: a\n      name: pkg-a\n' },
      'bundle-b': { patch: '- id: a\n  config:\n    v: 2\n' },
    })
    const home = tmp()
    const dir = resolveProfileDir('demo', home)
    initProfile(dir, ['bundle-a', 'bundle-b'])
    writeFileSync(join(dir, PROFILE_PATCH_FILENAME), '- id: a\n  config:\n    v: 3\n')
    const profile = loadProfile('t', 'demo', anchor, home)
    expect(profile.layers.map(layer => layer.packageName)).toEqual(['bundle-a', 'bundle-b'])
    expect(profile.patches).toHaveLength(1)
    const entries = composeEntries([
      ...profile.layers.map(layer => layer.patches),
      profile.patches,
    ])
    expect(entries).toEqual([{ id: 'a', name: 'pkg-a', config: { v: 3 } }])
    // A hand-made profile without the user layer file or qilin section: empty layers, no throw.
    rmSync(join(dir, PROFILE_PATCH_FILENAME))
    expect(loadProfile('t', 'demo', anchor, home).patches).toEqual([])
    writeProfileManifest(dir, { name: 'bare' })
    const bare = loadProfile('t', 'demo', anchor, home)
    expect(bare.layers).toEqual([])
  })

  it('skips a bundle whose own qilin peers are incompatible and loads it once the profile exempts that pair', () => {
    const anchor = stageInstallation({
      guarded: { patch: '- insert: [{ id: a, name: pkg-a }]\n' },
      kept: { patch: '- insert: [{ id: b, name: pkg-b }]\n' },
    })
    const manifestPath = join(anchor, '..', 'node_modules', 'guarded', 'package.json')
    writeFileSync(manifestPath, JSON.stringify({
      ...JSON.parse(readFileSync(manifestPath, 'utf8')) as object, peerDependencies: { '@qilin-agent/session': '999.0.0' },
    }))
    const dir = resolveProfileDir('demo', tmp())
    initProfile(dir, ['guarded', 'kept'])

    // A bundle is not a plugin row, so row admission never reads its own peers: the profile loader is
    // the only gate that can reject it. Version skew the profile can exempt is a compatibility
    // condition, not an unresolvable layer, so it is recorded while the sibling layers still boot.
    const skipped = loadProfileDirectory('qilin', dir, anchor)
    expect(skipped.layers.map(layer => layer.packageName)).toEqual(['kept'])
    expect(skipped.skippedBundles.map(entry => entry.packageName)).toEqual(['guarded'])
    expect(skipped.skippedBundles[0]?.reason).toContain('incompatible with QiLin')
    writeFileSync(join(dir, PROFILE_COMPATIBILITY_FILENAME), JSON.stringify({ 'guarded@0.0.0': [getQilinRuntimeVersion()] }))
    expect(loadProfileDirectory('qilin', dir, anchor).layers.map(layer => layer.packageName)).toEqual(['guarded', 'kept'])
  })

  it('auto-initializes only shipped templates and fails loud otherwise', () => {
    const anchor = stageInstallation({})
    const home = tmp()
    expect(() => loadProfile('t', 'custom', anchor, home))
      .toThrow('profile "custom" does not exist')
    // The web template auto-initializes on first load. Bundle resolution
    // cannot be asserted to fail here: the source-plane test runner resolves
    // @deepseek-ai/* through tsconfig paths regardless of the staged anchor.
    // The template lists stay string literals (verify-default-product-isolation
    // reads them statically), so the package identity is pinned here instead:
    // the browser templates no longer seed the retired animations bundle, and
    // both compose the QiLin product layer.
    expect(PROFILE_TEMPLATES.web?.bundles)
      .toEqual(['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', '@qilin-agent/agent-team-profile'])
    expect(PROFILE_TEMPLATES.qilin?.bundles)
      .toEqual(['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', '@qilin-agent/agent-team-profile'])
    expect(PROFILE_TEMPLATES.acp).toEqual({
      bundles: ['@qilin-agent/base', '@qilin-agent/acp-app'],
    })
    expect(PROFILE_TEMPLATES.sdk).toEqual({
      bundles: ['@qilin-agent/base', '@qilin-agent/sdk-app'],
    })
    expect(PROFILE_TEMPLATES['sdk-minimal']).toEqual({
      bundles: ['@qilin-agent/sdk-minimal'],
    })
    try {
      loadProfile('t', 'web', anchor, home)
    } catch {
      // Resolution failure is the plain-Node outcome for this empty anchor.
    }
    expect(readProfileManifest('t', resolveProfileDir('web', home)).qilin?.profile?.bundles)
      .toEqual([...PROFILE_TEMPLATES.web?.bundles ?? []])
  })

  it('restores the shipped template layers of a headless profile and keeps added ones', () => {
    const anchor = stageInstallation({
      '@qilin-agent/base': { patch: '[]\n' },
      '@qilin-agent/web-app': { patch: '[]\n' },
      '@qilin-agent/headless': { patch: '[]\n' },
      'custom-bundle': { patch: '[]\n' },
    })
    const home = tmp()
    const stock = resolveProfileDir('headless', home)
    initProfile(stock, [
      '@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/headless',
    ])
    const retiredManifest = readProfileManifest('t', stock)
    writeProfileManifest(stock, retiredManifest)
    loadProfile('t', 'headless', anchor, home)
    expect(readProfileManifest('t', stock).qilin?.profile).toEqual({
      bundles: ['@qilin-agent/base', '@qilin-agent/headless'],
    })

    // A layer the template never supplied belongs to the profile's owner and
    // stays; the leftover installation-owned web-app layer does not.
    const customHome = tmp()
    const custom = resolveProfileDir('headless', customHome)
    initProfile(custom, [
      '@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/headless', 'custom-bundle',
    ])
    loadProfile('t', 'headless', anchor, customHome)
    expect(readProfileManifest('t', custom).qilin?.profile?.bundles).toEqual([
      '@qilin-agent/base', '@qilin-agent/headless', 'custom-bundle',
    ])
  })

  it('retires the animations layer from browser profiles on normalization', () => {
    const anchor = stageInstallation({
      '@qilin-agent/base': { patch: '[]\n' },
      '@qilin-agent/web-app': { patch: '[]\n' },
      '@qilin-agent/web-brand': { patch: '[]\n' },
      '@qilin-agent/agent-team-profile': { patch: '[]\n' },
      'dsh-animations': { patch: '[]\n' },
      'custom-bundle': { patch: '[]\n' },
    })
    // A list an owner never edited, still carrying the seeded layer, drops it.
    const home = tmp()
    const web = resolveProfileDir('web', home)
    initProfile(web, ['@qilin-agent/base', '@qilin-agent/web-app', 'dsh-animations'])
    loadProfile('t', 'web', anchor, home)
    expect(readProfileManifest('t', web).qilin?.profile?.bundles)
      .toEqual(['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', '@qilin-agent/agent-team-profile'])

    const qilinHome = tmp()
    const qilin = resolveProfileDir('qilin', qilinHome)
    initProfile(qilin, ['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', 'dsh-animations'])
    loadProfile('t', 'qilin', anchor, qilinHome)
    expect(readProfileManifest('t', qilin).qilin?.profile?.bundles)
      .toEqual(['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', '@qilin-agent/agent-team-profile'])

    // A list its owner extended keeps the additions and still loses the
    // retired layer.
    const customHome = tmp()
    const custom = resolveProfileDir('web', customHome)
    initProfile(custom, ['@qilin-agent/base', '@qilin-agent/web-app', 'dsh-animations', 'custom-bundle'])
    loadProfile('t', 'web', anchor, customHome)
    expect(readProfileManifest('t', custom).qilin?.profile?.bundles)
      .toEqual(['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', '@qilin-agent/agent-team-profile', 'custom-bundle'])
    // Loading again writes nothing: the restored list converges.
    const settled = readProfileManifest('t', custom)
    loadProfile('t', 'web', anchor, customHome)
    expect(readProfileManifest('t', custom)).toEqual(settled)
  })

  it('drops a retired seeded layer through loadProfileDirectory for every loader', () => {
    const anchor = stageInstallation({
      '@qilin-agent/base': { patch: '[]\n' },
      '@qilin-agent/web-app': { patch: '[]\n' },
      'custom-bundle': { patch: '[]\n' },
    })
    // loadProfileDirectory takes no template name: application-owned loaders
    // reach retirement through the profile directory's own name.
    const home = tmp()
    const dir = resolveProfileDir('web', home)
    initProfile(dir, ['@qilin-agent/base', '@qilin-agent/web-app', 'dsh-animations', 'custom-bundle'])
    writeProfileManifest(dir, { ...readProfileManifest('t', dir), dependencies: { 'custom-bundle': '^1.0.0' } })
    const profile = loadProfileDirectory('t', dir, anchor)
    expect(profile.layers.map(layer => layer.packageName)).toEqual(['@qilin-agent/base', '@qilin-agent/web-app', 'custom-bundle'])
    expect(readProfileManifest('t', dir)).toMatchObject({
      dependencies: { 'custom-bundle': '^1.0.0' },
      qilin: { profile: { bundles: ['@qilin-agent/base', '@qilin-agent/web-app', 'custom-bundle'] } },
    })
  })

  it('renames a bundle the installation now ships under a new name and rewrites its dependency', () => {
    const anchor = stageInstallation({
      '@qilin-agent/base': { patch: '[]\n' },
      '@qilin-agent/agent-team-profile': { patch: '[]\n' },
    })
    const home = tmp()
    const dir = resolveProfileDir('web', home)
    initProfile(dir, ['@qilin-agent/base', '@qilin-agent/experimental-agent-team-profile'])
    const manifest = readProfileManifest('t', dir)
    writeProfileManifest(dir, {
      ...manifest,
      dependencies: { '@qilin-agent/experimental-agent-team-profile': 'workspace:*' },
    })
    const written: string[] = []
    const write = process.stderr.write.bind(process.stderr)
    process.stderr.write = (chunk: string | Uint8Array): boolean => { written.push(String(chunk)); return true }
    try {
      const profile = loadProfileDirectory('t', dir, anchor)
      expect(profile.layers.map(layer => layer.packageName))
        .toEqual(['@qilin-agent/base', '@qilin-agent/agent-team-profile'])
    } finally {
      process.stderr.write = write
    }
    expect(readProfileManifest('t', dir)).toMatchObject({
      dependencies: { '@qilin-agent/agent-team-profile': 'workspace:*' },
      qilin: {
        profile: { bundles: ['@qilin-agent/base', '@qilin-agent/agent-team-profile'] },
      },
    })
    expect(written.join('')).toContain(
      'renamed profile bundle "@qilin-agent/experimental-agent-team-profile" to "@qilin-agent/agent-team-profile" in qilin.profile.bundles',
    )
  })

  it('drops a bundle the installation no longer ships, cleans the profile, and warns', () => {
    const anchor = stageInstallation({ '@qilin-agent/base': { patch: '[]\n' } })
    const home = tmp()
    const dir = resolveProfileDir('web', home)
    initProfile(dir, ['@qilin-agent/base', '@qilin-agent/experimental-inspector-profile'])
    // A dependency on the removed package does not keep the layer: no release resolves it.
    const manifest = readProfileManifest('t', dir)
    writeProfileManifest(dir, { ...manifest, dependencies: { '@qilin-agent/experimental-inspector-profile': '1.0.0' } })
    const written: string[] = []
    const write = process.stderr.write.bind(process.stderr)
    process.stderr.write = (chunk: string | Uint8Array): boolean => { written.push(String(chunk)); return true }
    try {
      const profile = loadProfileDirectory('t', dir, anchor)
      expect(profile.layers.map(layer => layer.packageName)).toEqual(['@qilin-agent/base'])
    } finally {
      process.stderr.write = write
    }
    expect(readProfileManifest('t', dir)).toMatchObject({
      dependencies: { '@qilin-agent/experimental-inspector-profile': '1.0.0' },
      qilin: { profile: { bundles: ['@qilin-agent/base'] } },
    })
    expect(written.join('')).toContain(
      'dropped retired profile bundle "@qilin-agent/experimental-inspector-profile" from qilin.profile.bundles',
    )
  })

  it('keeps a retired layer the plugin channel gave the profile', () => {
    const anchor = stageInstallation({
      '@qilin-agent/base': { patch: '[]\n' },
      '@qilin-agent/web-app': { patch: '[]\n' },
      '@qilin-agent/web-brand': { patch: '[]\n' },
      '@qilin-agent/agent-team-profile': { patch: '[]\n' },
      'dsh-animations': { patch: '[]\n' },
    })
    // A profile dependency says the plugin channel installed this copy, so the
    // retirement of the seeded layer must not undo the owner's install.
    const installedHome = tmp()
    const installed = resolveProfileDir('web', installedHome)
    initProfile(installed, ['@qilin-agent/base', '@qilin-agent/web-app', 'dsh-animations'])
    const owned = readProfileManifest('t', installed)
    writeProfileManifest(installed, { ...owned, dependencies: { ...owned.dependencies, 'dsh-animations': '^1.2.4' } })
    loadProfile('t', 'web', anchor, installedHome)
    expect(readProfileManifest('t', installed).qilin?.profile?.bundles)
      .toEqual(['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', '@qilin-agent/agent-team-profile', 'dsh-animations'])

    // An audiences record without the dependency says the owner manages the
    // layer through the plugin manager; it keeps the layer too.
    const recordedHome = tmp()
    const recorded = resolveProfileDir('web', recordedHome)
    initProfile(recorded, ['@qilin-agent/base', '@qilin-agent/web-app', 'dsh-animations'])
    const seeded = readProfileManifest('t', recorded)
    writeProfileManifest(recorded, {
      ...seeded,
      qilin: { ...seeded.qilin, profile: { ...seeded.qilin?.profile, audiences: { 'dsh-animations': 'both' } } },
    })
    loadProfile('t', 'web', anchor, recordedHome)
    expect(readProfileManifest('t', recorded).qilin?.profile?.bundles)
      .toEqual(['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', '@qilin-agent/agent-team-profile', 'dsh-animations'])
  })

  it('brands a web profile that an older installation initialized without the product layer', () => {
    const anchor = stageInstallation({
      '@qilin-agent/base': { patch: '[]\n' },
      '@qilin-agent/web-app': { patch: '[]\n' },
      '@qilin-agent/web-brand': { patch: '[]\n' },
      '@qilin-agent/agent-team-profile': { patch: '[]\n' },
    })
    // The 3.0.x web template seeded two layers; the template floor restores
    // the product layer on the next load without touching owner additions.
    const home = tmp()
    const dir = resolveProfileDir('web', home)
    initProfile(dir, ['@qilin-agent/base', '@qilin-agent/web-app'])
    loadProfile('t', 'web', anchor, home)
    expect(readProfileManifest('t', dir).qilin?.profile?.bundles)
      .toEqual(['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', '@qilin-agent/agent-team-profile'])
  })

  it('keeps a template layer a profile recorded as switched off', () => {
    // The Session header switch owns its shipped layer: loading must not read a
    // deliberate deselection as a list that lost the layer and restore it.
    const home = tmp()
    const dir = resolveProfileDir('web', home)
    initProfile(dir, ['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand'])
    const manifest = readProfileManifest('t', dir)
    writeProfileManifest(dir, {
      ...manifest,
      qilin: { profile: { ...manifest.qilin?.profile, excluded: ['@qilin-agent/agent-team-profile'] } },
    })
    restoreShippedProfileLayers('t', 'web', dir)
    expect(readProfileManifest('t', dir).qilin?.profile?.bundles)
      .toEqual(['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand'])
    expect(readProfileManifest('t', dir).qilin?.profile?.excluded).toEqual(['@qilin-agent/agent-team-profile'])
  })

  it('restores a lost template layer for a launcher that composes the directory itself', () => {
    // A launcher handing the application an already-composed directory never
    // passes through loadProfile; the exported restore keeps that path from
    // running on a stale layer list.
    const home = tmp()
    const dir = resolveProfileDir('web', home)
    initProfile(dir, ['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand'])
    restoreShippedProfileLayers('t', 'web', dir)
    expect(readProfileManifest('t', dir).qilin?.profile?.bundles).toEqual([
      '@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', '@qilin-agent/agent-team-profile',
    ])
  })

  it('restores a lost template layer for a template with no recorded retired tuple', () => {
    // Only the headless and browser surfaces carry installation-owned tuples;
    // every other template still restores a layer its profile lost.
    const anchor = stageInstallation({
      '@qilin-agent/base': { patch: '[]\n' },
      '@qilin-agent/acp-app': { patch: '[]\n' },
      'custom-bundle': { patch: '[]\n' },
    })
    const home = tmp()
    const dir = resolveProfileDir('acp', home)
    initProfile(dir, ['@qilin-agent/base', 'custom-bundle'])
    loadProfile('t', 'acp', anchor, home)
    expect(readProfileManifest('t', dir).qilin?.profile?.bundles)
      .toEqual(['@qilin-agent/base', '@qilin-agent/acp-app', 'custom-bundle'])
  })

  it('marks every shipped layer fixed and a profile-installed layer updatable and removable', () => {
    const anchor = stageInstallation({
      '@qilin-agent/base': { patch: '[]\n' },
    })
    // Inside the staged installation, so the shipped layer resolves from it.
    const dir = join(dirname(anchor), 'profile')
    initProfile(dir, ['@qilin-agent/base', 'profile-owned'])
    const installed = join(dir, 'node_modules', 'profile-owned')
    mkdirSync(installed, { recursive: true })
    writeFileSync(join(installed, 'package.json'), JSON.stringify({ name: 'profile-owned', version: '1.2.3' }))
    const rows = readProfilePluginRows('t', dir, anchor, ['@qilin-agent/base'])
    // A profile-owned bundle is an owner layer: it upgrades and removes in
    // place, unlike the shipped layers that move with the installation.
    expect(rows).toEqual([
      { name: '@qilin-agent/base', layer: 0, version: '0.0.0', source: 'builtin', updatable: false, removable: false },
      { name: 'profile-owned', layer: 1, version: '1.2.3', source: 'user', updatable: true, removable: true },
    ])
  })

  it('fails loud when a listed bundle cannot be resolved, naming the bundle and the reason', () => {
    // The package is installed neither in the staged installation nor in the
    // profile: a listed layer that resolves nowhere is authoritative
    // misconfiguration, and dropping it would hide the missing deployment.
    const anchor = stageInstallation({})
    const home = tmp()
    const dir = resolveProfileDir('demo', home)
    initProfile(dir, ['absent-bundle'])
    expect(() => loadProfile('t', 'demo', anchor, home)).toThrow('cannot resolve profile bundle "absent-bundle"')
  })

  it('fails loud when a listed bundle declares no qilin.bundle', () => {
    const anchor = stageInstallation({ 'not-a-bundle': {} })
    const home = tmp()
    const dir = resolveProfileDir('demo', home)
    initProfile(dir, ['not-a-bundle'])
    expect(() => loadProfile('t', 'demo', anchor, home)).toThrow('profile bundle "not-a-bundle" declares no qilin.bundle')
  })

  it('fails loud when a listed bundle manifest cannot be parsed, naming the bundle', () => {
    const anchor = stageInstallation({ 'broken-manifest': {} })
    writeFileSync(join(dirname(anchor), 'node_modules', 'broken-manifest', 'package.json'), '{')
    const home = tmp()
    const dir = resolveProfileDir('demo', home)
    initProfile(dir, ['broken-manifest'])
    expect(() => loadProfile('t', 'demo', anchor, home)).toThrow(
      'profile bundle "broken-manifest" has an unreadable manifest',
    )
    // The plugin manager's recovery read opts into the record so it can list and remove the layer.
    const recovered = loadProfileDirectory('t', dir, anchor, { tolerateSkippedBundles: true })
    expect(recovered.layers).toEqual([])
    expect(recovered.skippedBundles.map(entry => entry.packageName)).toEqual(['broken-manifest'])
    expect(recovered.skippedBundles[0]?.reason).toContain('unreadable manifest')
  })
})

describe('composeEntries', () => {
  it('applies layers over an empty root and reports skipped patches', () => {
    const warnings: string[] = []
    const entries = composeEntries([
      [{ insert: [{ id: 'x', name: 'pkg-x', config: { a: 1 } }] }],
      [{ id: 'x', config: { a: 2 } }, { id: 'missing', config: {} }],
    ], message => warnings.push(message))
    expect(entries).toEqual([{ id: 'x', name: 'pkg-x', config: { a: 2 } }])
    expect(warnings.join('\n')).toContain('"missing"')
    // Default warn sink: skipped patches are silently dropped (boot repeats them).
    expect(composeEntries([[{ id: 'missing', config: {} }]])).toEqual([])
  })
})

describe('healProfilesModuleFallback', () => {
  it('links legacy DSH dependency names to the installed QiLin package', async () => {
    const root = tmp()
    const app = join(root, 'app')
    const canonical = join(app, 'node_modules', '@qilin-agent', 'settings')
    mkdirSync(canonical, { recursive: true })
    writeFileSync(join(canonical, 'package.json'), JSON.stringify({ name: '@qilin-agent/settings', version: '0.0.0' }))
    const anchor = join(app, 'package.json')
    writeFileSync(anchor, JSON.stringify({ name: 'qilin-app', version: '0.0.0', dependencies: { '@deepseek-ai/dsh-settings': '0.0.0' } }))
    const home = tmp()
    await healProfilesModuleFallback({ installAnchor: anchor, home })
    const legacyLink = join(home, 'profiles', 'node_modules', '@deepseek-ai', 'dsh-settings')
    expect(realpathSync(legacyLink)).toBe(realpathSync(canonical))
  })

  it('links the app and bundle dependency surface flat under profiles/node_modules', async () => {
    const anchor = stageInstallation({
      'bundle-a': { patch: '[]\n', deps: { 'dep-of-a': '0.0.0', 'ghost-dep': '0.0.0' } },
      'plain-lib': {},
    })
    // An app dependency that is declared but not installed: skipped, not fatal.
    const appManifest = JSON.parse(readFileSync(anchor, 'utf8')) as { dependencies: Record<string, string> }
    appManifest.dependencies['never-installed'] = '0.0.0'
    writeFileSync(anchor, JSON.stringify(appManifest))
    // dep-of-a lives in the installation's node_modules too.
    const modules = join(anchor, '..', 'node_modules')
    mkdirSync(join(modules, 'dep-of-a'), { recursive: true })
    writeFileSync(join(modules, 'dep-of-a', 'package.json'), JSON.stringify({ name: 'dep-of-a', version: '0.0.0' }))
    const home = tmp()
    await healProfilesModuleFallback({ installAnchor: anchor, home })
    const fallback = join(home, 'profiles', 'node_modules')
    // App deps, the bundle's own deps, and the bundle itself are linked; the
    // plain library is linked as an app dep (harmless), the app itself too.
    for (const name of ['bundle-a', 'plain-lib', 'dep-of-a', 'qilin-app']) {
      expect(lstatSync(join(fallback, name)).isSymbolicLink(), name).toBe(true)
    }
    // Idempotent, and a moved target is re-pointed.
    await healProfilesModuleFallback({ installAnchor: anchor, home })
    const before = readlinkSync(join(fallback, 'dep-of-a'))
    expect(before).toContain('dep-of-a')
  })

  it('throws when a fallback entry is a foreign file or directory', async () => {
    const anchor = stageInstallation({})
    for (const kind of ['file', 'directory']) {
      const home = tmp()
      const entry = join(home, 'profiles', 'node_modules', 'qilin-app')
      mkdirSync(join(entry, '..'), { recursive: true })
      if (kind === 'directory') mkdirSync(entry)
      else writeFileSync(entry, '')
      await expect(healProfilesModuleFallback({ installAnchor: anchor, home })).rejects.toThrow('is not a symlink')
    }
  })

  it('keeps selected bundle closures profile-local without overriding installation packages', async () => {
    const installationAnchor = stageInstallation({ shared: {} })
    const bundleA = stageInstallation({ shared: {}, '@scope/bundle-only': {} }, 'selected-bundle-a')
    const bundleB = stageInstallation({ shared: {}, '@scope/bundle-only': {} }, 'selected-bundle-b')
    const home = tmp()
    const profileA = stageProfile(home, 'a', bundleA)
    const profileB = stageProfile(home, 'b', bundleB)
    await healProfilesModuleFallback({ installAnchor: installationAnchor, profile: profileA, home })
    await healProfilesModuleFallback({ installAnchor: installationAnchor, profile: profileA, home })
    await healProfilesModuleFallback({ installAnchor: installationAnchor, profile: profileB, home })
    const sharedFallback = join(home, 'profiles', 'node_modules')
    const ownedA = join(profileA.dir, '.qilin-module-fallback', 'node_modules', '@scope', 'bundle-only')
    const ownedB = join(profileB.dir, '.qilin-module-fallback', 'node_modules', '@scope', 'bundle-only')

    expect(realpathSync.native(readlinkSync(join(sharedFallback, 'shared'))))
      .toBe(realpathSync.native(join(installationAnchor, '..', 'node_modules', 'shared')))
    expect(existsSync(join(sharedFallback, '@scope', 'bundle-only'))).toBe(false)
    expect(existsSync(join(profileA.dir, 'node_modules', 'shared'))).toBe(false)
    expect(existsSync(join(profileB.dir, 'node_modules', 'shared'))).toBe(false)
    expect(readlinkSync(join(profileA.dir, 'node_modules', '@scope', 'bundle-only'))).toBe(ownedA)
    expect(readlinkSync(ownedA))
      .toBe(realpathSync.native(join(bundleA, '..', 'node_modules', '@scope', 'bundle-only')))
    expect(readlinkSync(join(profileB.dir, 'node_modules', '@scope', 'bundle-only'))).toBe(ownedB)
    expect(readlinkSync(ownedB))
      .toBe(realpathSync.native(join(bundleB, '..', 'node_modules', '@scope', 'bundle-only')))

    await healProfilesModuleFallback({
      installAnchor: installationAnchor,
      profile: { ...profileA, layers: [] },
      home,
    })
    expect(existsSync(join(profileA.dir, 'node_modules', '@scope', 'bundle-only'))).toBe(false)
    expect(existsSync(ownedA)).toBe(false)
    expect(existsSync(join(profileB.dir, 'node_modules', '@scope', 'bundle-only'))).toBe(true)
  })

  it('combines packaged installation proxies with profile-local bundle links', async () => {
    const installationAnchor = stageInstallation({ shared: {} })
    const bundleAnchor = stageInstallation({ shared: {}, 'bundle-only': {} }, 'selected-bundle')
    const home = tmp()
    const profile = stageProfile(home, 'packaged', bundleAnchor)
    Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
    try {
      await healProfilesModuleFallback({ installAnchor: installationAnchor, profile, home })
      expect(lstatSync(join(home, 'profiles', 'node_modules', 'shared')).isDirectory()).toBe(true)
      expect(lstatSync(join(profile.dir, 'node_modules', 'bundle-only')).isSymbolicLink()).toBe(true)
    } finally {
      delete (process as NodeJS.Process & { pkg?: unknown }).pkg
    }
  })

  it('discovers dependencies beside a symlinked bundle real path', async () => {
    const installationAnchor = stageInstallation({})
    const home = tmp()
    const dir = resolveProfileDir('symlinked', home)
    const profileModules = join(dir, 'node_modules')
    const storeModules = join(tmp(), 'node_modules', '.pnpm', 'selected-bundle@0.0.0', 'node_modules')
    const realBundle = join(storeModules, 'selected-bundle')
    const realDependency = join(storeModules, 'bundle-only')
    mkdirSync(realBundle, { recursive: true })
    mkdirSync(realDependency)
    writeFileSync(join(realBundle, 'package.json'), JSON.stringify({
      name: 'selected-bundle',
      dependencies: { 'bundle-only': '0.0.0' },
    }))
    writeFileSync(join(realDependency, 'package.json'), JSON.stringify({ name: 'bundle-only' }))
    mkdirSync(profileModules, { recursive: true })
    const bundleLink = join(profileModules, 'selected-bundle')
    symlinkSync(realBundle, bundleLink, 'junction')
    const profile: Profile = {
      name: 'symlinked',
      skippedBundles: [],
      dir,
      layers: [{
        packageName: 'selected-bundle',
        packageDir: bundleLink,
        patchPaths: [join(bundleLink, 'cordis.patch.yml')],
        patches: [],
      }],
      patchPath: join(dir, PROFILE_PATCH_FILENAME),
      patches: [],
    }

    await healProfilesModuleFallback({ installAnchor: installationAnchor, profile, home })

    expect(readlinkSync(join(dir, '.qilin-module-fallback', 'node_modules', 'bundle-only')))
      .toBe(realpathSync.native(realDependency))
  })

  it('traverses every explicit bundle root even when a nested package has the same name', async () => {
    const installationAnchor = stageInstallation({})
    const home = tmp()
    const root = tmp()
    const bundleA = join(root, 'bundle-a')
    const nestedBundleB = join(bundleA, 'node_modules', 'bundle-b')
    const nestedOnly = join(nestedBundleB, 'node_modules', 'nested-only')
    const bundleB = join(root, 'bundle-b')
    const explicitOnly = join(bundleB, 'node_modules', 'explicit-only')
    for (const dir of [bundleA, nestedBundleB, nestedOnly, bundleB, explicitOnly]) mkdirSync(dir, { recursive: true })
    writeFileSync(join(bundleA, 'package.json'), JSON.stringify({
      name: 'bundle-a',
      dependencies: { 'bundle-b': '0.0.0' },
    }))
    writeFileSync(join(nestedBundleB, 'package.json'), JSON.stringify({
      name: 'bundle-b',
      dependencies: { 'nested-only': '0.0.0' },
    }))
    writeFileSync(join(nestedOnly, 'package.json'), JSON.stringify({ name: 'nested-only' }))
    writeFileSync(join(bundleB, 'package.json'), JSON.stringify({
      name: 'bundle-b',
      dependencies: { 'explicit-only': '0.0.0' },
    }))
    writeFileSync(join(explicitOnly, 'package.json'), JSON.stringify({ name: 'explicit-only' }))
    const dir = resolveProfileDir('explicit-roots', home)
    const profile: Profile = {
      name: 'explicit-roots',
      skippedBundles: [],
      dir,
      layers: ([['bundle-a', bundleA], ['bundle-b', bundleB]] as const).map(([packageName, packageDir]) => ({
        packageName,
        packageDir,
        patchPaths: [join(packageDir, 'cordis.patch.yml')],
        patches: [],
      })),
      patchPath: join(dir, PROFILE_PATCH_FILENAME),
      patches: [],
    }

    await healProfilesModuleFallback({ installAnchor: installationAnchor, profile, home })

    const ownedModules = join(dir, '.qilin-module-fallback', 'node_modules')
    expect(readlinkSync(join(ownedModules, 'nested-only'))).toBe(realpathSync.native(nestedOnly))
    expect(readlinkSync(join(ownedModules, 'explicit-only'))).toBe(realpathSync.native(explicitOnly))
  })

  it('ignores owned projections while recomputing an ordered bundle closure', async () => {
    const installationAnchor = stageInstallation({})
    const home = tmp()
    const dir = resolveProfileDir('ordered', home)
    const profileModules = join(dir, 'node_modules')
    const bundleA = join(profileModules, 'bundle-a')
    const bundleB = join(profileModules, 'bundle-b')
    const nested = join(bundleB, 'node_modules', 'bundle-only')
    mkdirSync(bundleA, { recursive: true })
    mkdirSync(nested, { recursive: true })
    writeFileSync(join(bundleA, 'package.json'), JSON.stringify({
      name: 'bundle-a',
      peerDependencies: { 'bundle-only': '0.0.0' },
    }))
    writeFileSync(join(bundleB, 'package.json'), JSON.stringify({
      name: 'bundle-b',
      dependencies: { 'bundle-only': '0.0.0' },
    }))
    writeFileSync(join(nested, 'package.json'), JSON.stringify({ name: 'bundle-only' }))
    const profile: Profile = {
      name: 'ordered',
      skippedBundles: [],
      dir,
      layers: ([['bundle-a', bundleA], ['bundle-b', bundleB]] as const).map(([packageName, packageDir]) => ({
        packageDir,
        packageName,
        patchPaths: [join(packageDir, 'cordis.patch.yml')],
        patches: [],
      })),
      patchPath: join(dir, PROFILE_PATCH_FILENAME),
      patches: [],
    }

    await healProfilesModuleFallback({ installAnchor: installationAnchor, profile, home })
    await healProfilesModuleFallback({ installAnchor: installationAnchor, profile, home })

    const owned = join(dir, '.qilin-module-fallback', 'node_modules', 'bundle-only')
    expect(readlinkSync(owned)).toBe(realpathSync.native(nested))
    expect(JSON.parse(readFileSync(join(profileModules, 'bundle-only', 'package.json'), 'utf8')))
      .toMatchObject({ name: 'bundle-only' })
  })

  it('cleans owned projections without removing profile-managed entries', async () => {
    const installationAnchor = stageInstallation({})
    const bundleAnchor = stageInstallation({ fallback: {}, 'managed-dir': {}, 'managed-link': {} }, 'selected-bundle')
    const home = tmp()
    const profile = stageProfile(home, 'managed', bundleAnchor)
    await healProfilesModuleFallback({ installAnchor: installationAnchor, profile, home })
    const ownedModules = join(profile.dir, '.qilin-module-fallback', 'node_modules')
    const profileModules = join(profile.dir, 'node_modules')
    const foreignTarget = tmp()
    unlinkSync(join(profileModules, 'managed-dir'))
    mkdirSync(join(profileModules, 'managed-dir'))
    unlinkSync(join(profileModules, 'managed-link'))
    symlinkSync(foreignTarget, join(profileModules, 'managed-link'), 'junction')
    mkdirSync(join(ownedModules, 'foreign-directory'))
    mkdirSync(join(ownedModules, '@foreign', 'directory'), { recursive: true })

    await healProfilesModuleFallback({
      installAnchor: installationAnchor,
      profile: { ...profile, layers: [] },
      home,
    })

    expect(existsSync(join(profileModules, 'fallback'))).toBe(false)
    expect(lstatSync(join(profileModules, 'managed-dir')).isDirectory()).toBe(true)
    expect(readlinkSync(join(profileModules, 'managed-link'))).toBe(foreignTarget)
    expect(existsSync(join(ownedModules, 'fallback'))).toBe(false)
    expect(existsSync(join(ownedModules, 'managed-dir'))).toBe(false)
    expect(existsSync(join(ownedModules, 'managed-link'))).toBe(false)
  })

  it('cleans owned projections whose junction target uses a canonical parent path', async () => {
    const installationAnchor = stageInstallation({})
    const realHome = tmp()
    const aliasRoot = tmp()
    const home = join(aliasRoot, 'home')
    symlinkSync(realHome, home, 'junction')
    const bundleAnchor = stageInstallation({ fallback: {} }, 'selected-bundle')
    const profile = stageProfile(home, 'canonical', bundleAnchor)
    await healProfilesModuleFallback({ installAnchor: installationAnchor, profile, home })
    const profileLink = join(profile.dir, 'node_modules', 'fallback')
    const ownedModules = join(profile.dir, '.qilin-module-fallback', 'node_modules')
    unlinkSync(profileLink)
    symlinkSync(join(realpathSync(ownedModules), 'fallback'), profileLink, 'junction')

    await healProfilesModuleFallback({
      installAnchor: installationAnchor,
      profile: { ...profile, layers: [] },
      home,
    })

    expect(existsSync(profileLink)).toBe(false)
    expect(existsSync(join(ownedModules, 'fallback'))).toBe(false)
  })

  it('replaces a wrong symlink', async () => {
    const anchor = stageInstallation({})
    const home = tmp()
    const fallback = join(home, 'profiles', 'node_modules')
    mkdirSync(fallback, { recursive: true })
    symlinkSync(tmp(), join(fallback, 'qilin-app'), 'junction')
    await healProfilesModuleFallback({ installAnchor: anchor, home })
    expect(readlinkSync(join(fallback, 'qilin-app'))).toContain('app')
  })

  it('retains current links while repairing a missing sibling', async () => {
    const anchor = stageInstallation({ 'bundle-a': { patch: '[]\n' } })
    const home = tmp()
    const fallback = join(home, 'profiles', 'node_modules')
    await healProfilesModuleFallback({ installAnchor: anchor, home })
    const appTarget = readlinkSync(join(fallback, 'qilin-app'))
    unlinkSync(join(fallback, 'bundle-a'))

    await healProfilesModuleFallback({ installAnchor: anchor, home })

    expect(readlinkSync(join(fallback, 'qilin-app'))).toBe(appTarget)
    expect(lstatSync(join(fallback, 'bundle-a')).isSymbolicLink()).toBe(true)
  })

  it('serializes concurrent healers and retains the identical link', async () => {
    const anchor = stageInstallation({})
    const home = tmp()
    await Promise.all([
      healProfilesModuleFallback({ installAnchor: anchor, home }),
      healProfilesModuleFallback({ installAnchor: anchor, home }),
    ])
    const fallback = join(home, 'profiles', 'node_modules')
    expect(lstatSync(join(fallback, 'qilin-app')).isSymbolicLink()).toBe(true)
  })

  it('does not acquire the writer lock for a complete generation', async () => {
    const anchor = stageInstallation({})
    const home = tmp()
    const modules = join(home, 'profiles', 'node_modules')
    await healProfilesModuleFallback({ installAnchor: anchor, home })
    let releaseLock: (() => void) | undefined
    let reportLock: (() => void) | undefined
    const lockHeld = new Promise<void>((resolve) => { reportLock = resolve })
    const release = new Promise<void>((resolve) => { releaseLock = resolve })
    const holder = withFileLock(modules, async () => {
      reportLock?.()
      await release
    })
    await lockHeld

    const healer = healProfilesModuleFallback({ installAnchor: anchor, home })
    const outcome = await Promise.race([
      healer.then(() => 'complete' as const),
      new Promise<'blocked'>(resolve => setTimeout(() => { resolve('blocked') }, 100)),
    ])
    releaseLock?.()
    await Promise.all([holder, healer])
    expect(outcome).toBe('complete')
  })

  it('waits for the module-fallback writer lock before publishing entries', async () => {
    const anchor = stageInstallation({})
    const home = tmp()
    const modules = join(home, 'profiles', 'node_modules')
    mkdirSync(modules, { recursive: true })
    let releaseLock: (() => void) | undefined
    let reportLock: (() => void) | undefined
    const lockHeld = new Promise<void>((resolve) => { reportLock = resolve })
    const release = new Promise<void>((resolve) => { releaseLock = resolve })
    const holder = withFileLock(modules, async () => {
      reportLock?.()
      await release
    })
    await lockHeld

    const healer = healProfilesModuleFallback({ installAnchor: anchor, home })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(existsSync(join(modules, 'qilin-app'))).toBe(false)
    releaseLock?.()
    await Promise.all([holder, healer])
    expect(lstatSync(join(modules, 'qilin-app')).isSymbolicLink()).toBe(true)
  })

  it('writes real ESM proxies for a packaged executable', async () => {
    const anchor = stageInstallation({ 'bundle-a': { patch: '[]\n' } })
    const bundleDir = join(anchor, '..', 'node_modules', 'bundle-a')
    const bundleManifest = JSON.parse(readFileSync(join(bundleDir, 'package.json'), 'utf8')) as Record<string, unknown>
    bundleManifest.exports = {
      '.': './index.js',
      './feature': './feature.js',
      './legacy/': './legacy/',
      './types': { types: './feature.d.ts' },
    }
    writeFileSync(join(bundleDir, 'package.json'), JSON.stringify(bundleManifest))
    writeFileSync(join(bundleDir, 'feature.js'), 'export const feature = "proxied"\n')
    const home = tmp()
    Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
    try {
      await healProfilesModuleFallback({ installAnchor: anchor, home })
      const fallback = join(home, 'profiles', 'node_modules')
      const proxy = join(fallback, 'bundle-a')
      expect(lstatSync(proxy).isDirectory()).toBe(true)
      const proxyManifest = JSON.parse(readFileSync(join(proxy, 'package.json'), 'utf8')) as {
        version: unknown
        exports: unknown
        qilin: { moduleFallback: { targets: Record<string, unknown> } }
      }
      expect(proxyManifest).toMatchObject({
        version: '0.0.0',
        exports: { '.': './entry-0.js', './feature': './entry-1.js' },
      })
      expect(proxyManifest.qilin.moduleFallback.targets['.']).toEqual(expect.stringContaining('/bundle-a/index.js'))
      await expect(import(join(proxy, 'entry-0.js'))).resolves.toMatchObject({ packageName: 'bundle-a' })
      await expect(import(join(proxy, 'entry-1.js'))).resolves.toMatchObject({ feature: 'proxied' })
      await healProfilesModuleFallback({ installAnchor: anchor, home })
    } finally {
      delete (process as NodeJS.Process & { pkg?: unknown }).pkg
    }
  })

  it('resolves import-only exports from each package installation', async () => {
    const anchor = stageInstallation({
      'bundle-a': { patch: '[]\n', deps: { 'nested-esm': '0.0.0' } },
    })
    const bundleDir = join(anchor, '..', 'node_modules', 'bundle-a')
    const bundleManifest = JSON.parse(readFileSync(join(bundleDir, 'package.json'), 'utf8')) as Record<string, unknown>
    bundleManifest.exports = { '.': { import: './index.js' } }
    writeFileSync(join(bundleDir, 'package.json'), JSON.stringify(bundleManifest))
    const nestedDir = join(bundleDir, 'node_modules', 'nested-esm')
    mkdirSync(nestedDir, { recursive: true })
    writeFileSync(join(nestedDir, 'package.json'), JSON.stringify({
      name: 'nested-esm',
      version: '0.0.0',
      type: 'module',
      exports: { import: './index.js' },
    }))
    writeFileSync(join(nestedDir, 'index.js'), 'export const nested = "proxied"\n')
    const home = tmp()
    Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
    try {
      await healProfilesModuleFallback({ installAnchor: anchor, home })
      const fallback = join(home, 'profiles', 'node_modules')
      await expect(import(join(fallback, 'bundle-a', 'entry-0.js'))).resolves.toMatchObject({ packageName: 'bundle-a' })
      await expect(import(join(fallback, 'nested-esm', 'entry-0.js'))).resolves.toMatchObject({ nested: 'proxied' })
    } finally {
      delete (process as NodeJS.Process & { pkg?: unknown }).pkg
    }
  })

  it('resolves explicit condition targets without filesystem package lookup', async () => {
    const anchor = stageInstallation({ 'bundle-a': { patch: '[]\n' } })
    const bundleDir = join(anchor, '..', 'node_modules', 'bundle-a')
    const manifest = JSON.parse(readFileSync(join(bundleDir, 'package.json'), 'utf8')) as Record<string, unknown>
    manifest.exports = {
      '.': { import: './index.js', require: './index.cjs' },
      './mini': { types: './mini/index.d.ts', import: './mini/index.js', require: './mini/index.cjs' },
      './web': { types: './dist/web/web.d.ts', import: './dist/web/index.mjs', default: './dist/web/index.mjs' },
    }
    writeFileSync(join(bundleDir, 'package.json'), JSON.stringify(manifest))
    mkdirSync(join(bundleDir, 'mini'))
    writeFileSync(join(bundleDir, 'mini', 'index.js'), 'export const mini = true\n')
    mkdirSync(join(bundleDir, 'dist', 'web'), { recursive: true })
    writeFileSync(join(bundleDir, 'dist', 'web', 'index.mjs'), 'export const web = true\n')
    Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
    try {
      const home = tmp()
      await healProfilesModuleFallback({ installAnchor: anchor, home })
      const proxy = join(home, 'profiles', 'node_modules', 'bundle-a')
      await expect(import(join(proxy, 'entry-1.js'))).resolves.toMatchObject({ mini: true })
      await expect(import(join(proxy, 'entry-2.js'))).resolves.toMatchObject({ web: true })
    } finally {
      delete (process as NodeJS.Process & { pkg?: unknown }).pkg
    }
  })

  it('preserves the installation path while resolving packaged exports', async () => {
    const anchor = stageInstallation({})
    const appDir = join(anchor, '..')
    const physical = tmp()
    writeFileSync(join(physical, 'package.json'), JSON.stringify({
      name: 'linked-esm',
      version: '0.0.0',
      type: 'module',
      exports: { import: './index.js' },
    }))
    writeFileSync(join(physical, 'index.js'), 'export const linked = true\n')
    symlinkSync(physical, join(appDir, 'node_modules', 'linked-esm'), 'junction')
    const appManifest = JSON.parse(readFileSync(anchor, 'utf8')) as { dependencies: Record<string, string> }
    appManifest.dependencies['linked-esm'] = '0.0.0'
    writeFileSync(anchor, JSON.stringify(appManifest))
    Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
    try {
      const home = tmp()
      await healProfilesModuleFallback({ installAnchor: anchor, home })
      const proxyManifest = JSON.parse(readFileSync(
        join(home, 'profiles', 'node_modules', 'linked-esm', 'package.json'),
        'utf8',
      )) as { qilin: { moduleFallback: { targets: Record<string, string> } } }
      expect(proxyManifest.qilin.moduleFallback.targets['.']).toContain('/app/node_modules/linked-esm/index.js')
    } finally {
      delete (process as NodeJS.Process & { pkg?: unknown }).pkg
    }
  })

  it('uses the legacy index fallback when a package has no exports or main', async () => {
    const anchor = stageInstallation({ 'bundle-a': { patch: '[]\n' } })
    const bundleDir = join(anchor, '..', 'node_modules', 'bundle-a')
    const manifest = JSON.parse(readFileSync(join(bundleDir, 'package.json'), 'utf8')) as Record<string, unknown>
    delete manifest.main
    writeFileSync(join(bundleDir, 'package.json'), JSON.stringify(manifest))
    Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
    try {
      const home = tmp()
      await healProfilesModuleFallback({ installAnchor: anchor, home })
      await expect(import(join(home, 'profiles', 'node_modules', 'bundle-a', 'entry-0.js')))
        .resolves.toMatchObject({ packageName: 'bundle-a' })
    } finally {
      delete (process as NodeJS.Process & { pkg?: unknown }).pkg
    }
  })

  it('uses Node legacy resolution for an extensionless main entry', async () => {
    const anchor = stageInstallation({ 'bundle-a': { patch: '[]\n' } })
    const bundleDir = join(anchor, '..', 'node_modules', 'bundle-a')
    const manifest = JSON.parse(readFileSync(join(bundleDir, 'package.json'), 'utf8')) as Record<string, unknown>
    manifest.main = './index'
    writeFileSync(join(bundleDir, 'package.json'), JSON.stringify(manifest))
    Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
    try {
      const home = tmp()
      await healProfilesModuleFallback({ installAnchor: anchor, home })
      await expect(import(join(home, 'profiles', 'node_modules', 'bundle-a', 'entry-0.js')))
        .resolves.toMatchObject({ packageName: 'bundle-a' })
    } finally {
      delete (process as NodeJS.Process & { pkg?: unknown }).pkg
    }
  })

  it('skips executable-only and declaration-only packages without import entries', async () => {
    for (const marker of ['bin', 'types', 'typings']) {
      const anchor = stageInstallation({ 'bundle-a': { patch: '[]\n' } })
      const manifest = JSON.parse(readFileSync(anchor, 'utf8')) as Record<string, unknown>
      delete manifest.main
      manifest[marker] = marker === 'bin' ? { qilin: './lib/bin.js' } : './index.d.ts'
      if (marker === 'types') manifest.main = ''
      writeFileSync(anchor, JSON.stringify(manifest))
      rmSync(join(anchor, '..', 'index.js'))
      Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
      try {
        const home = tmp()
        await healProfilesModuleFallback({ installAnchor: anchor, home })
        const fallback = join(home, 'profiles', 'node_modules')
        expect(existsSync(join(fallback, 'qilin-app'))).toBe(false)
        expect(existsSync(join(fallback, 'bundle-a', 'entry-0.js'))).toBe(true)
      } finally {
        delete (process as NodeJS.Process & { pkg?: unknown }).pkg
      }
    }
  })

  it('fails loud on a missing legacy main entry', async () => {
    const anchor = stageInstallation({ 'bundle-a': { patch: '[]\n' } })
    const bundleDir = join(anchor, '..', 'node_modules', 'bundle-a')
    const manifest = JSON.parse(readFileSync(join(bundleDir, 'package.json'), 'utf8')) as Record<string, unknown>
    delete manifest.main
    writeFileSync(join(bundleDir, 'package.json'), JSON.stringify(manifest))
    rmSync(join(bundleDir, 'index.js'))
    Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
    try {
      await expect(healProfilesModuleFallback({ installAnchor: anchor, home: tmp() })).rejects.toThrow('main entry is missing')
    } finally {
      delete (process as NodeJS.Process & { pkg?: unknown }).pkg
    }
  })

  it('omits unavailable ESM exports and rejects malformed export targets', async () => {
    for (const mode of ['missing', 'directory', 'absent-map', 'invalid', 'escape', 'null', 'null-subpath']) {
      const anchor = stageInstallation({ 'bundle-a': { patch: '[]\n' } })
      const bundleDir = join(anchor, '..', 'node_modules', 'bundle-a')
      const manifest = JSON.parse(readFileSync(join(bundleDir, 'package.json'), 'utf8')) as Record<string, unknown>
      const target = mode === 'missing' ? './missing.js'
        : mode === 'directory' ? './mini'
          : mode === 'escape' ? './../outside.js'
            : '../outside.js'
      manifest.exports = mode === 'absent-map' ? null
        : mode === 'null-subpath' ? { './bad': null }
          : { '.': mode === 'null' ? null : { import: target } }
      writeFileSync(join(bundleDir, 'package.json'), JSON.stringify(manifest))
      if (mode === 'directory') mkdirSync(join(bundleDir, 'mini'))
      Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
      try {
        const home = tmp()
        if (mode === 'missing' || mode === 'directory' || mode === 'absent-map') {
          await healProfilesModuleFallback({ installAnchor: anchor, home })
          expect(existsSync(join(home, 'profiles', 'node_modules', 'bundle-a'))).toBe(false)
        } else {
          await expect(healProfilesModuleFallback({ installAnchor: anchor, home })).rejects.toThrow(
            mode === 'null' || mode === 'null-subpath'
              ? 'cannot resolve ESM export bundle-a'
              : 'resolves outside its package',
          )
        }
      } finally {
        delete (process as NodeJS.Process & { pkg?: unknown }).pkg
      }
    }
  })

  it('requires a package version before writing a packaged proxy', async () => {
    const anchor = stageInstallation({ 'bundle-a': { patch: '[]\n' } })
    const bundleDir = join(anchor, '..', 'node_modules', 'bundle-a')
    const manifest = JSON.parse(readFileSync(join(bundleDir, 'package.json'), 'utf8')) as Record<string, unknown>
    manifest.version = ''
    writeFileSync(join(bundleDir, 'package.json'), JSON.stringify(manifest))
    Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
    try {
      await expect(healProfilesModuleFallback({ installAnchor: anchor, home: tmp() })).rejects.toThrow(
        'installed package bundle-a must declare a non-empty version',
      )
    } finally {
      delete (process as NodeJS.Process & { pkg?: unknown }).pkg
    }
  })

  it('replaces plain-node links and stale managed proxies in packaged mode', async () => {
    const anchor = stageInstallation({ 'bundle-a': { patch: '[]\n' } })
    const home = tmp()
    await healProfilesModuleFallback({ installAnchor: anchor, home })
    const proxy = join(home, 'profiles', 'node_modules', 'bundle-a')
    expect(lstatSync(proxy).isSymbolicLink()).toBe(true)

    Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
    try {
      await healProfilesModuleFallback({ installAnchor: anchor, home })
      expect(lstatSync(proxy).isDirectory()).toBe(true)
      const stale = JSON.parse(readFileSync(join(proxy, 'package.json'), 'utf8')) as {
        version: string
      }
      stale.version = 'stale'
      writeFileSync(join(proxy, 'package.json'), JSON.stringify(stale))
      await healProfilesModuleFallback({ installAnchor: anchor, home })
      expect(JSON.parse(readFileSync(join(proxy, 'package.json'), 'utf8'))).toMatchObject({
        version: '0.0.0',
      })
    } finally {
      delete (process as NodeJS.Process & { pkg?: unknown }).pkg
    }
  })

  it('replaces a managed packaged proxy with a plain-node symlink', async () => {
    const anchor = stageInstallation({ 'bundle-a': { patch: '[]\n' } })
    const home = tmp()
    const fallback = join(home, 'profiles', 'node_modules', 'bundle-a')
    Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
    try {
      await healProfilesModuleFallback({ installAnchor: anchor, home })
      expect(lstatSync(fallback).isDirectory()).toBe(true)
    } finally {
      delete (process as NodeJS.Process & { pkg?: unknown }).pkg
    }

    await healProfilesModuleFallback({ installAnchor: anchor, home })
    expect(lstatSync(fallback).isSymbolicLink()).toBe(true)
  })

  it('rejects foreign packaged fallback directories with valid or invalid metadata', async () => {
    const anchor = stageInstallation({ 'bundle-a': { patch: '[]\n' } })
    Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
    try {
      for (const metadata of ['{}', '{']) {
        const home = tmp()
        const proxy = join(home, 'profiles', 'node_modules', 'bundle-a')
        mkdirSync(proxy, { recursive: true })
        writeFileSync(join(proxy, 'package.json'), metadata)
        await expect(healProfilesModuleFallback({ installAnchor: anchor, home })).rejects.toThrow(
          'exists and is not a qilin-managed module proxy',
        )
      }
    } finally {
      delete (process as NodeJS.Process & { pkg?: unknown }).pkg
    }
  })
})

describe('bundle patch lists and linked roots', () => {
  it('keeps every declared patch path and concatenates their patches in order', () => {
    const anchor = stageInstallation({ 'multi-bundle': { patch: '- insert: [{ id: first, name: first }]\n' } })
    const bundleDir = join(anchor, '..', 'node_modules', 'multi-bundle')
    writeFileSync(join(bundleDir, 'second.patch.yml'), '- insert: [{ id: second, name: second }]\n')
    const manifestPath = join(bundleDir, 'package.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { qilin: { bundle: { patch: unknown } } }
    manifest.qilin.bundle.patch = ['./second.patch.yml', './cordis.patch.yml']
    writeFileSync(manifestPath, JSON.stringify(manifest))
    const dir = join(tmp(), 'managed', 'bundle-list')
    initProfile(dir, ['multi-bundle'])
    const profile = loadProfileDirectory('list app', dir, anchor)
    expect(profile.layers[0]?.patchPaths).toEqual([
      join(bundleDir, 'second.patch.yml'), join(bundleDir, 'cordis.patch.yml'),
    ])
    const inserted = profile.layers[0]?.patches.flatMap(patch => (patch.insert ?? []).map(row => row.id))
    expect(inserted).toEqual(['second', 'first'])
  })

  it('reports only the profile links whose real directory is outside the profiles tree', async () => {
    const anchor = stageInstallation({ 'linked-bundle': { patch: '[]\n' } })
    const home = tmp()
    const dir = resolveProfileDir('linked', home)
    initProfile(dir, ['linked-bundle'])
    const profile = loadProfileDirectory('linked app', dir, anchor)
    const outside = join(tmp(), 'outside-package')
    mkdirSync(outside, { recursive: true })
    const modules = join(dir, 'node_modules')
    mkdirSync(modules, { recursive: true })
    const linkType = process.platform === 'win32' ? 'junction' : 'dir'
    symlinkSync(outside, join(modules, 'outside'), linkType)
    symlinkSync(join(home, 'profiles', 'linked'), join(modules, 'inside'), linkType)
    const generation = await healProfilesModuleFallback({ installAnchor: anchor, profile, home })
    expect(generation.linkedRoots.map(root => root.name)).toEqual(['outside'])
    expect(generation.linkedRoots[0]?.realPath).toBe(realpathSync(outside))
  })

  it('treats an unmaterialized profiles tree and a vanished link as no linked roots', async () => {
    const anchor = stageInstallation({ 'linked-bundle': { patch: '[]\n' } })
    const profileDir = join(tmp(), 'profile')
    initProfile(profileDir, ['linked-bundle'])
    const profile = loadProfileDirectory('linked app', profileDir, anchor)
    const modules = join(profileDir, 'node_modules')
    mkdirSync(modules, { recursive: true })
    const linkType = process.platform === 'win32' ? 'junction' : 'dir'
    const outside = join(tmp(), 'outside-package')
    mkdirSync(outside, { recursive: true })
    symlinkSync(outside, join(modules, 'outside'), linkType)
    // A candidate whose target is gone is not a root.
    symlinkSync(join(outside, 'gone'), join(modules, 'vanished'), linkType)
    // Nothing materializes, so the profiles tree does not exist to canonicalize.
    const generation = await healProfilesModuleFallback({
      installAnchor: anchor, profile, home: tmp(), materialize: false,
    })
    expect(generation.linkedRoots.map(root => root.name)).toEqual(['outside'])
  })

  it('fails loud when the profiles tree or a linked candidate cannot be canonicalized', async () => {
    const anchor = stageInstallation({ 'linked-bundle': { patch: '[]\n' } })
    const profileDir = join(tmp(), 'profile')
    initProfile(profileDir, ['linked-bundle'])
    const profile = loadProfileDirectory('linked app', profileDir, anchor)
    const modules = join(profileDir, 'node_modules')
    mkdirSync(modules, { recursive: true })
    const looped = join(modules, 'looped')
    symlinkSync(looped, looped)

    // A profiles tree that is itself a link loop is not a missing tree.
    const looping = tmp()
    symlinkSync(join(looping, 'profiles'), join(looping, 'profiles'))
    await expect(healProfilesModuleFallback({ installAnchor: anchor, profile, home: looping, materialize: false }))
      .rejects.toThrow(/ELOOP|symbolic links/u)

    // Neither is a candidate that loops instead of resolving.
    await expect(healProfilesModuleFallback({ installAnchor: anchor, profile, home: tmp(), materialize: false }))
      .rejects.toThrow(/ELOOP|symbolic links/u)
  })
})

describe('skipped bundle reporting', () => {
  it('writes one line per skipped bundle', () => {
    const written: string[] = []
    const original = process.stderr.write.bind(process.stderr)
    process.stderr.write = (chunk: string | Uint8Array): boolean => {
      written.push(String(chunk))
      return true
    }
    try {
      reportSkippedBundles('demo', { skippedBundles: [
        { packageName: 'broken-bundle', reason: 'declares no qilin.bundle' },
        { packageName: 'other-bundle', reason: 'incompatible' },
      ] })
    } finally {
      process.stderr.write = original
    }
    expect(written).toHaveLength(2)
    expect(written[0]).toContain('demo: skipping profile bundle "broken-bundle"')
    expect(written[1]).toContain('other-bundle')
  })
})

describe('retired Computer Use profile rows', () => {
  it('rewrites a saved ui-cua row package name to the shipped package', () => {
    const anchor = stageInstallation({ base: { patch: '[]\n' } })
    const home = tmp()
    const dir = resolveProfileDir('qilin', home)
    mkdirSync(dir, { recursive: true })
    writeProfileManifest(dir, { name: 'qilin-profile-qilin', qilin: { profile: { bundles: ['base'] } } })
    const patchPath = join(dir, PROFILE_PATCH_FILENAME)
    writeFileSync(patchPath, '- id: ui-cua\n  name: "@qilin-agent/ui-cua"\n  config:\n    enabled: true\n')
    const profile = loadProfileDirectory('t', dir, anchor)
    expect(readFileSync(patchPath, 'utf8')).toContain('name: "@qilin-agent/cua"')
    expect(profile.patches[0]).toMatchObject({ id: 'ui-cua', name: '@qilin-agent/cua' })
  })
})

describe('bundle patch helpers', () => {
  it('reads a single path and a list, and resolves them against the package directory', () => {
    expect(bundlePatchFiles({ qilin: { bundle: { patch: 'a.yml' } } })).toEqual(['a.yml'])
    expect(bundlePatchFiles({ dsh: { bundle: { patch: ['a.yml', 'b.yml'] } } })).toEqual(['a.yml', 'b.yml'])
    expect(bundlePatchFiles({ qilin: { bundle: {} } })).toEqual([])
    expect(bundlePatchPaths('/pkg', { qilin: { bundle: { patch: ['a.yml', 'b.yml'] } } }))
      .toEqual([join('/pkg', 'a.yml'), join('/pkg', 'b.yml')])
    expect(() => bundlePatchFiles({ qilin: { bundle: { patch: [7] } } })).toThrow('must be a file path or a list')
  })
})
