import { Context } from '@qilin-agent/kylin'
import { onTestFinished } from 'vitest'
import SessionStore from '@qilin-agent/session'
import FileSystem from '@qilin-agent/fs-local'
import Subprocess from '@qilin-agent/subprocess-local'
import Sandbox from '@qilin-agent/sandbox-local'
import SandboxPolicy from '@qilin-agent/sandbox-policy'
import SessionProjections from '@qilin-agent/session-projection'
import type { SandboxMode } from '@qilin-agent/sandbox'
import NodeRuntime from '../src/index.ts'
import type { Config } from '../src/index.ts'

export async function mountRuntime(ctx: Context, config: Config = {}, policy: { mode?: SandboxMode; workspaceRoot?: string } = {}) {
  onTestFinished(async () => { await ctx.fiber.dispose() })
  if (!ctx.get('sessions')) await ctx.use(SessionStore)
  if (!ctx.get('fs')) await ctx.use(FileSystem)
  if (!ctx.get('subprocess')) await ctx.use(Subprocess)
  if (!ctx.get('sandbox')) await ctx.use(Sandbox, {})
  if (!ctx.get('sessionProjections')) await ctx.use(SessionProjections)
  if (!ctx.get('sandboxPolicy')) await ctx.use(SandboxPolicy, { mode: 'danger-full-access', ...policy })
  const fiber = ctx.use(NodeRuntime, config)
  await fiber
  return { runtime: ctx.codingRuntime as NodeRuntime, fiber }
}
