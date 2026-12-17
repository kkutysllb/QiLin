import { copyFileSync, mkdirSync } from 'node:fs'
import { clientBundle } from '../../client/tsdown.client.ts'

const bundle = clientBundle('@qilin-agent/cua-animations', ['lib/types/index.js'], { hostPhase: true })

/** Publish the pointer artwork under lib/assets as declared by the package exports. */
const assetsPlugin = {
  name: 'qilin-cua-animations-assets',
  buildEnd() {
    mkdirSync(new URL('./lib/assets/', import.meta.url), { recursive: true })
    copyFileSync(new URL('./src/client/assets/pointer.svg', import.meta.url), new URL('./lib/assets/pointer.svg', import.meta.url))
  },
}

export default (options: Parameters<typeof bundle>[0]) => bundle(options).map(config => ({
  ...config,
  plugins: [...(Array.isArray(config.plugins) ? config.plugins : []), assetsPlugin],
}))
