/** Chromium acceptance of the shipped Web profile's actual Client plugin and module registries. */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FiberState } from '@qilin-agent/kylin'
import { Context, type Component, type ComponentRegistry } from '@qilin-agent/kylin'
import type { ClientModuleLoader, ClientModuleLoaderTarget } from '@qilin-agent/client-modules/client'
import { chromium } from 'playwright'
import { expect, it } from 'vitest'
import { withDefaultWeb } from '../../cli/tests/profiles/web/tests/default-web-process.ts'
import { newEnglishPage } from './support.ts'

interface ClientObservation {
  ctx?: Context
  modules?: ClientModuleLoader
}

async function readClientRoster() {
  const observation = Reflect.get(globalThis, '__qilinIsolationObservation') as ClientObservation
  const { ctx, modules } = observation
  if (ctx === undefined || modules === undefined) throw new Error('Real Client registry was not observed')
  await ctx.loader.await()
  const components = ctx[Symbol.for('cordis.components') as typeof Context.components]
  const callbacks = new Map<object, string[]>()
  for (const [id, record] of modules.loadCache) {
    if (typeof record.exports !== 'object' || record.exports === null) continue
    for (const value of Object.values(record.exports)) {
      if (typeof value !== 'function' && (typeof value !== 'object' || value === null)) continue
      const callback = components.resolve(value as Component)
      if (callback !== undefined) callbacks.set(callback, [...callbacks.get(callback) ?? [], id])
    }
  }
  return {
    entries: [...ctx.loader.entries()].map(entry => ({ name: entry.options.name, state: entry.fiber?.state })),
    plugins: [...components.values()].flatMap(runtime => [...runtime.fibers].map(fiber => ({
      name: runtime.name ?? runtime.callback.name,
      owner: fiber.entry?.options.name,
      state: fiber.state,
      modules: callbacks.get(runtime.callback) ?? [],
    }))),
    modules: [...modules.loadCache].flatMap(([id, record]) => [id, ...record.edges]),
  }
}

function experimentalClientReferences(roster: Awaited<ReturnType<typeof readClientRoster>>): string[] {
  return [
    ...roster.entries.map(entry => entry.name),
    ...roster.plugins.flatMap(plugin => [plugin.owner ?? '', ...plugin.modules]),
    ...roster.modules,
  ].filter(name => name.startsWith('@qilin-agent/experimental-'))
}

it('activates the actual default Client registry without experimental packages', async (test) => {
  // The shipped composition gates the application behind a local account, so a
  // fresh world serves the landing page instead of the application document.
  // This scenario drives the Client registry, not sign-in: the gate is off, as
  // in every other ordinary Web scenario (see the scaffold's own accounts row).
  const patchDirectory = await mkdtemp(join(tmpdir(), 'qilin-default-isolation-'))
  const patchPath = join(patchDirectory, 'accounts-off.patch.yml')
  await writeFile(patchPath, '- id: accounts\n  config:\n    enabled: false\n')
  test.onTestFinished(() => rm(patchDirectory, { recursive: true, force: true }))
  await withDefaultWeb(test, async ({ url, request }) => {
    const browser = await chromium.launch({ timeout: test.task.timeout })
    test.onTestFinished(async () => { await browser.close() })
    try {
      const page = await newEnglishPage(browser)
      page.setDefaultTimeout(test.task.timeout)
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      await page.addInitScript(() => {
        const observation: ClientObservation = {}
        Reflect.set(globalThis, '__qilinIsolationObservation', observation)
        Object.defineProperty(globalThis, '__ModuleLoader__', {
          configurable: true,
          set(target: ClientModuleLoaderTarget) {
            Object.defineProperty(globalThis, '__ModuleLoader__', { configurable: true, writable: true, value: target })
            const create = target.create.bind(target)
            target.create = function (options) {
              const cordis = options.staticModules['@qilin-agent/kylin'] as { ComponentRegistry: typeof ComponentRegistry }
              const prototype = cordis.ComponentRegistry.prototype
              // eslint-disable-next-line @typescript-eslint/unbound-method -- apply() preserves the runtime registry receiver.
              const use = prototype.use
              // Capture the first real root and immediately restore the registry method.
              prototype.use = function (...args: Parameters<ComponentRegistry['use']>) {
                prototype.use = use
                observation.ctx = this.ctx[Context.root]
                return use.apply(this, args)
              }
              const modules = create(options)
              observation.modules = modules
              return modules
            }
          },
        })
      })
      const navigation = await page.goto(url)
      expect(navigation?.status()).toBe(200)
      await page.getByRole('tree', { name: 'Sessions' }).waitFor({ state: 'visible' })
      const roster = await page.evaluate(readClientRoster)
      const host = await request('roster')
      expect(roster.entries.map(entry => entry.name).sort()).toEqual(host.client.entries.map(entry => entry.id).sort())
      expect(roster.entries.every(entry => entry.state === FiberState.ACTIVE)).toBe(true)
      expect(roster.plugins.length).toBeGreaterThan(roster.entries.length)
      expect(roster.plugins.some(plugin => plugin.modules.includes('@qilin-agent/client-ui-layout'))).toBe(true)
      expect(experimentalClientReferences(roster)).toEqual([])
      const contaminatedHost = await request('mount-experimental-entry')
      const experimentalName = '@qilin-agent/client-ui-agent-team'
      expect(contaminatedHost.client.entries.map(entry => entry.id)).toContain(experimentalName)
      await page.reload()
      await expect.poll(async () => {
        const current = await page.evaluate(readClientRoster)
        return current.entries.some(entry => entry.name === experimentalName && entry.state === FiberState.ACTIVE)
      }, { timeout: test.task.timeout }).toBe(true)
      const contaminated = await page.evaluate(readClientRoster)
      expect(contaminated.plugins.some(plugin => plugin.modules.includes(experimentalName)
        && plugin.state === FiberState.ACTIVE)).toBe(true)
      expect(experimentalClientReferences(contaminated)).toContain(experimentalName)
      expect(errors).toEqual([])
    } finally {
      await browser.close()
    }
  }, { patches: [patchPath] })
})
