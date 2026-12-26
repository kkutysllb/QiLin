/** Host configuration for browser document previews. */
import type { Context } from '@qilin-agent/kylin'
import type {} from '@qilin-agent/host-webserver'
import type { Config } from './config.ts'

export { Config } from './config.ts'

/**
 * Embed validated preview settings in browser pages.
 * @param ctx - Host context serving browser pages.
 * @param config - Cache limits and a plain boolean preview-switch snapshot adopted when the page loads.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.on('webserver/index-inject', (table) => {
    table.push({
      kind: 'global',
      name: '__QILIN_DOCUMENT_PREVIEW_CONFIG__',
      value: { office: config.office, excel: config.excel, newFilePreview: config.newFilePreview.get() },
    })
  })
}
