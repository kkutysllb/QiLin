/**
 * Session-scoped Git workspace operations aligned with the standalone
 * dsh-git-panel plugin's backend: status snapshots, branch operations,
 * commit/push, compare links, plan discovery, and GitHub CLI management.
 * The panel UI remains QiLin's own; these helpers only supply the backend
 * capabilities a future UI or caller can invoke through the Forge panel Remote.
 */

import { execFile } from 'node:child_process'
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Git } from './git.ts'

/** Files larger than this do not contribute untracked line counts. */
const UNTRACKED_MAX_SIZE = 10 * 1024 * 1024
/** Untracked file line counters run in parallel up to this bound. */
const UNTRACKED_CONCURRENCY = 16
/** Most changed files one snapshot lists. */
const FILES_MAX = 200
/** Most plans one snapshot lists after sorting by modification time. */
const PLAN_MAX = 6
/** Plan files at the workspace root recognized regardless of case. */
const PLAN_FILES = ['plan.md', 'PLAN.md', ['docs', 'plan.md'].join('/')]
/** Directory names whose Markdown subtrees are plans. */
const PLAN_DIR_NAMES = new Set(['plans', '.plans'])
/** Directories skipped by the bounded plan walk. */
const PLAN_SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'coverage', 'vendor', 'target',
  '.next', '.nuxt', '.turbo', '.cache', '.venv', 'venv', '__pycache__', '.pnpm-store',
  'worktrees', 'Pods', 'DerivedData', '.idea', 'templates', 'template', 'fixtures',
  '__fixtures__', '__snapshots__',
])
const PLAN_MAX_DEPTH = 6
const PLAN_MAX_DIRS = 600
const PLAN_MAX_FILES = 80

import type {
  GhCommandOutput,
  GhRunner,
  GitWorkspaceBranches,
  GitWorkspaceCreateIssue,
  GitWorkspaceCreatePullRequest,
  GitWorkspaceFile,
  GitWorkspaceGitHubList,
  GitWorkspaceIssue,
  GitWorkspaceMergePullRequest,
  GitWorkspacePlan,
  GitWorkspacePullRequest,
  GitWorkspaceSnapshot,
  GitWorkspaceWorktree,
} from './types.ts'
export type {
  GhCommandOutput,
  GhRunner,
  GitWorkspaceBranches,
  GitWorkspaceCreateIssue,
  GitWorkspaceCreatePullRequest,
  GitWorkspaceFile,
  GitWorkspaceGitHubList,
  GitWorkspaceIssue,
  GitWorkspaceMergePullRequest,
  GitWorkspacePlan,
  GitWorkspacePullRequest,
  GitWorkspaceSnapshot,
  GitWorkspaceWorktree,
} from './types.ts'

/** First non-empty line of a diagnostic, or `no diagnostic`.
 * @param text - diagnostic text.
 * @returns the first non-empty trimmed line, or a fallback.
 */
export function firstLine(text: string): string {
  return text.split(/\r?\n/).map(line => line.trim()).find(line => line.length > 0) ?? 'no diagnostic'
}

/** Display name of a workspace path.
 * @param cwd - workspace path.
 * @returns the final path segment.
 */
export function workspaceName(cwd: string): string {
  const segments = cwd.split('/').filter(Boolean)
  return segments[segments.length - 1] ?? cwd
}

/** Git-style relative time for a plan modification timestamp.
 * @param ms - epoch milliseconds.
 * @param now - current epoch milliseconds.
 * @returns a relative timestamp string.
 */
export function relativeTime(ms: number, now = Date.now()): string {
  const seconds = Math.max(Math.floor((now - ms) / 1000), 0)
  if (seconds < 60) return seconds === 1 ? '1 second ago' : `${seconds} seconds ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`
  const days = Math.floor(hours / 24)
  if (days < 31) return days === 1 ? '1 day ago' : `${days} days ago`
  const months = Math.floor(days / 31)
  if (months < 12) return months === 1 ? '1 month ago' : `${months} months ago`
  const years = Math.floor(days / 365)
  return years === 1 ? '1 year ago' : `${years} years ago`
}

/** Count staged, unstaged, and untracked entries in porcelain v1 output.
 * @param out - porcelain output.
 * @returns counts for staged, changed, and untracked entries.
 */
export function parseStatusLines(out: string): { staged: number; changed: number; untracked: number } {
  let staged = 0
  let changed = 0
  let untracked = 0
  for (const line of out.split('\n')) {
    if (line.length < 4) continue
    const x = line[0] ?? ' '
    const y = line[1] ?? ' '
    if (x === '?' && y === '?') {
      untracked++
      continue
    }
    if (x !== ' ') staged++
    if (y !== ' ' && y !== '?') changed++
  }
  return { staged, changed, untracked }
}

/** Sum added and removed line counts from `git diff --numstat` output.
 * @param out - numstat output.
 * @returns summed added and removed line counts.
 */
export function parseNumstatLines(out: string): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const line of out.split('\n')) {
    const match = /^(\d+|-)\t(\d+|-)\t/.exec(line)
    if (match === null) continue
    if (match[1] !== '-') added += Number(match[1])
    if (match[2] !== '-') removed += Number(match[2])
  }
  return { added, removed }
}

/** Decode a Git C-quoted path, including octal UTF-8 byte escapes.
 * @param path - raw path from Git output.
 * @returns the decoded path.
 */
export function unquotePath(path: string): string {
  if (path.length < 2 || path[0] !== '"' || path[path.length - 1] !== '"') return path
  const body = path.slice(1, -1)
  const bytes: number[] = []
  for (let i = 0; i < body.length; i++) {
    const character = body[i] ?? ''
    if (character === '\\' && i + 1 < body.length) {
      const next = body[i + 1] ?? ''
      if (next >= '0' && next <= '7') {
        let cursor = i + 1
        let value = 0
        let digits = 0
        while (cursor < body.length && digits < 3 && (body[cursor] ?? '') >= '0' && (body[cursor] ?? '') <= '7') {
          value = value * 8 + ((body[cursor] ?? '').charCodeAt(0) - 48)
          cursor++
          digits++
        }
        bytes.push(value)
        i = cursor - 1
      } else {
        const escapes: Record<string, number> = {
          a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92,
        }
        const escaped = escapes[next]
        if (escaped !== undefined) bytes.push(escaped)
        else bytes.push(next.charCodeAt(0))
        i++
      }
    } else {
      for (const byte of new TextEncoder().encode(character)) bytes.push(byte)
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

/** Parse per-file porcelain entries, preferring rename destinations.
 * @param out - porcelain output.
 * @returns parsed entries in output order.
 */
export function parseStatusEntries(out: string): Array<{
  path: string
  x: string
  y: string
  untracked: boolean
  staged: boolean
  changed: boolean
}> {
  const entries = []
  for (const line of out.split('\n')) {
    if (line.length < 4) continue
    const x = line[0] ?? ' '
    const y = line[1] ?? ' '
    let path = line.slice(3)
    const arrow = path.indexOf(' -> ')
    if (arrow !== -1) path = path.slice(arrow + 4)
    path = unquotePath(path).trim()
    if (path === '') continue
    entries.push({
      path, x, y,
      untracked: x === '?' && y === '?',
      staged: x !== ' ' && x !== '?',
      changed: y !== ' ' && y !== '?',
    })
  }
  return entries
}

/** Parse per-file numstat rows into counts keyed by path.
 * @param out - numstat output.
 * @returns counts keyed by normalized path.
 */
export function parseNumstatMap(out: string): Map<string, { added: number; removed: number }> {
  const map = new Map<string, { added: number; removed: number }>()
  for (const line of out.split('\n')) {
    const match = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line)
    if (match === null) continue
    let path = match[3] ?? ''
    const brace = /\{([^{}]*) => ([^{}]*)\}/.exec(path)
    if (brace !== null) path = path.replace(brace[0], brace[2] ?? '').replace(/\/{2,}/g, '/')
    else {
      const arrow = path.indexOf(' => ')
      if (arrow !== -1) path = path.slice(arrow + 4)
    }
    path = unquotePath(path).trim()
    if (path === '') continue
    map.set(path, {
      added: match[1] === '-' ? 0 : Number(match[1]),
      removed: match[2] === '-' ? 0 : Number(match[2]),
    })
  }
  return map
}

/** Parse `git worktree list --porcelain`, omitting bare registrations.
 * @param out - porcelain worktree output.
 * @returns non-bare worktree registrations.
 */
export function parseWorktreesPorcelain(out: string): GitWorkspaceWorktree[] {
  const list: Array<{ path: string; branch: string | null; detached: boolean; bare?: boolean }> = []
  let current: { path: string; branch: string | null; detached: boolean; bare?: boolean } | null = null
  for (const line of out.split('\n')) {
    if (line.startsWith('worktree ')) {
      if (current !== null) list.push(current)
      current = { path: line.slice(9), branch: null, detached: false }
    } else if (current === null) {
      continue
    } else if (line.startsWith('branch ')) {
      current.branch = line.slice(7).replace(/^refs\/heads\//, '')
    } else if (line === 'detached') {
      current.detached = true
    } else if (line === 'bare') {
      current.bare = true
    }
  }
  if (current !== null) list.push(current)
  return list.filter(entry => entry.bare !== true).map(({ path, branch, detached }) => ({ path, branch, detached }))
}

/** Parse `git rev-list --left-right --count` output.
 * @param out - rev-list output.
 * @returns ahead and behind counts.
 */
export function parseAheadBehind(out: string): { ahead: number; behind: number } {
  const match = /^([<>]?\d+)\s+([<>]?\d+)\s*$/.exec(out.trim())
  if (match === null) return { ahead: 0, behind: 0 }
  return {
    ahead: Number.parseInt(match[1]?.replace(/[<>]/g, '') ?? '0', 10),
    behind: Number.parseInt(match[2]?.replace(/[<>]/g, '') ?? '0', 10),
  }
}

/** Whether a name passes the high-frequency git-check-ref-format restrictions.
 * @param name - candidate branch name.
 * @returns whether the name is syntactically allowed.
 */
export function isValidBranchName(name: unknown): name is string {
  if (typeof name !== 'string') return false
  if (name === '' || name.length > 200) return false
  if (/\s/.test(name)) return false
  if (name.startsWith('-') || name.startsWith('.') || name.startsWith('/')) return false
  if (name.endsWith('/') || name.endsWith('.') || name.endsWith('.lock')) return false
  if (name.includes('..') || name.includes('//') || name.includes('@{')) return false
  if (/[~^:?*[\]\\]/.test(name)) return false
  return true
}

/** Normalize a Git remote path into owner/repo segments. */
function cleanRepositoryPath(path: string): string | null {
  const cleaned = path.replace(/\.git\/?$/, '').replace(/^\/+/, '').replace(/\/+$/, '')
  if (cleaned === '' || !cleaned.includes('/')) return null
  return cleaned
}

/** Parse an scp-style or URL remote into host and repository path.
 * @param remoteUrl - configured remote URL.
 * @returns the host and repository path, or null when unsupported.
 */
export function remoteRepository(remoteUrl: string | null): { host: string; path: string } | null {
  if (typeof remoteUrl !== 'string') return null
  const value = remoteUrl.trim()
  if (value === '') return null
  const scp = /^[a-zA-Z0-9._-]+@([a-zA-Z0-9._-]+):(.+)$/.exec(value)
  if (scp !== null) {
    const path = cleanRepositoryPath(scp[2] ?? '')
    return path === null ? null : { host: scp[1] ?? '', path }
  }
  try {
    const url = new URL(value)
    if (!['http:', 'https:', 'ssh:', 'git:'].includes(url.protocol)) return null
    const path = cleanRepositoryPath(url.pathname)
    return path === null ? null : { host: url.hostname, path }
  } catch {
    return null
  }
}

/** Build a GitHub-style compare URL from the origin remote.
 * @param remoteUrl - configured remote URL.
 * @param base - base branch or ref.
 * @param branch - head branch or ref.
 * @returns the compare URL, or null when inputs are unsupported.
 */
export function compareUrl(remoteUrl: string | null, base: string | null, branch: string | null): string | null {
  const repo = remoteRepository(remoteUrl)
  if (repo === null || base == null || base === '' || branch == null || branch === '') return null
  return `https://${repo.host}/${repo.path}/compare/${base}...${branch}`
}

/** Last HTTP(S) URL printed by `gh` after a create operation.
 * @param out - command output.
 * @returns the last URL, or null when none was printed.
 */
export function parseCreatedUrl(out: string): string | null {
  let last: string | null = null
  for (const match of out.matchAll(/https?:\/\/[^\s]+/g)) last = match[0]
  return last
}

/** Parse a JSON array from `gh --json` output, returning an empty array for bad output.
 * @param out - command output.
 * @returns the parsed array or an empty array.
 */
export function parseGhJsonList(out: string): unknown[] {
  try {
    const parsed: unknown = JSON.parse(out)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * Scan a workspace for plan documents at configurable positions, with bounded traversal.
 * @param cwd - absolute workspace directory.
 * @returns plan documents newest-first, each with a title and relative timestamp.
 */
export async function scanPlans(cwd: string): Promise<GitWorkspacePlan[]> {
  const found: Array<{ path: string; mtime: number; base: string }> = []
  const seen = new Set<string>()
  const push = async (dir: string, name: string): Promise<void> => {
    const path = join(dir, name)
    try {
      const info = await stat(path)
      const identity = `${info.dev}:${info.ino}`
      if (info.isFile() && !seen.has(identity)) {
        seen.add(identity)
        found.push({ path, mtime: info.mtimeMs, base: name })
      }
    } catch {
      // Missing or unreadable entries are skipped; the scan is best-effort.
    }
  }
  for (const relative of PLAN_FILES) {
    const segments = relative.split('/')
    await push(join(cwd, ...segments.slice(0, -1)), segments[segments.length - 1] ?? relative)
  }
  let budget = PLAN_MAX_DIRS
  const walk = async (dir: string, depth: number, insidePlan: boolean): Promise<void> => {
    if (budget <= 0 || depth > PLAN_MAX_DEPTH || found.length >= PLAN_MAX_FILES) return
    budget--
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    const subdirs: string[] = []
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!PLAN_SKIP_DIRS.has(entry.name)) subdirs.push(entry.name)
      } else if (insidePlan && /\.md$/i.test(entry.name)) {
        await push(dir, entry.name)
      } else if (/^plan\.md$/i.test(entry.name)) {
        await push(dir, entry.name)
      }
    }
    subdirs.sort((left, right) => Number(PLAN_DIR_NAMES.has(right.toLowerCase())) - Number(PLAN_DIR_NAMES.has(left.toLowerCase())))
    for (const name of subdirs) {
      if (budget <= 0 || found.length >= PLAN_MAX_FILES) return
      await walk(join(dir, name), depth + 1, insidePlan || PLAN_DIR_NAMES.has(name.toLowerCase()))
    }
  }
  await walk(cwd, 1, false)
  found.sort((left, right) => right.mtime - left.mtime)
  const top = found.slice(0, PLAN_MAX)
  return Promise.all(top.map(async (entry) => {
    let title = entry.base.replace(/\.md$/i, '')
    try {
      const head = (await readFile(entry.path, 'utf8')).slice(0, 512)
      const match = /^#{1,3}\s+(.+)$/m.exec(head)
      if (match !== null && (match[1] ?? '').trim() !== '') title = (match[1] ?? '').trim()
    } catch {
      // Unreadable plan documents fall back to the file name.
    }
    return { path: entry.path, title, when: relativeTime(entry.mtime) }
  }))
}

/**
 * Count lines across untracked files with bounded file size and concurrency.
 * @param cwd - absolute workspace directory.
 * @param list - newline-separated relative paths from `git ls-files --others`.
 * @returns total newline count across readable regular files.
 */
export async function countUntrackedLines(cwd: string, list: string): Promise<number> {
  const paths = list.split('\n').filter(line => line !== '')
  if (paths.length === 0) return 0
  let total = 0
  let cursor = 0
  const workers = Array.from({ length: Math.min(UNTRACKED_CONCURRENCY, paths.length) }, async () => {
    while (cursor < paths.length) {
      const index = cursor++
      const relative = paths[index] ?? ''
      let info
      try {
        info = await stat(join(cwd, relative))
      } catch {
        continue
      }
      if (!info.isFile() || info.size > UNTRACKED_MAX_SIZE) continue
      try {
        const text = await readFile(join(cwd, relative), 'utf8')
        total += text.split('\n').length - 1
      } catch {
        // Unreadable untracked files simply contribute no lines.
      }
    }
  })
  await Promise.all(workers)
  return total
}

/** Empty snapshot returned before a Session has a workspace or outside Git.
 * @param plans - already discovered plans.
 * @returns an empty workspace snapshot.
 */
export function emptyWorkspaceSnapshot(plans: readonly GitWorkspacePlan[] = []): GitWorkspaceSnapshot {
  return {
    workspace: null, isRepo: false, staged: 0, changed: 0, untracked: 0,
    added: 0, removed: 0, plans, branch: null, ahead: 0, behind: 0,
    hasUpstream: false, remoteUrl: null, defaultBranch: null, worktrees: [],
    root: null, files: [], filesTruncated: false, error: null,
  }
}

/** Resolve the default branch from origin/HEAD, then main and master. */
async function defaultBranchOf(git: Git): Promise<string | null> {
  const head = await git('origin-head', ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'], [0, 1])
  if (head.exitCode === 0) {
    const branch = head.stdout.trim().replace(/^refs\/remotes\/origin\//, '')
    if (branch !== '') return branch
  }
  for (const candidate of ['main', 'master']) {
    const check = await git(`origin-${candidate}`, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${candidate}`], [0, 1])
    if (check.exitCode === 0) return candidate
  }
  return null
}

/**
 * Read a dsh-git-panel-compatible snapshot of the Session's checkout.
 * @param git - Session-scoped Git runner.
 * @param cwd - workspace directory to inspect.
 * @returns the snapshot, including plan documents and changed-file details.
 */
export async function readGitWorkspace(git: Git, cwd: string): Promise<GitWorkspaceSnapshot> {
  const plans = await scanPlans(cwd).catch(() => [])
  const [status, numstat, untrackedList, branchRef, aheadBehind, remote, worktrees, top] = await Promise.all([
    git('status', ['status', '--porcelain=v1'], [0, 128]),
    git('numstat', ['diff', 'HEAD', '--numstat'], [0, 128]),
    git('untracked', ['ls-files', '--others', '--exclude-standard'], [0, 128]),
    git('branch', ['symbolic-ref', '--quiet', '--short', 'HEAD'], [0, 1]),
    git('ahead-behind', ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'], [0, 128]),
    git('origin', ['remote', 'get-url', 'origin'], [0, 128]),
    git('worktrees', ['worktree', 'list', '--porcelain'], [0, 128]),
    git('root', ['rev-parse', '--show-toplevel'], [0, 128]),
  ])
  const workspace = workspaceName(cwd)
  if (status.exitCode !== 0) {
    const benign = /not a git repository|must be run in a work tree/i.test(status.stderr)
    return {
      ...emptyWorkspaceSnapshot(plans),
      workspace,
      error: benign ? null : firstLine(status.stderr),
    }
  }
  const counts = parseStatusLines(status.stdout)
  const numMap = numstat.exitCode === 0 ? parseNumstatMap(numstat.stdout) : new Map()
  let added = numstat.exitCode === 0 ? parseNumstatLines(numstat.stdout).added : 0
  const removed = numstat.exitCode === 0 ? parseNumstatLines(numstat.stdout).removed : 0
  if (untrackedList.exitCode === 0) added += await countUntrackedLines(cwd, untrackedList.stdout)
  const all = parseStatusEntries(status.stdout)
  const files = all.slice(0, FILES_MAX).map((entry): GitWorkspaceFile => {
    const countsForFile = numMap.get(entry.path)
    return {
      ...entry,
      added: entry.untracked ? null : countsForFile?.added ?? 0,
      removed: entry.untracked ? null : countsForFile?.removed ?? 0,
    }
  })
  const branch = branchRef.exitCode === 0 ? branchRef.stdout.trim() : null
  const ahead = aheadBehind.exitCode === 0 ? parseAheadBehind(aheadBehind.stdout) : { ahead: 0, behind: 0 }
  const remoteUrl = remote.exitCode === 0 ? remote.stdout.trim() : null
  const defaultBranch = await defaultBranchOf(git)
  return {
    workspace,
    isRepo: true,
    staged: counts.staged,
    changed: counts.changed,
    untracked: counts.untracked,
    added, removed, plans, branch,
    ahead: ahead.ahead,
    behind: ahead.behind,
    hasUpstream: aheadBehind.exitCode === 0,
    remoteUrl, defaultBranch,
    worktrees: worktrees.exitCode === 0 ? parseWorktreesPorcelain(worktrees.stdout) : [],
    root: top.exitCode === 0 ? top.stdout.trim() : null,
    files,
    filesTruncated: all.length > files.length,
    error: null,
  }
}

/**
 * List the current branch and all local branches.
 * @param git - Session-scoped Git runner.
 * @returns current branch and local branch names.
 */
export async function readGitBranches(git: Git): Promise<GitWorkspaceBranches> {
  const [current, list] = await Promise.all([
    git('branch', ['symbolic-ref', '--quiet', '--short', 'HEAD'], [0, 1]),
    git('branches', ['for-each-ref', 'refs/heads', '--format=%(refname:short)'], [0]),
  ])
  return {
    current: current.exitCode === 0 ? current.stdout.trim() : null,
    branches: list.stdout.split('\n').map(name => name.trim()).filter(name => name !== ''),
  }
}

/**
 * Check out an existing local branch.
 * @param git - Session-scoped Git runner.
 * @param branch - existing branch name.
 */
export async function checkoutBranch(git: Git, branch: string): Promise<void> {
  if (!isValidBranchName(branch)) throw new Error('invalid branch name')
  await git('checkout', ['checkout', branch])
}

/**
 * Create a new local branch from HEAD and check it out.
 * @param git - Session-scoped Git runner.
 * @param name - new branch name.
 */
export async function createBranch(git: Git, name: string): Promise<void> {
  if (!isValidBranchName(name)) throw new Error('invalid branch name')
  await git('create-branch', ['checkout', '-b', name])
}

/**
 * Delete a local branch; the current branch is never deleted.
 * @param git - Session-scoped Git runner.
 * @param name - local branch to delete.
 * @param force - use -D instead of the safe -d.
 */
export async function deleteBranch(git: Git, name: string, force: boolean): Promise<void> {
  if (!isValidBranchName(name)) throw new Error('invalid branch name')
  const current = await git('branch', ['symbolic-ref', '--quiet', '--short', 'HEAD'], [0, 1])
  if (current.exitCode === 0 && current.stdout.trim() === name) throw new Error('cannot delete current branch')
  await git('delete-branch', ['branch', force ? '-D' : '-d', '--', name], [0])
}

/**
 * Commit current changes with dsh-git-panel semantics: use staged changes when
 * present; otherwise stage all tracked and untracked changes first.
 * @param git - Session-scoped Git runner.
 * @param message - non-empty commit message of at most 2000 characters.
 */
export async function commitWorkspace(git: Git, message: string): Promise<void> {
  const trimmed = message.trim()
  if (trimmed === '' || trimmed.length > 2000) throw new Error('empty or too long message')
  const status = await git('status', ['status', '--porcelain=v1'], [0, 128])
  if (status.exitCode !== 0) throw new Error(`git status failed: ${firstLine(status.stderr)}`)
  const counts = parseStatusLines(status.stdout)
  if (counts.staged + counts.changed + counts.untracked === 0) throw new Error('nothing to commit')
  if (counts.staged === 0) await git('add', ['add', '-A'], [0])
  await git('commit', ['commit', '-m', trimmed], [0])
}

/**
 * Push the current branch to its configured upstream.
 * @param git - Session-scoped Git runner.
 */
export async function pushWorkspace(git: Git): Promise<void> {
  await git('push', ['push'], [0])
}

/**
 * Build the compare URL for the current branch against the origin default branch.
 * @param git - Session-scoped Git runner.
 * @returns the compare URL.
 */
export async function compareBranchUrl(git: Git): Promise<string> {
  const [remote, branch, base] = await Promise.all([
    git('origin', ['remote', 'get-url', 'origin'], [0, 1]),
    git('branch', ['symbolic-ref', '--quiet', '--short', 'HEAD'], [0, 1]),
    defaultBranchOf(git),
  ])
  if (remote.exitCode !== 0) throw new Error('no origin remote')
  const url = compareUrl(remote.stdout.trim(), base, branch.exitCode === 0 ? branch.stdout.trim() : null)
  if (url === null) throw new Error('unsupported remote url')
  return url
}

/** Build a runner for the host `gh` CLI with a scrubbed, non-interactive environment. */
function hostGhEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (/KEY|PASSWORD|SECRET|TOKEN/i.test(key)) continue
    if (key.startsWith('QILIN_') || key.startsWith('DSH_')) continue
    env[key] = value
  }
  env['GH_PROMPT_DISABLED'] = '1'
  env['GH_NO_UPDATE_NOTIFIER'] = '1'
  env['GH_PAGER'] = ''
  env['NO_COLOR'] = '1'
  env['CLICOLOR'] = '0'
  return env
}

/**
 * Create the host GitHub CLI runner used by the Forge panel's git workspace RPCs.
 * @param ghCommand - executable name or absolute path.
 * @param timeoutMs - per-invocation timeout in milliseconds.
 * @param maxOutputBytes - maximum captured bytes per output stream.
 * @returns a runner that resolves with exit status instead of throwing on command failure.
 */
export function createHostGhRunner(ghCommand: string, timeoutMs: number, maxOutputBytes = 1_048_576): GhRunner {
  const env = hostGhEnvironment()
  return async (args, cwd, signal) => {
    if (signal.aborted) throw signal.reason
    return await new Promise<GhCommandOutput>((resolve, reject) => {
      execFile(ghCommand, args, {
        cwd, timeout: timeoutMs, maxBuffer: maxOutputBytes, env, signal,
      }, (error, stdout, stderr) => {
        if (signal.aborted) {
          reject(signal.reason)
          return
        }
        if (error !== null) {
          const code = (error as NodeJS.ErrnoException).code
          if (code === 'ENOENT') {
            resolve({ exitCode: 127, stdout: '', stderr: `gh CLI not installed (https://cli.github.com): ${ghCommand}` })
            return
          }
          if (code === 'ETIMEDOUT') {
            resolve({ exitCode: 124, stdout: '', stderr: `gh timed out after ${timeoutMs}ms` })
            return
          }
          const message = typeof stderr === 'string' && stderr !== '' ? stderr : error.message
          resolve({ exitCode: typeof code === 'number' ? code : 1, stdout: typeof stdout === 'string' ? stdout : '', stderr: message })
          return
        }
        resolve({ exitCode: 0, stdout, stderr })
      })
    })
  }
}

/** Validate title and body shared by GitHub create operations. */
function githubTitleBody(title: unknown, body: unknown): { title: string; body: string } {
  const trimmedTitle = typeof title === 'string' ? title.trim() : ''
  if (trimmedTitle === '' || trimmedTitle.length > 500) throw new Error('empty or too long title/body')
  const trimmedBody = typeof body === 'string' ? body.trim() : ''
  if (trimmedBody.length > 4000) throw new Error('empty or too long title/body')
  return { title: trimmedTitle, body: trimmedBody }
}

/**
 * List open pull requests and issues for the workspace's GitHub repository.
 * @param git - Session-scoped Git runner, for the current branch.
 * @param gh - host GitHub CLI runner.
 * @param cwd - workspace directory.
 * @param signal - cancellation.
 * @returns repository name, current branch, PRs, and issues.
 */
export async function listGitHub(
  git: Git,
  gh: GhRunner,
  cwd: string,
  signal: AbortSignal,
): Promise<GitWorkspaceGitHubList> {
  const [repoResult, prResult, issueResult, branchResult] = await Promise.all([
    gh(['repo', 'view', '--json', 'nameWithOwner'], cwd, signal),
    gh(['pr', 'list', '--json', 'number,title,headRefName,isDraft,url,author', '--limit', '50'], cwd, signal),
    gh(['issue', 'list', '--json', 'number,title,url,author', '--limit', '50'], cwd, signal),
    git('branch', ['symbolic-ref', '--quiet', '--short', 'HEAD'], [0, 1]),
  ])
  if (repoResult.exitCode !== 0) throw new Error(firstLine(repoResult.stderr) || 'gh failed')
  let repo: string | null = null
  try {
    const parsed: unknown = JSON.parse(repoResult.stdout)
    if (typeof parsed === 'object' && parsed !== null && 'nameWithOwner' in parsed && typeof parsed.nameWithOwner === 'string') {
      repo = parsed.nameWithOwner
    }
  } catch {
    repo = null
  }
  const failed = [prResult, issueResult].find(result => result.exitCode !== 0)
  if (failed !== undefined) throw new Error(firstLine(failed.stderr) || 'gh failed')
  const current = branchResult.exitCode === 0 ? branchResult.stdout.trim() : null
  const prs = parseGhJsonList(prResult.stdout).flatMap((raw): GitWorkspacePullRequest[] => {
    if (typeof raw !== 'object' || raw === null) return []
    const value = raw as Record<string, unknown>
    const number = typeof value.number === 'number' ? value.number : 0
    const author = typeof value.author === 'object' && value.author !== null && 'login' in value.author
      && typeof value.author.login === 'string' ? value.author.login : null
    if (number <= 0) return []
    const head = typeof value.headRefName === 'string' ? value.headRefName : ''
    return [{
      number,
      title: typeof value.title === 'string' ? value.title : '',
      head,
      isDraft: value.isDraft === true,
      url: typeof value.url === 'string' ? value.url : null,
      author,
      current: current !== null && head === current,
    }]
  })
  const issues = parseGhJsonList(issueResult.stdout).flatMap((raw): GitWorkspaceIssue[] => {
    if (typeof raw !== 'object' || raw === null) return []
    const value = raw as Record<string, unknown>
    const number = typeof value.number === 'number' ? value.number : 0
    const author = typeof value.author === 'object' && value.author !== null && 'login' in value.author
      && typeof value.author.login === 'string' ? value.author.login : null
    if (number <= 0) return []
    return [{
      number,
      title: typeof value.title === 'string' ? value.title : '',
      url: typeof value.url === 'string' ? value.url : null,
      author,
    }]
  })
  return { repo, current, prs, issues }
}

/**
 * Push the current branch when necessary and create a pull request.
 * @param git - Session-scoped Git runner.
 * @param gh - host GitHub CLI runner.
 * @param cwd - workspace directory.
 * @param input - title, body, and optional base branch.
 * @param signal - cancellation.
 * @returns the created pull request URL, when gh printed one.
 */
export async function createGitHubPullRequest(
  git: Git,
  gh: GhRunner,
  cwd: string,
  input: GitWorkspaceCreatePullRequest,
  signal: AbortSignal,
): Promise<{ url: string | null }> {
  const { title, body } = githubTitleBody(input.title, input.body)
  const base = input.base === undefined || input.base.trim() === '' ? null : input.base.trim()
  if (base !== null && !isValidBranchName(base)) throw new Error('invalid base branch')
  const branchResult = await git('branch', ['symbolic-ref', '--quiet', '--short', 'HEAD'], [0, 1])
  if (branchResult.exitCode !== 0) throw new Error('detached HEAD')
  const branch = branchResult.stdout.trim()
  const ahead = await git('ahead', ['rev-list', '--left-right', '--count', `${branch}...@{upstream}`], [0, 128])
  if (ahead.exitCode !== 0 || parseAheadBehind(ahead.stdout).ahead > 0) {
    await git('push-upstream', ['push', '-u', 'origin', branch], [0])
  }
  const args = ['pr', 'create', '--title', title, '--head', branch]
  if (base !== null) args.push('--base', base)
  args.push('--body', body)
  const result = await gh(args, cwd, signal)
  if (result.exitCode !== 0) throw new Error(firstLine(result.stderr) || 'create pr failed')
  return { url: parseCreatedUrl(result.stdout) }
}

/**
 * Merge one pull request through the GitHub CLI.
 * @param gh - host GitHub CLI runner.
 * @param cwd - workspace directory.
 * @param input - pull request number and merge method.
 * @param signal - cancellation.
 */
export async function mergeGitHubPullRequest(
  gh: GhRunner,
  cwd: string,
  input: GitWorkspaceMergePullRequest,
  signal: AbortSignal,
): Promise<void> {
  const number = Number(input.number)
  if (!Number.isInteger(number) || number <= 0 || number > 1_000_000_000) throw new Error('invalid pr number')
  const method = input.method === undefined ? 'squash' : input.method
  if (method !== 'merge' && method !== 'squash' && method !== 'rebase') throw new Error('invalid merge method')
  const result = await gh(['pr', 'merge', String(number), `--${method}`], cwd, signal)
  if (result.exitCode !== 0) throw new Error(firstLine(result.stderr) || 'merge failed')
}

/**
 * Create a GitHub issue in the workspace's repository.
 * @param gh - host GitHub CLI runner.
 * @param cwd - workspace directory.
 * @param input - title and body.
 * @param signal - cancellation.
 * @returns the created issue URL, when gh printed one.
 */
export async function createGitHubIssue(
  gh: GhRunner,
  cwd: string,
  input: GitWorkspaceCreateIssue,
  signal: AbortSignal,
): Promise<{ url: string | null }> {
  const { title, body } = githubTitleBody(input.title, input.body)
  const result = await gh(['issue', 'create', '--title', title, '--body', body], cwd, signal)
  if (result.exitCode !== 0) throw new Error(firstLine(result.stderr) || 'create issue failed')
  return { url: parseCreatedUrl(result.stdout) }
}
