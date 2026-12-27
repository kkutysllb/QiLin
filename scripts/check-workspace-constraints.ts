/**
 * Workspace package invariant checks for package-manager-independent quality
 * gates.
 *
 * Run: `tsx scripts/check-workspace-constraints.ts`.
 */

import { existsSync, globSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  isPublicExperimentalPackageDirectory,
  PRIVATE_EXPERIMENTAL_PACKAGE_DIRECTORIES,
} from './experimental-package-policy.ts'
import { hasTypertRemoteNavigation, isForbiddenPublicationFile } from './publication-payload.ts'
import { OPTIONAL_BUNDLES } from '../packages/boot/app-boot/src/profile.ts'
import { detailPath } from '../packages/util/plugin-detail/src/document.ts'
import { collectProjectReferenceFaceViolations } from './project-reference-faces.ts'

const root = resolve(import.meta.dirname, '..')
// vendor/* is single-level; packages/<group>/<pkg> nests one level deeper
// (the group dirs — core/llm/shell/… — are pure containers with no manifest).
const workspaceGlobs = [
  { dir: 'vendor', depth: 1 },
  { dir: 'packages', depth: 2 },
  { dir: 'native', depth: 1 },
  { dir: 'native/system/packages', depth: 1 },
  { dir: 'apps', depth: 1 },
] as const
const vendoredPackages = new Set([
  '@qilin-agent/kylin',
  '@qilin-agent/cosmokit',
  '@qilin-agent/schemastery',
  '@qilin-agent/kylin-plugin-loader',
  '@qilin-agent/kylin-plugin-include',
  '@qilin-agent/kylin-plugin-group',
  '@qilin-agent/kylin-plugin-timer',
  '@qilin-agent/kylin-plugin-hmr',
  '@qilin-agent/kylin-plugin-logger-console',
])
/** Name prefix every member of the native addon sequence shares, including its workspace root. */
const nativePackagePrefix = '@qilin-agent/node-addon-system'
const publicNativePackages = new Set([
  '@qilin-agent/node-addon-system',
  '@qilin-agent/node-addon-system-darwin-arm64',
  '@qilin-agent/node-addon-system-darwin-x64',
  '@qilin-agent/node-addon-system-linux-arm64',
  '@qilin-agent/node-addon-system-linux-x64',
])
/** Deliberate source payloads whose exact bytes are part of the package's audit surface. */
const publicationSourceAllowlist: Readonly<Record<string, readonly string[]>> = {
  '@qilin-agent/node-addon-system': ['src/main.c', 'src/flock.c'],
}
/** Public source home recorded in maintained package manifests. */
const publishedRepositoryUrl = 'git+https://github.com/kkutysllb/QiLin.git'
/** Packages that participate in the experimental policy. */
const experimentalPackageDirectory = /^packages\/experimental\/[^/]+$/
/** npm namespace reserved for experimental packages. */
const experimentalPackageNamePrefix = '@qilin-agent/experimental-'
/** Ordinary directories whose packages this repository publishes: one release member each. */
const standardReleaseMemberDirectory = /^(?:packages\/(?!experimental\/)[^/]+\/[^/]+|apps\/[^/]+|vendor\/[^/]+)$/
const localArtifactDirs = new Set(['node_modules'])
const appPackageFiles: Readonly<Record<string, readonly string[]>> = {
  // Sourcemaps stay out by payload policy, as every published app does.
  '@qilin-agent/desktop': ['lib/*.js', 'lib/types/*.d.ts'],
  '@qilin-agent/desktop-host': ['lib/*.js', 'lib/types/*.d.ts'],
  '@qilin-agent/cli': ['lib/*.js', 'lib/types/*.d.ts'],
  // Sourcemaps stay out by payload policy; the worker-preview surface
  // (dist/preview.html and dist/preview/) backs opt-in experimental
  // packages and is not published.
  '@qilin-agent/web-frontend': ['dist', '!dist/**/*.map', '!dist/preview.html', '!dist/preview'],
}

/** The subset of package.json fields this constraint check cares about. */
export interface PackageManifest {
  name?: string
  version?: string
  private?: boolean
  type?: string
  main?: string
  types?: string
  bin?: string | Record<string, string>
  exports?: Record<
    string,
    | string
    | {
      types?: string
      default?: string
    }
    | null
    | undefined
  >
  files?: string[]
  publishConfig?: { access?: string }
  repository?: { type?: string; url?: string; directory?: string }
  engines?: { node?: string }
  peerDependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  dependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  /** Declared plugin icon, shipped with the package payload. */
  icon?: string
  qilin?: {
    bundle?: {
      patch?: string
    }
  }
}

/** One workspace manifest and its repo-relative path. */
export interface WorkspaceManifest {
  dir: string
  manifest: PackageManifest
}

function readJson(path: string): PackageManifest {
  return JSON.parse(readFileSync(path, 'utf8')) as PackageManifest
}

const rootManifest = readJson(join(root, 'package.json'))
const repositoryVersion = rootManifest.version
/** Node range every published release member restates from the workspace root. */
const publishedNodeFloor = rootManifest.engines?.node
const nativeWorkspaceManifest = readJson(join(root, 'native/system/package.json'))
const nativeVersion = nativeWorkspaceManifest.version

/** Repo-relative dirs holding a package.json, walked to the configured depth. */
function packageDirs(base: string, depth: number): string[] {
  if (depth === 1) {
    return readdirSync(join(root, base), { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .filter(entry => !localArtifactDirs.has(entry.name))
      .filter(entry => existsSync(join(root, base, entry.name, 'package.json')))
      .map(entry => `${base}/${entry.name}`)
  }
  return readdirSync(join(root, base), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .filter(entry => !localArtifactDirs.has(entry.name))
    .flatMap(group => packageDirs(`${base}/${group.name}`, depth - 1))
}

function workspaceManifests(): WorkspaceManifest[] {
  const manifests: WorkspaceManifest[] = [
    { dir: '.', manifest: rootManifest },
  ]

  for (const { dir: base, depth } of workspaceGlobs) {
    for (const dir of packageDirs(base, depth)) {
      manifests.push({ dir, manifest: readJson(join(root, dir, 'package.json')) })
    }
  }

  return manifests
}

const packageFileExtras: Readonly<Record<string, readonly string[]>> = {
  // Owned Worker bundles import this public bootstrap before their business entry.
  '@qilin-agent/app-boot': ['lib/worker/profile-resolution-bootstrap.js'],
  // Statically linked client libraries keep their stylesheets next to the emitted
  // JavaScript, which imports them by relative path: the compile shell runs
  // them through its own CSS pipeline, so the sheets are published artifacts.
  // The glob covers whichever sheets a package emits; sourcemaps stay
  // unpublished, as everywhere else in the repository.
  '@qilin-agent/client-ui-primitives': ['lib/**/*.css'],
  '@qilin-agent/client-ui-dockkit': ['lib/**/*.css'],
  // The lazy editor chunk publishes beside the startup bundle.
  '@qilin-agent/client-ui-code-viewer': ['lib/client.*.js'],
  '@qilin-agent/client-ui-sidebar-documentpreview': ['lib/client.*.js'],
  '@qilin-agent/client-ui-sidebar-terminal': ['lib/client.*.js'],
  '@qilin-agent/client-web': ['lib/**/*.css', 'lib/apply-injections.js'],
  '@qilin-agent/client-ui-theme': ['lib/styles'],
  // The physical-key protocol is a public entry usable without the browser service.
  '@qilin-agent/client-shortcuts': ['lib/protocol.js'],
  // The CPython side ships as source .py files, published as-is rather than built.
  '@qilin-agent/experimental-coding-runtime-python': ['py/**/*.py'],
  // The local recognizer reads its revision-pinned model catalog from this
  // runtime file; the Worker bundle and the packaged payload both need it.
  '@qilin-agent/experimental-speech-to-text-sensevoice': ['runtime/assets.json'],
  // The isolated Node bootstrap is a separately launched bundle.
  // The persistent process entry ships beside the one-shot process entry, and
  // the configuration subpath imported by CUA ships its own bundle.
  '@qilin-agent/coding-runtime-node': ['lib/process.js', 'lib/persistent-process.js', 'lib/configuration.js'],
  // CUA publishes its client API and attributed native source for local macOS builds, and the rules its skill loads.
  '@qilin-agent/cua': ['lib/remote-types.js', 'lib/api.js', 'lib/bridge.js', 'lib/native-client.js', 'lib/protocol.js', 'lib/config.js', 'lib/native-schema.js', 'lib/native-build.js', 'lib/guidance.js', 'lib/runtime-group.js', 'assets'],
  '@qilin-agent/cua-macos': ['native/bin', 'native/Package.swift', 'native/Info.plist', 'native/DSHComputerUse.icns', 'native/build_app.py', 'native/Sources', 'native/tests/swift', 'native/tests/test_swift.py', 'native/LICENSE.cua-driver', 'native/LICENSE.computer-use-icon', 'native/upstream.json', 'native/README.md', 'native/README.zh.md', 'native/protocol.schema.json'],
  '@qilin-agent/cua-windows': ['native/bin'],
  '@qilin-agent/app-cast': ['native/macos', 'native/windows', 'native/build.mjs', 'native/bin/win32-*/dsh-app-cast-helper*'],
  // The animator builds from these sources; SwiftPM reads the test target that Package.swift names.
  '@qilin-agent/cua-animations': ['native/macos', 'native/windows', 'native/window-border', 'native/Package.swift', 'native/tests/swift', 'native/build.mjs'],
  // The connector entry skills travel with the package; the guides they index stay in the CLI tools.
  '@qilin-agent/feishu': ['skills'],
  '@qilin-agent/wecom': ['skills'],
  '@qilin-agent/tencent-meeting': ['skills'],
  '@qilin-agent/dingtalk': ['skills'],
  // The shipped preset compositions travel inside the roster package.
  '@qilin-agent/agent-presets': ['presets'],
  // The search provider loads its packaged SQL statements beside its entry at runtime.
  '@qilin-agent/session-search-sqlite': ['resources/sql/**/*.sql'],
  // The plugin manager's official previews are build-time bundle assets under docs/.
  '@qilin-agent/experimental-badge-skill-bundle': ['docs'],
  '@qilin-agent/experimental-voice-input-bundle': ['docs'],
  // The Web Host mounts the default-off settings owner independently of each
  // Agent-scoped delegation-tool instance.
  '@qilin-agent/tool-subagent': ['lib/model-selection-settings.js'],
  // The JSONL backend resolves its private verification Worker relative to
  // import.meta.url; it is shipped without a public package subpath.
  '@qilin-agent/session-persistence-jsonl': ['lib/worker.cjs'],
  // The market parses index bodies in a private Worker resolved relative to
  // import.meta.url; it too is shipped without a public package subpath.
  '@qilin-agent/plugin-market': ['lib/worker.cjs'],
  // The argv-prefix runner entry ships beside the lib as its own bundle;
  // sandbox-local resolves it through the package's ./runner export. tsdown
  // also shares its generated FFI code through a hashed runtime chunk.
  '@qilin-agent/sandbox-windows-acl': ['lib/runner.js', 'lib/types-*.js', 'assets'],
  '@qilin-agent/experimental-skill-badge': ['assets'],
  '@qilin-agent/skill-office': ['assets'],
  '@qilin-agent/skill-research': ['assets', 'THIRD_PARTY_NOTICES.md'],
  '@qilin-agent/subprocess': ['lib/control.js'],
  // SSH launches a private helper and shares wire definitions and TLS setup
  // between that helper and the connection owner.
  '@qilin-agent/ssh': [
    'lib/helper.js', 'lib/protocol.js', 'lib/schemas.js',
    'lib/protocol-*.js', 'lib/schemas-*.js', 'lib/stream-security-*.js',
  ],
  // Ordinary native containment ships a path-loaded runner and its shared
  // runner chunk beside the existing node-pty permission repair.
  '@qilin-agent/subprocess-local': [
    'lib/runner.js',
    'lib/runner-*.js',
    'lib/output.js',
    'scripts/ensure-spawn-helper.mjs',
  ],
  // tsdown shares the repository/pack code between the lib entry and the bin
  // through a hashed chunk. The committed bin.js is the link target pnpm can
  // resolve at install time, before the build produces lib/bin.js.
  '@qilin-agent/experimental-webworker-packer': ['bin.js', 'lib/repository-*.js'],
  // Startup and runtime share the advertised URL parser.
  '@qilin-agent/web-app': ['lib/public-url-*.js'],
  // The headless entry and its startup row share the JSON projection code
  // through a hashed tsdown chunk; both import it by relative path.
  '@qilin-agent/headless': ['lib/json-stream-*.js'],
}

function sameStringList(actual: readonly string[] | undefined, expected: readonly string[]): boolean {
  return !!actual && actual.length === expected.length && actual.every((value, index) => value === expected[index])
}

/** Whether a package-relative file is covered by a published files pattern. */
function publishedFileMatches(file: string, pattern: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '\u0000')
    .replace(/\*\*/g, '.*')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0000/g, '(?:.*/)?')
  return file === pattern || new RegExp('^' + escaped + '$').test(file)
}

/** Whether every non-wildcard runtime export target ships in the package files. */
function missingExportedFiles(manifest: PackageManifest, files: readonly string[]): string[] {
  const missing = new Set<string>()
  for (const [subpath, entry] of Object.entries(manifest.exports ?? {})) {
    if (subpath === './package.json' || subpath.includes('*') || entry === null || entry === undefined) continue
    for (const target of exportTargetsOf(entry)) {
      if (!target.startsWith('./')) continue
      const file = target.slice(2)
      if (file.startsWith('src/')) continue
      if (!files.some(pattern => publishedFileMatches(file, pattern))) missing.add(target)
    }
  }
  return [...missing]
}

/**
 * List the publication entries that locale `meta.detail` documents need: the top-level directory holding
 * each document.
 * @param packageDir - absolute package directory.
 * @returns sorted, deduplicated entries.
 * @throws Error when a declared document is not a package-relative Markdown file in a subdirectory or does not exist.
 */
export function detailDocumentFiles(packageDir: string): readonly string[] {
  const entries = new Set<string>()
  for (const file of globSync('locale/*.json', { cwd: packageDir })) {
    let meta: unknown
    try {
      meta = (JSON.parse(readFileSync(join(packageDir, file), 'utf8')) as { meta?: unknown } | null)?.meta
    } catch (error: unknown) {
      // SyntaxError: verify-package-meta reports malformed locale files; this check only adds publication entries.
      void error
      continue
    }
    const label = `${join(packageDir, file)}: meta.detail`
    const detail = detailPath(typeof meta === 'object' && meta !== null ? (meta as { detail?: unknown }).detail : undefined, label)
    if (detail === undefined) continue
    const slash = detail.indexOf('/')
    if (slash < 0) throw new Error(`${label} ${JSON.stringify(detail)} must name a file in a subdirectory such as docs/`)
    if (!existsSync(join(packageDir, detail))) throw new Error(`${label} ${JSON.stringify(detail)} does not exist`)
    entries.add(detail.slice(0, slash))
  }
  return [...entries].sort()
}

/**
 * Compute canonical publication patterns, including declared icons, exported locale resources, detail
 * documents, separately mounted Loader rows, and the package-asset directory.
 * @param manifest - workspace package manifest.
 * @param detailFiles - entries from {@link detailDocumentFiles}.
 * @returns the icon, deduplicated locale targets, and detail documents followed by runtime and declaration payloads.
 */
export function expectedQilinPackageFiles(manifest: PackageManifest, detailFiles: readonly string[] = []): readonly string[] {
  const localeFiles = new Set<string>()
  for (const resource of Object.keys(manifest.exports ?? {})) {
    if (!/^\.\/(?:.+\/)?locale\/[^/]+\.json$/u.test(resource)) continue
    const target = exportDefault(manifest, resource)
    if (target?.startsWith('./') && target.endsWith('.json')) localeFiles.add(target.slice(2))
  }
  const declaredPatch = manifest.qilin?.bundle?.patch
  const bundleFiles = declaredPatch === undefined ? [] : [declaredPatch.replace(/^\.\//, '')]
  const rowEntry = manifest.name
    ? { '@qilin-agent/mcp-manager': 'server-row' }[manifest.name]
    : undefined
  const rowRuntime = rowEntry === undefined ? [] : [`lib/${rowEntry}.js`]
  const extras = [
    ...bundleFiles,
    ...rowRuntime,
    ...(manifest.name ? packageFileExtras[manifest.name] ?? [] : []),
  ]
  return [
    ...typeof manifest.icon === 'string' ? [manifest.icon.replace(/^\.\//u, '')] : [],
    // Any `./…icon` export names an image the display reader may load, so
    // publication carries it beside the manifest icon declaration.
    ...Object.entries(manifest.exports ?? {}).filter(([key]) => /^\.\/(?:.+\/)?icon$/u.test(key))
      .flatMap(([, target]) => exportTargetsOf(target)).filter(icon => icon.startsWith('./')).map(icon => icon.slice(2)),
    ...[...localeFiles].sort(),
    ...detailFiles,
    'lib/index.js',
    // Packages with an invariant export publish its runtime as a separate
    // bundle; the package-invariant gate validates the source/export pairing.
    ...manifest.exports?.['./invariant'] ? ['lib/invariant.js'] : [],
    ...manifest.bin ? ['lib/bin.js'] : [],
    // Worker-thread packages ship a CJS worker entry; the browser worker
    // bundle is an ES module a page loads with `new Worker(type: 'module')`.
    // Keyed on the artifact path, like ./client below.
    ...exportDefault(manifest, './worker') === './lib/worker.cjs' ? ['lib/worker.cjs'] : [],
    ...exportDefault(manifest, './worker') === './lib/worker.js' ? ['lib/worker.js'] : [],
    // UI plugin packages ship their browser bundle beside the node lib
    // (single-artifact ruling: dist/ retired, ./client resolves lib/client.js).
    // Keyed on the artifact path, not the subpath name: a package's ./client is
    // a browser-safe source channel, not a bundle.
    ...exportDefault(manifest, './client') === './lib/client.js' ? ['lib/client.js'] : [],
    ...exportDefault(manifest, './assets/*') === './lib/assets/*' ? ['lib/assets'] : [],
    // runtime's shell-held loader subpath ships as its own bundle beside the client half.
    ...exportDefault(manifest, './loader') === './lib/loader.js' ? ['lib/loader.js'] : [],
    // Loader-row slot bundles ship beside the package entry.
    ...exportDefault(manifest, './slot') === './lib/slot.js' ? ['lib/slot.js'] : [],
    // A store subpath ships its own bundle (single-entry builds; no shared chunk).
    ...exportDefault(manifest, './store') === './lib/store/index.js' ? ['lib/store/index.js'] : [],
    // A surface bundle's startup row is its own bundle: the Loader imports it
    // as a row module, so it cannot ride inside the package entry.
    ...exportDefault(manifest, './startup') === './lib/startup.js' ? ['lib/startup.js'] : [],
    ...extras,
    // Subpaths whose runtime default is the tsc-emitted tree (lib/types/*.js —
    // browser-safe source channels rehomed off src so plain Node can import
    // them without type stripping) publish the emitted JS alongside the
    // declarations.
    ...usesEmittedTreeDefaults(manifest) ? ['lib/types/**/*.js'] : [],
    'lib/types/**/*.d.ts',
    ...hasExportPair(manifest, './typert', './lib/typert.host.d.ts', './lib/typert.host.js')
      ? ['lib/typert.host.js', 'lib/typert.host.d.ts']
      : [],
    ...hasExportPair(manifest, './client/typert', './lib/typert.client.d.ts', './lib/typert.client.js')
      ? ['lib/typert.client.js', 'lib/typert.client.d.ts']
      : [],
    ...hasTypertRemoteNavigation(manifest)
      ? ['lib/typert.remote-client.js', 'lib/typert.remote-client.d.ts']
      : [],
  ]
}

/** Whether one conditional export exactly names the generated runtime and declaration pair. */
function hasExportPair(
  manifest: PackageManifest,
  subpath: string,
  types: string,
  runtime: string,
): boolean {
  const entry = manifest.exports?.[subpath]
  return typeof entry === 'object'
    && entry !== null
    && entry.types === types
    && entry.default === runtime
}

/** Every file path an export target names: strings, fallback lists, and conditional maps. */
function exportTargetsOf(target: unknown): readonly string[] {
  if (typeof target === 'string') return [target]
  if (Array.isArray(target)) return target.flatMap(exportTargetsOf)
  if (typeof target === 'object' && target !== null) return Object.values(target).flatMap(exportTargetsOf)
  return []
}

/** Runtime target of an export entry: conditional `default`, or the bare-string shorthand. */
function exportDefault(manifest: PackageManifest, subpath: string): string | undefined {
  const entry = manifest.exports?.[subpath]
  if (typeof entry === 'string') return entry
  if (typeof entry === 'object' && entry !== null) return entry.default
  return undefined
}

/** Whether any export's runtime default points into the tsc-emitted lib/types tree. */
function usesEmittedTreeDefaults(manifest: PackageManifest): boolean {
  return Object.keys(manifest.exports ?? {}).some(subpath =>
    exportDefault(manifest, subpath)?.startsWith('./lib/types/') === true)
}

/** Experimental manifest requirements, including explicit private exceptions. */
export function checkExperimentalManifest(
  { dir, manifest }: WorkspaceManifest,
  privateDirectories: readonly string[] = PRIVATE_EXPERIMENTAL_PACKAGE_DIRECTORIES,
): string[] {
  if (!experimentalPackageDirectory.test(dir)) return []
  const label = manifest.name ?? dir
  const errors: string[] = []
  if (manifest.name?.startsWith(experimentalPackageNamePrefix) !== true) {
    errors.push(`${label}: experimental package name must start with ${JSON.stringify(experimentalPackageNamePrefix)}`)
  }
  if (isPublicExperimentalPackageDirectory(dir, privateDirectories)) {
    if (manifest.private === true) errors.push(`${label}: public experimental package must not set "private": true`)
    if (manifest.publishConfig?.access !== 'public') {
      errors.push(`${label}: public experimental package must set publishConfig.access to "public"`)
    }
  } else {
    if (manifest.private !== true) errors.push(`${label}: experimental package must set "private": true`)
    if (manifest.publishConfig !== undefined) errors.push(`${label}: experimental package must omit publishConfig`)
  }
  return errors
}

function isReleaseMemberDirectory(dir: string): boolean {
  // The SSH carrier is distributed as executable archives, never as an npm application.
  if (dir === 'packages/ssh/ssh-helper-runtime') return false
  return standardReleaseMemberDirectory.test(dir) || isPublicExperimentalPackageDirectory(dir)
}

/**
 * Require a qilin-family manifest to carry the workspace version.
 *
 * The qilin release sequence publishes packages/ and apps/ members and every
 * private qilin package on one shared version, written by `release:qilin` and
 * shared with the workspace root. This name test is that boundary: it covers
 * the family wherever the manifest lives, so apps/ members cannot drift with
 * only the release lane noticing. The vendored framework and the native addon
 * family share the `@qilin-agent` scope but not the version line: each publishes from
 * its own sequence, so both stay outside this boundary.
 * @param manifest - the workspace package manifest.
 * @param expected - the version every qilin-family manifest must carry (the root's).
 * @returns one violation naming the manifest and the expected version, or
 * undefined when the manifest is compliant or not in the family.
 */
export function checkQilinFamilyVersion(manifest: PackageManifest, expected: string | undefined): string | undefined {
  const name = manifest.name
  if (name !== '@qilin-agent/cli' && name?.startsWith('@qilin-agent/') !== true) return undefined
  // The vendored framework and the native addon family keep their own version
  // lines and publish from their own sequences, so the shared qilin version does
  // not apply to them.
  if (vendoredPackages.has(name) || name.startsWith(nativePackagePrefix)) return undefined
  if (manifest.version !== expected) {
    return `${name}: package.json version must match root version ${expected ?? '(missing)'}`
  }
  return undefined
}

/**
 * Check one workspace manifest against publication and qilin-package policy.
 * @param workspace - package directory and parsed manifest.
 * @returns path-qualified policy violations.
 */
export function checkWorkspaceManifest({ dir, manifest }: WorkspaceManifest): string[] {
  const errors = checkExperimentalManifest({ dir, manifest })
  const label = manifest.name ?? dir
  const familyVersionError = checkQilinFamilyVersion(manifest, repositoryVersion)
  if (familyVersionError !== undefined) errors.push(familyVersionError)
  const isNativePackageDir = dir.startsWith('native/system/packages/')
  const isPublicNativePackage = isNativePackageDir
    && manifest.name !== undefined
    && publicNativePackages.has(manifest.name)

  if (isPublicNativePackage) {
    if (manifest.private === true) {
      errors.push(`${label}: published Landlock package must not set "private": true`)
    }
    if (manifest.publishConfig?.access !== 'public') {
      errors.push(`${label}: published Landlock package must set publishConfig.access to "public"`)
    }
    const expectedDirectory = dir
    if (manifest.repository?.type !== 'git'
      || manifest.repository.url !== publishedRepositoryUrl
      || manifest.repository.directory !== expectedDirectory) {
      errors.push(`${label}: published Landlock package repository must use ${publishedRepositoryUrl} with directory ${expectedDirectory}`)
    }
  } else if (isReleaseMemberDirectory(dir)) {
    // Release members state that they are publishable: npm refuses a private
    // package, and the repository field is how a consumer finds the source of
    // the package it installed.
    //
    // Access is per release sequence, not per scope: the vendored framework and
    // the Landlock packages publish publicly because outside consumers install
    // them, and the qilin family published publicly with its own sequence on
    // 2026-08-13. No publish path passes `--access`; each packed manifest declares
    // it, and this gate requires every release member to be public.
    if (manifest.private === true) {
      errors.push(`${label}: release member must not set "private": true`)
    }
    if (manifest.publishConfig?.access !== 'public') {
      errors.push(`${label}: release member must set publishConfig.access to "public"`)
    }
    if (manifest.repository?.type !== 'git'
      || manifest.repository.url !== publishedRepositoryUrl
      || manifest.repository.directory !== dir) {
      errors.push(`${label}: release member repository must use ${publishedRepositoryUrl} with directory ${dir}`)
    }
    // npm reads this floor from the manifest a consumer installs, not from the
    // workspace root, which is never published: `npx @qilin-agent/cli` on an
    // unsupported Node must refuse with the supported range rather than fail
    // later inside the boot.
    if (publishedNodeFloor !== undefined && manifest.engines?.node !== publishedNodeFloor) {
      errors.push(`${label}: release member engines.node must be ${publishedNodeFloor}, the workspace floor`)
    }
  } else if (!experimentalPackageDirectory.test(dir) && manifest.private !== true) {
    errors.push(`${label}: package.json must set "private": true`)
  }

  if (manifest.name && vendoredPackages.has(manifest.name)) {
    return errors
  }

  if (manifest.name?.startsWith('@qilin-agent/')) {
    const allowedSources = publicationSourceAllowlist[manifest.name] ?? []
    for (const file of manifest.files ?? []) {
      if (isForbiddenPublicationFile(file) && !allowedSources.includes(file)) {
        errors.push(`${label}: package.json files must not publish ${JSON.stringify(file)}`)
      }
    }
  }

  if (dir.startsWith('apps/') && manifest.name?.startsWith('@qilin-agent/')) {
    const expectedFiles = appPackageFiles[manifest.name]
    if (expectedFiles === undefined) {
      errors.push(`${label}: app package has no publication files policy`)
    } else if (!sameStringList(manifest.files, expectedFiles)) {
      errors.push(`${label}: package.json files must be ${JSON.stringify(expectedFiles)}`)
    }
  }

  if (isNativePackageDir) {
    if (!isPublicNativePackage) {
      errors.push(`${label}: unexpected package in the public Landlock package family`)
    }
    if (manifest.version !== nativeVersion) {
      errors.push(`${label}: package.json version must match native workspace version ${nativeVersion ?? '(missing)'}`)
    }
  }

  if (dir.startsWith('packages/') && manifest.name?.startsWith('@qilin-agent/')) {
    const peer = manifest.peerDependencies?.['@qilin-agent/kylin']
    const dev = manifest.devDependencies?.['@qilin-agent/kylin']

    if (!peer) errors.push(`${label}: @qilin-agent/kylin must be a peerDependency`)
    if (!dev) errors.push(`${label}: @qilin-agent/kylin must also be a devDependency`)
    if (peer && dev && peer !== dev) {
      errors.push(`${label}: @qilin-agent/kylin peer (${peer}) and dev (${dev}) ranges must match`)
    }
    if (manifest.type !== 'module') {
      errors.push(`${label}: package.json must set "type": "module"`)
    }
    if (manifest.main !== 'lib/index.js') {
      errors.push(`${label}: package.json must set "main": "lib/index.js"`)
    }
    if (manifest.types !== 'lib/types/index.d.ts') {
      errors.push(`${label}: package.json must set "types": "lib/types/index.d.ts"`)
    }
    const rootExport = manifest.exports?.['.']
    const rootEntry = typeof rootExport === 'object' && rootExport !== null ? rootExport : undefined
    if (rootEntry?.types !== './lib/types/index.d.ts') {
      errors.push(`${label}: package.json exports["."].types must be "./lib/types/index.d.ts"`)
    }
    if (rootEntry?.default !== './lib/index.js') {
      errors.push(`${label}: package.json exports["."].default must be "./lib/index.js"`)
    }
    const invariantRaw = manifest.exports?.['./invariant']
    const invariantExport = typeof invariantRaw === 'object' && invariantRaw !== null ? invariantRaw : undefined
    if (invariantExport?.types !== undefined && invariantExport.types !== './lib/types/invariant.d.ts') {
      errors.push(`${label}: package.json exports["./invariant"].types must be "./lib/types/invariant.d.ts"`)
    }
    if (invariantExport?.default !== undefined && invariantExport.default !== './lib/invariant.js') {
      errors.push(`${label}: package.json exports["./invariant"].default must be "./lib/invariant.js"`)
    }
    if (invariantExport && (invariantExport.types === undefined || invariantExport.default === undefined)) {
      errors.push(`${label}: package.json exports["./invariant"] must declare both types and default targets`)
    }
    const expectedFiles = expectedQilinPackageFiles(manifest, detailDocumentFiles(join(root, dir)))
    if (!sameStringList(manifest.files, expectedFiles)) {
      errors.push(`${label}: package.json files must be ${JSON.stringify(expectedFiles)}`)
    }    for (const target of missingExportedFiles(manifest, expectedFiles)) {
      errors.push(`${label}: package.json files must publish exported target ${JSON.stringify(target)}`)
    }
  }

  return errors.map(error => `${relative(root, join(root, dir, 'package.json'))}: ${error}`)
}

/**
 * Enforce `packages/<group>/<pkg>`: groups are open-named containers without a
 * package.json, and packages may be neither flat nor more deeply nested.
 */
function checkHierarchyShape(): string[] {
  const errors: string[] = []
  const packagesRoot = join(root, 'packages')
  for (const group of readdirSync(packagesRoot, { withFileTypes: true })) {
    if (!group.isDirectory()) continue
    const groupRel = join('packages', group.name)
    if (existsSync(join(packagesRoot, group.name, 'package.json'))) {
      errors.push(`${groupRel}: a group dir must not contain a package.json — packages live at packages/<group>/<pkg>, not directly under packages/`)
      continue
    }
    for (const pkg of readdirSync(join(packagesRoot, group.name), { withFileTypes: true })) {
      if (!pkg.isDirectory()) continue
      if (localArtifactDirs.has(pkg.name)) continue
      const pkgRel = join(groupRel, pkg.name)
      if (!existsSync(join(packagesRoot, group.name, pkg.name, 'package.json'))) {
        errors.push(`${pkgRel}: expected a package here (no package.json found) — the hierarchy is exactly packages/<group>/<pkg>, no deeper nesting`)
      }
    }
  }
  return errors
}

function checkRepositoryVersion(): string[] {
  // The root carries the qilin release family's version, so a prerelease such as
  // 0.0.1-rc.1 is a valid state between `release:qilin` and its publication.
  if (repositoryVersion && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(repositoryVersion)) return []
  return ['package.json: version must be X.Y.Z with an optional prerelease segment']
}

/** Dependency sections whose ranges reach a published tarball or a local install. */
const dependencySections = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const
/** Dependency sections present in an installed runtime. */
const runtimeDependencySections = ['dependencies', 'optionalDependencies', 'peerDependencies'] as const

/**
 * Prevent an official runtime from requiring an experimental package. The qilin installation's `dependencies`
 * may hold the bundles the launcher's `OPTIONAL_BUNDLES` names: shipped switched off, they are not a requirement
 * ([rationale](../.agents/notes/implemented/process/2026-09-15-shipped-optional-bundles.md)).
 * @param manifests - release, private experimental, and deployment-root manifests.
 * @param optionalBundles - the bundles the installation ships switched off; the launcher's list by default.
 * @returns One error for each forbidden runtime dependency.
 */
export function checkExperimentalDependencyIsolation(
  manifests: readonly WorkspaceManifest[], optionalBundles: readonly string[] = OPTIONAL_BUNDLES,
): string[] {
  const experimentalNames = new Set(manifests
    .filter(entry => experimentalPackageDirectory.test(entry.dir))
    .map(entry => entry.manifest.name)
    .filter(name => name !== undefined))
  const errors: string[] = []
  for (const { dir, manifest } of manifests) {
    if (!standardReleaseMemberDirectory.test(dir) && dir !== 'python/sdk-runtime') continue
    const offered = manifest.name === '@qilin-agent/cli' ? new Set(optionalBundles) : new Set<string>()
    for (const section of runtimeDependencySections) {
      for (const name of Object.keys(manifest[section] ?? {})) {
        if (!experimentalNames.has(name)) continue
        if (section === 'dependencies' && offered.has(name)) continue
        errors.push(`${manifest.name ?? dir}: ${section}.${name} must not reference an experimental package`)
      }
    }
  }
  return errors
}

/**
 * Require the `workspace:` protocol for every reference to a workspace member.
 *
 * A hand-written range says nothing about the version the workspace actually
 * carries, and `pnpm pack` leaves it alone: `^0.0.1` published from version
 * `0.0.2` names a version that does not exist. The protocol makes pack
 * substitute the member's real version, so no release step rewrites ranges.
 * @param manifests - every workspace manifest.
 * @returns One error per reference that names a workspace member without the protocol.
 */
function checkWorkspaceProtocol(manifests: readonly WorkspaceManifest[]): string[] {
  const members = new Set(manifests.map(entry => entry.manifest.name).filter(name => name !== undefined))
  const errors: string[] = []
  for (const { dir, manifest } of manifests) {
    for (const section of dependencySections) {
      for (const [name, range] of Object.entries(manifest[section] ?? {})) {
        if (!members.has(name) || range.startsWith('workspace:')) continue
        errors.push(`${manifest.name ?? dir}: ${section}.${name} must use the workspace: protocol, got ${range}`)
      }
    }
  }
  return errors
}

/** Run the repository constraint gate. */
export function main(): void {
  const manifests = workspaceManifests()
  const dependencyManifests = [
    ...manifests,
    { dir: 'python/sdk-runtime', manifest: readJson(join(root, 'python/sdk-runtime/package.json')) },
  ]
  const errors = [
    ...checkRepositoryVersion(),
    ...manifests.flatMap(checkWorkspaceManifest),
    ...checkWorkspaceProtocol(manifests),
    ...checkExperimentalDependencyIsolation(dependencyManifests),
    ...checkHierarchyShape(),
    ...collectProjectReferenceFaceViolations(root),
  ]
  if (errors.length > 0) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main()
