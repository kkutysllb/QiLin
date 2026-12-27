/**
 * Keep Cordis `Context` augmentations out of shared types and Host declarations out of Client imports.
 *
 * `src/types.ts`, the `./types` export and their package-local dependencies must be safe for either
 * face, even if only one face imports them today. `Events` can be shared for `TypertRemoteEvent`.
 *
 * Client sources, tests and benchmarks can load a Host declaration even through type-only imports
 * and module augmentations. Follow literal source references across packages, not build outputs.
 *
 * Existing findings are recorded in `scripts/cordis-context-isolation.baseline.json` as stable
 * signature strings. A finding beyond its recorded set fails; retired signatures are tolerated
 * during ordinary checks and removed on demand with `--prune`, so the list only shrinks without
 * forcing unrelated work to fix every recorded violation at once.
 */

import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, posix, relative, resolve } from 'node:path'
import ts from 'typescript'
import { contextKeyMap, cordisModuleBodies } from './cordis-walk.ts'
import { faceConfigs } from './ts-project.ts'
import { sourceEntry } from './verify-export-jsdoc.ts'

const GATE = 'verify-cordis-context-isolation'
const PACKAGE_MANIFESTS = ['packages/*/*/package.json', 'apps/*/package.json'] as const
const BASELINE_PATH = 'scripts/cordis-context-isolation.baseline.json'

// Both faces import the protocol runtime. Remove these exceptions when its entries split.
const SHARED_CONTEXT: Readonly<Record<string, readonly string[]>> = {
  'packages/typert/protocol/src/types.ts': ['typert', 'invocation'],
}

/** One Cordis `Context` merge declared in a shared type module. */
export interface ContextInTypesFinding {
  /** Repository-relative path with forward slashes. */
  file: string
  /** One-based line of the first `interface Context` in the merge. */
  line: number
  /** Service keys the merge declares; empty when it declares no property. */
  keys: string[]
  /** Import path from the entry to {@link file}, both included. */
  chain: readonly string[]
}

/** One Host Context declaration reachable from Client code, or the reference that loads it. */
export interface ContextInClientFinding {
  /** Repository-relative path with forward slashes. */
  file: string
  /** One-based line of the declaration or the importing reference. */
  line: number
  /** Repository-relative path of the file whose declaration is loaded; equals {@link file} when it declares its own. */
  target: string
}

/** Every finding of the gate, in baseline-signature order. */
export type ContextIsolationFinding = ContextInTypesFinding | ContextInClientFinding

/** Recorded findings: sorted signature strings. */
export type ContextIsolationBaseline = readonly string[]

/**
 * Serialize one finding for the baseline.
 * @param finding - a types or Client finding.
 * @returns the stable signature string recorded in the baseline.
 */
export function findingSignature(finding: ContextIsolationFinding): string {
  // Signatures stay line-free so ordinary edits above a finding do not turn a recorded
  // violation into a false new one; per-file granularity is fine for a shrink-only list.
  return 'keys' in finding
    ? (finding.keys.length === 0 ? `${finding.file} interface Context` : `${finding.file} ${finding.keys.join(',')}`)
    : `${finding.file} -> ${finding.target}`
}

/**
 * Validate a parsed baseline.
 * @param value - parsed JSON.
 * @returns the sorted, deduplicated signatures.
 * @throws when the baseline is not an array of `file [keys|-> target]` signature strings.
 */
export function parseBaseline(value: unknown): ContextIsolationBaseline {
  if (!Array.isArray(value) || value.some(entry => typeof entry !== 'string'
    || !/( -> | interface Context$|^\S+ \S)/u.test(entry))) {
    throw new Error(`${GATE}: ${BASELINE_PATH} must be an array of "file [keys|-> target]" signature strings`)
  }
  return [...new Set(value as string[])].sort((a, b) => a.localeCompare(b))
}

/** The type entries of one package. */
interface PackageTypes {
  directory: string
  entries: string[]
}

/** Find each package's `src/types.ts` and the source its `./types` export compiles from. */
function packageTypes(repoRoot: string): PackageTypes[] {
  const packages: PackageTypes[] = []
  let conventional = 0
  let exported = 0
  for (const path of globSync(PACKAGE_MANIFESTS as unknown as string, { cwd: repoRoot }).map(file => file.replaceAll('\\', '/')).sort()) {
    const directory = posix.dirname(path)
    const entries = new Set<string>()
    if (existsSync(resolve(repoRoot, directory, 'src/types.ts'))) {
      entries.add(`${directory}/src/types.ts`)
      conventional += 1
    }
    const manifest = JSON.parse(readFileSync(resolve(repoRoot, path), 'utf8')) as {
      exports?: Record<string, string | { types?: string }>
    }
    const target = manifest.exports?.['./types']
    if (target !== undefined) {
      const declaration = typeof target === 'string' ? target : target.types
      const source = declaration === undefined ? undefined : sourceEntry(declaration)
      if (source === undefined || !existsSync(resolve(repoRoot, directory, source))) {
        throw new Error(`${GATE}: ${path} exports["./types"] does not resolve to a source file: ${JSON.stringify(target)}`)
      }
      entries.add(`${directory}/${source}`)
      exported += 1
    }
    if (entries.size > 0) packages.push({ directory, entries: [...entries] })
  }
  if (conventional === 0 || exported === 0) {
    throw new Error(`${GATE}: discovery found ${String(conventional)} src/types.ts files and ${String(exported)} ./types exports; expected both`)
  }
  return packages
}

/** Read the source-plane path aliases without enumerating the files the config would include. */
function compilerOptions(repoRoot: string): ts.CompilerOptions {
  const base = ts.readConfigFile(resolve(repoRoot, 'tsconfig.base.json'), path => ts.sys.readFile(path))
  if (base.error !== undefined) throw new Error(`${GATE}: ${ts.flattenDiagnosticMessageText(base.error.messageText, '\n')}`)
  return ts.parseJsonConfigFileContent(base.config, { ...ts.sys, readDirectory: () => [] }, repoRoot).options
}

/**
 * List modules reserved for shared types, independent of current consumers.
 * @param repoRoot - repository root to scan.
 * @returns each module's repository-relative path mapped to a shortest import path from a types entry of its package.
 * @throws when discovery finds no `src/types.ts` or no `./types` export, or an export names no source file.
 */
export function listTypesModules(repoRoot: string): Map<string, readonly string[]> {
  const options = compilerOptions(repoRoot)
  const cache = ts.createModuleResolutionCache(repoRoot, file => file, options)
  const modules = new Map<string, readonly string[]>()
  for (const { directory, entries } of packageTypes(repoRoot)) {
    const queue = entries.map(file => ({ file, chain: [file] }))
    for (const { file, chain } of queue) {
      if (modules.has(file)) continue
      modules.set(file, chain)
      const path = resolve(repoRoot, file)
      const sf = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
      for (const specifier of moduleReferences(sf)) {
        const resolved = ts.resolveModuleName(specifier.text, path, options, ts.sys, cache).resolvedModule
        if (resolved === undefined) continue
        const imported = relative(repoRoot, resolved.resolvedFileName).replaceAll('\\', '/')
        if (imported.startsWith(`${directory}/src/`)) queue.push({ file: imported, chain: [...chain, imported] })
      }
    }
  }
  return modules
}

/**
 * Find every Cordis `Context` merge in the given type modules.
 * @param repoRoot - repository root the module paths are relative to.
 * @param modules - type modules from {@link listTypesModules}.
 * @returns one finding per offending `declare module` block, in path then source order.
 */
export function findContextInTypes(
  repoRoot: string,
  modules: ReadonlyMap<string, readonly string[]>,
): ContextInTypesFinding[] {
  return [...modules.keys()].sort().flatMap((file) => {
    const path = resolve(repoRoot, file)
    const sf = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
    return contextMerges(sf).map(({ body, first }) => ({
      file,
      line: sf.getLineAndCharacterOfPosition(first.getStart(sf)).line + 1,
      keys: [...contextKeyMap(body, sf).keys()],
      chain: modules.get(file) ?? [file],
    }))
  })
}

function contextMerges(sf: ts.SourceFile) {
  return cordisModuleBodies(sf).flatMap((body) => {
    if (body.parent.name.text !== '@qilin-agent/kylin') return []
    const declarations = body.statements.filter((statement): statement is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(statement) && statement.name.text === 'Context')
    const [first] = declarations
    return first ? [{ body, first, declarations }] : []
  })
}

/** Build dependencies can include entire Host projects. Only Client programs seed the import walk. */
function clientEntries(root: string): Set<string> {
  const { root: aggregate, byPath } = faceConfigs(root, 'client')
  const direct = new Set<string>(aggregate.projectReferences?.map(ref => ts.resolveProjectReferencePath(ref)))
  const entries = new Set<string>()
  for (const [path, config] of byPath) {
    if (config !== aggregate && !direct.has(path) && basename(path) !== 'tsconfig.client.json') continue
    for (const file of config.fileNames) entries.add(relative(root, file).replaceAll('\\', '/'))
  }
  // Some dual-face packages register their single project only in the Host aggregate.
  for (const file of globSync('packages/*/*/src/client/**/*.{ts,tsx}', { cwd: root })) entries.add(file.replaceAll('\\', '/'))
  if (!aggregate.fileNames.length || !direct.size || ![...entries].some(file => file.startsWith('packages/') && file.includes('/src/'))) {
    throw new Error(`${GATE}: expected both Client aggregate inputs and Client package sources`)
  }
  return entries
}

function moduleReferences(sf: ts.SourceFile): ts.StringLiteralLike[] {
  const references: ts.StringLiteralLike[] = []
  const visit = (node: ts.Node): void => {
    let specifier: ts.Node | undefined
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) specifier = node.argument.literal
    else if (ts.isModuleDeclaration(node)) specifier = node.name
    else if (ts.isExternalModuleReference(node)) specifier = node.expression
    else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
      || ts.isIdentifier(node.expression) && node.expression.text === 'require')) specifier = node.arguments[0]
    if (specifier && ts.isStringLiteralLike(specifier)) references.push(specifier)
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return references
}

/**
 * Locate Host Context declarations reachable from Client code and the references loading them.
 * @param root - Checkout with source path mappings and the Client aggregate.
 * @returns Disallowed declarations and the references that load their files.
 */
export function scanClientContext(root: string): ContextInClientFinding[] {
  const options = compilerOptions(root)
  const cache = ts.createModuleResolutionCache(root, file => file, options)
  const files = clientEntries(root)
  const declarations = new Map<string, ContextInClientFinding[]>()
  const references: ContextInClientFinding[] = []
  for (const file of files) {
    const path = resolve(root, file)
    const sf = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
    const site = (node: ts.Node, target: string): ContextInClientFinding => ({
      file, target, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
    })
    // Client services declare their members under src/client. A Host entry may delegate its
    // declaration to a sibling file, so check the loaded declaration, not just the index text.
    if (/^(?:packages\/[^/]+\/[^/]+|apps\/[^/]+)\/src\/(?!client\/)/u.test(file)) {
      const merges = contextMerges(sf).flatMap(merge => merge.declarations.flatMap((node) => {
        if (!node.members.length || node.heritageClauses) return [site(node, file)]
        return node.members.flatMap((member) => {
          if (ts.isPropertySignature(member) && (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name))
            && SHARED_CONTEXT[file]?.includes(member.name.text)) return []
          return [site(member, file)]
        })
      }))
      if (merges.length) declarations.set(file, merges)
    }
    for (const specifier of moduleReferences(sf)) {
      const resolved = ts.resolveModuleName(specifier.text, path, options, ts.sys, cache).resolvedModule
      if (!resolved) continue
      const target = relative(root, resolved.resolvedFileName).replaceAll('\\', '/')
      if (!/^(?:packages|apps|scripts|benchmarks)\//u.test(target) || !/\.[cm]?tsx?$/u.test(target)
        || target.includes('/lib/') || target.includes('/node_modules/')) continue
      files.add(target)
      references.push(site(specifier, target))
    }
  }
  return [...declarations.values()].flat().concat(references.filter(ref => declarations.has(ref.target)))
}

function describe({ file, line, keys, chain }: ContextInTypesFinding): string {
  const names = keys.length === 0 ? 'interface Context' : keys.join(', ')
  return `  ${file}:${String(line)} ${names}${chain.length === 1 ? '' : ` (loaded through ${chain.join(' -> ')})`}`
}

/** Run the source scans and return every finding, types findings first. */
export function scanContextIsolation(repoRoot: string): ContextIsolationFinding[] {
  const modules = listTypesModules(repoRoot)
  return [...findContextInTypes(repoRoot, modules), ...scanClientContext(repoRoot)]
}

/** Findings beyond the baseline and recorded signatures that no longer exist. */
export interface BaselineComparison {
  added: ContextIsolationFinding[]
  /** Recorded signatures that no longer match a finding. */
  stale: string[]
}

/**
 * Compare findings with the recorded signatures.
 * @param findings - current findings.
 * @param baseline - recorded signatures.
 * @returns new findings and retired signatures.
 */
export function compareBaseline(findings: readonly ContextIsolationFinding[], baseline: ContextIsolationBaseline): BaselineComparison {
  // The baseline is a set of file-level signatures, not occurrence counts, so repeated
  // occurrences of one recorded violation stay retired-by-signature instead of re-failing.
  const recorded = new Set(baseline)
  const added = findings.filter(finding => !recorded.has(findingSignature(finding)))
  const seen = new Set(findings.map(findingSignature))
  return { added, stale: baseline.filter(signature => !seen.has(signature)) }
}

function checkContextIsolation(repoRoot: string, prune: boolean): { findings: ContextIsolationFinding[]; stale: string[] } {
  const baseline = parseBaseline(JSON.parse(readFileSync(resolve(repoRoot, BASELINE_PATH), 'utf8')))
  const findings = scanContextIsolation(repoRoot)
  const { added, stale: retired } = compareBaseline(findings, baseline)
  let stale = retired
  if (added.length > 0) {
    throw new Error(`${GATE}: ${String(added.length)} new finding(s). Shared type entries and Client imports must not declare or`
      + ' load a Cordis Context member; move each merge to the providing face and import `/types` or `/client` instead of a Host entry.\n'
      + added.map(describeFinding).join('\n'))
  }
  if (prune && stale.length > 0) {
    writeFileSync(resolve(repoRoot, BASELINE_PATH), `${JSON.stringify(findings.map(findingSignature).sort((a, b) => a.localeCompare(b)), null, 2)}\n`)
    stale = []
  }
  return { findings, stale }
}

function describeFinding(finding: ContextIsolationFinding): string {
  if ('keys' in finding) return describe(finding)
  const message = finding.file === finding.target
    ? 'declares a Host Context member visible to Client code'
    : `loads Host Context from ${finding.target}`
  return `  ${finding.file}:${String(finding.line)} ${message}`
}

/**
 * Verify the repository against the baseline. Until pruned with `--prune`, retired signatures
 * remain matchable by an identical reintroduction.
 * @param repoRoot - repository root to scan.
 * @param prune - rewrite the baseline without retired signatures once no new finding exists.
 * @returns the number of recorded signatures still present.
 * @throws for new findings or a malformed baseline.
 */
export function verifyContextIsolation(repoRoot: string, prune = false): number {
  const { findings, stale } = checkContextIsolation(repoRoot, prune)
  return findings.length + stale.length
}

/**
 * Run the gate as a command: `--prune` retires stale entries, no argument verifies and reports
 * stale entries with the prune command.
 * @param args - command-line arguments after the script path.
 * @param repoRoot - repository root to scan.
 */
export function main(args: readonly string[], repoRoot: string = resolve(import.meta.dirname, '..')): void {
  try {
    if (args.length > 1 || (args.length === 1 && args[0] !== '--prune')) throw new Error(`Usage: pnpm run ${GATE} [--prune]`)
    const prune = args[0] === '--prune'
    const { findings, stale } = checkContextIsolation(repoRoot, prune)
    console.log(`${GATE}: OK (${String(findings.length)} recorded finding(s) remain)`)
    if (!prune && stale.length > 0) {
      const noun = stale.length === 1 ? 'signature' : 'signatures'
      console.log(`${GATE}: ${String(stale.length)} retired baseline ${noun} can be removed with \`pnpm run ${GATE} --prune\`:`
        + `\n${stale.map(signature => `  ${signature}`).join('\n')}`)
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}

if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) main(process.argv.slice(2))
