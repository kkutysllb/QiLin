/**
 * Publish connection-owned MCP resources, literal server instructions, and the
 * on-demand tool catalog.
 *
 * @module @qilin-agent/mcp-client
 */

import type { Context } from '@qilin-agent/kylin'
import type { McpResourceProvider } from '@qilin-agent/mcp-resources'
import type {} from '@qilin-agent/system-prompt'

/** Connection-owned values used by the resource and prompt consumers. */
export interface ServerContext {
  /** Resource access through the current connection generation. */
  resources: McpResourceProvider
  /**
   * Read the last successfully connected server's attributed instructions.
   * @returns literal prompt text, or an empty string when no server instructions are active.
   */
  instructions(): string
}

/**
 * Contribute server context to the services enabled by this composition.
 * @param ctx - server plugin's registration scope and effect owner.
 * @param server - configured server identity.
 * @param connection - live resource operations, successful instruction snapshot, and optional on-demand catalog.
 */
export function registerServerContext(ctx: Context, server: string, connection: ServerContext & { catalog?(): string }): void {
  ctx.inject(['mcpResources'], (inner) => {
    inner.mcpResources.register(server, connection.resources)
  })
  ctx.inject(['systemPrompt'], (inner) => {
    inner.systemPrompt.section({
      name: `mcp:${server}`,
      order: inner.systemPrompt.getSectionOrder('MCP_SERVERS'),
      interpolate: false,
      text: () => {
        const instructions = connection.instructions()
        const catalog = connection.catalog?.() ?? ''
        return [instructions, catalog].filter(part => part !== '').join('\n\n')
      },
    })
  })
}
