import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { bench, gitContext, git, plainSession, repository, sandboxRecord, scratch } from './harness.ts'
import type { Git } from '../src/git.ts'
import { gitIn } from '../src/git.ts'
import {
  checkoutBranch,
  commitWorkspace,
  compareUrl,
  countUntrackedLines,
  createBranch,
  createGitHubIssue,
  createGitHubPullRequest,
  deleteBranch,
  emptyWorkspaceSnapshot,
  isValidBranchName,
  listGitHub,
  mergeGitHubPullRequest,
  parseAheadBehind,
  parseCreatedUrl,
  parseGhJsonList,
  parseNumstatLines,
  parseNumstatMap,
  parseStatusEntries,
  parseStatusLines,
  parseWorktreesPorcelain,
  pushWorkspace,
  readGitWorkspace,
  remoteRepository,
  scanPlans,
  unquotePath,
  type GhRunner,
} from '../src/git-workspace.ts'

const cleanups: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const GIT_CONFIG = { gitCommand: 'git', gitTimeoutMs: 10_000, graceMs: 500, maxOutputBytes: 1_048_576 }
const signal = new AbortController().signal

async function fixture(): Promise<{ root: string; repo: string; session: Awaited<ReturnType<typeof plainSession>>; git: Git }> {
  const { path, remove } = await scratch('qilin-git-workspace-')
  cleanups.push(remove)
  const repo = await repository(path)
  await git(repo, 'remote', 'add', 'origin', 'https://fake.test/octo/demo.git')
  await git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  await git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
  await git(repo, 'branch', '--set-upstream-to=origin/main', 'main')
  const record = sandboxRecord()
  const ctx = await gitContext(record, repo)
  cleanups.push(() => ctx.fiber.dispose())
  const session = await plainSession(repo)
  const runner = gitIn(ctx, GIT_CONFIG, session, repo, signal)
  return { root: path, repo, session, git: runner }
}

function isRepoSnapshot(snapshot: { isRepo: boolean }): boolean {
  return snapshot.isRepo
}

describe('git-workspace parsers', () => {
  it('counts porcelain status entries and detects untracked files', () => {
    expect(parseStatusLines(' M a.ts\nM  b.ts\n?? c.ts\nUU d.ts\n')).toEqual({ staged: 2, changed: 2, untracked: 1 })
    expect(parseStatusEntries('R  old.ts -> new.ts\n?? "a b.txt"\n').map(entry => entry.path))
      .toEqual(['new.ts', 'a b.txt'])
  })

  it('sums numstat rows and maps renamed paths', () => {
    expect(parseNumstatLines('3\t2\ta.ts\n-\t-\timage.png\n7\t0\tb.ts\n')).toEqual({ added: 10, removed: 2 })
    const map = parseNumstatMap('1\t4\tsrc/{old => new}/a.ts\n2\t3\tx.ts\n')
    expect(map.get('src/new/a.ts')).toEqual({ added: 1, removed: 4 })
    expect(map.get('x.ts')).toEqual({ added: 2, removed: 3 })
  })

  it('unquotes Git paths and parses worktree/ahead-behind output', () => {
    expect(unquotePath('"a\\tb\\346\\226\\207.md"')).toBe('a\tb文.md')
    expect(parseWorktreesPorcelain('worktree /repo\nbranch refs/heads/main\n\nworktree /repo/w\nbranch refs/heads/w\n\nworktree /bare\nbare\n'))
      .toEqual([{ path: '/repo', branch: 'main', detached: false }, { path: '/repo/w', branch: 'w', detached: false }])
    expect(parseAheadBehind('<3\t>0\n')).toEqual({ ahead: 3, behind: 0 })
    expect(parseAheadBehind('bad')).toEqual({ ahead: 0, behind: 0 })
  })

  it('validates branch names and builds compare URLs', () => {
    expect(isValidBranchName('feature/one')).toBe(true)
    expect(isValidBranchName('-bad')).toBe(false)
    expect(isValidBranchName('a..b')).toBe(false)
    expect(remoteRepository('git@github.com:octo/demo.git')).toEqual({ host: 'github.com', path: 'octo/demo' })
    expect(compareUrl('https://github.com/octo/demo.git', 'main', 'feature/one'))
      .toBe('https://github.com/octo/demo/compare/main...feature/one')
    expect(remoteRepository('file:///tmp/repo')).toBeNull()
    expect(parseCreatedUrl('created https://github.com/o/r/pull/1 and https://github.com/o/r/pull/1\n')).toBe('https://github.com/o/r/pull/1')
    expect(parseGhJsonList('not json')).toEqual([])
    expect(emptyWorkspaceSnapshot().isRepo).toBe(false)
  })

  it('scans plans across configured directories and extracts titles', async () => {
    const { path, remove } = await scratch('qilin-git-plans-')
    cleanups.push(remove)
    await mkdir(join(path, 'plans'), { recursive: true })
    await mkdir(join(path, 'nested', 'plan'), { recursive: true })
    await writeFile(join(path, 'plans', 'alpha.md'), '# Alpha Plan\n')
    await writeFile(join(path, 'nested', 'plan.md'), '# Nested Plan\n')
    const plans = await scanPlans(path)
    expect(plans.map(plan => plan.title).sort()).toEqual(['Alpha Plan', 'Nested Plan'])
    expect(plans.every(plan => typeof plan.when === 'string' && plan.when.length > 0)).toBe(true)
  })

  it('counts untracked newlines without counting an unterminated final line', async () => {
    const { path, remove } = await scratch('qilin-git-lines-')
    cleanups.push(remove)
    await writeFile(join(path, 'a.txt'), 'one\ntwo\n')
    await writeFile(join(path, 'b.txt'), 'one\ntwo')
    await expect(countUntrackedLines(path, 'a.txt\nb.txt\n')).resolves.toBe(3)
  })
})

describe('git-workspace operations', () => {
  it('reads a repository snapshot with branch, remote, plans, and untracked line counts', async () => {
    const { repo, git: runner, session } = await fixture()
    await writeFile(join(repo, 'tracked.txt'), 'initial\nchanged\n')
    await writeFile(join(repo, 'new.txt'), 'one\ntwo\n')
    await mkdir(join(repo, 'plans'), { recursive: true })
    await writeFile(join(repo, 'plans', 'work.md'), '# Work\n')
    const snapshot = await readGitWorkspace(runner, repo)
    expect(isRepoSnapshot(snapshot)).toBe(true)
    expect(snapshot).toMatchObject({
      branch: 'main', hasUpstream: true, defaultBranch: 'main',
      remoteUrl: 'https://fake.test/octo/demo.git', root: repo,
      changed: 1, untracked: 2, added: 4,
    })
    expect(snapshot.files.map(file => file.path).sort()).toEqual(['new.txt', 'plans/', 'tracked.txt'])
    expect(snapshot.plans.map(plan => plan.title)).toEqual(['Work'])
    expect(session.header.cwd).toBe(repo)
  })

  it('creates, checks out, commits, and deletes branches', async () => {
    const { repo, git: runner } = await fixture()
    await createBranch(runner, 'feature/one')
    expect((await git(repo, 'branch', '--show-current')).trim()).toBe('feature/one')
    await writeFile(join(repo, 'new.txt'), 'one\n')
    await commitWorkspace(runner, 'feat: add new file')
    expect((await git(repo, 'log', '-1', '--pretty=%s')).trim()).toBe('feat: add new file')
    await checkoutBranch(runner, 'main')
    await expect(deleteBranch(runner, 'feature/one', false)).rejects.toThrow(/not fully merged/)
    await deleteBranch(runner, 'feature/one', true)
    expect(await git(repo, 'branch', '--list', 'feature/one')).toBe('')
    await expect(deleteBranch(runner, 'main', false)).rejects.toThrow('cannot delete current branch')
    await expect(checkoutBranch(runner, '-bad')).rejects.toThrow('invalid branch name')
    await expect(commitWorkspace(runner, '')).rejects.toThrow('empty or too long message')
    const pushed: string[][] = []
    const fakeGit: Git = async (_name, args) => {
      pushed.push([...args])
      return { stdout: '', stderr: '', exitCode: 0 }
    }
    await pushWorkspace(fakeGit)
    expect(pushed).toEqual([['push']])
  })

  it('creates GitHub work through a supplied gh runner', async () => {
    const { git: _runner } = await fixture()
    void _runner
    const calls: string[][] = []
    const gh: GhRunner = async (args) => {
      calls.push([...args])
      if (args[0] === 'pr' && args[1] === 'create') return { exitCode: 0, stdout: 'https://github.com/octo/demo/pull/7\n', stderr: '' }
      if (args[0] === 'issue' && args[1] === 'create') return { exitCode: 0, stdout: 'https://github.com/octo/demo/issues/9\n', stderr: '' }
      return { exitCode: 0, stdout: '', stderr: '' }
    }
    const fakeGit: Git = async (_name, args) => {
      if (args[0] === 'symbolic-ref') return { stdout: 'feature/work\n', stderr: '', exitCode: 0 }
      if (args[0] === 'rev-list') return { stdout: '0\t2\n', stderr: '', exitCode: 0 }
      return { stdout: '', stderr: '', exitCode: 0 }
    }
    await expect(createGitHubPullRequest(fakeGit, gh, '/repo', { title: 'Fix', body: 'Body', base: 'main' }, signal))
      .resolves.toEqual({ url: 'https://github.com/octo/demo/pull/7' })
    expect(calls.at(-1)).toContain('--base')
    await mergeGitHubPullRequest(gh, '/repo', { number: 7, method: 'squash' }, signal)
    expect(calls.at(-1)).toEqual(['pr', 'merge', '7', '--squash'])
    await expect(createGitHubIssue(gh, '/repo', { title: 'Bug', body: 'Details' }, signal))
      .resolves.toEqual({ url: 'https://github.com/octo/demo/issues/9' })
    await expect(mergeGitHubPullRequest(gh, '/repo', { number: 0 }, signal)).rejects.toThrow('invalid pr number')
    await expect(createGitHubPullRequest(fakeGit, gh, '/repo', { title: '', body: 'x' }, signal)).rejects.toThrow('empty or too long title/body')
    await expect(createGitHubIssue(gh, '/repo', { title: 'x', body: 'x'.repeat(4001) }, signal)).rejects.toThrow('empty or too long title/body')
  })

  it('lists GitHub work and rejects gh failures', async () => {
    const { git: runner, repo } = await fixture()
    const gh: GhRunner = async (args) => {
      if (args[0] === 'repo') return { exitCode: 0, stdout: '{"nameWithOwner":"octo/demo"}', stderr: '' }
      if (args[0] === 'pr') {
        return {
          exitCode: 0, stderr: '',
          stdout: JSON.stringify([{ number: 3, title: 'Fix', headRefName: 'main', isDraft: false, url: 'https://github.com/octo/demo/pull/3', author: { login: 'me' } }]),
        }
      }
      if (args[0] === 'issue') return { exitCode: 0, stderr: '', stdout: JSON.stringify([{ number: 4, title: 'Bug', url: 'https://github.com/octo/demo/issues/4', author: { login: 'me' } }]) }
      return { exitCode: 1, stdout: '', stderr: 'not implemented' }
    }
    await expect(listGitHub(runner, gh, repo, signal)).resolves.toMatchObject({
      repo: 'octo/demo', current: 'main',
      prs: [{ number: 3, current: true, author: 'me' }],
      issues: [{ number: 4, title: 'Bug' }],
    })
    const failing: GhRunner = async () => ({ exitCode: 1, stdout: '', stderr: 'gh auth missing' })
    await expect(listGitHub(runner, failing, repo, signal)).rejects.toThrow('gh auth missing')
  })

  it('exposes the git workspace operations through the panel Remote', async () => {
    const { path, remove } = await scratch('qilin-git-workspace-remote-')
    cleanups.push(remove)
    const repo = await repository(path)
    await git(repo, 'remote', 'add', 'origin', 'https://fake.test/octo/demo.git')
    await git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    await git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
    await git(repo, 'branch', '--set-upstream-to=origin/main', 'main')
    const opened = await bench(repo)
    cleanups.push(() => opened.ctx.fiber.dispose())
    const panel = opened.ctx.forgePanel
    await panel.gitCreateBranch(opened.session, 'feature/workspace', signal)
    await expect(panel.gitBranches(opened.session, signal)).resolves.toEqual({ current: 'feature/workspace', branches: ['feature/workspace', 'main'] })
    await writeFile(join(repo, 'new.txt'), 'hello\n')
    await panel.gitCommit(opened.session, 'feat: new file', signal)
    expect((await git(repo, 'log', '-1', '--pretty=%s')).trim()).toBe('feat: new file')
    await panel.gitCheckout(opened.session, 'main', signal)
    await expect(panel.gitDeleteBranch(opened.session, 'feature/workspace', false, signal)).rejects.toThrow(/not fully merged/)
    await panel.gitDeleteBranch(opened.session, 'feature/workspace', true, signal)
    await expect(panel.gitCompareUrl(opened.session, signal)).resolves.toBe('https://fake.test/octo/demo/compare/main...main')
    await expect(panel.gitSnapshot(opened.session, signal)).resolves.toMatchObject({ isRepo: true, branch: 'main' })
    await expect(panel.gitCheckout(opened.session, '-bad', signal)).rejects.toMatchObject({ code: 'forgePanel/invalid-branch' })
    await expect(panel.gitDeleteBranch(opened.session, 'main', false, signal)).rejects.toThrow(/cannot delete current branch/)
    await expect(panel.gitCommit(opened.session, '', signal)).rejects.toMatchObject({ code: 'gateway/bad-request' })
  })
})
