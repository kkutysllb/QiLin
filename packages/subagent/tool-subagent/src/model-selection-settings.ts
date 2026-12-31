/** Host-owned opt-in setting for model-selectable subagent delegation. */
import type { Volatile } from '@qilin-agent/kylin'
import type { Agent } from '@qilin-agent/agent'

import { Context, Service } from '@qilin-agent/kylin'
import { SubagentError } from '@qilin-agent/subagent'
import z from '@qilin-agent/schemastery'
import {
  AllowedModelRouteSchema,
  assertAllowedModelRoutes,
  type AllowedModelRoute,
} from './model-selection.ts'
import { parentDelegationOptions } from './parent-options.ts'

declare module '@qilin-agent/kylin' {
  interface Context {
    /** User preference read for explicit child route selection and route discovery. */
    subagentModelSelection: SubagentModelSelectionConfig
  }
}

/** Optional deployment base for the preference; the shipped composition defaults it off. */
export interface Config {
  /** Whether Agents may select authorized child models. */
  enabled: Volatile<boolean>
  /** Manually authorized routes, independent of the current default. */
  allowedModels: Volatile<AllowedModelRoute[]>
  /** Also authorize the calling Agent's route. Omission retains the legacy exact list. */
  allowParentModel: Volatile<boolean | undefined>
  /** Route that replaces parent inheritance for children started without route fields; omission inherits the parent route. */
  defaultModel: Volatile<AllowedModelRoute | undefined>
}

/** Host settings owner whose current value authorizes explicit child routes in every Session. */
export class SubagentModelSelectionConfig extends Service {
  static Config = z.object({
    enabled: z.boolean().default(false).volatile(),
    allowedModels: z.array(AllowedModelRouteSchema).default([]).volatile(),
    // Omitted stays absent: older settings authorize only their explicit list.
    allowParentModel: (z.boolean() as z<boolean | undefined>).default(undefined).volatile(),
    // Omitted stays absent: the seam distinguishes "no default" from a route.
    defaultModel: AllowedModelRouteSchema.default(undefined as unknown as AllowedModelRoute).volatile(),
  })

  constructor(ctx: Context, private config: Config) {
    super(ctx, 'subagentModelSelection')
    // The seam owns route resolution and live authorization for every backend,
    // so this row publishes both there instead of letting each tool read them.
    ctx.inject(['subagents'], (seamCtx: Context) => {
      // The injection guarantees the service, so the seam reads directly.
      const subagents = seamCtx.subagents
      seamCtx.effect(() => {
        const disposePreference = subagents.setChildRoutePreference(() => this.defaultRoute())
        const disposePolicy = subagents.setChildRoutePolicyProvider((parent: Agent) => {
          const parentOptions = parentDelegationOptions(parent)
          const route = parentOptions.provider === undefined || parentOptions.model === undefined
            ? undefined
            : { provider: parentOptions.provider, model: parentOptions.model }
          return this.allowedRoutes(route)
        })
        return () => {
          disposePreference()
          disposePolicy()
        }
      })
    })
  }

  /**
   * Read the routes authorized for this call. When `allowParentModel` is set, include the
   * default and, if requested, the parent. Older settings authorize only the explicit list.
   * @param parent - Calling Agent's current route. Omit when no parent route is available.
   * @returns Detached, distinct routes, or undefined when selection is disabled.
   * @throws {SubagentError} `INVALID_MODEL_SELECTION_SETTINGS` for a malformed or repeated
   *   manual route or an empty legacy list. Disabled settings do not validate routes.
   */
  allowedRoutes(parent?: AllowedModelRoute): AllowedModelRoute[] | undefined {
    if (!this.config.enabled.get()) return undefined
    const allowedModels = this.config.allowedModels.get()
    assertAllowedModelRoutes(allowedModels)
    const allowParent = this.config.allowParentModel.get()
    if (allowParent === undefined && allowedModels.length === 0) {
      throw new SubagentError(
        'enabled subagent model selection requires at least one allowed model',
        'INVALID_MODEL_SELECTION_SETTINGS',
      )
    }
    const routes = allowedModels.map(route => ({ ...route }))
    if (allowParent === undefined) return routes
    const add = ({ provider, model }: AllowedModelRoute) => {
      if (!routes.some(route => route.provider === provider && route.model === model)) routes.push({ provider, model })
    }
    const fixed = this.defaultRoute()
    if (fixed !== undefined) add(fixed)
    if (parent !== undefined && (allowParent || fixed === undefined)) add(parent)
    return routes
  }

  /**
   * Read the route a child uses when its delegation names none. Each call
   * samples the live setting, independently of `enabled` and `allowedModels`.
   * @returns a detached route, or undefined when the setting names none.
   */
  defaultRoute(): AllowedModelRoute | undefined {
    const route = this.config.defaultModel.get()
    return route === undefined ? undefined : { ...route }
  }
}

export const name = 'subagent-model-selection-settings'
export default SubagentModelSelectionConfig
