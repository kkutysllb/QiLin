/** Computer use tools for the mounting Agent preset. @module */
import type { Context } from '@qilin-agent/kylin'
import Schema from '@qilin-agent/schemastery'
import type {} from '@qilin-agent/cua'
import type {} from '@qilin-agent/tools'
import type {} from '@qilin-agent/system-prompt'

/** Cordis plugin name. */
export const name = 'tool-cua'
/** The native provider can start or stop independently of the preset. */
export const inject = ['tools', 'systemPrompt']

/** Tool exposed by this preset when native Computer use is available. */
export interface Config {
  /** Defaults to `cua_run_code`. Select `cua` for direct calls or `tools.cua` inside PTC. */
  exposedTool: 'cua' | 'cua_run_code'
}

/** Register the standalone program by default. */
export const Config: Schema<Partial<Config>, Config> = Schema.object({
  exposedTool: Schema.union(['cua', 'cua_run_code']).default('cua_run_code'),
})

/**
 * Mount the tool, guidance and optional skill together for this preset revision.
 * @param ctx - Preset scope owning the contributions.
 * @param config - Tool name requested by this preset.
 * @throws Schema.ValidationError for unknown fields, including a misplaced disable switch.
 */
export function apply(ctx: Context, config: Config): void {
  for (const key of Object.keys(config)) {
    if (key !== 'exposedTool') {
      throw new Schema.ValidationError(
        `Unknown tool-cua config field "${key}". Use exposedTool in config or disabled: true on the plugin row.`, {},
      )
    }
  }
  // Hide the tool, guidance and skill together when the Host switch or preset disables CUA.
  ctx.inject(['cuaTools'], (scope) => {
    scope.cuaTools.mount(scope, config.exposedTool)
  })
}
