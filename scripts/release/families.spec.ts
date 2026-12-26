/** Release family discovery, publish order, tag naming, and the bump judgements. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { officialClientBuildEnvironment, writeClientBuildRecord } from '../client-build-environment.ts'
import { ON_DEMAND_BUNDLES } from '../../packages/boot/app-boot/src/official-bundles.ts'
import { QilinFamily, releaseFamily, type ReleaseMember } from './families.ts'
import { compareVersions, nextVendorVersion, planShared, reachesPayload } from './bump.ts'

/**
 * A release member standing in for a manifest on disk.
 * @param directory - repository-relative package directory.
 * @param name - package name.
 * @param manifest - manifest fields the subject reads.
 * @returns The member.
 */
function member(directory: string, name: string, manifest: Record<string, unknown> = {}): ReleaseMember {
  return { directory, name, version: '0.0.1', manifest }
}

const roots: string[] = []

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

function buildFixture(environment: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'qilin-release-build-'))
  roots.push(root)
  write(join(root, 'package.json'), `${JSON.stringify({ version: environment.QILIN_CLIENT_VERSION ?? '0.0.1' })}\n`)
  write(join(root, 'apps/web/dist/index.html'), '<main></main>')
  write(join(root, 'packages/client/example/lib/client.js'), 'module.exports = {}\n')
  writeClientBuildRecord(root, environment)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

describe('release families', () => {
  it('publishes all current experimental packages', () => {
    const members = releaseFamily('qilin').members(resolve(import.meta.dirname, '../..'))

    expect(members
      .filter(member => member.directory.startsWith('packages/experimental/'))
      .map(member => member.name)).toEqual([
      '@qilin-agent/experimental-api-speech-to-text',
      '@qilin-agent/experimental-auto-review',
      '@qilin-agent/experimental-badge-skill-bundle',
      '@qilin-agent/experimental-browser-use-chrome-devtools-mcp',
      '@qilin-agent/experimental-browser-use-playwright-mcp',
      '@qilin-agent/experimental-browser-use-runtime',
      '@qilin-agent/experimental-browser-use-stagehand-native',
      '@qilin-agent/experimental-claude-code-mods',
      '@qilin-agent/experimental-client-ui-claude-code-mods',
      '@qilin-agent/experimental-client-ui-connectors',
      '@qilin-agent/experimental-client-ui-cot-translation',
      '@qilin-agent/experimental-client-ui-forge',
      '@qilin-agent/experimental-client-ui-office-frame-forwarding',
      '@qilin-agent/experimental-client-ui-read-aloud',
      '@qilin-agent/experimental-client-ui-voice-input',
      '@qilin-agent/experimental-coding-runtime-python',
      '@qilin-agent/experimental-computer-use-cua-driver-mcp',
      '@qilin-agent/experimental-computer-use-cua-driver-native',
      '@qilin-agent/experimental-cot-translation-bundle',
      '@qilin-agent/experimental-deepseek-chat-import',
      '@qilin-agent/experimental-forge-bundle',
      '@qilin-agent/experimental-forge-github',
      '@qilin-agent/experimental-forge-session',
      '@qilin-agent/experimental-forge',
      '@qilin-agent/experimental-hook-protocol',
      '@qilin-agent/experimental-hooks-claude-code',
      '@qilin-agent/experimental-hooks-codex',
      '@qilin-agent/experimental-office-frame-forwarding-bundle',
      '@qilin-agent/experimental-plugin-market-bundle',
      '@qilin-agent/experimental-ralph-bundle',
      '@qilin-agent/experimental-read-aloud-bundle',
      '@qilin-agent/experimental-read-aloud',
      '@qilin-agent/experimental-schedule-bundle',
      '@qilin-agent/experimental-session-auto-resume',
      '@qilin-agent/experimental-session-search',
      '@qilin-agent/experimental-session-title-all-prompts-llm',
      '@qilin-agent/experimental-session-titles-bundle',
      '@qilin-agent/experimental-skill-badge',
      '@qilin-agent/experimental-speech-to-text-sensevoice',
      '@qilin-agent/experimental-speech-to-text',
      '@qilin-agent/experimental-terminal-bundle',
      '@qilin-agent/experimental-text-to-speech-deepseek',
      '@qilin-agent/experimental-text-to-speech',
      '@qilin-agent/experimental-timeline',
      '@qilin-agent/experimental-tool-ralph',
      '@qilin-agent/experimental-tool-session-query',
      '@qilin-agent/experimental-tool-terminal',
      '@qilin-agent/experimental-tool-worktree',
      '@qilin-agent/experimental-translator',
      '@qilin-agent/experimental-voice-input-bundle',
      '@qilin-agent/experimental-webhook-github',
      '@qilin-agent/experimental-webhook',
      '@qilin-agent/experimental-webworker-packer',
      '@qilin-agent/experimental-webworker-runtime',
      '@qilin-agent/experimental-worktree',
    ])
  })

  it('excludes private applications from the publish set', () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-release-private-'))
    roots.push(root)
    write(join(root, 'apps/public/package.json'), '{"name":"@qilin-agent/public","version":"0.0.1"}\n')
    write(join(root, 'apps/private/package.json'), '{"name":"@qilin-agent/private","version":"0.0.1","private":true}\n')

    expect(releaseFamily('qilin').members(root).map(entry => entry.name)).toEqual(['@qilin-agent/public'])
  })

  it('publishes every rescoped vendored package', () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-release-vendor-'))
    roots.push(root)
    write(join(root, 'vendor/cordis/package.json'), '{"name":"@qilin-agent/kylin","version":"4.0.2"}\n')
    write(join(root, 'vendor/cosmokit/package.json'), '{"name":"@qilin-agent/cosmokit","version":"1.8.3"}\n')
    write(join(root, 'vendor/schemastery/package.json'), '{"name":"@qilin-agent/schemastery","version":"3.18.2"}\n')

    expect(releaseFamily('vendor').members(root).map(entry => entry.name))
      .toEqual(['@qilin-agent/kylin', '@qilin-agent/cosmokit', '@qilin-agent/schemastery'])
  })

  it('rejects a vendored package that is not rescoped', () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-release-vendor-foreign-'))
    roots.push(root)
    write(join(root, 'vendor/foreign/package.json'), '{"name":"@other/foreign","version":"1.0.0"}\n')

    expect(() => releaseFamily('vendor').members(root)).toThrow(/must name a @qilin-agent package/)
  })

  it('rejects a foreign-scope member of the qilin family', () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-release-foreign-'))
    roots.push(root)
    write(join(root, 'packages/core/foreign/package.json'), '{"name":"@other/foreign","version":"0.0.1"}\n')

    expect(() => releaseFamily('qilin').members(root)).toThrow(/must name a @qilin-agent package/)
  })

  it('publishes unlisted experimental packages while retaining private exclusions', () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-release-experimental-'))
    roots.push(root)
    write(join(root, 'packages/experimental/prototype/package.json'), JSON.stringify({
      name: '@qilin-agent/experimental-prototype',
      version: '0.0.1',
      publishConfig: { access: 'public' },
    }))
    write(join(root, 'packages/experimental/private-prototype/package.json'), JSON.stringify({
      name: '@qilin-agent/experimental-private-prototype',
      version: '0.0.1',
      private: true,
    }))

    expect(releaseFamily('qilin').members(root).map(entry => entry.name)).toEqual([
      '@qilin-agent/experimental-prototype',
    ])
  })

  it('bumps private qilin workspaces without adding release tags', () => {
    const root = mkdtempSync(join(tmpdir(), 'qilin-release-version-'))
    roots.push(root)
    write(join(root, 'package.json'), '{"version":"0.0.1"}\n')
    write(join(root, 'apps/web/package.json'), '{"version":"0.0.1","private":true}\n')
    write(join(root, 'packages/experimental/prototype/package.json'), '{"version":"0.0.1","private":true}\n')
    write(join(root, 'packages/core/unselected/package.json'), '{"version":"0.0.1"}\n')

    const qilin = releaseFamily('qilin')
    const published = member('packages/core/published', '@qilin-agent/published')
    const { planned } = planShared(qilin, root, [published], '0.0.2')

    expect(planned.map(entry => ({ path: entry.manifestPath, tag: entry.tag }))).toEqual([
      { path: 'package.json', tag: undefined },
      { path: 'packages/core/published/package.json', tag: 'v0.0.2' },
      { path: 'apps/web/package.json', tag: undefined },
      { path: 'packages/experimental/prototype/package.json', tag: undefined },
    ])
  })

  it.each(['0.0.2-alpha.1', '0.0.2-canary.1', '0.0.2-rc.1'])(
    'accepts the explicit qilin prerelease version %s',
    (version) => {
      const root = mkdtempSync(join(tmpdir(), 'qilin-release-prerelease-'))
      roots.push(root)
      write(join(root, 'package.json'), '{"version":"0.0.1"}\n')

      const qilin = releaseFamily('qilin')
      const published = member('packages/core/published', '@qilin-agent/published')
      const plan = planShared(qilin, root, [published], version)

      expect(plan.version).toBe(version)
      expect(plan.planned[1]?.tag).toBe(`v${version}`)
    },
  )

  it('names one tag for the whole qilin family and one per vendored package', () => {
    const qilin = releaseFamily('qilin')
    const vendor = releaseFamily('vendor')
    const cli = member('apps/cli', '@qilin-agent/cli')
    const cordis = { ...member('vendor/cordis', '@qilin-agent/kylin'), version: '4.0.1' }

    expect(qilin.tagFor(cli)).toBe('v0.0.1')
    expect(vendor.tagFor(cordis)).toBe('vendor-cordis-v4.0.1')
    // The prefix is constructed, not recovered from a tag: a version with a
    // hyphen would defeat any suffix-stripping.
    expect(vendor.tagPrefixFor({ ...cordis, version: '4.0.0-rc.7' })).toBe('vendor-cordis-v')
    expect(vendor.tagFor({ ...cordis, version: '4.0.0-rc.7' })).toBe('vendor-cordis-v4.0.0-rc.7')
  })

  it('assigns alpha and canary dist-tags only to qilin releases', () => {
    const qilin = releaseFamily('qilin')
    const vendor = releaseFamily('vendor')

    expect(qilin.distTagForVersion('0.0.2-alpha.1')).toBe('alpha')
    expect(qilin.distTagForVersion('0.0.2-canary.1')).toBe('canary')
    expect(qilin.distTagForVersion('0.0.2-rc.1')).toBe('next')
    expect(qilin.distTagForVersion('0.0.2')).toBeUndefined()
    expect(vendor.distTagForVersion('4.0.1-alpha.1')).toBe('next')
    expect(vendor.distTagForVersion('4.0.1-canary.1')).toBe('next')
  })

  it('rejects a family whose members disagree on the shared version', () => {
    const qilin = releaseFamily('qilin')
    const members = [member('apps/cli', '@qilin-agent/cli'), { ...member('apps/web', '@qilin-agent/web-frontend'), version: '0.0.2' }]

    expect(() => { qilin.verifyVersions(members) }).toThrow(/must share one version/)
    expect(() => { qilin.verifyVersions([members[0]!]) }).not.toThrow()
  })

  it('accepts independent vendored versions and rejects an unpublishable one', () => {
    const vendor = releaseFamily('vendor')
    const members = [
      { ...member('vendor/cordis', '@qilin-agent/kylin'), version: '4.0.1' },
      { ...member('vendor/cosmokit', '@qilin-agent/cosmokit'), version: '1.8.2' },
    ]

    expect(() => { vendor.verifyVersions(members) }).not.toThrow()
    expect(() => { vendor.verifyVersions([{ ...members[0]!, version: 'latest' }]) }).toThrow(/unpublishable version/)
  })

  it('requires a current official client build only for qilin artifacts', () => {
    const qilin = releaseFamily('qilin')
    const vendor = releaseFamily('vendor')
    const officialEnvironment = officialClientBuildEnvironment(resolve(import.meta.dirname, '../..'))
    vi.stubEnv('QILIN_CLIENT_COMMIT_HASH', officialEnvironment.QILIN_CLIENT_COMMIT_HASH)
    const official = buildFixture(officialEnvironment)
    const defaultBuild = buildFixture({})
    const missing = join(defaultBuild, 'missing')
    write(join(missing, 'package.json'), `${JSON.stringify({ version: officialEnvironment.QILIN_CLIENT_VERSION })}\n`)

    expect(() => { qilin.verifyBuildArtifacts(official) }).not.toThrow()
    expect(() => { qilin.verifyBuildArtifacts(defaultBuild) }).toThrow(/QILIN_CLIENT_TITLE/)
    expect(() => { qilin.verifyBuildArtifacts(missing) }).toThrow(/record.*missing/)
    expect(() => { vendor.verifyBuildArtifacts(missing) }).not.toThrow()

    write(join(official, 'packages/client/example/lib/client.js'), 'module.exports = { changed: true }\n')
    expect(() => { qilin.verifyBuildArtifacts(official) }).toThrow(/artifacts differ/)
  })

  it('publishes a dependency before its consumer, and orders ties by name', () => {
    const qilin = releaseFamily('qilin')
    const members = [
      member('packages/a/consumer', '@qilin-agent/consumer', { dependencies: { '@qilin-agent/library': 'workspace:^' } }),
      member('packages/a/library', '@qilin-agent/library'),
      member('packages/a/zebra', '@qilin-agent/zebra'),
    ]

    expect(qilin.publishOrder(members).order.map(entry => entry.name)).toEqual([
      '@qilin-agent/library',
      '@qilin-agent/consumer',
      '@qilin-agent/zebra',
    ])
  })

  it('publishes on-demand catalog members before the CLI without adding installed dependencies', () => {
    // The shipping advertisement list is empty, so coverage supplies one: the
    // ordering rule must hold whenever a release advertises a provider.
    const qilin = new QilinFamily(['@qilin-agent/advertised-provider'])
    const cli = member('apps/cli', '@qilin-agent/cli')
    const provider = member('packages/subagent/advertised-provider', '@qilin-agent/advertised-provider')
    const plan = qilin.publishOrder([cli, provider])

    expect(plan.order.map(entry => entry.name)).toEqual(['@qilin-agent/advertised-provider', cli.name])
    expect(cli.manifest).toEqual({})
    expect(plan.droppedPeerEdges).toEqual([])
  })

  it('rejects an advertised on-demand provider missing from the public release family', () => {
    expect(() => new QilinFamily(['@qilin-agent/absent-provider'])
      .publishOrder([member('apps/cli', '@qilin-agent/cli')]))
      .toThrow('Official catalog prerequisite')
  })

  it('publishes each advertised on-demand provider before the installation', () => {
    expect(ON_DEMAND_BUNDLES).toEqual([
    ])
    const cli = member('apps/cli', '@qilin-agent/cli')
    const providers = ON_DEMAND_BUNDLES.map(name => member(name.replace('@qilin-agent/', 'packages/subagent/'), name))
    expect(releaseFamily('qilin').publishOrder([cli, ...providers]).order.map(entry => entry.name))
      .toEqual([...ON_DEMAND_BUNDLES, '@qilin-agent/cli'])
  })

  it('reports a runtime dependency cycle instead of emitting an arbitrary order', () => {
    const qilin = releaseFamily('qilin')
    const members = [
      member('packages/a/left', '@qilin-agent/left', { dependencies: { '@qilin-agent/right': 'workspace:^' } }),
      member('packages/a/right', '@qilin-agent/right', { dependencies: { '@qilin-agent/left': 'workspace:^' } }),
    ]

    expect(() => { qilin.publishOrder(members) }).toThrow(/dependency cycle/)
  })

  it('publishes a peer before its consumer', () => {
    const qilin = releaseFamily('qilin')
    const members = [
      member('packages/a/consumer', '@qilin-agent/consumer', { peerDependencies: { '@qilin-agent/zebra': 'workspace:^' } }),
      member('packages/a/zebra', '@qilin-agent/zebra'),
    ]

    // Name order alone would place the consumer first; the peer edge moves it.
    expect(qilin.publishOrder(members).order.map(entry => entry.name)).toEqual([
      '@qilin-agent/zebra',
      '@qilin-agent/consumer',
    ])
  })

  it('orders around a peer cycle rather than refusing to publish, and reports the edge it dropped', () => {
    const qilin = releaseFamily('qilin')
    const members = [
      member('packages/a/left', '@qilin-agent/left', { peerDependencies: { '@qilin-agent/right': 'workspace:^' } }),
      member('packages/a/right', '@qilin-agent/right', { peerDependencies: { '@qilin-agent/left': 'workspace:^' } }),
    ]

    // Sibling packages declare each other as peers, and npm treats an unmet peer
    // as a warning, so this pair has to publish rather than fail the release.
    const plan = qilin.publishOrder(members)
    expect(plan.order.map(entry => entry.name)).toEqual([
      '@qilin-agent/right',
      '@qilin-agent/left',
    ])
    // One of the two edges has to give, and which one it is belongs in the log.
    expect(plan.droppedPeerEdges).toEqual([
      { consumer: '@qilin-agent/right', peer: '@qilin-agent/left' },
    ])
  })

  it('honours an install edge even when a peer cycle surrounds it', () => {
    const qilin = releaseFamily('qilin')
    const members = [
      member('packages/a/base', '@qilin-agent/base', { peerDependencies: { '@qilin-agent/consumer': 'workspace:^' } }),
      member('packages/a/consumer', '@qilin-agent/consumer', {
        dependencies: { '@qilin-agent/base': 'workspace:^' },
        peerDependencies: { '@qilin-agent/base': 'workspace:^' },
      }),
    ]

    // The install edge is absolute: base publishes first, and the peer edge that
    // would reverse it is the one dropped.
    const plan = qilin.publishOrder(members)
    expect(plan.order.map(entry => entry.name)).toEqual([
      '@qilin-agent/base',
      '@qilin-agent/consumer',
    ])
    expect(plan.droppedPeerEdges).toEqual([
      { consumer: '@qilin-agent/base', peer: '@qilin-agent/consumer' },
    ])
  })

  it('refuses an order that would publish a consumer before a dependency it installs', () => {
    const qilin = releaseFamily('qilin')
    const members = [
      member('packages/a/alpha', '@qilin-agent/alpha', { peerDependencies: { '@qilin-agent/bravo': 'workspace:^' } }),
      member('packages/a/bravo', '@qilin-agent/bravo', { peerDependencies: { '@qilin-agent/charlie': 'workspace:^' } }),
      member('packages/a/charlie', '@qilin-agent/charlie', { dependencies: { '@qilin-agent/alpha': 'workspace:^' } }),
    ]

    // A cycle of two peer edges closed by one install edge: dropping a peer edge
    // would order this, and the traversal drops the install edge instead. That
    // order would publish charlie before the alpha it installs, so it is refused
    // here rather than published.
    expect(() => { qilin.publishOrder(members) }).toThrow(/no publish order honours @qilin-agent\/charlie -> @qilin-agent\/alpha/)
  })

  it('ignores devDependencies when ordering', () => {
    const qilin = releaseFamily('qilin')
    const members = [
      member('packages/a/alpha', '@qilin-agent/alpha', { devDependencies: { '@qilin-agent/zebra': 'workspace:^' } }),
      member('packages/a/zebra', '@qilin-agent/zebra'),
    ]

    // A dev dependency is absent from the published package, so it must not move
    // the consumer behind it.
    expect(qilin.publishOrder(members).order.map(entry => entry.name)).toEqual([
      '@qilin-agent/alpha',
      '@qilin-agent/zebra',
    ])
  })

  it('applies the harness payload policy to qilin and keeps upstream payloads for vendored packages', () => {
    const qilin = releaseFamily('qilin')
    const vendor = releaseFamily('vendor')
    const harness = member('packages/a/library', '@qilin-agent/library')
    const vendored = member('vendor/cordis', '@qilin-agent/kylin')

    expect(() => { qilin.validatePayload(harness, ['package/lib/index.js', 'package/src/index.ts']) })
      .toThrow(/publishes source file/)
    expect(() => { vendor.validatePayload(vendored, ['package/lib/index.js', 'package/src/index.ts']) }).not.toThrow()
    expect(() => { vendor.validatePayload(vendored, []) }).toThrow(/empty tarball/)
  })

  it('drives the installed entry only for the family that publishes one', () => {
    expect(releaseFamily('qilin').installedEntry).toEqual({ packageName: '@qilin-agent/cli', binPath: 'lib/bin.js' })
    expect(releaseFamily('vendor').installedEntry).toBeUndefined()
  })

  it('rejects an unknown family identifier', () => {
    expect(() => { releaseFamily('native') }).toThrow(/unknown release family/)
  })
})

describe('vendored version baseline', () => {
  it('drops an upstream prerelease segment and increments the patch', () => {
    expect(nextVendorVersion('4.0.0-rc.7', undefined)).toBe('4.0.1')
    expect(nextVendorVersion('1.0.0-rc.5', undefined)).toBe('1.0.1')
    expect(nextVendorVersion('1.8.1', undefined)).toBe('1.8.2')
  })

  it('increments from the last published version when a re-sync restored a lower one', () => {
    // Upstream moved rc.7 -> rc.8 after this repository published 4.0.1;
    // incrementing the manifest alone would name 4.0.1 a second time.
    expect(nextVendorVersion('4.0.0-rc.8', '4.0.1')).toBe('4.0.2')
    expect(nextVendorVersion('4.1.0', '4.0.1')).toBe('4.1.1')
  })

  it('appends a rehearsal prerelease without consuming its release numbers', () => {
    // A rehearsal burns 4.0.1-rc.1 and leaves 4.0.1 free, so the stable release
    // that follows takes those same numbers instead of skipping to 4.0.2.
    expect(nextVendorVersion('4.0.0-rc.7', undefined, 'rc.1')).toBe('4.0.1-rc.1')
    expect(nextVendorVersion('4.0.0-rc.7', '4.0.1-rc.1', 'rc.2')).toBe('4.0.1-rc.2')
    expect(nextVendorVersion('4.0.0-rc.7', '4.0.1-rc.1')).toBe('4.0.1')
    expect(nextVendorVersion('4.0.0-rc.7', '4.0.1')).toBe('4.0.2')
  })
})

describe('version precedence', () => {
  it('orders alpha, canary, and release-candidate versions by semver precedence', () => {
    expect(compareVersions('4.0.1-alpha.1', '4.0.1-canary.1')).toBeLessThan(0)
    expect(compareVersions('4.0.1-canary.1', '4.0.1-rc.1')).toBeLessThan(0)
    expect(compareVersions('4.0.1-rc.1', '4.0.1')).toBeLessThan(0)
  })

  it('ranks a release above the prerelease it follows', () => {
    // git --sort=v:refname disagrees, placing 4.0.1-rc.1 above 4.0.1, which is
    // why the newest published version is chosen here rather than by git.
    expect(compareVersions('4.0.1', '4.0.1-rc.1')).toBeGreaterThan(0)
    expect(compareVersions('4.0.1-rc.1', '4.0.1')).toBeLessThan(0)
  })

  it('compares numeric prerelease fields numerically', () => {
    expect(compareVersions('4.0.1-rc.10', '4.0.1-rc.1')).toBeGreaterThan(0)
    expect(compareVersions('4.0.1-rc.2', '4.0.1-rc.10')).toBeLessThan(0)
  })

  it('ranks a numeric field below an alphanumeric one, and a shorter list below a longer', () => {
    expect(compareVersions('4.0.1-1', '4.0.1-alpha')).toBeLessThan(0)
    expect(compareVersions('4.0.1-rc', '4.0.1-rc.1')).toBeLessThan(0)
    expect(compareVersions('4.0.2', '4.0.1')).toBeGreaterThan(0)
    expect(compareVersions('4.0.1-rc.1', '4.0.1-rc.1')).toBe(0)
  })
})

describe('payload change judgement', () => {
  const sourceShipping = member('vendor/cosmokit', '@qilin-agent/cosmokit', {
    files: ['lib/index.js', 'lib/types/**/*.d.ts', 'src'],
  })
  const buildOutputOnly = member('vendor/cordis', '@qilin-agent/kylin', {
    files: ['lib/index.js', 'lib/types/**/*.d.ts', 'bin.js'],
  })

  it('counts the manifest and the files npm always publishes', () => {
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/package.json')).toBe(true)
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/README.md')).toBe(true)
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/src/index.ts')).toBe(true)
  })

  it('counts build inputs for a package whose payload is build output', () => {
    // cordis publishes lib/ only, and lib/ is not tracked: without this, a real
    // source change reads as "nothing changed" and the next publish fails on a
    // version whose bytes moved.
    expect(reachesPayload(buildOutputOnly, 'vendor/cordis/src/context.ts')).toBe(true)
    expect(reachesPayload(buildOutputOnly, 'vendor/cordis/tsconfig.json')).toBe(true)
  })

  it('ignores paths no tarball carries', () => {
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/tests/unit.spec.ts')).toBe(false)
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/CHANGELOG.md')).toBe(false)
    // The README pattern is deliberately loose: over-reporting a change costs one
    // unnecessary patch bump, while under-reporting fails the next publish on a
    // version whose bytes moved.
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/README.i18n.yaml')).toBe(true)
    expect(reachesPayload(member('packages/a/library', '@qilin-agent/library', { files: ['lib/index.js'] }),
      'packages/a/library/tests/library.spec.ts')).toBe(false)
  })
})
