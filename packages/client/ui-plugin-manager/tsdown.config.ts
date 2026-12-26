import { readFile } from 'node:fs/promises'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, extname, join, resolve, resolve as resolvePath, sep } from 'node:path'
import type { UserConfig } from 'tsdown'
import { clientBundle } from '../tsdown.client.ts'

const bundle = clientBundle('@qilin-agent/client-ui-plugin-manager', ['lib/types/index.js'], { hostPhase: true })

interface OfficialPreviewEntry {
  readonly default?: true
  readonly zh?: true
}

/**
 * Scan workspace packages under `packages/<group>/<pkg>/docs/` for `preview.svg` and `preview.zh.svg` so official
 * bundles render their hero preview synchronously on first paint without a Host protocol change.
 * @param repoRoot - repository root containing `packages/`.
 * @returns the map of package name to the convention preview files it ships.
 */
function scanOfficialPreviews(repoRoot: string): Record<string, OfficialPreviewEntry> {
  const packagesDir = join(repoRoot, 'packages')
  const found: [string, OfficialPreviewEntry][] = []
  for (const group of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!group.isDirectory()) continue
    const groupDir = join(packagesDir, group.name)
    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const pkgDir = join(groupDir, entry.name)
      const manifestPath = join(pkgDir, 'package.json')
      if (!existsSync(manifestPath)) continue
      const hasDefault = existsSync(join(pkgDir, 'docs', 'preview.svg'))
      const hasZh = existsSync(join(pkgDir, 'docs', 'preview.zh.svg'))
      if (!hasDefault && !hasZh) continue
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { name?: unknown }
      if (typeof manifest.name !== 'string') continue
      found.push([manifest.name, { ...hasDefault ? { default: true } : {}, ...hasZh ? { zh: true } : {} }])
    }
  }
  found.sort(([a], [b]) => a.localeCompare(b))
  return Object.fromEntries(found)
}

/** Frozen map of official bundle preview files baked into the client bundle. */
const OFFICIAL_PREVIEWS_DEFINE = JSON.stringify(scanOfficialPreviews(resolve(import.meta.dirname, '../../..')))

/** The package's preview illustrations become base64 data URLs embedded in its own bundle. */
const IMAGE_MEDIA_TYPES = new Map([['.svg', 'image/svg+xml'], ['.png', 'image/png'], ['.webp', 'image/webp']])

/** Path segment separating a package's tsc output from the sources it was emitted from. */
const TYPES_MARKER = `${sep}lib${sep}types${sep}`

/**
 * Resolve an illustration against the sources it was emitted from: the client
 * entry may be the tsc output under `lib/types`, which carries no assets of its
 * own. The shared preset handles the same mapping for stylesheets.
 * @param source - relative import specifier as written in the source.
 * @param importer - absolute path of the importing module.
 * @returns the illustration on disk.
 */
function sourceAssetPath(source: string, importer: string): string {
  const emitted = resolvePath(dirname(importer), source)
  if (existsSync(emitted)) return emitted
  const boundary = emitted.indexOf(TYPES_MARKER)
  /* v8 ignore next -- an illustration always lives under the package sources */
  if (boundary < 0) return emitted
  return resolvePath(emitted.slice(0, boundary), 'src', emitted.slice(boundary + TYPES_MARKER.length))
}

/** Inline illustrations into the client bundle, so the artifact ships no unresolved asset request. */
const illustrationDataUrls: NonNullable<UserConfig['plugins']> = [{
  name: 'qilin-plugin-manager-illustrations',
  resolveId(source: string, importer: string | undefined) {
    if (importer === undefined || !IMAGE_MEDIA_TYPES.has(extname(source))) return null
    return sourceAssetPath(source, importer)
  },
  async load(this: { addWatchFile: (id: string) => void }, id: string) {
    const mediaType = IMAGE_MEDIA_TYPES.get(extname(id))
    if (mediaType === undefined) return null
    this.addWatchFile(id)
    const data = await readFile(id)
    return `export default ${JSON.stringify(`data:${mediaType};base64,${data.toString('base64')}`)};`
  },
}]

export default (options: Parameters<typeof bundle>[0]): UserConfig[] => bundle(options).map(config =>
  config.name?.endsWith('/client') === true
    ? { ...config, plugins: [config.plugins, illustrationDataUrls], define: { ...config.define, __QILIN_OFFICIAL_PREVIEWS__: OFFICIAL_PREVIEWS_DEFINE } }
    : { ...config, define: { ...config.define, __QILIN_OFFICIAL_PREVIEWS__: OFFICIAL_PREVIEWS_DEFINE } },
)
