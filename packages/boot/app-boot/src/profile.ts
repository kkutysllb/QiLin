/**
 * Profile discovery, initialization, and patch-layer composition for the
 * `qilin --profile` launcher family.
 *
 * A profile is a directory under `$QILIN_HOME/profiles/<name>` holding a
 * `package.json` (out-of-tree plugin dependencies plus the profile manifest
 * `qilin.profile` with its ordered `bundles` list) and a `cordis.patch.yml`
 * (the user's own patch layer, applied after every bundle layer). Bundles are
 * npm packages whose manifest declares
 * `"qilin": { "bundle": { "patch": "./cordis.patch.yml" } }`; the tree is
 * composed by applying each bundle's patch list in `qilin.profile.bundles` order over
 * an empty entry list, then the profile's own patches, then any launcher
 * layers (`--patch` files and flag-derived patches).
 *
 * Module resolution is two-anchor by construction: a bundle name resolves
 * first from the qilin installation (the launcher's own package), then from the
 * profile directory. Pnpm-managed entries in the profile's `node_modules`
 * resolve first. Qilin-owned links add packages carried only by selected
 * bundles, while `$QILIN_HOME/profiles/node_modules` supplies the installation
 * dependency closure through Node's ordinary parent-walk. Plain Node uses
 * symlinks for that shared fallback; packaged executables use ESM proxies so
 * external plugins retain the installation's module instances.
 * @module @qilin-agent/app-boot/profile
 */

import { createRequire } from 'node:module'
import {
  existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync,
  symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { withFileLock } from '@qilin-agent/atomic-write'
import type { EntryOptions } from '@qilin-agent/kylin-plugin-loader'
import { applyEntryPatches, type PatchOptions } from '@qilin-agent/kylin-plugin-include'
import { resolveQilinHome } from '@qilin-agent/home-paths'
import { bundlePatchFilesOf, bundlePatchOf, dshCompatAliasOf, dshCompatModuleId } from '@qilin-agent/dsh-compat'
import { evaluatePluginCompatibility, pluginCompatibilityWarning } from './plugin-compatibility.ts'
import { RENAMED_BUNDLES, RETIRED_BUNDLES } from './official-bundle-packages.ts'
import { readProfileVersionExemptions } from './profile-compatibility.ts'
import type { QilinManifest, QilinPackageManifest } from '@qilin-agent/package-manifest'
import { resolve as resolvePackage, type Package as ResolvePackageManifest } from 'resolve.exports'
import { loadOverlayPatches } from './index.ts'
import {
  canonicalLinkPath,
  isPackagedExecutable,
  profileLinkCandidates,
  isProfileModuleFallbackLink,
  PROFILE_MODULE_FALLBACK_DIR,
  realModuleDirectory,
  symlinkPointsTo,
} from './profile-resolution/legacy-links.ts'

export { removeLinkProjections } from './profile-resolution/legacy-links.ts'

/** Directory under the Harness home holding every profile. */
export const PROFILES_DIR = 'profiles'

/** The user patch layer inside a profile directory (hot-reloaded on long-lived surfaces). */
export const PROFILE_PATCH_FILENAME = 'cordis.patch.yml'

/** Installation-owned defaults used when a shipped profile is first opened. */
export interface ProfileTemplate {
  /** Ordered bundle layer list. */
  bundles: readonly string[]
}

/** Package metadata accepted by the profile reader; local profiles need no published identity. */
export type ProfileManifest = Partial<QilinPackageManifest> & {
  /** DSH-era profile or bundle metadata accepted by the compatibility loader. */
  dsh?: QilinManifest
}

/**
 * Read a bundle manifest declared patch files, in application order.
 * @param manifest - the bundle manifest as read from package.json; either channel is accepted.
 * @returns every declared patch file path.
 */
export function bundlePatchFiles(manifest: unknown): readonly string[] {
  return bundlePatchFilesOf(manifest)
}

/**
 * Resolve a bundle declaration to its ordered absolute patch files.
 * @param packageDir - absolute directory of the bundle package.
 * @param manifest - the bundle manifest as read from package.json; either channel is accepted.
 * @returns the absolute patch file paths in application order.
 */
export function bundlePatchPaths(packageDir: string, manifest: unknown): readonly string[] {
  return bundlePatchFiles(manifest).map(file => join(packageDir, file))
}

/** One resolved bundle layer of a profile. */
export interface ProfileLayer {
  /** The bundle's package name, as listed in `qilin.profile.bundles`. */
  packageName: string
  /** Absolute directory of the resolved bundle package. */
  packageDir: string
  /** Absolute paths of the bundle's patch files, in application order. */
  patchPaths: readonly string[]
  /** The parsed patch lists of every file, concatenated in application order. */
  patches: PatchOptions[]
}

/** Launch-time profile facts exposed to host plugins that manage profile-owned files. */
export interface LaunchProfileSnapshot {
  /** Profile directory basename. */
  name: string
  /** Absolute profile directory. */
  dir: string
  /** Absolute QiLin home containing the profile. */
  home: string
  /** Absolute package.json used as the installation resolution anchor. */
  installAnchor: string
  /** Bundle names supplied by the selected shipped profile template. */
  builtInBundles: readonly string[]
}

/** Context service key for the immutable launch profile snapshot. */
export const QILIN_LAUNCH_PROFILE_KEY = 'qilinProfile' as const

/**
 * One bundle layer a user can manage, as the profile resolves it: the CLI's
 * `plugin list` and the Web plugin manager render the same rows.
 */
export interface ProfilePluginRow {
  /** Installed package name. */
  readonly name: string
  /** Bundle layer position in profile order. */
  readonly layer: number
  /** Installed package version, or null when package metadata is unavailable. */
  readonly version: string | null
  /** Whether the layer comes from the shipped profile template or a profile dependency. */
  readonly source: 'builtin' | 'user'
  /**
   * Whether the layer can be upgraded in place: true exactly when the profile
   * owns the layer — a shipped one moves with the running installation, and a
   * profile-owned copy can be reinstalled at a newer version through the
   * plugin channel.
   */
  readonly updatable: boolean
  /** Whether the layer can be removed. Shipped layers never can. */
  readonly removable: boolean
}

/**
 * Read a profile's bundle layers as manageable rows. A profile that has never
 * been initialized has no manifest and lists nothing rather than failing.
 * @param binName - diagnostic prefix for manifest errors.
 * @param profileDir - profile directory whose layers are listed.
 * @param installAnchor - running installation package.json used as the primary resolution anchor.
 * @param builtInBundles - bundle names supplied by the selected shipped template.
 * @returns one row per declared layer, in activation order.
 */
export function readProfilePluginRows(
  binName: string,
  profileDir: string,
  installAnchor: string,
  builtInBundles: readonly string[],
): ProfilePluginRow[] {
  if (!existsSync(join(profileDir, 'package.json'))) return []
  const manifest = readProfileManifest(binName, profileDir)
  const dependencies = new Set(Object.keys(manifest.dependencies ?? {}))
  const bundles = profileDeclarationOf(manifest)?.profile?.bundles ?? []
  return bundles.map((name, layer): ProfilePluginRow => {
    const shipped = builtInBundles.includes(name)
    return {
      name,
      layer,
      version: installedVersionOf(binName, name, installAnchor, profileDir),
      source: shipped && !dependencies.has(name) ? 'builtin' : 'user',
      updatable: profileLayerUpdatable(name, builtInBundles),
      removable: !shipped,
    }
  })
}

/**
 * Whether one declared layer can be upgraded in place: a bundle the profile
 * installed. A shipped layer moves with the running installation instead; a
 * newer copy of its name only serves after the profile installs one and drops
 * the shipped layer (a retired template name can be installed back this way).
 * @param name - the bundle's package name from `qilin.profile.bundles`.
 * @param builtInBundles - bundle names supplied by the selected shipped template.
 * @returns whether an installed copy of this layer resolves ahead of the installation's.
 */
export function profileLayerUpdatable(name: string, builtInBundles: readonly string[]): boolean {
  return !builtInBundles.includes(name)
}

/**
 * Read one layer's installed version through the bundle resolution order.
 * @param binName - diagnostic prefix for resolution errors.
 * @param name - bundle package name from the profile's layer list.
 * @param installAnchor - running installation package.json used as the primary resolution anchor.
 * @param profileDir - profile directory used as the secondary resolution anchor.
 * @returns the installed version, or null when the layer resolves nowhere or carries no version.
 */
function installedVersionOf(binName: string, name: string, installAnchor: string, profileDir: string): string | null {
  try {
    const dir = resolveBundleDir(binName, name, installAnchor, profileDir)
    const value = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { version?: unknown }
    return typeof value.version === 'string' ? value.version : null
  } catch (_unresolvedOrUnreadable) {
    // Declared but installed nowhere, or an unreadable manifest: the row reports no version.
    return null
  }
}

/** A loaded profile: resolved bundle layers plus the user's own patch layer. */
export interface Profile {
  /** The profile name (its directory basename). */
  name: string
  /** Absolute profile directory. */
  dir: string
  /** Bundle layers in `qilin.profile.bundles` order. */
  layers: ProfileLayer[]
  /** Absolute path of the profile's own patch file. */
  patchPath: string
  /** The profile's own patches; empty when the file is absent. */
  patches: PatchOptions[]
  /** Bundles skipped as incompatible, or broken in a recovery read; reported once per start. */
  skippedBundles: SkippedBundle[]
}

/** A selected bundle skipped: incompatible, or broken in a recovery read. */
export interface SkippedBundle {
  /** The bundle's package name from the profile declaration. */
  packageName: string
  /** Why the bundle was skipped, as reported on stderr. */
  reason: string
}

/** One profile link whose real directory lies outside the shared profile tree. */
export interface LinkedRoot {
  /** Package name of the profile node_modules entry, including its scope. */
  readonly name: string
  /** Real directory outside the shared profiles tree and active profile. */
  readonly realPath: string
}

/** Profile links to directories outside the profiles tree, sorted by name. */
function linkedProfileRoots(profile: Profile, profilesDir: string): LinkedRoot[] {
  const links = profileLinkCandidates(join(profile.dir, 'node_modules'))
  if (links.length === 0) return []
  let tree: string
  try {
    tree = realModuleDirectory(profilesDir) + sep
  } catch (error) {
    // A profiles tree that is not materialized yet holds no links.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    tree = resolve(profilesDir) + sep
  }
  const excluded = [tree, realModuleDirectory(profile.dir) + sep]
  const roots: LinkedRoot[] = []
  for (const linkPath of links) {
    let realPath: string
    try {
      realPath = realModuleDirectory(linkPath)
    } catch (error) {
      // A link that vanished mid-scan is not a root.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw error
    }
    if (excluded.some(prefix => realPath.startsWith(prefix))) continue
    roots.push({ name: relative(join(profile.dir, 'node_modules'), linkPath).split(sep).join('/'), realPath })
  }
  return roots.sort((left, right) => left.name.localeCompare(right.name))
}

/** One package selected by the profile module-fallback rules. */
export interface RuntimeResolutionEntry {
  /** Bare package name. */
  readonly name: string
  /** Package directory selected by the existing dependency traversal. */
  readonly packageDir: string
  /** Selected package version when its manifest declares one. */
  readonly version: string | undefined
  /** Manifest whose dependency edge selected this package. */
  readonly declarer: string
  /** Whether every profile or only the active profile receives this fallback. */
  readonly scope: 'installation' | 'profile'
}

/** Complete immutable fallback table for one profile launch. */
export interface RuntimeResolution {
  /** Directory containing every profile and the shared fallback position. */
  readonly profilesDir: string
  /** Active profile directory, when bundle-only fallbacks were included. */
  readonly profileDir: string | undefined
  /** Profile-declared packages already installed before the fallback position. */
  readonly localPackageNames: readonly string[]
  /** Installation entries followed by bundle-only entries in precedence order. */
  readonly entries: readonly RuntimeResolutionEntry[]
  /** Active profile links to external directories, sorted by name. */
  readonly linkedRoots: readonly LinkedRoot[]
}

/** Startup backend selection for one computed profile resolution generation. */
export type ProfileResolutionMode = 'link' | 'dual' | 'runtime'

/**
 * Resolve a profile's directory under the Harness home.
 * @param name - the profile name (`qilin --profile <name>`).
 * @param home - the Harness home; defaults to {@link resolveQilinHome}.
 * @returns the absolute profile directory (which may not exist yet).
 */
export function resolveProfileDir(name: string, home: string = resolveQilinHome()): string {
  if (name === '' || name.includes('/') || name.includes('\\') || name === '.' || name === '..'
    // The launcher-maintained flat module fallback lives at this sibling path.
    || name === 'node_modules') {
    throw new Error(`qilin: invalid profile name ${JSON.stringify(name)}`)
  }
  return join(home, PROFILES_DIR, name)
}

/** The shipped profile templates auto-initialized on first use, by name. */
export const PROFILE_TEMPLATES: Record<string, ProfileTemplate> = {
  acp: {
    bundles: ['@qilin-agent/base', '@qilin-agent/acp-app'],
  },
  web: {
    bundles: ['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', '@qilin-agent/agent-team-profile'],
  },
  headless: {
    bundles: ['@qilin-agent/base', '@qilin-agent/headless'],
  },
  qilin: {
    bundles: ['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', '@qilin-agent/agent-team-profile'],
  },
  sdk: {
    bundles: ['@qilin-agent/base', '@qilin-agent/sdk-app'],
  },
  'sdk-minimal': {
    bundles: ['@qilin-agent/sdk-minimal'],
  },
  'cua-mcp': {
    bundles: ['@qilin-agent/cua-mcp'],
  },
}

/** Installation-owned bundle tuples normalized to the shipped template. */
const INSTALLATION_OWNED_PROFILE_TUPLES: Record<string, readonly string[]> = {
  headless: ['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/headless'],
  // The browser surfaces used to ship `dsh-animations` as a built-in layer.
  // Normalization now retires it: a profile their owner never edited drops it
  // on the next load, and one carrying a custom list loses the entry while
  // keeping its own additions. A profile that owns the package — the plugin
  // channel recorded it in `dependencies`, or a release that still offered the
  // presentation choice recorded an `audiences` entry naming it — keeps the
  // layer as a profile-owned one.
  web: ['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', 'dsh-animations'],
  qilin: ['@qilin-agent/base', '@qilin-agent/web-app', '@qilin-agent/web-brand', 'dsh-animations'],
}

/** The bundle list a `qilin plugin` init uses for a name with no shipped template. */
export const DEFAULT_PROFILE_BUNDLES: readonly string[] = ['@qilin-agent/base']

/**
 * The bundles the qilin installation ships for a person to switch on: each a
 * runtime dependency of the installation that declares `qilin.bundle.patch`,
 * an `icon`, and `./locale/*.json` display metadata, selected by no shipped
 * template, and offered switched off by the plugin manager. Agent Teams is a
 * shipped default layer (the browser templates select it) and its
 * collaboration switch lives per conversation in the model menu, so it is
 * hidden from the Plugins page rather than listed there
 * ([rationale](../../../../.agents/notes/implemented/process/2026-09-15-shipped-optional-bundles.md),
 * [admission](../../../../.agents/notes/implemented/architecture/2026-09-21-experimental-capabilities-as-optional-bundles.md)).
 */
export const OPTIONAL_BUNDLES: readonly string[] = [
  '@qilin-agent/kylin-images-bundle',
  '@qilin-agent/animations-bundle',
  '@qilin-agent/skills-bundle',
  '@qilin-agent/experimental-voice-input-bundle',
  '@qilin-agent/experimental-read-aloud-bundle',
  '@qilin-agent/experimental-office-frame-forwarding-bundle',
  '@qilin-agent/experimental-auto-review',
  '@qilin-agent/experimental-forge-bundle',
  '@qilin-agent/experimental-tool-worktree',
  '@qilin-agent/experimental-session-search',
  '@qilin-agent/experimental-session-titles-bundle',
  '@qilin-agent/experimental-ralph-bundle',
  '@qilin-agent/experimental-terminal-bundle',
  '@qilin-agent/experimental-badge-skill-bundle',
  '@qilin-agent/experimental-cot-translation-bundle',
  '@qilin-agent/experimental-timeline',
  '@qilin-agent/experimental-client-ui-connectors',
  '@qilin-agent/experimental-session-auto-resume',
]

const PROFILE_PATCH_TEMPLATE = `# Your patch layer for this qilin profile, applied after every bundle layer:
# a top-level YAML array of loader patch entries (id-targeted config
# overrides, disables, and insert lists; \`!!js\` expressions allowed).
[]
`

// The hoisted linker gives out-of-tree plugins a flat node_modules whose
// missing peers (cordis and friends) fall through to the healed
// profiles/node_modules installation fallback, so every plugin shares the
// installation's single cordis instance instead of a duplicate. pnpm ≥10
// reads its settings from pnpm-workspace.yaml, not .npmrc.
const PROFILE_PNPM_WORKSPACE = `packages:
  - .

nodeLinker: hoisted
autoInstallPeers: false
`

/**
 * Initialize a profile directory: manifest, empty user patch layer, and the
 * pnpm settings out-of-tree plugins need. Existing files are never touched,
 * so re-running is a no-op on an initialized profile.
 * @param dir - the profile directory from {@link resolveProfileDir}.
 * @param bundles - the initial `qilin.profile.bundles` layer list.
 */
export function initProfile(
  dir: string,
  bundles: readonly string[],
): void {
  mkdirSync(dir, { recursive: true })
  const manifestPath = join(dir, 'package.json')
  if (!existsSync(manifestPath)) {
    const manifest: ProfileManifest & { private: boolean } = {
      name: `qilin-profile-${basename(dir)}`,
      private: true,
      dependencies: {},
      qilin: { profile: { bundles: [...bundles] } },
    }
    writeFileSync(manifestPath, JSON.stringify(manifest, undefined, 2) + '\n')
  }
  const patchPath = join(dir, PROFILE_PATCH_FILENAME)
  if (!existsSync(patchPath)) writeFileSync(patchPath, PROFILE_PATCH_TEMPLATE)
  const workspacePath = join(dir, 'pnpm-workspace.yaml')
  if (!existsSync(workspacePath)) writeFileSync(workspacePath, PROFILE_PNPM_WORKSPACE)
}

function readModuleProxyRecord(link: string): ModuleProxyRecord | undefined {
  try {
    return JSON.parse(readFileSync(join(link, 'package.json'), 'utf8')) as ModuleProxyRecord
  } catch {
    // Missing or invalid metadata is not managed state; callers reject it.
    return undefined
  }
}

/** Ensure `link` is a symlink to `target`, replacing a wrong link or a qilin-managed packaged proxy. */
function ensureSymlink(link: string, target: string): void {
  let stat
  try {
    stat = lstatSync(link)
  } catch {
    // Missing link (first run) — created below. Any other lstat failure on a
    // path we just created the parent of would resurface on symlinkSync.
    stat = undefined
  }
  if (stat !== undefined) {
    if (!stat.isSymbolicLink()) {
      const existing = stat.isDirectory() ? readModuleProxyRecord(link) : undefined
      if (existing?.qilin?.moduleFallback?.targets === undefined) {
        throw new Error(`qilin: ${link} exists and is not a symlink or qilin-managed module proxy; remove it so qilin can manage the installation fallback`)
      }
      rmSync(link, { recursive: true })
      stat = undefined
    }
    if (stat !== undefined) {
      if (symlinkPointsTo(link, target)) return
      // unlink deletes the reparse point itself on Windows too; rmSync treats a
      // junction as a directory and throws EISDIR unless recursive.
      unlinkSync(link)
    }
  }
  try {
    symlinkSync(target, link, 'junction')
  } catch (error) {
    // Concurrent launches heal the same fallback; losing the race to a
    // process writing the identical link is success, anything else is not.
    // The window between the lstat miss above and this write cannot be
    // staged deterministically from the public API.
    /* v8 ignore next 4 */
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST'
      || !lstatSync(link).isSymbolicLink() || !symlinkPointsTo(link, target)) {
      throw error
    }
  }
}

/** Add one profile-owned fallback link without replacing a pnpm-managed entry. */
function ensureProfileSymlink(link: string, target: string): void {
  try {
    lstatSync(link)
    return
  } catch (error) {
    /* v8 ignore next -- a non-ENOENT lstat failure requires a host filesystem fault */
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  ensureSymlink(link, target)
}

/** Package names represented by owned symlinks below one fallback node_modules. */
function ownedPackageNames(modulesDir: string): string[] {
  return readdirSync(modulesDir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('@') && entry.isDirectory()) {
      return readdirSync(join(modulesDir, entry.name), { withFileTypes: true })
        .filter(child => child.isSymbolicLink())
        .map(child => `${entry.name}/${child.name}`)
    }
    return entry.isSymbolicLink() ? [entry.name] : []
  })
}

/** Remove an obsolete owned target and its profile projection when still connected. */
function removeProfileSymlink(profileModulesDir: string, ownedModulesDir: string, packageName: string): void {
  const ownedLink = join(ownedModulesDir, packageName)
  const profileLink = join(profileModulesDir, packageName)
  try {
    if (lstatSync(profileLink).isSymbolicLink() && symlinkPointsTo(profileLink, ownedLink)) unlinkSync(profileLink)
  } catch (error) {
    /* v8 ignore next -- a non-ENOENT lstat failure requires a host filesystem fault */
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  try {
    unlinkSync(ownedLink)
  } catch (error) {
    /* v8 ignore next -- concurrent identical cleanup may remove the link first */
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

interface ModuleProxyManifest {
  name: string
  version: string
  private: true
  type: 'module'
  exports: Record<string, string>
  qilin: { moduleFallback: { targets: Record<string, string> } }
}

interface ModuleProxyRecord {
  version?: unknown
  qilin?: { moduleFallback?: { targets?: unknown } }
}

/** Resolve one available explicit package export under Node ESM import conditions. */
function packageEntryFromPackage(
  packageName: string,
  packageDir: string,
  declared: ResolvePackageManifest['exports'],
  subpath: string,
): string | undefined {
  let candidates: string[] | void
  try {
    candidates = resolvePackage({ name: packageName, exports: declared }, subpath)
  } catch (error) {
    if ((error as Error).message.startsWith('No known conditions for ')) return undefined
    const specifier = subpath === '.' ? packageName : packageName + subpath.slice(1)
    throw new Error(`qilin: cannot resolve ESM export ${specifier} from installed package ${packageName}`, { cause: error })
  }
  for (const candidate of candidates ?? []) {
    const target = candidate
    const entry = resolve(packageDir, target)
    const relativeEntry = relative(packageDir, entry)
    if (!target.startsWith('./') || /^\.\.(?:[\\/]|$)/u.test(relativeEntry)) {
      throw new Error(`qilin: installed package ${packageName} export ${subpath} resolves outside its package: ${target}`)
    }
    if (existsSync(entry) && statSync(entry).isFile()) return pathToFileURL(entry).href
  }
  return undefined
}

/** Resolve every explicit ESM runtime export that an out-of-tree plugin can import. */
function packageProxySource(
  packageName: string,
  packageDir: string,
): { version: string; targets: Record<string, string> } {
  const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as {
    bin?: unknown
    exports?: unknown
    main?: unknown
    types?: unknown
    typings?: unknown
    version?: unknown
  }
  if (typeof manifest.version !== 'string' || manifest.version.length === 0) {
    throw new Error(`qilin: installed package ${packageName} must declare a non-empty version`)
  }
  const declared = manifest.exports
  if (declared === undefined) {
    const main = typeof manifest.main === 'string' && manifest.main.length > 0 ? manifest.main : undefined
    const entry = join(packageDir, main ?? 'index')
    try {
      const resolved = createRequire(join(packageDir, 'package.json')).resolve(entry)
      return { version: manifest.version, targets: { '.': pathToFileURL(resolved).href } }
    } catch (error) {
      if (main === undefined
        && (manifest.bin !== undefined || manifest.types !== undefined || manifest.typings !== undefined)) {
        return { version: manifest.version, targets: {} }
      }
      throw new Error(`qilin: installed package ${packageName} main entry is missing at ${entry}`, { cause: error })
    }
  }
  const subpaths = declared !== null && typeof declared === 'object' && !Array.isArray(declared)
    && Object.keys(declared).some(key => key.startsWith('.'))
    ? Object.keys(declared).filter(key => key === '.' || (
      key.startsWith('./') && !key.includes('*') && !key.endsWith('/') && key !== './package.json'
    ))
    : ['.']
  const targets: Record<string, string> = {}
  for (const subpath of subpaths) {
    const target = packageEntryFromPackage(
      packageName,
      packageDir,
      declared as ResolvePackageManifest['exports'],
      subpath,
    )
    if (target !== undefined) targets[subpath] = target
  }
  return { version: manifest.version, targets }
}

/**
 * Materialize a real package proxy whose exports retain pkg's virtual module
 * URL. Files outside the executable cannot traverse a symlink into
 * `/snapshot`, while an ESM re-export can import that URL and preserves the
 * executable's single module instance for out-of-tree plugin peers.
 */
function ensureModuleProxy(
  link: string,
  packageName: string,
  version: string,
  targets: Record<string, string>,
): void {
  const proxyExports = Object.fromEntries(
    Object.keys(targets).map((subpath, index) => [subpath, `./entry-${index}.js`]),
  )
  const manifest: ModuleProxyManifest = {
    name: packageName,
    version,
    private: true,
    type: 'module',
    exports: proxyExports,
    qilin: { moduleFallback: { targets } },
  }
  let stat
  try {
    stat = lstatSync(link)
  } catch {
    stat = undefined
  }
  if (stat?.isSymbolicLink()) {
    unlinkSync(link)
    stat = undefined
  }
  if (stat !== undefined) {
    const existing = readModuleProxyRecord(link)
    if (existing?.qilin?.moduleFallback?.targets === undefined) {
      throw new Error(`qilin: ${link} exists and is not a qilin-managed module proxy; remove it so qilin can manage the installation fallback`)
    }
    if (existing.version === version
      && JSON.stringify(existing.qilin.moduleFallback.targets) === JSON.stringify(targets)
      && Object.keys(targets).every((_, index) => existsSync(join(link, `entry-${index}.js`)))) return
    rmSync(link, { recursive: true })
  }
  mkdirSync(link, { recursive: true })
  writeFileSync(join(link, 'package.json'), JSON.stringify(manifest, undefined, 2) + '\n')
  for (const [index, target] of Object.values(targets).entries()) {
    const specifier = JSON.stringify(target)
    writeFileSync(
      join(link, `entry-${index}.js`),
      `export * from ${specifier}\nimport * as target from ${specifier}\nexport default target.default\n`,
    )
  }
}

type ModuleFallbackEntry =
  | { kind: 'symlink'; packageName: string; packageDir: string }
  | { kind: 'proxy'; packageName: string; version: string; targets: Record<string, string> }

/** Read one package manifest used while traversing a module-fallback dependency graph. */
function readModuleFallbackManifest(anchor: string): ProfileManifest {
  return JSON.parse(readFileSync(anchor, 'utf8')) as ProfileManifest
}

/** Return dependency names that may be imported by a loader-visible plugin. */
function profileDependencyNames(manifest: ProfileManifest): string[] {
  const names = [...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.peerDependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {})]
  return [...new Set(names.flatMap(name => [name, dshCompatModuleId(name)]))]
}

/** Resolve the installation generation that every profile must find through the fallback directory. */
function resolveModuleFallbackEntries(
  installAnchor: string, materialize = true,
): {
  entries: ModuleFallbackEntry[]
  packageNames: ReadonlySet<string>
  packageDirs: ReadonlyMap<string, string>
  declarers: ReadonlyMap<string, string>
  versions: ReadonlyMap<string, string | undefined>
} {
  const appManifest = readModuleFallbackManifest(installAnchor)
  const links = new Map<string, string>()
  const declarers = new Map<string, string>()
  const versions = new Map<string, string | undefined>()
  /* v8 ignore next -- a real app manifest always declares its name */
  if (appManifest.name !== undefined) {
    links.set(appManifest.name, dirname(installAnchor))
    declarers.set(appManifest.name, installAnchor)
    versions.set(appManifest.name, appManifest.version)
  }
  // BFS over the resolvable dependency graph; the visited set is the link
  // map itself (first resolution wins, matching Node's own nearest-wins).
  const queue: { anchor: string; manifest: ProfileManifest }[] = [{ anchor: installAnchor, manifest: appManifest }]
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    // Peer dependencies participate: Service Definition packages (qilin-subprocess,
    // qilin-compaction, ...) are peers of their implementations, never plain
    // dependencies, yet out-of-tree plugins import them directly.
    /* v8 ignore next -- a real app manifest always declares dependencies */
    for (const dep of profileDependencyNames(next.manifest)) {
      if (links.has(dep)) continue
      const canonical = dshCompatModuleId(dep)
      // A name the compatibility layer translates takes the directory already
      // selected for its QiLin counterpart when there is one: resolving it
      // again from this anchor could reach a second copy of the same package,
      // and the whole point of publishing both names is one shared instance.
      const dir = packageDirFromAnchor(next.anchor, dep)
        ?? links.get(canonical)
        ?? packageDirFromAnchor(next.anchor, canonical)
      // A declared-but-uninstalled dependency cannot be a loader-visible
      // plugin; skip it rather than fail the whole boot.
      if (dir === undefined) continue
      links.set(dep, dir)
      declarers.set(dep, next.anchor)
      const manifestPath = join(dir, 'package.json')
      const manifest = readModuleFallbackManifest(manifestPath)
      versions.set(dep, manifest.version)
      if (canonical !== dep && !links.has(canonical)) {
        links.set(canonical, dir)
        declarers.set(canonical, next.anchor)
        versions.set(canonical, manifest.version)
      }
      queue.push({ anchor: manifestPath, manifest })
    }
  }
  // DSH-era plugins require their peers under the pre-rescope names; every
  // linked QiLin package also serves its DSH-era spelling so one installation
  // backs both names (existing links keep their first-wins resolution).
  for (const [name, packageDir] of [...links]) {
    const alias = dshCompatAliasOf(name)
    const declarer = declarers.get(name)
    if (alias === undefined || declarer === undefined || links.has(alias)) continue
    links.set(alias, packageDir)
    declarers.set(alias, declarer)
    versions.set(alias, versions.get(name))
  }
  const entries = !materialize
    ? []
    : !isPackagedExecutable()
      ? [...links].map(([packageName, packageDir]) => ({ kind: 'symlink' as const, packageName, packageDir }))
      : [...links].flatMap(([packageName, packageDir]) => {
        const source = packageProxySource(packageName, packageDir)
        return Object.keys(source.targets).length === 0
          ? []
          : [{ kind: 'proxy' as const, packageName, version: source.version, targets: source.targets }]
      })
  return { entries, packageNames: new Set(links.keys()), packageDirs: links, declarers, versions }
}

/** Return whether one existing fallback entry already matches its resolved installation generation. */
function moduleFallbackEntryCurrent(modulesDir: string, entry: ModuleFallbackEntry): boolean {
  const link = join(modulesDir, entry.packageName)
  try {
    const stat = lstatSync(link)
    if (entry.kind === 'symlink') {
      return stat.isSymbolicLink() && readlinkSync(link) === entry.packageDir
    }
    if (!stat.isDirectory()) return false
    const existing = readModuleProxyRecord(link)
    return existing?.version === entry.version
      && JSON.stringify(existing.qilin?.moduleFallback?.targets) === JSON.stringify(entry.targets)
      && Object.keys(entry.targets).every((_, index) => existsSync(join(link, `entry-${index}.js`)))
  } catch {
    return false
  }
}

/** Return whether every required fallback entry is already ready for this installation. */
function moduleFallbackCurrent(modulesDir: string, entries: readonly ModuleFallbackEntry[]): boolean {
  return entries.every(entry => moduleFallbackEntryCurrent(modulesDir, entry))
}

/** Inputs for {@link healProfilesModuleFallback}. */
export interface ProfileModuleFallbackOptions {
  /** Absolute package.json path of the running qilin installation. */
  installAnchor: string
  /** Loaded profile whose selected bundles may carry profile-local plugins. */
  profile?: Profile
  /** Harness home; defaults to {@link resolveQilinHome}. */
  home?: string
  /** Whether to materialize the computed generation; defaults to true. */
  materialize?: boolean
}

/**
 * Maintain module fallbacks for one profile launch. The shared
 * `$QILIN_HOME/profiles/node_modules` mirrors the qilin installation dependency
 * closure. Plain Node writes symlinks; a packaged executable writes ESM
 * proxies under a cross-process lock because operating-system links cannot
 * enter pkg's virtual filesystem. Missing packages carried only by selected
 * bundles are linked through a profile-owned directory into that profile's
 * `node_modules`; pnpm-managed entries remain authoritative, and another
 * profile's links cannot change its resolution.
 * @param options - installation anchor, optional loaded profile, and Harness home.
 * @returns the computed fallback generation after optional materialization.
 */
export async function healProfilesModuleFallback(
  options: ProfileModuleFallbackOptions,
): Promise<RuntimeResolution> {
  const { installAnchor, profile, home = resolveQilinHome(), materialize = true } = options
  const profilesDir = join(home, PROFILES_DIR)
  const modulesDir = join(profilesDir, 'node_modules')
  if (materialize) mkdirSync(modulesDir, { recursive: true })
  const { entries, packageNames, packageDirs, declarers, versions } = resolveModuleFallbackEntries(installAnchor, materialize)
  if (materialize && !moduleFallbackCurrent(modulesDir, entries)) {
    await withFileLock(modulesDir, () => {
      if (!moduleFallbackCurrent(modulesDir, entries)) healProfilesModuleFallbackLocked(entries, modulesDir)
      return Promise.resolve()
    })
  }
  const linkedRoots = profile === undefined ? [] : linkedProfileRoots(profile, profilesDir)
  const profileDeclarers = new Map<string, string>()
  const profileVersions = new Map<string, string | undefined>()
  const localPackageNames = profile === undefined ? [] : installedProfilePackageNames(profile)
  const profilePackages: ReadonlyMap<string, string> = profile === undefined
    ? new Map<string, string>()
    : healProfileModuleFallback(profile, packageNames, materialize, profileDeclarers, profileVersions, packageDirs)
  return Object.freeze({
    profilesDir,
    profileDir: profile?.dir,
    localPackageNames: Object.freeze(localPackageNames),
    linkedRoots: Object.freeze(linkedRoots.map(root => Object.freeze(root))),
    entries: Object.freeze([
      ...[...packageDirs].map(([name, packageDir]) => Object.freeze({
        name, packageDir, version: versions.get(name),
        declarer: declarers.get(name) as string, scope: 'installation' as const,
      })),
      ...[...profilePackages].map(([name, packageDir]) => Object.freeze({
        name, packageDir, version: profileVersions.get(name),
        declarer: profileDeclarers.get(name) as string, scope: 'profile' as const,
      })),
    ]),
  })
}

/**
 * Report every skipped bundle a profile recorded once per start.
 * @param binName - the diagnostic prefix on each line.
 * @param profile - the loaded profile carrying the bundles it skipped.
 */
export function reportSkippedBundles(binName: string, profile: Pick<Profile, 'skippedBundles'>): void {
  for (const { packageName, reason } of profile.skippedBundles) {
    process.stderr.write(binName + ': skipping profile bundle ' + JSON.stringify(packageName) + ': ' + reason + '\n')
  }
}

/** Return installed direct dependencies that Node resolves before profile fallback. */
function installedProfilePackageNames(profile: Profile): string[] {
  let manifest: ProfileManifest
  try {
    manifest = readModuleFallbackManifest(join(profile.dir, 'package.json'))
  } catch (error) {
    // Direct helper callers can supply a synthetic Profile without its on-disk manifest.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  return profileDependencyNames(manifest).filter((name) => {
    const candidate = join(profile.dir, 'node_modules', name)
    if (!existsSync(join(candidate, 'package.json'))) return false
    return !isProfileModuleFallbackLink(profile.dir, name)
  })
}

/**
 * Compute a profile resolution generation without materializing links or proxies.
 * @param options - installation anchor, profile, and optional Harness home.
 * @returns the complete immutable generation.
 */
export function createRuntimeResolution(
  options: Omit<ProfileModuleFallbackOptions, 'materialize'>,
): Promise<RuntimeResolution> {
  return healProfilesModuleFallback({ ...options, materialize: false })
}

/**
 * Supply an application-owned profile with filesystem packages from its installation and selected bundles.
 * All fallback links belong to the profile; no shared Harness-home directory is written.
 * Existing pnpm-managed packages remain authoritative. The caller serializes profile mutations.
 * @param options - owning installation package.json and the loaded application profile.
 */
export function healIsolatedProfileModuleFallback(options: { installAnchor: string; profile: Profile }): void {
  const installationLinks = resolveModuleFallbackEntries(options.installAnchor, false).packageDirs
  healProfileModuleFallback(options.profile, new Set(installationLinks.keys()), true, undefined, undefined, installationLinks, true)
}

/**
 * Detach this profile's fallback links before a package-manager mutation.
 * Installed packages and links replaced by pnpm remain untouched; the next profile launch restores fallbacks.
 * @param profileDir - profile directory whose package mutation is serialized by the caller.
 */
export function unlinkProfileModuleFallback(profileDir: string): void {
  const ownedModulesDir = join(profileDir, PROFILE_MODULE_FALLBACK_DIR, 'node_modules')
  if (!existsSync(ownedModulesDir)) return
  for (const name of ownedPackageNames(ownedModulesDir)) {
    removeProfileSymlink(join(profileDir, 'node_modules'), ownedModulesDir, name)
  }
}

/** Heal one module-fallback generation while the cross-process writer lock is held. */
function healProfilesModuleFallbackLocked(entries: readonly ModuleFallbackEntry[], modulesDir: string): void {
  for (const entry of entries) {
    const link = join(modulesDir, entry.packageName)
    mkdirSync(dirname(link), { recursive: true })
    if (entry.kind === 'proxy') {
      ensureModuleProxy(link, entry.packageName, entry.version, entry.targets)
    } else {
      ensureSymlink(link, entry.packageDir)
    }
  }
}

/**
 * Collect the first resolvable package directory for each dependency name.
 * @param anchors - package.json paths whose dependency graphs are traversed, in precedence order.
 * @param reserved - names the installation already owns.
 * @param exclude - rejects a candidate directory for one package name.
 * @param declarers - optional sink recording the manifest that selected each name.
 * @param versions - optional sink recording each selected package's version.
 * @param installationLinks - installation selections the profile's packages reuse, so an old and a new
 *   spelling of one name cannot reach different copies.
 * @returns the selected package directory for each name.
 */
function dependencyClosure(
  anchors: readonly string[], reserved: ReadonlySet<string>,
  exclude: (candidate: string, packageName: string) => boolean,
  declarers?: Map<string, string>,
  versions?: Map<string, string | undefined>,
  installationLinks?: ReadonlyMap<string, string>,
): Map<string, string> {
  const links = new Map<string, string>()
  const visited = new Set(reserved)
  for (const anchor of anchors) {
    const canonicalAnchor = join(realModuleDirectory(dirname(anchor)), basename(anchor))
    const manifest = readModuleFallbackManifest(canonicalAnchor)
    /* v8 ignore next -- an installable package manifest always declares its name */
    if (manifest.name === undefined) continue
    if (!visited.has(manifest.name)) {
      visited.add(manifest.name)
      links.set(manifest.name, dirname(canonicalAnchor))
      declarers?.set(manifest.name, canonicalAnchor)
      versions?.set(manifest.name, manifest.version)
    }
    const queue: { anchor: string; manifest: ProfileManifest }[] = [{ anchor: canonicalAnchor, manifest }]
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      // Service Provider packages commonly expose Service Definitions as peers.
      /* v8 ignore next -- an installable package manifest always declares dependencies or peers */
      for (const dep of profileDependencyNames(next.manifest)) {
        const canonical = dshCompatModuleId(dep)
        // An installation-published DSH-era alias still belongs in the profile scope: the plugin
        // declared that name, and the profile must record which installation directory answers it.
        const republishAlias = canonical !== dep && installationLinks?.has(canonical) === true
        if (visited.has(dep) && !republishAlias) continue
        // Same rule as the installation traversal: a translated name reuses the
        // directory already selected for its QiLin counterpart.
        const dir = packageDirFromAnchor(next.anchor, dep, exclude)
          ?? links.get(canonical)
          ?? installationLinks?.get(canonical)
          ?? packageDirFromAnchor(next.anchor, canonical, exclude)
        // A declared-but-uninstalled dependency cannot be loader-visible.
        if (dir === undefined) continue
        visited.add(dep)
        links.set(dep, dir)
        declarers?.set(dep, next.anchor)
        const manifestPath = join(dir, 'package.json')
        const dependencyManifest = readModuleFallbackManifest(manifestPath)
        versions?.set(dep, dependencyManifest.version)
        if (canonical !== dep && !visited.has(canonical)) {
          visited.add(canonical)
          links.set(canonical, dir)
          declarers?.set(canonical, next.anchor)
          versions?.set(canonical, dependencyManifest.version)
        }
        queue.push({ anchor: manifestPath, manifest: dependencyManifest })
      }
    }
  }
  return links
}

/**
 * Reconcile packages carried only by selected bundles into one profile.
 * @param profile - the loaded profile whose bundle layers are traversed.
 * @param installationPackageNames - names the installation already provides.
 * @param materialize - whether to write the profile-owned links.
 * @param declarers - optional sink recording the manifest that selected each name.
 * @param versions - optional sink recording each selected package's version.
 * @param installationLinks - installation selections a translated name reuses, so an old and a new
 *   spelling of one name cannot reach different copies.
 * @param materializeInstallationLinks - whether the installation's own packages join the profile's links;
 *   an application-owned profile has no shared Harness-home directory, a home-level profile keeps them
 *   out of its `node_modules`.
 * @returns the package directory selected for each name carried only by the bundles.
 */
function healProfileModuleFallback(
  profile: Profile, installationPackageNames: ReadonlySet<string>, materialize = true,
  declarers?: Map<string, string>,
  versions?: Map<string, string | undefined>,
  installationLinks: ReadonlyMap<string, string> = new Map(),
  materializeInstallationLinks = false,
): Map<string, string> {
  const profileModulesDir = join(profile.dir, 'node_modules')
  const ownedModulesDir = join(profile.dir, PROFILE_MODULE_FALLBACK_DIR, 'node_modules')
  if (materialize) {
    mkdirSync(profileModulesDir, { recursive: true })
    mkdirSync(ownedModulesDir, { recursive: true })
  }
  const bundleAnchors = profile.layers
    .filter(layer => !installationPackageNames.has(layer.packageName))
    .map(layer => join(layer.packageDir, 'package.json'))
  const bundleLinks = dependencyClosure(bundleAnchors, installationPackageNames, (candidate, packageName) => {
    const profileLink = join(profileModulesDir, packageName)
    if (canonicalLinkPath(candidate) !== canonicalLinkPath(profileLink)) return false
    try {
      return lstatSync(profileLink).isSymbolicLink()
        && symlinkPointsTo(profileLink, join(ownedModulesDir, packageName))
    } catch (error) {
      // A concurrent cleanup may remove the projection after package discovery.
      /* v8 ignore next 2 -- a non-ENOENT lstat failure requires a host filesystem fault */
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true
      /* v8 ignore next -- see the host-filesystem exception above */
      throw error
    }
  }, declarers, versions, installationLinks)
  for (const layer of profile.layers) bundleLinks.delete(layer.packageName)
  const links = materializeInstallationLinks ? new Map([...installationLinks, ...bundleLinks]) : bundleLinks
  if (!materialize) return links
  for (const packageName of ownedPackageNames(ownedModulesDir)) {
    if (!links.has(packageName)) removeProfileSymlink(profileModulesDir, ownedModulesDir, packageName)
  }
  for (const [packageName, target] of links) {
    const ownedLink = join(ownedModulesDir, packageName)
    mkdirSync(dirname(ownedLink), { recursive: true })
    ensureSymlink(ownedLink, target)
    const profileLink = join(profileModulesDir, packageName)
    mkdirSync(dirname(profileLink), { recursive: true })
    ensureProfileSymlink(profileLink, ownedLink)
  }
  return links
}

/**
 * Read a profile's manifest.
 * @param binName - the diagnostic prefix on the thrown error.
 * @param dir - the profile directory.
 * @returns the parsed manifest.
 */
export function readProfileManifest(binName: string, dir: string): ProfileManifest {
  const path = join(dir, 'package.json')
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch (error) {
    throw new Error(`${binName}: failed to read profile manifest ${path}: ${String(error)}`)
  }
  // The field checks below validate the file data before trusting the parse type.
  const parsed = JSON.parse(raw) as ProfileManifest | null
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${binName}: profile manifest ${path} must hold a JSON object`)
  }
  return parsed
}

/**
 * Write a profile's manifest back (2-space JSON, trailing newline).
 * @param dir - the profile directory.
 * @param manifest - the manifest value to persist.
 */
export function writeProfileManifest(dir: string, manifest: ProfileManifest): void {
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest, undefined, 2) + '\n')
}

/** Read profile metadata with QiLin precedence and DSH fallback. */
function profileDeclarationOf(manifest: ProfileManifest): QilinManifest | undefined {
  return manifest.qilin?.profile !== undefined ? manifest.qilin : manifest.dsh
}

/** Return whether two bundle lists have the same values in the same order. */
function sameBundles(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

/**
 * Restore a shipped profile's template layers, preserving every entry the
 * template never owned. A shipped layer is not removable in product — the
 * plugin page offers no removal, `readProfilePluginRows` reports
 * `removable: false`, and a row is switched off through the profile patch —
 * so a list that lost one, or that predates a layer a release added, is
 * brought back to the template on its next load. Entries added since (an
 * installed plugin, a dependency-managed bundle) keep their order after the
 * template's layers. A profile whose list is already the template plus those
 * entries is left untouched, so the write converges. Profiles with no shipped
 * template are left alone, and all other manifest fields are preserved.
 *
 * A name a past release shipped as a built-in layer but the current one
 * retires is dropped the same way — unless the profile owns a copy the plugin
 * channel installed (a `dependencies` entry) or records a presentation choice
 * for (an `audiences` entry, which only a release that still offered that
 * choice writes), either of which says the owner, not the old seed, placed the
 * layer.
 */
function normalizeShippedProfile(name: string, dir: string, manifest: ProfileManifest): ProfileManifest {
  const template = PROFILE_TEMPLATES[name]
  const bundles = profileDeclarationOf(manifest)?.profile?.bundles
  if (template === undefined || bundles === undefined) return manifest
  // Names a shipped template of this profile ever supplied are the installation's
  // to place; anything else in the list belongs to its owner.
  const shipped = new Set([...template.bundles, ...INSTALLATION_OWNED_PROFILE_TUPLES[name] ?? []])
  const dependencies = new Set(Object.keys(manifest.dependencies ?? {}))
  const audiences = manifest.qilin?.profile?.audiences ?? {}
  const excluded = new Set(profileDeclarationOf(manifest)?.profile?.excluded ?? [])
  const restored = [
    ...template.bundles.filter(entry => !excluded.has(entry)),
    ...bundles.filter(entry => !excluded.has(entry)
      && (!shipped.has(entry) || dependencies.has(entry) || Object.hasOwn(audiences, entry))),
  ]
  if (sameBundles(bundles, restored)) return manifest
  const normalized: ProfileManifest = {
    ...manifest,
    qilin: {
      ...manifest.qilin,
      profile: {
        ...manifest.qilin?.profile,
        bundles: restored,
      },
    },
  }
  writeProfileManifest(dir, normalized)
  return normalized
}

/**
 * Restore a shipped profile's template layers through the same rule a normal
 * launch applies. A caller that loads a profile directory directly — a
 * launcher handing an application its composed profile — must run this first,
 * or a template layer a release added never reaches a profile that predates it.
 * @param binName - diagnostic prefix for manifest reads.
 * @param name - the profile name whose shipped template owns the layers.
 * @param dir - the profile directory.
 */
export function restoreShippedProfileLayers(binName: string, name: string, dir: string): void {
  normalizeShippedProfile(name, dir, readProfileManifest(binName, dir))
}

/**
 * Apply the bundle-catalog migrations to one saved profile: rename the names
 * {@link RENAMED_BUNDLES} maps to their shipped replacement, then drop the names
 * this installation no longer loads. A name an installation-owned tuple of this
 * profile once seeded goes when the shipped template stopped carrying it, unless
 * the profile owns the package (a `dependencies` entry) or records a presentation
 * choice for it (an `audiences` entry). A name in {@link RETIRED_BUNDLES} goes
 * regardless: no release ships it, so resolving it would fail startup.
 * {@link loadProfileDirectory} applies this to every loader, not only
 * {@link loadProfile}; the manifest is written only when a name was renamed or
 * dropped.
 * @param dir - absolute profile directory.
 * @param manifest - the profile manifest as saved.
 * @returns the manifest to compose, the names dropped because the installation no
 * longer ships them (a dropped seed the profile made its own is not reported), and
 * the names rewritten to their renamed replacement.
 */
function dropRetiredProfileBundles(
  dir: string, manifest: ProfileManifest,
): { manifest: ProfileManifest; retired: readonly string[]; renamed: readonly { from: string; to: string }[] } {
  const bundles = profileDeclarationOf(manifest)?.profile?.bundles
  if (bundles === undefined) return { manifest, retired: [], renamed: [] }
  const renamed: { from: string; to: string }[] = []
  const current: string[] = []
  for (const entry of bundles) {
    const replacement = RENAMED_BUNDLES[entry]
    if (replacement === undefined) {
      if (!current.includes(entry)) current.push(entry)
      continue
    }
    renamed.push({ from: entry, to: replacement })
    // A profile that already lists the replacement keeps one row, not two.
    if (!current.includes(replacement)) current.push(replacement)
  }
  const dependencies = new Map(Object.entries(manifest.dependencies ?? {}))
  for (const { from, to } of renamed) {
    const range = dependencies.get(from)
    if (range === undefined) continue
    dependencies.delete(from)
    dependencies.set(to, range)
  }
  const installationOwned = INSTALLATION_OWNED_PROFILE_TUPLES[basename(dir)]
  const template = PROFILE_TEMPLATES[basename(dir)]
  const seeded = installationOwned?.filter(name => !template?.bundles.includes(name)) ?? []
  const owned = new Set(dependencies.keys())
  const audiences = manifest.qilin?.profile?.audiences ?? {}
  const retired = current.filter(entry => RETIRED_BUNDLES.has(entry))
  const kept = current.filter(entry => !RETIRED_BUNDLES.has(entry)
    && (!seeded.includes(entry) || owned.has(entry) || Object.hasOwn(audiences, entry)))
  if (kept.length === bundles.length && renamed.length === 0) return { manifest, retired: [], renamed: [] }
  const normalized: ProfileManifest = {
    ...manifest,
    ...(manifest.dependencies === undefined ? {} : { dependencies: Object.fromEntries(dependencies) }),
    qilin: {
      ...manifest.qilin,
      profile: {
        ...manifest.qilin?.profile,
        bundles: kept,
      },
    },
  }
  writeProfileManifest(dir, normalized)
  return { manifest: normalized, retired, renamed }
}
/**
 * Resolve a package's root directory from one anchor without depending on the
 * package exporting `./package.json` (`require.resolve` would need that):
 * probe the require resolution paths for a directory holding the named
 * manifest. This is Node's own node_modules lookup order, so the result
 * matches what the Loader would import from the same anchor, and
 * `existsSync` follows the symlinks pnpm's isolated layout uses.
 */
function packageDirFromAnchor(
  anchor: string, packageName: string,
  exclude: (candidate: string, packageName: string) => boolean = () => false,
): string | undefined {
  // resolve.paths returns null only for builtins, which no bundle name is.
  /* v8 ignore next */
  for (const searchPath of createRequire(anchor).resolve.paths(packageName) ?? []) {
    const candidate = join(searchPath, packageName)
    if (existsSync(join(candidate, 'package.json')) && !exclude(candidate, packageName)) return candidate
  }
  return undefined
}

/**
 * Whether the running installation itself provides one package name. The
 * profile's module fallback publishes the installation's closure, so a
 * profile-local copy of such a name shadows the shared one.
 * @param packageName - bare package name to look up.
 * @param installAnchor - absolute package.json of the running installation.
 * @returns whether a package directory carrying that name resolves from the installation's own tree.
 */
export function installationProvides(packageName: string, installAnchor: string): boolean {
  const root = dirname(installAnchor)
  // resolve.paths returns null only for builtins, which no package name is.
  /* v8 ignore next */
  for (const searchPath of createRequire(installAnchor).resolve.paths(packageName) ?? []) {
    // Only the installation's own tree counts: `resolve.paths` also returns
    // NODE_PATH entries and ancestor directories, where a same-named package
    // belongs to another project rather than to this installation.
    if (!searchPath.startsWith(root + sep)) continue
    if (existsSync(join(searchPath, packageName, 'package.json'))) return true
  }
  return false
}

/**
 * Resolve one bundle package's directory: installation anchor first, then the
 * profile directory. The installation-first order is the contract that
 * `@qilin-agent/base` (and every other in-box bundle) always comes from
 * the same installation as the running qilin, never from a profile-local copy,
 * while a name the installation does not ship resolves from the profile that
 * installed it. Resolution does not require the package to export
 * `./package.json`.
 * @param binName - the diagnostic prefix on the thrown error.
 * @param packageName - the bundle's package name from `qilin.profile.bundles`.
 * @param installAnchor - absolute path of a file inside the qilin app package (its package.json).
 * @param profileDir - the profile directory (second anchor).
 * @returns the bundle package's absolute directory.
 */
export function resolveBundleDir(
  binName: string, packageName: string, installAnchor: string, profileDir: string,
): string {
  for (const anchor of [installAnchor, join(profileDir, 'package.json')]) {
    const dir = packageDirFromAnchor(anchor, packageName)
    if (dir !== undefined) return dir
  }
  throw new Error(
    `${binName}: cannot resolve profile bundle ${JSON.stringify(packageName)} from the qilin installation or ${profileDir}; `
    + `run 'qilin plugin --profile ${basename(profileDir)} install' if its dependency is not installed`,
  )
}

/**
 * Whether an installed dependency resolves to a QiLin or DSH bundle layer.
 * @param binName - diagnostic prefix for package resolution.
 * @param packageName - dependency name to resolve.
 * @param profileDir - profile directory used as a resolution anchor.
 * @param installAnchor - running installation package.json used as the primary anchor.
 * @returns whether the resolved package declares a bundle patch.
 */
export function dependencyExportsBundle(
  binName: string,
  packageName: string,
  profileDir: string,
  installAnchor: string,
): boolean {
  let dir: string
  try {
    dir = resolveBundleDir(binName, packageName, installAnchor, profileDir)
  } catch {
    return false
  }
  return bundlePatchOf(readProfileManifest(binName, dir)) !== undefined
}

/** One installed profile dependency that occupies a DSH-era engine package name. */
export interface EngineNameCollision {
  /** The installed package name, as the DSH package spells it. */
  readonly name: string
  /** The QiLin package the compatibility layer maps that name onto. */
  readonly canonical: string
}

/** A profile installed an upstream DSH-era engine package instead of letting the compatibility layer supply QiLin's. */
export class EngineNameCollisionError extends Error {
  /** The colliding dependencies, in profile manifest order. */
  readonly collisions: readonly EngineNameCollision[]

  /**
   * @param message - operator-facing explanation including the removal commands.
   * @param collisions - installed names that collide with the compatibility mapping.
   */
  constructor(message: string, collisions: readonly EngineNameCollision[]) {
    super(message)
    this.name = 'EngineNameCollisionError'
    this.collisions = collisions
  }
}

/**
 * Find profile dependencies that installed an upstream DSH-era engine package
 * under its old name. A renamed package resolves from the profile ahead of the
 * fallback that maps the old name onto QiLin's, so the process would load two
 * copies of the engine and plugin registrations would fail in ways the plugin
 * cannot explain. A name the compatibility layer keeps verbatim
 * (`@qilin-agent/cosmokit`, `@qilin-agent/schemastery`) never collides, and
 * neither does this installation's own fallback link, which is the projection
 * that makes the old name resolve to the QiLin package.
 * @param binName - diagnostic prefix for manifest errors.
 * @param profileDir - profile directory whose installed dependencies are checked.
 * @returns the colliding dependencies, in manifest order.
 */
export function engineNameCollisions(binName: string, profileDir: string): EngineNameCollision[] {
  const manifest = readProfileManifest(binName, profileDir)
  const collisions: EngineNameCollision[] = []
  for (const name of Object.keys(manifest.dependencies ?? {})) {
    const canonical = dshCompatModuleId(name)
    if (canonical === name) continue
    // True for a missing entry and for the installation's own link, so only an
    // ordinary installed package reaches the collision list.
    if (isProfileModuleFallbackLink(profileDir, name)) continue
    collisions.push({ name, canonical })
  }
  return collisions
}

/**
 * Refuse a profile whose installed dependencies include upstream DSH-era engine
 * packages, naming each one, the QiLin package it collides with, and the
 * removal command that clears it.
 * @param binName - diagnostic prefix for the thrown error and manifest errors.
 * @param profileDir - profile directory whose installed dependencies are checked.
 * @throws {EngineNameCollisionError} when at least one dependency collides.
 */
export function assertNoEngineNameCollisions(binName: string, profileDir: string): void {
  const collisions = engineNameCollisions(binName, profileDir)
  if (collisions.length === 0) return
  const profile = basename(profileDir)
  const installed = collisions
    .map(collision => `'${collision.name}' (QiLin provides it as '${collision.canonical}')`)
    .join(', ')
  // The removal command names the product binary, not the diagnostic prefix:
  // the same refusal reaches an operator through the CLI and the Web manager.
  const removal = collisions
    .map(collision => `  qilin plugin --profile ${profile} remove ${collision.name}`)
    .join('\n')
  throw new EngineNameCollisionError(
    `${binName}: the profile installed ${installed}. An upstream engine package resolves from the profile ahead of the compatibility fallback, `
    + 'so this process would load a second copy of the engine and plugin registration would fail with errors such as '
    + '\'cannot get property "skills" without inject\'. Remove it and let the plugin declare the name in peerDependencies instead:\n'
    + removal,
    collisions,
  )
}

/**
 * Reconcile a profile's bundle list with its installed dependencies.
 * Template-owned layers are preserved; dependency-managed layers are added when
 * their installed package declares either channel's bundle patch and removed
 * when the package disappears or loses that declaration.
 *
 * Every reconcile first refuses a profile that installed an upstream DSH-era
 * engine package ({@link assertNoEngineNameCollisions}), so the CLI and the Web
 * plugin manager enforce one rule and a rejected install never joins the bundle
 * list.
 * @param binName - diagnostic prefix for manifest and resolution errors.
 * @param before - manifest captured before the package-manager operation.
 * @param profileDir - profile directory whose manifest is reconciled.
 * @param installAnchor - installation package.json used for two-anchor resolution.
 * @throws {EngineNameCollisionError} when an installed dependency collides with the compatibility mapping.
 */
export function reconcileProfileBundles(
  binName: string,
  before: ProfileManifest,
  profileDir: string,
  installAnchor: string,
): void {
  assertNoEngineNameCollisions(binName, profileDir)
  const after = readProfileManifest(binName, profileDir)
  const beforeDeps = new Set(Object.keys(before.dependencies ?? {}))
  const dependencies = Object.keys(after.dependencies ?? {})
  const declaration = profileDeclarationOf(after)
  const plugins = [...declaration?.profile?.bundles ?? []]
  let changed = false
  for (const packageName of dependencies) {
    const isBundle = dependencyExportsBundle(binName, packageName, profileDir, installAnchor)
    if (isBundle && !plugins.includes(packageName)) {
      plugins.push(packageName)
      changed = true
    } else if (!isBundle && !beforeDeps.has(packageName)) {
      process.stderr.write(
        `${binName}: warning: ${packageName} declares no qilin.bundle.patch or dsh.bundle.patch — installed as a plain dependency, not a profile layer `
        + '(a later update that gains one activates it automatically)\n',
      )
    }
  }
  const dependencySet = new Set(dependencies)
  for (const packageName of [...plugins]) {
    const wasDependency = beforeDeps.has(packageName) || dependencySet.has(packageName)
    const stillBundle = dependencySet.has(packageName)
      && dependencyExportsBundle(binName, packageName, profileDir, installAnchor)
    if (wasDependency && !stillBundle) {
      plugins.splice(plugins.indexOf(packageName), 1)
      changed = true
    }
  }
  if (!changed) return
  after.qilin = { ...after.qilin, profile: { ...after.qilin?.profile, bundles: plugins } }
  writeProfileManifest(profileDir, after)
}

/** Retired package names a saved profile patch may still carry for the Computer Use client row. */
const RETIRED_CUA_PROFILE_NAMES = ['@qilin-agent/ui-cua', '@qilin-agent/experimental-ui-cua', '@deepseek-ai/dsh-ui-cua', '@deepseek-ai/dsh-cua']

/**
 * Rewrite retired Computer Use package names in a saved profile patch. Earlier
 * releases wrote the client row under a package name later renamed; the row
 * keeps its id and config while the name points at the shipped package.
 * @param binName - diagnostic prefix on write failures.
 * @param patchPath - the profile's cordis.patch.yml.
 */
export function migrateLegacyCuaProfilePatch(binName: string, patchPath: string): void {
  if (!existsSync(patchPath)) return
  const before = readFileSync(patchPath, 'utf8')
  let after = before
  for (const retired of RETIRED_CUA_PROFILE_NAMES) {
    if (!after.includes(retired)) continue
    after = after.split(retired).join('@qilin-agent/cua')
  }
  if (after === before) return
  try {
    writeFileSync(patchPath, after)
  } catch (error) {
    throw new Error(`${binName}: failed to migrate retired Computer Use package name in ${patchPath}: ${String(error)}`)
  }
  process.stderr.write(`${binName}: warning: migrated retired Computer Use package name in ${patchPath} to @qilin-agent/cua\n`)
}

/**
 * Load an already initialized profile directory without resolving it through
 * the shared Harness home. This is used by application-owned profiles whose
 * package project and lifecycle belong to that application.
 * A bundle whose own qilin peers the profile does not exempt is recorded in
 * `skippedBundles` for {@link reportSkippedBundles}; an unresolvable bundle,
 * one without a patch declaration, and one whose declared patch cannot load
 * fail startup loudly, because no sibling layer can replace them. A caller
 * that repairs selected packages opts into `tolerateSkippedBundles`, which
 * records such a layer instead so the same profile can still be composed.
 * @param binName - the diagnostic prefix on thrown errors.
 * @param dir - absolute profile package directory.
 * @param installAnchor - absolute path of the owning qilin app's package.json.
 * @param options - `userLayer: false` skips reading `cordis.patch.yml`;
 * `tolerateSkippedBundles: true` records a broken layer instead of throwing.
 * @returns the resolved bundle layers and optional user patch layer.
 */
export function loadProfileDirectory(
  binName: string,
  dir: string,
  installAnchor: string,
  options: { userLayer?: boolean; tolerateSkippedBundles?: boolean } = {},
): Profile {
  const dropped = dropRetiredProfileBundles(dir, readProfileManifest(binName, dir))
  const manifest = dropped.manifest
  for (const { from, to } of dropped.renamed) {
    process.stderr.write(binName + ': warning: renamed profile bundle ' + JSON.stringify(from) + ' to ' + JSON.stringify(to)
      + ' in qilin.profile.bundles; this installation ships it under the new name\n')
  }
  for (const packageName of dropped.retired) {
    process.stderr.write(binName + ': warning: dropped retired profile bundle ' + JSON.stringify(packageName)
      + ' from qilin.profile.bundles; this installation no longer ships it\n')
  }
  const bundles = profileDeclarationOf(manifest)?.profile?.bundles ?? []
  const exemptions = bundles.length === 0 ? {} : readProfileVersionExemptions(dir)
  const layers: ProfileLayer[] = []
  const skippedBundles: SkippedBundle[] = []
  for (const packageName of bundles) {
    try {
      const packageDir = resolveBundleDir(binName, packageName, installAnchor, dir)
      const manifestPath = join(packageDir, 'package.json')
      let bundleManifest: ProfileManifest
      let declared: string[]
      try {
        bundleManifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ProfileManifest
        declared = bundlePatchFilesOf(bundleManifest)
      } catch (error) {
        // A listed layer whose own manifest cannot be read, parsed, or understood
        // is misconfiguration: dropping it would hide a broken installation.
        /* v8 ignore next -- readFileSync, JSON.parse, and bundlePatchFilesOf reject only with Error */
        const reason = error instanceof Error ? error.message : String(error)
        throw new Error(
          `${binName}: profile bundle ${JSON.stringify(packageName)} has an unreadable manifest ${manifestPath}: `
          + `${reason}; reinstall the package, or remove it from qilin.profile.bundles`,
        )
      }
      if (declared.length === 0) {
        throw new Error(
          `${binName}: profile bundle ${JSON.stringify(packageName)} declares no qilin.bundle.patch or dsh.bundle.patch in its package.json; `
          + 'remove it from qilin.profile.bundles or replace it with a package that declares one',
        )
      }
      // A bundle is not a plugin row, so row admission never reads its own peers.
      const issue = evaluatePluginCompatibility(bundleManifest, exemptions)
      if (issue !== undefined && !issue.exempted) {
        // Version skew the profile can exempt is a compatibility condition, not an
        // unresolvable layer: record it so reportSkippedBundles names it at startup.
        skippedBundles.push({ packageName, reason: pluginCompatibilityWarning(issue) })
        continue
      }
      const patchPaths = declared.map(file => join(packageDir, file))
      layers.push({ packageName, packageDir, patchPaths, patches: patchPaths.flatMap(path => loadOverlayPatches(binName, path)) })
    } catch (error) {
      // Boot paths keep a broken layer fatal; only a caller that repairs selected
      // packages tolerates it, so the manager can still list and remove it.
      if (options.tolerateSkippedBundles !== true) throw error
      /* v8 ignore next -- every reader and parser in this try rejects with an Error */
      skippedBundles.push({ packageName, reason: error instanceof Error ? error.message : String(error) })
    }
  }
  const patchPath = join(dir, PROFILE_PATCH_FILENAME)
  if (options.userLayer !== false) migrateLegacyCuaProfilePatch(binName, patchPath)
  const patches = options.userLayer !== false && existsSync(patchPath)
    ? loadOverlayPatches(binName, patchPath)
    : []
  return { name: basename(dir), dir, layers, patchPath, patches, skippedBundles }
}

/**
 * Load a profile: resolve every `qilin.profile.bundles` entry to its patch
 * layer and parse the profile's own patch file. A listed bundle without a
 * `qilin.bundle` manifest fails loud — naming a bundle-less package as a layer
 * is a misconfiguration, not "no patches". A bundle whose qilin peers do not
 * match the running runtime is skipped unless the profile exempts that exact
 * pair, and {@link reportSkippedBundles} names every skip once per start.
 * @param binName - the diagnostic prefix on thrown errors.
 * @param name - the profile name.
 * @param installAnchor - absolute path of the qilin app's package.json (first resolution anchor).
 * @param home - the Harness home; defaults to {@link resolveQilinHome}.
 * @param options - `userLayer: false` skips reading `cordis.patch.yml`, so a
 * bundles-only consumer (`--dump-default-config`, a recovery diagnostic)
 * cannot fail on a broken user layer.
 * @returns the loaded profile (empty `patches` when the user layer is skipped).
 */
export function loadProfile(
  binName: string, name: string, installAnchor: string, home: string = resolveQilinHome(),
  options: { userLayer?: boolean } = {},
): Profile {
  const dir = resolveProfileDir(name, home)
  if (!existsSync(join(dir, 'package.json'))) {
    const template = PROFILE_TEMPLATES[name]
    if (template === undefined) {
      throw new Error(
        `${binName}: profile ${JSON.stringify(name)} does not exist; create it with 'qilin plugin --profile ${name} add <package>'`,
      )
    }
    initProfile(dir, template.bundles)
  }
  normalizeShippedProfile(name, dir, readProfileManifest(binName, dir))
  return loadProfileDirectory(binName, dir, installAnchor, options)
}

/**
 * Compose patch layers into the effective entry list over an empty root —
 * the same single `applyEntryPatches` call the boot include makes, so flag
 * derivation and config dumps see exactly what mounts.
 * @param layers - patch lists in application order.
 * @param warn - sink for skipped-patch diagnostics; defaults to silent (boot repeats them).
 * @returns the composed entry list.
 */
export function composeEntries(
  layers: readonly PatchOptions[][], warn: (message: string) => void = () => {},
): EntryOptions[] {
  return applyEntryPatches([], structuredClone(layers.flat()), (message: string, ...args: unknown[]) => {
    let index = 0
    warn(message.replace(/%C/g, () => JSON.stringify(args[index++])))
  }).data
}
