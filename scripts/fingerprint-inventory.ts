/** Shared syntax-fingerprint inventory helpers for gate scripts that record findings per source file. */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'

/** Source areas every inventory gate must find, so a narrowed scan cannot pass silently. */
const REQUIRED_AREAS = ['packages/', 'apps/', 'scripts/', 'website/'] as const

/** Finding counts keyed by repository path and syntax fingerprint. */
export type FingerprintBaseline = Record<string, Record<string, number>>

/** One finding a gate records by file and syntax fingerprint. */
export interface FingerprintedFinding {
  /** Repository-relative path with forward slashes. */
  file: string
  /** SHA-256 of the finding's syntax tokens, excluding comments and whitespace. */
  fingerprint: string
}

/**
 * Hash a node's syntax tokens, so formatting and comment edits keep one identity.
 * @param node - the syntax node to fingerprint.
 * @param source - the source file the node belongs to.
 * @returns the SHA-256 hex digest of the node's tokens.
 */
export function syntaxFingerprint(node: ts.Node, source: ts.SourceFile): string {
  const tokens: string[] = []
  const visit = (child: ts.Node): void => {
    if (ts.isJSDoc(child)) return
    if (ts.isToken(child)) tokens.push(child.getText(source))
    else child.getChildren(source).forEach(visit)
  }
  visit(node)
  return createHash('sha256').update(JSON.stringify(tokens)).digest('hex')
}

/**
 * List tracked and non-ignored source files that `accept` admits.
 * @param repoRoot - repository root containing the Git index.
 * @param accept - predicate selecting the gate's source corpus.
 * @param gate - gate name prefixing diagnostics.
 * @returns sorted repository-relative paths with forward slashes.
 * @throws if discovery omits a required source area or an admitted path is a symlink.
 */
export function listSourceFiles(repoRoot: string, accept: (file: string) => boolean, gate: string): string[] {
  const files = [...new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  }).split('\0').map(file => file.replaceAll('\\', '/')).filter(accept))].sort()
  const present = files.filter((file) => {
    const stat = lstatSync(resolve(repoRoot, file), { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) throw new Error(`${gate}: source symlink is unsupported: ${file}`)
    return stat?.isFile() === true
  })
  for (const area of REQUIRED_AREAS) {
    if (!present.some(file => file.startsWith(area))) {
      throw new Error(`${gate}: source discovery omitted ${area}`)
    }
  }
  return present
}

/**
 * Narrow an unknown JSON value to a plain object.
 * @param value - the parsed value.
 * @returns whether the value is a non-null, non-array object.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Read and validate a recorded fingerprint inventory.
 * @param repoRoot - repository root.
 * @param path - repository-relative baseline JSON path.
 * @param accept - predicate every recorded file must satisfy.
 * @param gate - gate name prefixing diagnostics.
 * @returns the validated counts per file and fingerprint.
 * @throws when the file or any entry is malformed.
 */
export function readFingerprintBaseline(
  repoRoot: string, path: string, accept: (file: string) => boolean, gate: string,
): FingerprintBaseline {
  const value: unknown = JSON.parse(readFileSync(resolve(repoRoot, path), 'utf8'))
  if (!isRecord(value)) throw new Error(`${gate}: baseline must be a file-to-counts object`)
  const baseline: FingerprintBaseline = {}
  for (const [file, counts] of Object.entries(value)) {
    if (!accept(file) || file.startsWith('/') || file.includes('\\') || file.split('/').includes('..')
      || !isRecord(counts) || Object.keys(counts).length === 0) {
      throw new Error(`${gate}: invalid baseline file: ${file}`)
    }
    const parsed: Record<string, number> = {}
    for (const [fingerprint, count] of Object.entries(counts)) {
      if (!/^[a-f0-9]{64}$/u.test(fingerprint) || typeof count !== 'number' || !Number.isSafeInteger(count) || count <= 0) {
        throw new Error(`${gate}: invalid baseline count: ${file}:${fingerprint}`)
      }
      parsed[fingerprint] = count
    }
    baseline[file] = parsed
  }
  return baseline
}

/**
 * Count exact findings without granting a file-wide allowance.
 * @param findings - observed findings.
 * @returns path and fingerprint counts in stable order for comparison and pruning.
 */
export function countFindings(findings: readonly FingerprintedFinding[]): FingerprintBaseline {
  const baseline: FingerprintBaseline = {}
  for (const { file, fingerprint } of findings) {
    const counts = baseline[file] ??= {}
    counts[fingerprint] = (counts[fingerprint] ?? 0) + 1
  }
  return Object.fromEntries(Object.entries(baseline).sort(([a], [b]) => a.localeCompare(b))
    .map(([file, counts]) => [file, Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)))]))
}
