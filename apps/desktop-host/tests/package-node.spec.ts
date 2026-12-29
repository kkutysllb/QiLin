/** The Windows package manager runs under the bundled Node so pnpm's native binary gets a hidden console. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { packageManagerNode } from '../src/package-node.ts'

describe('packageManagerNode', () => {
  const roots: string[] = []
  afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

  function runtime(withNode: boolean): string {
    const root = mkdtempSync(join(tmpdir(), 'qilin-package-node-'))
    roots.push(root)
    if (withNode) {
      mkdirSync(join(root, 'dependencies', 'node', 'bin'), { recursive: true })
      writeFileSync(join(root, 'dependencies', 'node', 'bin', 'node.exe'), '')
    }
    return root
  }

  it('runs pnpm under the bundled Windows Node when the runtime carries one', () => {
    const root = runtime(true)
    expect(packageManagerNode(root, 'electron.exe', 'win32'))
      .toBe(join(root, 'dependencies', 'node', 'bin', 'node.exe'))
  })

  it('falls back to Electron when the bundled Node is missing', () => {
    expect(packageManagerNode(runtime(false), 'electron.exe', 'win32')).toBe('electron.exe')
  })

  it('keeps Electron on platforms that create no console windows', () => {
    const root = runtime(true)
    expect(packageManagerNode(root, 'electron', 'darwin')).toBe('electron')
    expect(packageManagerNode(root, 'electron', 'linux')).toBe('electron')
  })
})
