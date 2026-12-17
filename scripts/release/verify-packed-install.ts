/**
 * Install packed tarballs into a throwaway consumer outside the repository and
 * drive the installed executable with plain Node.
 *
 * Every tarball the installed tree needs comes from `--from`, so the only
 * registry traffic is for external dependencies. That matters beyond hermetic
 * verification: the harness packages declare the vendored framework as a peer,
 * those packages live in another release sequence, and this job must not depend
 * on the registry already carrying versions that match — one pull request may
 * bump both families before either publishes — so a qilin verification passes the
 * vendored family's pack output too, while publishing only its own
 * ([rationale](../../.agents/notes/implemented/process/2026-08-10-npm-release-sequences.md)).
 *
 * What this proves is that `files` selected a complete payload, that the
 * published dependency ranges resolve, and that the installed executable boots
 * its Web surface and answers HTTP. A workspace link or a stale `lib/` in the
 * checkout cannot stand in for a missing file here.
 */

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { releaseFamily } from './families.ts'
import { verifyInstalledWebSurface } from './installed-web-surface.ts'
import { capture, isEntry } from './process.ts'
import { packedManifest } from './tarball.ts'
import { acceptsNpmPlatform } from '../npm-platform.ts'
import { verifyInstalledProductIsolation } from './installed-product-isolation.ts'

/**
 * Environment for the installed artifact: no host Node hooks, no host DeepSeek
 * Harness home, and no ambient npm user agent that would confuse npm.
 * @param consumerRoot - the throwaway consumer directory.
 * @returns The child environment.
 */
function consumerEnvironment(consumerRoot: string): NodeJS.ProcessEnv {
  const environment = { ...process.env }
  delete environment.npm_config_user_agent
  delete environment.NPM_CONFIG_USER_AGENT
  delete environment.NODE_OPTIONS
  delete environment.NODE_PATH
  environment.QILIN_HOME = resolve(consumerRoot, '.qilin')
  environment.QILIN_AGENTS_HOME = resolve(consumerRoot, '.agents')
  environment.QILIN_TELEMETRY_DISABLED = '1'
  return environment
}

/**
 * Every packed tarball in the given directories, as `file:` dependency entries.
 *
 * The directories are read by their contents rather than a pack order file: a
 * directory here can hold tarballs packed only to satisfy a cross-sequence
 * dependency, which no release order describes.
 * @param directories - absolute directories holding packed tarballs.
 * @returns Package name to tarball file URL, and the version each carries.
 */
function packedDependencies(directories: readonly string[]): Map<string, { url: string; version: string; compatible: boolean }> {
  const dependencies = new Map<string, { url: string; version: string; compatible: boolean }>()
  for (const directory of directories) {
    const tarballs = readdirSync(directory).filter(name => name.endsWith('.tgz')).sort()
    if (tarballs.length === 0) throw new Error(`${directory} holds no packed tarball`)
    for (const filename of tarballs) {
      const tarball = join(directory, filename)
      const manifest = packedManifest(tarball)
      const name = manifest.name, version = manifest.version
      if (typeof name !== 'string' || typeof version !== 'string') throw new Error(`${tarball} manifest lacks name/version`)
      const compatible = acceptsNpmPlatform(manifest.os, process.platform) && acceptsNpmPlatform(manifest.cpu, process.arch)
      dependencies.set(name, { url: pathToFileURL(tarball).href, version, compatible })
    }
  }
  return dependencies
}

/**
 * The `node-addon-require-builtin` manifest fields that name its per-platform
 * binary package.
 */
interface NativeEntryManifest {
  readonly name: string
  readonly optionalDependencies: Record<string, string>
}

/**
 * Name the per-platform binary package an installed `node-addon-require-builtin`
 * declares for one platform suffix.
 * @param manifest - the installed entry package's manifest.
 * @param suffix - platform suffix as `node-addon-native-custom-loader` computes
 * it, e.g. `linux-x64-gnu` or `darwin-arm64`.
 * @returns the platform package's name and the version to install.
 * @throws when the entry publishes no binary package for the suffix, because
 * the boot path load-requires the binding and no fallback exists in a packed
 * install.
 */
export function nativeEntryPlatformPackage(
  manifest: NativeEntryManifest,
  suffix: string,
): { packageName: string; version: string } {
  const packageName = `${manifest.name}-${suffix}`
  const version = manifest.optionalDependencies[packageName]
  if (version === undefined) {
    throw new Error(
      `${manifest.name} declares no platform package ${packageName} for this host, so the installed entry cannot load its native binding`,
    )
  }
  return { packageName, version }
}

/**
 * Install the `node-addon-require-builtin` platform binary package the boot
 * path load-requires.
 *
 * The addon's binding ships only through per-platform npm packages declared as
 * optional dependencies — the standard Node-API distribution, with no local
 * build in a packed install — while `--omit=optional` above exists to keep the
 * Landlock family's genuinely optional binaries out. A tree without the addon
 * (the vendor family installs none) skips this step.
 * @param consumerRoot - the throwaway consumer directory.
 * @param environment - the child environment used for the install.
 */
function installNativeEntryPlatformPackage(consumerRoot: string, environment: NodeJS.ProcessEnv): void {
  const manifestPath = join(consumerRoot, 'node_modules', 'node-addon-require-builtin', 'package.json')
  if (!existsSync(manifestPath)) return
  // The suffix comes from the loader installed beside the entry, so this picks
  // the same platform package the boot path will resolve — including its
  // glibc/musl distinction.
  const suffix = capture(process.execPath,
    ['--eval', "console.log(require('node-addon-native-custom-loader').platformPackageSuffix())"],
    { cwd: consumerRoot, env: environment })
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as NativeEntryManifest
  const { packageName, version } = nativeEntryPlatformPackage(manifest, suffix)
  console.log(`release verify-packed-install: adding ${packageName}@${version} for the boot path's native binding`)
  capture('npm',
    ['install', '--no-audit', '--no-fund', '--package-lock=false', '--omit=optional', '--no-save', `${packageName}@${version}`],
    { cwd: consumerRoot, env: environment })
}

/** Install every tarball under `--from` and drive the `--family` entry. */
async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { family: { type: 'string' }, from: { type: 'string', multiple: true } },
    allowPositionals: false,
  })
  if (values.family === undefined || values.from === undefined || values.from.length === 0) {
    throw new Error('usage: verify-packed-install.ts --family <qilin|vendor> --from <packed directory> [--from ...]')
  }

  const family = releaseFamily(values.family)
  const entry = family.installedEntry
  if (entry === undefined) {
    console.log(`release verify-packed-install: family ${family.id} publishes no executable, nothing to drive`)
    return
  }

  const root = process.cwd()
  const packed = packedDependencies(values.from.map(directory => resolve(root, directory)))
  const expected = packed.get(entry.packageName)
  if (expected === undefined) throw new Error(`${entry.packageName} is not among the packed tarballs`)

  const consumerRoot = mkdtempSync(join(tmpdir(), `qilin-packed-${family.id}-`))
  try {
    writeFileSync(join(consumerRoot, 'package.json'), `${JSON.stringify({
      name: `qilin-packed-install-${family.id}`,
      version: '0.0.0',
      private: true,
      dependencies: Object.fromEntries([...packed].filter(([, entryPacked]) => entryPacked.compatible)
        .map(([name, entryPacked]) => [name, entryPacked.url])),
      // Keep foreign-platform metadata local without turning those tarballs into required installations.
      optionalDependencies: Object.fromEntries([...packed].filter(([, entryPacked]) => !entryPacked.compatible)
        .map(([name, entryPacked]) => [name, entryPacked.url])),
    }, null, 2)}\n`)

    const environment = consumerEnvironment(consumerRoot)
    console.log(`release verify-packed-install: installing ${String(packed.size)} tarball(s) into ${consumerRoot}`)
    // Optional dependencies are omitted: the Landlock platform packages behind
    // them need a musl toolchain and one build per architecture, and a consumer
    // that cannot install them must still start — which is what optional means
    // here. Their entry package is a plain dependency of qilin-sandbox-local, so
    // its tarball is supplied through --from. The require-builtin platform
    // package, whose binding the boot path load-requires, is restored right
    // after this install.
    // Native install scripts (koffi's cnoke build) are skipped: every package
    // that needs a native binding ships prebuilt per-platform binaries, and a
    // consumer running with --ignore-scripts must still start — which is the
    // contract this install proves.
    capture('npm', ['install', '--no-audit', '--no-fund', '--package-lock=false', '--omit=optional', '--ignore-scripts', '--loglevel=http'],
      { cwd: consumerRoot, env: environment })
    installNativeEntryPlatformPackage(consumerRoot, environment)

    const installedEntry = join(consumerRoot, 'node_modules', entry.packageName)
    const packageCount = verifyInstalledProductIsolation(installedEntry)
    console.log(`release verify-packed-install: ${String(packageCount)} default-product packages exclude experimental packages`)
    const bin = join(consumerRoot, 'node_modules', ...entry.packageName.split('/'), entry.binPath)
    const version = capture(process.execPath, [bin, '--version'], { cwd: consumerRoot, env: environment })
    if (version !== expected.version) {
      throw new Error(`installed ${entry.packageName} --version reported ${JSON.stringify(version)}, expected ${expected.version}`)
    }
    console.log(`release verify-packed-install: installed ${entry.packageName} reports ${version}`)

    // The published claim is one-click deployment, so the installed tree has to
    // serve the browser surface — not merely print a version. The product
    // profile is the one a bare `npx @qilin-agent/cli` boots.
    const surface = await verifyInstalledWebSurface({
      command: process.execPath,
      args: port => [bin, '--no-open', '--port', String(port)],
      cwd: consumerRoot,
      env: environment,
    })
    console.log(
      `release verify-packed-install: installed ${entry.packageName} serves ${surface.landingUrl} `
      + `and ${surface.appUrl}`,
    )
  } finally {
    rmSync(consumerRoot, { recursive: true, force: true })
  }
}

if (isEntry(import.meta.url)) await main()
