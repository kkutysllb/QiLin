/** Native tool registry compatibility plugin: QiLin's ToolRuntime is native by default. @module */
import type { Context } from '@qilin-agent/kylin'
import type {} from '@qilin-agent/tools'

/** Cordis plugin name. */
export const name = 'native-tool-registry'
/** Tool registration owner. */
export const inject = ['tools']

/**
 * Keep the compatibility row inert; the shared ToolRuntime already serves scoped native tools.
 * @param _ctx - mounting context.
 */
export function apply(_ctx: Context): void { /* native root is built into ToolRuntime */ }
