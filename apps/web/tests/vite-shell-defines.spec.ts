// The browser shell bundles the vendored Loader, whose Node branches read
// process globals. The Vite config must substitute every one of them; a
// missing platform replacement makes every client plugin import throw
// `ReferenceError: process is not defined` at boot.
import { expect, it } from 'vitest'

it('substitutes the Node globals read by the browser-bundled vendored Loader', async () => {
  const viteConfigPath = '../vite.config.ts'
  const viteModule: unknown = await import(viteConfigPath)
  if (typeof viteModule !== 'object' || viteModule === null) {
    throw new TypeError('web Vite config module must be an object')
  }
  const viteConfig: unknown = Reflect.get(viteModule, 'default')
  if (typeof viteConfig !== 'object' || viteConfig === null) {
    throw new TypeError('web Vite config must be an object')
  }
  expect(Reflect.get(viteConfig, 'define')).toMatchObject({
    'process.versions.node': '"0.0.0"',
    'process.execArgv': '[]',
    'process.platform': '"browser"',
    'process.env.CORDIS_SHARED': 'undefined',
  })
})
