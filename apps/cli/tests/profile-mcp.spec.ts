/** MCP resource ownership across the resolved shipped profile templates. */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { composeEntries, loadProfile, PROFILE_TEMPLATES } from '@qilin-agent/app-boot'

const installAnchor = fileURLToPath(new URL('../package.json', import.meta.url))
const resourcePackage = '@qilin-agent/mcp-resources'
/** The profile that serves MCP to an external harness: it runs no model turn, so it mounts no MCP consumer. */
const SERVER_PROFILE = 'cua-mcp'

describe('shipped MCP resource composition', () => {
  it.each(Object.keys(PROFILE_TEMPLATES).filter(name => name !== SERVER_PROFILE))('%s carries one shared resource consumer without a server', (name) => {
    const home = mkdtempSync(join(tmpdir(), 'qilin-profile-mcp-'))
    try {
      const profile = loadProfile('qilin', name, installAnchor, home)
      const warnings: string[] = []
      const rows = composeEntries([
        ...profile.layers.map(layer => layer.patches),
        profile.patches,
      ], message => warnings.push(message))

      expect(rows.filter(row => row.name === resourcePackage)).toEqual([
        { id: 'mcp-resources', name: resourcePackage },
      ])
      expect(rows.filter(row => row.name === '@qilin-agent/mcp-client')).toEqual([])
      expect(warnings).toEqual([])

      const owners = profile.layers.filter((layer) => {
        const manifest = JSON.parse(readFileSync(join(layer.packageDir, 'package.json'), 'utf8')) as {
          dependencies?: Record<string, string>
        }
        return manifest.dependencies?.[resourcePackage] !== undefined
      })
      expect(owners.map(owner => owner.packageName)).toEqual([
        name === 'sdk-minimal' ? '@qilin-agent/sdk-minimal' : '@qilin-agent/base',
      ])
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  it('cua-mcp composes its server alone, without a resource consumer or a client', () => {
    const home = mkdtempSync(join(tmpdir(), 'qilin-profile-mcp-'))
    try {
      const profile = loadProfile('qilin', SERVER_PROFILE, installAnchor, home)
      const warnings: string[] = []
      const rows = composeEntries([
        ...profile.layers.map(layer => layer.patches),
        profile.patches,
      ], message => warnings.push(message))

      expect(profile.layers.map(layer => layer.packageName)).toEqual(['@qilin-agent/cua-mcp'])
      expect(profile.skippedBundles).toEqual([])
      expect(rows.filter(row => row.name === '@qilin-agent/cua-mcp').map(row => row.id)).toEqual(['cua-mcp'])
      expect(rows.filter(row => row.name === resourcePackage || row.name === '@qilin-agent/mcp-client')).toEqual([])
      const ids = rows.flatMap(row => typeof row.id === 'string' ? [row.id] : [])
      expect(ids).toHaveLength(new Set(ids).size)
      expect(warnings).toEqual([])
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
