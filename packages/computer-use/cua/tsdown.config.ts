import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, extname, resolve as resolvePath, sep } from 'node:path'
import type { UserConfig } from 'tsdown'
import { clientBundle } from '../../client/tsdown.client.ts'


/** Path segment separating a package's tsc output from the sources it was emitted from. */
const TYPES_MARKER = `${sep}lib${sep}types${sep}`
const IMAGE_MEDIA_TYPES = new Map([['.svg', 'image/svg+xml']])

/**
 * Resolve an illustration against the sources it was emitted from.
 * @param source - relative import specifier as written in the source.
 * @param importer - absolute path of the importing module.
 * @returns the illustration on disk.
 */
function sourceAssetPath(source: string, importer: string): string {
  const emitted = resolvePath(dirname(importer), source)
  if (existsSync(emitted)) return emitted
  const boundary = emitted.indexOf(TYPES_MARKER)
  if (boundary < 0) return emitted
  return resolvePath(emitted.slice(0, boundary), 'src', emitted.slice(boundary + TYPES_MARKER.length))
}

/** Inline SVG illustrations into the client bundle. */
const illustrationDataUrls: NonNullable<UserConfig['plugins']> = [{
  name: 'qilin-cua-illustrations',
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

const runtime: UserConfig[] = Object.entries({
  'runtime-group': 'lib/types/runtime-group.js',
  'remote-types': 'lib/types/remote-types.js', api: 'lib/types/api.js', bridge: 'lib/types/bridge.js',
  'native-client': 'lib/types/native-client.js', protocol: 'lib/types/protocol.js',
  config: 'lib/types/config.js', 'native-schema': 'lib/types/native-schema.js', 'native-build': 'lib/types/native-build.js', guidance: 'lib/types/guidance.js',
}).map(([name, path]) => ({
  entry: { [name]: path },
  outDir: 'lib', format: ['esm'], platform: 'node', target: 'es2024',
  fixedExtension: false, dts: false, clean: false,
}))

const bundle = clientBundle('@qilin-agent/cua', ['lib/types/index.js'], { hostPhase: true, companions: runtime })
export default (options: Parameters<typeof bundle>[0]): UserConfig[] => bundle(options).map(config =>
  config.name?.endsWith('/client') === true
    ? { ...config, plugins: [config.plugins, illustrationDataUrls] }
    : config,
)
