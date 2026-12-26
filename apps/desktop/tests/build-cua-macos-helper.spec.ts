import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import {
  buildCuaMacOSHelper, cuaMacOSHelperBuildPlan, cuaMacOSHelperComposed, cuaMacOSHelperLayout,
  notarizeCuaMacOSHelper, readCuaHelperRecord, verifyCuaMacOSHelper, writeCuaHelperRecord,
} from '../scripts/build-cua-macos-helper.ts'

vi.mock('node:child_process', async importOriginal => ({ ...await importOriginal<typeof import('node:child_process')>(), execFileSync: vi.fn() }))

const roots: string[] = []
function root(): string {
  const path = mkdtempSync(join(tmpdir(), 'desktop-cua-helper-'))
  roots.push(path)
  return path
}
const generation = 'a'.repeat(64)
const application = 'DSH Computer Use.app'
const identity = { signingIdentity: 'Example (TEAMID1234)', teamId: 'TEAMID1234' }

/** Stage an installed provider with no published helper. */
function provider(path: string, version = '1.0.0'): ReturnType<typeof cuaMacOSHelperLayout> {
  const layout = cuaMacOSHelperLayout(path, 'arm64')
  mkdirSync(join(layout.plugin, 'native'), { recursive: true })
  writeFileSync(join(layout.plugin, 'package.json'), JSON.stringify({ version }))
  return layout
}

/** Stage the checkout provider directory whose version matches the installed one. */
function checkout(): string {
  const path = root()
  writeFileSync(join(path, 'package.json'), JSON.stringify({ version: '1.0.0' }))
  return path
}

/** Stage a published helper generation the way the build script leaves it. */
function publishHelper(path: string): string {
  const layout = cuaMacOSHelperLayout(path, 'arm64')
  const executable = join(layout.directory, generation, application, 'Contents/MacOS/dsh-cua-native')
  mkdirSync(dirname(executable), { recursive: true })
  writeFileSync(executable, Buffer.from('cffaedfe00000000', 'hex'))
  chmodSync(executable, 0o755)
  writeFileSync(join(layout.directory, 'current.json'), `${JSON.stringify({ bundle: generation })}\n`)
  return executable
}

afterEach(() => {
  vi.resetAllMocks()
  for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true })
})

it('places the helper receipt and application generations under the installed provider', () => {
  expect(cuaMacOSHelperLayout('/runtime', 'arm64')).toEqual({
    plugin: '/runtime/node_modules/@qilin-agent/cua-macos',
    directory: '/runtime/node_modules/@qilin-agent/cua-macos/native/bin/darwin-arm64',
  })
  expect(cuaMacOSHelperLayout('/runtime', 'x64').directory).toBe('/runtime/node_modules/@qilin-agent/cua-macos/native/bin/darwin-x64')
})

it('builds the release variant into the runtime with the release certificate and its keychain', () => {
  const layout = cuaMacOSHelperLayout('/runtime', 'arm64')
  expect(cuaMacOSHelperBuildPlan(layout, 'arm64', '/scratch', { ...identity, keychain: '/signing/keychain' }, '/checkout/cua-macos')).toEqual({
    cwd: '/checkout/cua-macos',
    argv: [
      'python3', '/checkout/cua-macos/native/build_app.py',
      '--arch', 'arm64', '--variant', 'release',
      '--identity', identity.signingIdentity,
      '--output-directory', layout.directory,
      '--scratch-path', '/scratch',
      '--keychain', '/signing/keychain',
    ],
  })
})

it('falls back to an ad-hoc signature without a certificate and maps x64 to the build architecture', () => {
  const layout = cuaMacOSHelperLayout('/runtime', 'x64')
  const argv = cuaMacOSHelperBuildPlan(layout, 'x64', '/scratch', undefined, '/checkout/cua-macos').argv
  expect(argv).toContain('x86_64')
  expect(argv[argv.indexOf('--identity') + 1]).toBe('-')
  expect(argv).not.toContain('--keychain')
})

it('publishes nothing for a runtime that composes no macOS provider', async () => {
  const path = root()
  expect(cuaMacOSHelperComposed(path)).toBe(false)
  await expect(buildCuaMacOSHelper(path, { platform: 'darwin', arch: 'arm64' }, identity, checkout())).resolves.toBeUndefined()
  expect(execFileSync).not.toHaveBeenCalled()
})

it('builds the helper from matching checkout sources, publishes into the runtime, and keeps scratch outside it', async () => {
  const path = root()
  const layout = provider(path)
  const sources = checkout()
  vi.mocked(execFileSync).mockImplementation(() => {
    publishHelper(path)
    return ''
  })
  await expect(buildCuaMacOSHelper(path, { platform: 'darwin', arch: 'arm64' }, identity, sources))
    .resolves.toBe(join(layout.directory, generation, application))
  const [command, argv, options] = vi.mocked(execFileSync).mock.calls[0]! as unknown as [string, string[], { cwd: string }]
  expect(command).toBe('/usr/bin/xcrun')
  expect(argv.slice(0, 3)).toEqual(['python3', join(sources, 'native', 'build_app.py'), '--arch'])
  expect(argv[argv.indexOf('--output-directory') + 1]).toBe(layout.directory)
  const scratch = argv[argv.indexOf('--scratch-path') + 1] ?? ''
  expect(scratch).toMatch(/qilin-cua-helper-/u)
  expect(scratch.startsWith(tmpdir())).toBe(true)
  expect(options.cwd).toBe(sources)
})

it('refuses checkout sources whose version differs from the installed provider', async () => {
  const path = root()
  provider(path, '2.0.0')
  await expect(buildCuaMacOSHelper(path, { platform: 'darwin', arch: 'arm64' }, identity, checkout()))
    .rejects.toThrow('differ from the installed provider')
  expect(execFileSync).not.toHaveBeenCalled()
})

it('names the provider directory when the build leaves no helper application', async () => {
  const path = root()
  const layout = provider(path)
  await expect(buildCuaMacOSHelper(path, { platform: 'darwin', arch: 'arm64' }, identity, checkout())).rejects.toThrow(layout.directory)
})

it('verifies the published generation and its executable', async () => {
  const executable = publishHelper(root())
  const layout = cuaMacOSHelperLayout(dirname(executable).split('/node_modules/')[0]!, 'arm64')
  await expect(verifyCuaMacOSHelper(layout)).resolves.toBe(executable)
  chmodSync(executable, 0o644)
  await expect(verifyCuaMacOSHelper(layout)).rejects.toThrow()
})

it('hands the published helper from runtime preparation to notarization through the run directory', () => {
  const path = root()
  expect(readCuaHelperRecord(path)).toBeUndefined()
  expect(readCuaHelperRecord(undefined)).toBeUndefined()
  writeCuaHelperRecord(undefined, '/skipped/Helper.app')
  writeCuaHelperRecord(path, '/runtime/Helper.app')
  expect(readCuaHelperRecord(path)).toBe('/runtime/Helper.app')
  writeFileSync(join(path, 'cua-macos-helper.json'), '{}\n')
  expect(() => readCuaHelperRecord(path)).toThrow('cua-macos-helper.json')
})

it('submits the published helper for notarization and verifies the stapled ticket', async () => {
  const submit = vi.fn(async () => {})
  const verify = vi.fn()
  const credentials = { appleId: 'developer@example.com', appleIdPassword: 'app-specific', teamId: identity.teamId }
  await notarizeCuaMacOSHelper('/runtime/Helper.app', identity, credentials, submit, verify)
  expect(submit).toHaveBeenCalledExactlyOnceWith({ appPath: '/runtime/Helper.app', ...credentials })
  expect(verify).toHaveBeenCalledExactlyOnceWith('/runtime/Helper.app', identity)
})

it('leaves the signed helper untouched when notarization is skipped', async () => {
  const submit = vi.fn(async () => {})
  const verify = vi.fn()
  await notarizeCuaMacOSHelper('/runtime/Helper.app', identity, undefined, submit, verify)
  expect(submit).not.toHaveBeenCalled()
  expect(verify).not.toHaveBeenCalled()
})
