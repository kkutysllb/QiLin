import { fileURLToPath } from 'node:url'
import { agentEvents, type Agent } from '@qilin-agent/agent'
import { ToolCallId } from '@qilin-agent/llm'
import { boot, loadOverlayPatches } from '@qilin-agent/app-boot'
import { SessionId } from '@qilin-agent/session'
import type {} from '@qilin-agent/skill'
import type {} from '@qilin-agent/tools'
import { unsupportedInbox } from '@qilin-agent/agent-loop-testkit'

const overlayPaths = process.argv.slice(2)
if (overlayPaths.length === 0) throw new Error('qilin-badge snapshot requires at least one overlay path')
const rootConfigPath = fileURLToPath(new URL('../../../../../packages/bundle/base/tests/fixtures/root.cordis.yml', import.meta.url))
const basePatchPath = fileURLToPath(new URL('../../../../../packages/bundle/base/cordis.patch.yml', import.meta.url))
const ctx = await boot('qilin-badge-snapshot', rootConfigPath, [
  ...loadOverlayPatches('qilin-badge-snapshot', basePatchPath),
  // The badge ships as its own opt-in bundle, whose patch inserts the skill row.
  ...overlayPaths.flatMap(path => loadOverlayPatches('qilin-badge-snapshot', path)),
])

try {
  const agentId = SessionId('qilin-badge-snapshot')
  const session = ctx.sessions.create(agentId, { meta: { cwd: process.cwd() } })
  const agent: Agent = {
    wake: () => {},
    ctx,
    id: agentId,
    options: {},
    session,
    inbox: unsupportedInbox(),
    status: 'idle',
    send: () => {},
    followup: () => {},
    retry: () => { throw new Error('retry is not supported by this Agent stand-in') },
    steer: () => {},
    inject: () => { throw new Error('qilin-badge snapshot must receive the catalog at the step boundary') },
    cancel: () => {},
    runMaintenance: job => job(new AbortController().signal),
    whenIdle: () => Promise.resolve(),
  }
  const decision = await agentEvents(ctx, agent).waterfall(
    'agent/pre-step',
    { messages: [], turn: 1, step: 1, signal: new AbortController().signal },
    () => Promise.resolve({ kind: 'enter' as const, messages: [] }),
  )
  const catalog = decision.kind === 'enter'
    ? decision.messages.find(message => message.role === 'user'
      && message.source.kind === 'skill-catalog')?.content
    : undefined
  const summary = (await ctx.skills.list()).find(skill => skill.name === 'qilin-badge')
  const result = await ctx.tools.execute({
    callId: ToolCallId('qilin-badge-snapshot'),
    name: 'skill',
    arguments: { name: 'qilin-badge' },
    signal: new AbortController().signal,
  })
  process.stdout.write(`${JSON.stringify({ catalog: catalog ?? null, summary: summary ?? null, result })}\n`)
} finally {
  await ctx.fiber.dispose()
}
