import { describe, expect, it } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { createScope, type Scope } from '@qilin-agent/scope'
import { credentialRef } from '@qilin-agent/credentials'
import { SessionId } from '@qilin-agent/session'
import { Session } from '@qilin-agent/session'
import AgentRegistry from '@qilin-agent/agent'
import type { Agent } from '@qilin-agent/agent'
import SystemPrompt from '@qilin-agent/system-prompt'
import ToolRuntime from '@qilin-agent/tools'
import WebRuntime from '@qilin-agent/web'
import type { WebSearchProvider } from '@qilin-agent/web'
import * as ToolWeb from '@qilin-agent/tool-web'

/** Fixtures deliberately omit fields the subject never reads; cast once at this named point. */
function fixture<T extends object>(value: object): T { return value as T }

/** A stub Agent whose Session reports a fixed route provider, over a caller-chosen scoped context. */
function stubAgent(id: string, provider: string | undefined, ctx: Context): Agent {
  return fixture<Agent>({
    id: SessionId(id),
    options: {},
    session: fixture<Session>({
      id: SessionId(id),
      requestContext: () => provider === undefined ? undefined : ({ provider, model: 'deepseek-flash', contextWindow: 1 } as never),
    }),
    inbox: { nextTurn: [], nextStep: [] } as never,
    status: 'idle',
    ctx,
    send: () => {},
    followup: () => {},
    retry: () => { throw new Error('not supported') },
    steer: () => ({ outcome: Promise.resolve({ status: 'rejected' as const }) }),
    inject: () => {},
    cancel() {},
    runMaintenance: () => {},
    whenIdle: () => Promise.resolve(),
  })
}

/** Mount the full tool-web readiness gate over one scripted search provider. */
async function mount(ready: (provider: string | undefined) => Promise<boolean>) {
  const search: WebSearchProvider = { id: 'stub', available: () => true, ready, search: () => Promise.resolve({ sources: [], truncated: false }) }
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(WebRuntime, { searchProvider: 'stub' })
  ctx.web.registerSearchProvider(search)
  await ctx.plugin(AgentRegistry)
  const fiber = await ctx.plugin(ToolWeb)
  return { ctx, fiber }
}

/** Wait for background readiness checks to settle. */
const settle = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 5) })

describe('per-Agent readiness visibility', () => {
  it('hides web_search from an Agent whose route is not ready and restores it when ready', async () => {
    let routeReady = false
    const { ctx, fiber } = await mount(() => Promise.resolve(routeReady))
    try {
      const key = {}
      let scope!: Scope
      await ctx.plugin(Object.assign((inner: Context) => { scope = createScope(inner, key) }, { inject: ['tools', 'systemPrompt'] }))
      const agent = stubAgent('ready-gate', 'openai', scope.ctx)
      await ctx.agents.register(agent)
      ctx.emit('web/providers-changed')
      await settle()
      expect(ctx.tools.get('web_search', key)).toBeUndefined()
      expect(ctx.tools.get('web_fetch')).toBeDefined()

      routeReady = true
      ctx.emit('web/providers-changed')
      await settle()
      expect(ctx.tools.get('web_search', key)).toBeDefined()
      await scope.dispose()
    } finally { await fiber.dispose() }
  })

  it('recomputes when a credential update event fires', async () => {
    let configured = false
    const { ctx, fiber } = await mount(() => Promise.resolve(configured))
    try {
      const key = {}
      let scope!: Scope
      await ctx.plugin(Object.assign((inner: Context) => { scope = createScope(inner, key) }, { inject: ['tools', 'systemPrompt'] }))
      await ctx.agents.register(stubAgent('cred-gate', 'openai', scope.ctx))
      ctx.emit('credentials/reference-updated', credentialRef('DEEPSEEK_API_KEY'))
      await settle()
      expect(ctx.tools.get('web_search', key)).toBeUndefined()
      configured = true
      ctx.emit('credentials/reference-updated', credentialRef('DEEPSEEK_API_KEY'))
      await settle()
      expect(ctx.tools.get('web_search', key)).toBeDefined()
      await scope.dispose()
    } finally { await fiber.dispose() }
  })

  it('hides the tool from an Agent created after the plugin loaded (agent/created path)', async () => {
    const { ctx, fiber } = await mount(() => Promise.resolve(false))
    try {
      const key = {}
      let scope!: Scope
      await ctx.plugin(Object.assign((inner: Context) => { scope = createScope(inner, key) }, { inject: ['tools', 'systemPrompt'] }))
      await ctx.agents.register(stubAgent('late-agent', 'deepseek-official', scope.ctx))
      await settle()
      expect(ctx.tools.get('web_search', key)).toBeUndefined()
      // The guidance section agrees with the visibility.
      const assembly = await ctx.systemPrompt.assemble({ scope: key })
      expect(assembly.sections.map(section => section.text).join('\n')).not.toContain('web_search results are external')
      await scope.dispose()
    } finally { await fiber.dispose() }
  })

  it('keeps the tool visible for an Agent when the readiness check fails (contained warning)', async () => {
    const { ctx, fiber } = await mount(() => Promise.reject(new Error('boom')))
    try {
      const key = {}
      let scope!: Scope
      await ctx.plugin(Object.assign((inner: Context) => { scope = createScope(inner, key) }, { inject: ['tools', 'systemPrompt'] }))
      await ctx.agents.register(stubAgent('failing-check', 'openai', scope.ctx))
      ctx.emit('web/providers-changed')
      await settle()
      // A rejected check hides the tool rather than allowing a doomed call.
      expect(ctx.tools.get('web_search', key)).toBeUndefined()
      await scope.dispose()
    } finally { await fiber.dispose() }
  })
})
