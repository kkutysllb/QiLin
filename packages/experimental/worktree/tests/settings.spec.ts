/** The service's Plugins page is the Forge panel's row page, not a generated Settings page. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, it } from 'vitest'
import AgentRegistry from '@qilin-agent/agent'
import LocalFileSystem from '@qilin-agent/fs-local'
import SandboxPolicyService from '@qilin-agent/sandbox-policy'
import SessionProjectionRegistry from '@qilin-agent/session-projection'
import LocalSubprocessRuntime from '@qilin-agent/subprocess-local'
import SystemPrompt from '@qilin-agent/system-prompt'
import WorkingDirectoryService from '@qilin-agent/working-directory'
import { omitsGeneratedPage } from '../../../settings/settings/tests/live-config.ts'
import WorktreeService from '../src/index.ts'
import { UnusedSandbox } from './harness.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

it('keeps its own instance off the generated Settings pages', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qilin-worktree-settings-'))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  await omitsGeneratedPage(async (ctx) => {
    await ctx.use(SessionProjectionRegistry)
    await ctx.use(AgentRegistry)
    await ctx.use(SystemPrompt)
    await ctx.use(LocalFileSystem, { cwd: root })
    await ctx.use(LocalSubprocessRuntime)
    await ctx.use(UnusedSandbox)
    await ctx.use(SandboxPolicyService, { mode: 'danger-full-access', workspaceRoot: root })
    await ctx.use(WorkingDirectoryService)
    return { fiber: ctx.use(WorktreeService) }
  })
})
