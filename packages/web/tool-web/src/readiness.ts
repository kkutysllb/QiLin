/**
 * Per-Agent visibility for the web tools: each Agent sees `web_search` / `web_fetch` only
 * while the chat route of its next step can authenticate through the selected provider. The
 * registry keeps the tool globally registered; visibility is enforced with a scoped
 * `agent.ctx.tools.restrict({ deny })` per Agent, lifted when the same check answers ready.
 *
 * Checks run when the plugin loads, when an Agent is created, when that Agent's Session
 * records a model selection or a request header (the two carriers of the chat route), when a
 * credential changes, and when the set of registered web providers changes. A newer check for
 * one Agent supersedes an older one's answer, and a check that settles after plugin unload is
 * dropped. A rejected check hides the tool from that Agent and logs one warning per provider
 * until a check for that provider succeeds.
 * @module @qilin-agent/tool-web/readiness
 */
import type { Context } from '@qilin-agent/kylin'
import type { Agent } from '@qilin-agent/agent'
import type {} from '@qilin-agent/credentials'
import type { ToolDefinition } from '@qilin-agent/tools'

/** The chat route provider an Agent's next step would use, when its Session knows one. */
function routeProvider(agent: Agent): string | undefined {
  // The latest request context names the provider that served the Agent's latest model request;
  // the request-header projection is the same fact before the first response settles. Before
  // the first request, the Agent's creation options carry the default route it will use.
  return agent.session.requestContext()?.provider
    ?? agent.session.requestHeader()?.config.provider
    ?? agent.options.provider
}

/**
 * Gate one web tool per Agent on its route's readiness, as described in the module contract.
 * @param ctx - plugin context owning the registrations and their listeners.
 * @param tool - web tool definition, registered globally so unrestricted scopes keep working.
 * @param ready - whether the selected provider can authenticate for the route; `provider` is
 *   undefined when the Agent has no recorded route.
 */
export function addWhenRouteReady(
  ctx: Context, tool: ToolDefinition, ready: (provider: string | undefined) => Promise<boolean>,
): void {
  ctx.tools.register(tool)
  let closed = false
  ctx.effect(() => () => { closed = true }, `tool-web.${tool.name}.checks`)
  // The latest check per Agent; a newer check's token supersedes an older answer.
  const checks = new WeakMap<Agent, { provider: string | undefined }>()
  // Route overrides recorded by model selection and request headers while this plugin runs.
  const routes = new WeakMap<Agent, string | undefined>()
  // The restriction each not-ready Agent currently carries, lifted when ready again.
  const restrictions = new WeakMap<Agent, () => void>()
  // Providers whose failed check was already reported; a successful check re-arms the warning.
  const failing = new Set<string | undefined>()

  const check = async (agent: Agent, provider: string | undefined = routes.get(agent) ?? routeProvider(agent)): Promise<void> => {
    const latest = { provider }
    checks.set(agent, latest)
    let available = false
    try {
      available = await ready(latest.provider)
      failing.delete(latest.provider)
    } catch (error: unknown) {
      if (!failing.has(latest.provider)) {
        failing.add(latest.provider)
        if (!closed) {
          ctx.logger.warn(
            `tool-web: cannot check whether ${tool.name} is available on provider ${JSON.stringify(latest.provider)}`
            + ` (Session ${agent.id}); Agents on that provider do not see it until a later check succeeds.`
            + " Check that provider's web credentials and settings",
          )
          ctx.logger.warn(error)
        }
      }
    }
    if (closed || checks.get(agent) !== latest) return
    const restriction = restrictions.get(agent)
    if (available) {
      restriction?.()
      if (restriction !== undefined) restrictions.delete(agent)
    } else if (restriction === undefined) {
      try { restrictions.set(agent, agent.ctx.tools.restrict({ deny: [tool.name] })) }
      catch (error: unknown) {
        // Without the scoped restriction the tool stays visible and reports its own
        // structured failure at execution, so containment is safe.
        ctx.logger.warn(`tool-web: cannot restrict ${tool.name} for Session ${agent.id}`)
        ctx.logger.warn(error)
      }
    }
  }
  const checkInBackground = (agent: Agent, provider?: string): void => {
    check(agent, provider).catch((error: unknown) => {
      if (!closed) ctx.logger.warn(`tool-web: cannot update ${tool.name} for Session ${agent.id}`)
      ctx.logger.warn(error)
    })
  }
  const checkAll = (): void => {
    for (const agent of ctx.get('agents')?.list() ?? []) checkInBackground(agent)
  }
  ctx.on('agent/created', ({ agent }) => {
    routes.delete(agent)
    checkInBackground(agent)
  })
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'model/selection' && event.type !== 'request/header') return
    const agent = ctx.get('agents')?.get(session.id)
    if (agent === undefined) return
    const provider = event.type === 'model/selection' ? event.data.provider : event.data.header.config.provider
    // A recorded selection or request changes the route only when it names another provider.
    if (checks.get(agent)?.provider === provider) return
    routes.set(agent, provider)
    checkInBackground(agent, provider)
  })
  ctx.on('credentials/reference-updated', () => { checkAll() })
  ctx.on('credentials/record-updated', () => { checkAll() })
  ctx.on('web/providers-changed', () => { checkAll() })
  checkAll()
}
