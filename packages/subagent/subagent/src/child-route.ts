/**
 * Child LLM route authority for the subagent seam.
 *
 * A start may name a provider/model explicitly, a provider may advertise its
 * own default route, and the deployment may set one for every delegation. This
 * module owns the precedence between them and enforces the live Host
 * model-selection setting at the seam, so every backend shares one rule.
 *
 * @module @qilin-agent/subagent/child-route
 */

import type { Agent, AgentOptions } from '@qilin-agent/agent'
import { ReasoningEffortId } from '@qilin-agent/llm'
import { parentAgentOptionsForDelegation } from './child-agent.ts'
import { SubagentError } from './error.ts'
import type { AllowedModelRoute, ChildRouteDefaults, SubagentProvider } from './types.ts'

/** Supplies the user-selected default child route to the seam, or undefined when unset. */
export type ChildRoutePreference = () => AllowedModelRoute | undefined

/** Supplies the current live allowlist to the seam, or undefined when selection is disabled. */
export type ChildRoutePolicyProvider = (parent: Agent) => readonly AllowedModelRoute[] | undefined

/**
 * Exact route identity used for equality checks.
 * @param route - one provider/model pair.
 * @returns a string that is equal exactly when both fields are equal.
 */
export function modelRouteKey(route: AllowedModelRoute): string {
  return `${route.provider}\0${route.model}`
}

/**
 * Reject malformed or duplicate routes at a durable or configuration boundary.
 * @param routes - candidate exact routes.
 * @returns nothing; the assertion narrows `routes` or throws.
 * @throws {SubagentError} `INVALID_MODEL_SELECTION_SETTINGS` for malformed or repeated routes.
 */
export function assertAllowedModelRoutes(routes: unknown): asserts routes is readonly AllowedModelRoute[] {
  if (!Array.isArray(routes)) {
    throw new SubagentError('subagent model selection requires an array of routes', 'INVALID_MODEL_SELECTION_SETTINGS')
  }
  const seen = new Set<string>()
  for (const candidate of routes as readonly unknown[]) {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)
      || !('provider' in candidate) || typeof candidate.provider !== 'string'
      || !('model' in candidate) || typeof candidate.model !== 'string'
      || candidate.provider.length === 0 || candidate.model.length === 0) {
      throw new SubagentError(
        'subagent model selection requires non-empty provider and model ids',
        'INVALID_MODEL_SELECTION_SETTINGS',
      )
    }
    const key = modelRouteKey({ provider: candidate.provider, model: candidate.model })
    if (seen.has(key)) {
      throw new SubagentError(
        `subagent model selection repeats route "${candidate.provider}/${candidate.model}"`,
        'INVALID_MODEL_SELECTION_SETTINGS',
      )
    }
    seen.add(key)
  }
}

/** Whether one option set names a route a caller selected explicitly. */
function namedRoute(options: AgentOptions | undefined): AllowedModelRoute | undefined {
  if (options?.provider === undefined || options.model === undefined) return undefined
  return { provider: options.provider, model: options.model }
}

/**
 * Resolve the child route one start runs on.
 *
 * An explicit request wins and is never rewritten. Otherwise the provider's
 * advertised default applies, then the deployment's. A provider that inherits
 * the parent context keeps the parent route: its child reuses the inherited
 * conversation prefix, and a different model would invalidate that reuse.
 * @param defaults - deployment-level child route, absent when unset.
 * @param provider - the provider that will run the child.
 * @param request - the caller's start request.
 * @returns the request carrying the resolved route, or the original request when no layer applies.
 */
export function resolveChildRoute<R extends { readonly agentOptions?: AgentOptions }>(
  defaults: ChildRouteDefaults | undefined,
  provider: SubagentProvider,
  request: R,
): R {
  if (namedRoute(request.agentOptions) !== undefined) return request
  if (!provider.capabilities.agentOptions) return request
  if (provider.inheritsParentContext) return request
  const route: ChildRouteDefaults | undefined = provider.agentRouteDefaults ?? defaults
  if (route === undefined) return request
  const existing = request.agentOptions ?? {}
  const merged: AgentOptions = {
    ...existing,
    provider: route.provider,
    model: route.model,
    ...(route.reasoningEffort === undefined || existing.reasoningEffort !== undefined
      ? {}
      : { reasoningEffort: ReasoningEffortId(route.reasoningEffort) }),
  }
  return { ...request, agentOptions: merged }
}

/**
 * Whether one allowlist admits a route.
 * @param policy - routes the current setting authorized; undefined permits any route.
 * @param route - the route a start selected.
 * @returns whether the start may proceed.
 */
export function routeAllowedByPolicy(
  policy: readonly AllowedModelRoute[] | undefined,
  route: AllowedModelRoute,
): boolean {
  return policy === undefined
    || policy.some(candidate => modelRouteKey(candidate) === modelRouteKey(route))
}

/**
 * Enforce the current Host setting for an explicitly selected route.
 * @param parent - exact parent Agent whose route bounds disabled selection.
 * @param options - effective child options after route resolution.
 * @param policy - current live allowlist, or undefined when selection is disabled.
 * @throws {SubagentError} `MODEL_ROUTE_NOT_ALLOWED` when the route is outside the live setting.
 */
export function assertChildRouteAuthorized(
  parent: Agent,
  options: AgentOptions | undefined,
  policy: readonly AllowedModelRoute[] | undefined,
): void {
  const route = namedRoute(options)
  if (route === undefined) return
  if (policy === undefined) {
    const parentRoute = namedRoute(parentAgentOptionsForDelegation(parent))
    if (parentRoute !== undefined && modelRouteKey(parentRoute) === modelRouteKey(route)) return
    throw new SubagentError(
      `child LLM route "${route.provider}/${route.model}" is not allowed by the current subagent model selection setting`
      + '; while subagent model selection is disabled, explicit selection is limited to the parent route',
      'MODEL_ROUTE_NOT_ALLOWED',
    )
  }
  if (policy.some(candidate => modelRouteKey(candidate) === modelRouteKey(route))) return
  throw new SubagentError(
    `child LLM route "${route.provider}/${route.model}" is not allowed by the current subagent model selection setting`,
    'MODEL_ROUTE_NOT_ALLOWED',
  )
}
