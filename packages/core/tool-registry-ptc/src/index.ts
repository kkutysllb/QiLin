/**
 * Coding tool registry compatibility row: the no-config row an agent preset
 * carries to present its tools through the generated coding SDK.
 *
 * The tool registry itself stays on the host plane — the agent loop's
 * scheduler, the API proxy's presenters, and every tool plugin are its
 * consumers. What this row owns inside its own scope is the presentation: it
 * waits for the host's coding runtime rather than assuming it (a deployment
 * that composes no runtime fails the preset at mount, named in the preset's
 * activation audit, instead of at the first prompt), then declares the coding
 * presentation for the mounting scope — exactly what
 * `ctx.tools.presentAs('coding')` does. There is no `config.mode`: the coding
 * row means coding; a preset that wants the native default declares no
 * registry row at all (or the inert
 * [`@qilin-agent/tool-registry-native`](../tool-registry-native/README.md)
 * compatibility row).
 * @module @qilin-agent/tool-registry-ptc
 */

import type { Context } from '@qilin-agent/kylin'
import type {} from '@qilin-agent/tools'

/** Cordis plugin name. */
export const name = 'ptc-tool-registry'
/** Tool registration owner; the coding runtime wait is declared inside {@link apply}. */
export const inject = ['tools']

/**
 * Present every agent this composition covers through the coding SDK.
 * @param ctx - the mounting composition's scope context (a preset's standing scope).
 */
export function apply(ctx: Context): void {
  // The wait is the loud failure: an entry still pending on `codingRuntime` is
  // what `qilin-agent-presets` reports as an unusable row, naming this id.
  ctx.inject(['codingRuntime'], (runtimeCtx: Context) => {
    runtimeCtx.tools.presentAs('coding')
  })
}
