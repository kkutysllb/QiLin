/**
 * The in-process fork provider: a continuable provider whose children inherit
 * the parent's completed steps. The subagent manager selects and cuts that
 * history.
 * @module @qilin-agent/subagent-fork-in-process
 */

import type { Context } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import type {
  SubagentCapabilities,
  SubagentProvider,
} from '@qilin-agent/subagent'

export const name = 'subagent-fork-in-process'
// `tools` is deliberately NOT injected — same rationale as subagent-spawn-in-process: the
// per-run structured runtime gates its capture-tool registration on `tools`
// itself, so this backend's apply timing (and the delegation tool's position
// in the model-visible tool list) is unchanged by structured output.
export const inject = ['subagents']

/** Config: the registry name to register the provider under. */
export interface Config {
  /** Provider name on `ctx.subagents` (default `fork`). */
  providerName: string
}

export const Config: z<Config> = z.object({
  providerName: z.string().default('fork'),
})

/**
 * The fork provider. Supports `depthLimit` and `outputSchema` (via the shared
 * in-process structured runtime), `agentOptions` (merged over the parent
 * route), and `toolFilter`/`persona` (scoped restrict() and a scoped shadowing
 * persona section).
 */
class ForkInProcessProvider implements SubagentProvider {
  readonly capabilities: SubagentCapabilities = {
    agentOptions: true,
    outputSchema: true,
    depthLimit: true,
    toolFilter: true,
    persona: true,
  }
  // A forked child inherits the parent's history except the step in progress.
  readonly inheritsParentContext = true
  readonly continuable = true

  constructor(readonly name: string) {}
}

export function apply(ctx: Context, config: Config): void {
  ctx.subagents.registerProvider(new ForkInProcessProvider(config.providerName))
}
