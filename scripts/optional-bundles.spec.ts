/** Every bundle the installation ships switched off composes over the shipped Web layers and carries display metadata. */

import { globSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadOverlayPatches } from '../packages/boot/app-boot/src/index.ts'
import { readPluginMeta } from '../packages/boot/app-boot/src/package-meta.ts'
import { OPTIONAL_BUNDLES, composeEntries } from '../packages/boot/app-boot/src/profile.ts'

const root = resolve(import.meta.dirname, '..')

interface Manifest {
  name: string
  dependencies?: Record<string, string>
  qilin?: { bundle?: { patch?: string } }
}

const bundles = new Map(globSync('packages/*/*/package.json', { cwd: root }).map((path) => {
  const manifest = JSON.parse(readFileSync(resolve(root, path), 'utf8')) as Manifest
  return [manifest.name, { dir: dirname(resolve(root, path)), manifest }]
}))

function bundle(name: string): { dir: string; patches: ReturnType<typeof loadOverlayPatches> } {
  const entry = bundles.get(name)
  const patch = entry?.manifest.qilin?.bundle?.patch
  if (entry === undefined || patch === undefined) throw new Error(`${name} is not a workspace bundle`)
  return { dir: entry.dir, patches: loadOverlayPatches('test', resolve(entry.dir, patch)) }
}

/** Top-level rows and group children, since an id-targeted patch may reach a nested runtime-group row. */
function flatRows(entries: ReturnType<typeof composeEntries>): ReturnType<typeof composeEntries> {
  return entries.flatMap(entry => entry.group && Array.isArray(entry.config)
    ? [entry, ...flatRows(entry.config as typeof entries)]
    : [entry])
}

describe('optional bundles', () => {
  const shipped = ['@qilin-agent/base', '@qilin-agent/web-app'].map(name => bundle(name).patches)

  it('ships at least one bundle switched off', () => {
    expect(OPTIONAL_BUNDLES.length).toBeGreaterThan(0)
  })

  it.each(OPTIONAL_BUNDLES)('%s composes over the Web profile without a skipped patch', (name) => {
    const { patches } = bundle(name)
    const warnings: string[] = []
    const composed = composeEntries([...shipped, patches], message => warnings.push(message))
    const ids = new Set(composed.map(entry => entry.id))
    expect(warnings).toEqual([])
    // Inserted rows carry stable ids at the profile root, so a later profile patch can configure or disable them.
    for (const row of patches.flatMap(patch => patch.insert ?? [])) {
      expect(typeof row.id).toBe('string')
      expect(ids.has(row.id)).toBe(true)
    }
    // One top-level row per id: a duplicate declaration leaves the Loader with the last one, silently
    // replacing the layer that declared the id first.
    const topLevelIds = composed.flatMap(entry => typeof entry.id === 'string' ? [entry.id] : [])
    expect(topLevelIds).toHaveLength(new Set(topLevelIds).size)
    // An id-targeted patch reaches a row another layer inserted: the id resolves to exactly one top-level
    // row, and the override keeps the package the shipped layer declared on it.
    const shippedComposed = composeEntries([...shipped])
    for (const patch of patches) {
      if (patch.insert !== undefined || typeof patch.id !== 'string') continue
      const matches = flatRows(composed).filter(entry => entry.id === patch.id)
      expect(matches).toHaveLength(1)
      expect(matches[0]?.name).toBe(flatRows(shippedComposed).find(entry => entry.id === patch.id)?.name)
    }
  })

  it('ships the three Schedule rows in the Web composition itself', () => {
    // The automation surface is always on: its rows belong to the default bundle,
    // and the former optional bundle is retired rather than re-adding them.
    const scheduleRows = (entries: ReturnType<typeof composeEntries>) =>
      entries.filter(entry => ['time-context', 'schedule', 'ui-schedule'].includes(entry.id))
    expect(scheduleRows(composeEntries(shipped))).toEqual([
      { id: 'time-context', name: '@qilin-agent/time-context' },
      { id: 'schedule', name: '@qilin-agent/schedule' },
      { id: 'ui-schedule', name: '@qilin-agent/client-ui-schedule' },
    ])
  })

  it.each(OPTIONAL_BUNDLES)('%s resolves a title, description, and icon in both shipped languages', (name) => {
    const meta = readPluginMeta(name, pathToFileURL(`${bundle(name).dir}/package.json`).href)
    expect(meta?.error).toBeUndefined()
    for (const field of [meta?.title, meta?.description]) {
      expect(typeof field).toBe('object')
      for (const language of ['en', 'zh']) expect((field as Record<string, string>)[language]).toMatch(/\S/)
    }
    expect(meta?.icon).toMatch(/^data:image\//)
  })

  it.each(['@qilin-agent/kylin-images-bundle', '@qilin-agent/animations-bundle'])('%s declares every inserted package as a dependency', (name) => {
    const entry = bundles.get(name)
    expect(entry).toBeDefined()
    const rowNames = bundle(name).patches.flatMap(patch => patch.insert ?? [])
      .map(row => row.name)
      .filter((rowName): rowName is string => typeof rowName === 'string')
    expect(rowNames.length).toBeGreaterThan(0)
    for (const rowName of rowNames) expect(entry?.manifest.dependencies?.[rowName]).toBeTypeOf('string')
  })
})
