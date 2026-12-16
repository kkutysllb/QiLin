import { access, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { SandboxUnavailableError } from '@qilin-agent/sandbox'
import LocalSandbox from '@qilin-agent/sandbox-local'
import { runCommand } from '../src/process.ts'
import { announcedAgent, filterCommand, git, harness, repository, testAgent } from './harness.ts'

let ctx: Context | undefined
let root: string | undefined

const sandboxUsable = await (async () => {
  if (process.platform !== 'darwin' && process.platform !== 'linux') return false
  const probe = new Context()
  try {
    await probe.plugin(LocalSandbox)
    await probe.sandbox.confine([process.execPath, '--version'], { mode: 'read-only', workspaceRoot: process.cwd() })
    return true
  } catch (error: unknown) {
    if (error instanceof SandboxUnavailableError) return false
    throw error
  } finally {
    await probe.fiber.dispose()
  }
})()

afterEach(async () => {
  await ctx?.fiber.dispose()
  ctx = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

// The local sandbox's POSIX kernel runners are covered here; Windows ACL enforcement has its own native lane.
// Source-tree repositories stay outside the temporary directories independently writable under workspace-write.
describe.skipIf(!sandboxUsable)('worktree standing sandbox policy', () => {
  it('refuses creation under read-only policy without changing the Session directory', async () => {
    root = await repository(process.cwd())
    const pool = join(root, '.agents', 'worktrees')
    await mkdir(pool, { recursive: true })
    ctx = await harness(root, {}, 'read-only')
    const agent = await testAgent(ctx, root)
    const confine = vi.spyOn(ctx.sandbox, 'confine')
    await expect(ctx.worktrees.create(agent, { name: 'denied' })).rejects.toThrow(/permission denied|operation not permitted|read-only file system/i)
    expect(await readdir(pool)).toEqual([])
    expect(ctx.workingDirectory.get(agent.session)).toBe(root)
    expect(await git(root, 'branch', '--list', 'denied')).toBe('')
    expect(confine.mock.calls.length).toBeGreaterThan(0)
    expect(confine.mock.calls.every(call => call[1].mode === 'read-only' && call[1].workspaceRoot === root)).toBe(true)
  })

  it('creates an unfiltered checkout in the default pool under the source workspace-write grant', async () => {
    root = await repository(process.cwd())
    await writeFile(join(root, '.gitattributes'), '*.txt filter=configured -text\n')
    await git(root, 'add', '.gitattributes')
    await git(root, 'commit', '-m', 'attributes')
    const { command, marker } = await filterCommand(root)
    await git(root, 'config', 'filter.configured.smudge', command)
    await git(root, 'config', 'filter.configured.required', 'true')
    ctx = await harness(root, {}, 'workspace-write')
    const agent = await testAgent(ctx, root)
    const confine = vi.spyOn(ctx.sandbox, 'confine')
    const created = await ctx.worktrees.create(agent, { name: 'allowed' })
    const checkout = join(root, '.agents', 'worktrees', 'allowed')

    expect(created.path).toBe(checkout)
    await expect(access(marker)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readFile(join(checkout, 'tracked.txt'), 'utf8')).toBe('initial\n')
    expect(await git(checkout, 'branch', '--show-current')).toBe('allowed')
    expect(await git(root, 'branch', '--show-current')).toBe('main')
    expect(await git(root, 'worktree', 'list', '--porcelain')).toContain(`worktree ${checkout}`)
    expect(ctx.workingDirectory.get(agent.session)).toBe(checkout)
    expect(confine.mock.calls.length).toBeGreaterThan(0)
    expect(confine.mock.calls.every(call => call[1].mode === 'workspace-write' && call[1].workspaceRoot === root)).toBe(true)
  })

  it('enters an existing worktree under read-only policy with confined read commands, and the boundary stays the source checkout', async () => {
    root = await repository(process.cwd())
    const checkout = join(root, '.agents', 'worktrees', 'existing')
    await git(root, 'worktree', 'add', '-b', 'existing', checkout)
    const before = await git(root, 'worktree', 'list', '--porcelain')
    ctx = await harness(root, {}, 'read-only')
    const agent = await testAgent(ctx, root)
    const confine = vi.spyOn(ctx.sandbox, 'confine')

    await expect(ctx.worktrees.enter(agent, { name: 'existing' })).resolves.toEqual({ path: checkout, branch: 'existing', repositoryRoot: root })
    expect(confine.mock.calls.length).toBeGreaterThan(0)
    expect(confine.mock.calls.every(call => call[1].mode === 'read-only' && call[1].workspaceRoot === root)).toBe(true)
    // QiLin's standing policy is rooted at the Session's workspace root, so entry and exit do not move it.
    expect(ctx.sandboxPolicy.resolve({ session: agent.session }).workspaceRoot).toBe(root)
    expect(await git(root, 'worktree', 'list', '--porcelain')).toBe(before)
    await expect(ctx.worktrees.exit(agent)).resolves.toMatchObject({ path: checkout })
    expect(ctx.sandboxPolicy.resolve({ session: agent.session }).workspaceRoot).toBe(root)
  })

  it('fails to create a worktree from a linked checkout without the linked-worktree grant QiLin does not mount', async () => {
    root = await repository(process.cwd())
    const linked = join(root, 'linked')
    await git(root, 'worktree', 'add', '-b', 'linked', linked)
    ctx = await harness(linked, {}, 'workspace-write')
    const agent = await announcedAgent(ctx, linked)
    // QiLin ports no linked-worktree grant: the standing workspace-write root covers only the linked
    // checkout, so creating a worktree, which locks a ref in the shared Git administration directory,
    // is refused and retains nothing usable.
    await expect(ctx.worktrees.create(agent, { name: 'shared-admin' })).rejects.toMatchObject({ code: 'WORKTREE_COMMAND_FAILED' })
  })

  it('commits inside the worktree the Session created, whose policy root covers the shared Git directory', async () => {
    root = await repository(process.cwd())
    ctx = await harness(root, {}, 'workspace-write')
    const agent = await announcedAgent(ctx, root)
    expect(ctx.sandboxPolicy.resolve({ session: agent.session })).not.toHaveProperty('additionalWritableRoots')
    const created = await ctx.worktrees.create(agent, { name: 'committing' })
    const limits = { timeoutMs: 30_000, graceMs: 1_000, maxOutputBytes: 65_536 }

    // The worktree's index and the repository's objects live in the source checkout's Git directory.
    // QiLin's standing policy stays rooted at the source checkout, so it covers that directory and a
    // commit from inside the worktree is allowed without a separate grant.
    expect(ctx.sandboxPolicy.resolve({ session: agent.session })).toMatchObject({ workspaceRoot: root })
    await runCommand(
      ctx, limits, ctx.sandboxPolicy.resolve({ session: agent.session }), created.path,
      ['git', '-c', 'core.hooksPath=/dev/null', 'commit', '--allow-empty', '-m', 'from the worktree'], new AbortController().signal,
    )
    expect(await git(created.path, 'log', '-1', '--format=%s')).toBe('from the worktree')

    await ctx.worktrees.exit(agent)
    expect(ctx.sandboxPolicy.resolve({ session: agent.session })).toMatchObject({ workspaceRoot: root })
    expect(ctx.sandboxPolicy.resolve({ session: agent.session })).not.toHaveProperty('additionalWritableRoots')
  })

  it('restores a removed worktree under the source checkout boundary while the Session root is the removed directory', async () => {
    root = await repository(process.cwd())
    ctx = await harness(root, {}, 'workspace-write')
    const agent = await testAgent(ctx, root)
    const created = await ctx.worktrees.create(agent, { name: 'restored' })
    expect(ctx.workingDirectory.get(agent.session)).toBe(created.path)
    await rm(created.path, { recursive: true, force: true })
    const confine = vi.spyOn(ctx.sandbox, 'confine')

    expect(await ctx.worktrees.restore(agent, created)).toEqual({ path: created.path, branchRecreated: false })

    expect(await git(created.path, 'branch', '--show-current')).toBe('restored')
    expect(confine.mock.calls.length).toBeGreaterThan(0)
    expect(confine.mock.calls.every(call => call[1].mode === 'workspace-write' && call[1].workspaceRoot === root)).toBe(true)
  })
})
