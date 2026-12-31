/**
 * The headless bundle's substance is its patch file: the `qilin.bundle.patch`
 * manifest field must name a real, parseable patch list, and the one-shot
 * profile must keep the interactive credential store disabled.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseEntryYaml } from '@qilin-agent/kylin-plugin-include'

describe('qilin-headless bundle', () => {
  it('declares a parseable patch list through the qilin.bundle.patch manifest field', () => {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const manifest = JSON.parse(
      readFileSync(resolve(root, 'package.json'), 'utf8'),
    ) as {
      dependencies?: Record<string, string>
      qilin?: { bundle?: { patch?: string } }
    }
    expect(manifest.qilin?.bundle?.patch).toBe('./cordis.patch.yml')
    const parsed = parseEntryYaml(readFileSync(resolve(root, manifest.qilin!.bundle!.patch!), 'utf8'))
    expect(Array.isArray(parsed)).toBe(true)
    const rows = parsed as { id?: string; disabled?: boolean; insert?: { id?: string }[] }[]
    // One-shot jobs never read the interactive credential store: the
    // adapters fall back to the environment and .env files.
    expect(rows.find(row => row.id === 'credentials')?.disabled).toBe(true)
    expect(rows.find(row => row.id === 'hmr')?.disabled).toBe(true)
    const inserted = rows.flatMap(row => row.insert ?? []).map(row => row.id)
    expect(inserted).toContain('headless-runner')
  })

  it('ships a native tool overlay that switches the tools row off the default run_code presentation', () => {
    const overlay = fileURLToPath(new URL('../../../../apps/cli/config/examples/native.patch.yml', import.meta.url))
    const parsed = parseEntryYaml(readFileSync(overlay, 'utf8')) as { id?: string; config?: { mode?: string } }[]
    expect(parsed).toEqual([{ id: 'tools', config: { mode: 'native' } }])
  })
})
