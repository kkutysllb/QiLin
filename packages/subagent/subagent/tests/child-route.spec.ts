/**
 * The seam owns the child route: an explicit request wins, then the provider's
 * advertised default, then the deployment's, and a provider that inherits the
 * parent context keeps the parent route so its inherited prefix stays reusable.
 * The Session-owned allowlist bounds every selected route.
 */

import type { Agent } from '@qilin-agent/agent'
import { ReasoningEffortId } from '@qilin-agent/llm'
import { Session, SessionId } from '@qilin-agent/session'
import { describe, expect, it } from 'vitest'
import {
  SubagentError, assertAllowedModelRoutes, assertChildRouteAuthorized,
  resolveChildRoute, routeAllowedByPolicy,
} from '@qilin-agent/subagent'
import type { AllowedModelRoute, ChildRouteDefaults, SubagentProvider } from '@qilin-agent/subagent'

const ROUTES: readonly AllowedModelRoute[] = [
  { provider: 'zai-coding-cn', model: 'glm-5.3' },
  { provider: 'deepseek-official', model: 'deepseek-flash' },
]

/** One provider fixture; capabilities default to supporting child agent options. */
function provider(overrides: Partial<SubagentProvider> = {}): SubagentProvider {
  return {
    name: 'spawn',
    capabilities: { agentOptions: true, outputSchema: false, depthLimit: false, toolFilter: false, persona: false },
    inheritsParentContext: false,
    ...overrides,
  }
}

/** A start request carrying only what route resolution reads. */
interface RouteRequest {
  readonly agentOptions?: {
    readonly provider?: string
    readonly model?: string
    readonly reasoningEffort?: ReturnType<typeof ReasoningEffortId>
  }
}

describe('child route resolution', () => {
  it('keeps an explicit request route untouched', () => {
    const request: RouteRequest = { agentOptions: { provider: 'deepseek-official', model: 'deepseek-flash' } }
    const resolved = resolveChildRoute({ provider: 'zai-coding-cn', model: 'glm-5.3' }, provider(), request)
    expect(resolved).toBe(request)
  })

  it('prefers the provider route over the deployment default', () => {
    const resolved: RouteRequest = resolveChildRoute(
      { provider: 'zai-coding-cn', model: 'glm-5.3' },
      provider({ agentRouteDefaults: { provider: 'alpha', model: 'alpha-large' } }),
      {},
    )
    expect(resolved.agentOptions).toMatchObject({ provider: 'alpha', model: 'alpha-large' })
  })

  it('applies the deployment default when no other layer names a route', () => {
    const defaults: ChildRouteDefaults = { provider: 'zai-coding-cn', model: 'glm-5.3' }
    const resolved: RouteRequest = resolveChildRoute(defaults, provider(), {})
    expect(resolved.agentOptions).toMatchObject({ provider: 'zai-coding-cn', model: 'glm-5.3' })
  })

  it('keeps an inheriting provider on the parent route', () => {
    const request: RouteRequest = {}
    const resolved = resolveChildRoute({ provider: 'zai-coding-cn', model: 'glm-5.3' },
      provider({ name: 'fork', inheritsParentContext: true }), request)
    expect(resolved).toBe(request)
  })

  it('keeps a provider without agent options untouched', () => {
    const request: RouteRequest = {}
    const resolved = resolveChildRoute({ provider: 'zai-coding-cn', model: 'glm-5.3' },
      provider({ capabilities: { agentOptions: false, outputSchema: false, depthLimit: false, toolFilter: false, persona: false } }),
      request)
    expect(resolved).toBe(request)
  })

  it('adds the default effort only when the request names none', () => {
    const withDefault = resolveChildRoute(
      { provider: 'zai-coding-cn', model: 'glm-5.3', reasoningEffort: 'high' }, provider(), {},
    ) as RouteRequest
    expect(withDefault.agentOptions?.reasoningEffort).toBe(ReasoningEffortId('high'))
    const kept = resolveChildRoute(
      { provider: 'zai-coding-cn', model: 'glm-5.3', reasoningEffort: 'high' }, provider(),
      { agentOptions: { reasoningEffort: ReasoningEffortId('low') } },
    ) as RouteRequest
    expect(kept.agentOptions?.reasoningEffort).toBe(ReasoningEffortId('low'))
  })
})

/** A parent Agent over one detached Session, which is all the route reader touches. */
function parentOn(session: Session, options: Agent['options'] = {}): Agent {
  return { id: session.id, session, options } as Agent
}

describe('live route authorization', () => {
  const parent = parentOn(Session.create(SessionId('parent')), {
    provider: 'zai-coding-cn',
    model: 'glm-5.3',
  })

  it('limits explicit selection to the parent route while the setting is disabled', () => {
    expect(() => {
      assertChildRouteAuthorized(parent, { provider: 'zai-coding-cn', model: 'glm-5.3' }, undefined)
    }).not.toThrow()
    let thrown: unknown
    try {
      assertChildRouteAuthorized(parent, { provider: 'zai-coding-cn', model: 'glm-9' }, undefined)
    } catch (error: unknown) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(SubagentError)
    expect((thrown as SubagentError).code).toBe('MODEL_ROUTE_NOT_ALLOWED')
    expect((thrown as Error).message).toContain('is limited to the parent route')
  })

  it('rejects a route the live allowlist does not authorize', () => {
    expect(() => {
      assertChildRouteAuthorized(parent, { provider: 'zai-coding-cn', model: 'glm-5.3' }, ROUTES)
    }).not.toThrow()
    expect(() => {
      assertChildRouteAuthorized(parent, { provider: 'zai-coding-cn', model: 'glm-9' }, ROUTES)
    }).toThrow('is not allowed by the current subagent model selection setting')
  })

  it('leaves a start without a named route unchecked', () => {
    expect(() => {
      assertChildRouteAuthorized(parent, { reasoningEffort: ReasoningEffortId('high') }, ROUTES)
    }).not.toThrow()
  })
})

describe('route authorization', () => {
  it('admits any route without a policy', () => {
    expect(routeAllowedByPolicy(undefined, ROUTES[0]!)).toBe(true)
  })

  it('admits an authorized route and rejects another', () => {
    expect(routeAllowedByPolicy(ROUTES, { provider: 'zai-coding-cn', model: 'glm-5.3' })).toBe(true)
    expect(routeAllowedByPolicy(ROUTES, { provider: 'zai-coding-cn', model: 'glm-4.5' })).toBe(false)
  })

  it('rejects malformed or repeated route policies with a typed setting error', () => {
    expect(() => { assertAllowedModelRoutes([{ provider: 'a', model: 'b' }, { provider: 'a', model: 'b' }]) })
      .toThrow('repeats route')
    let thrown: unknown
    try {
      assertAllowedModelRoutes([{ provider: '', model: 'b' }])
    } catch (error: unknown) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(SubagentError)
    expect((thrown as SubagentError).code).toBe('INVALID_MODEL_SELECTION_SETTINGS')
    expect(() => { assertAllowedModelRoutes('routes') }).toThrow(/array of routes/)
  })
})
