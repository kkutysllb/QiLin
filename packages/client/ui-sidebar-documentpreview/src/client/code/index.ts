/** Code preview metadata, new-preview settings row, and body registered through the public document extension points. */
import type { Context } from '@qilin-agent/kylin'
import type {} from '@qilin-agent/client-ui-settings/client'
import type {} from '../index.ts'
import { CodeBody } from './CodeBody.tsx'
import type { CodeBodyInjected } from './CodeBody.tsx'
import { SettingsRow } from './SettingsRow.tsx'
import type { NewFilePreviewSettings, SettingsRowInjected } from './SettingsRow.tsx'
import { CODE_EXTENSIONS } from './languages.ts'
import { en, zh } from './locales.ts'

const ID = '@qilin-agent/client-ui-sidebar-documentpreview/code'
const NS = 'sidebarCodePreview'
/** Host entry whose volatile `newFilePreview` field the settings switch edits. */
const SETTINGS_ENTRY = 'ui-sidebar-documentpreview'

/** @param ctx - owning plugin context. Register localized metadata, the matching keyed document body, and the General settings switch. */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }))
  const t = ctx.locale.bind(NS)
  const form = ctx.configForms.get<NewFilePreviewSettings>(SETTINGS_ENTRY)
  ctx.effect(() => ctx.documentPreviews.register({
    id: ID,
    extensions: CODE_EXTENSIONS,
    priority: 'builtin',
    title: () => t('title'),
    loading: 'text-pages',
    wrap: true,
  }))
  ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register(
    {
      name: 'sidebar.right.tab.document', key: ID, locale: NS,
      inject: (): CodeBodyInjected => ({ hooks: { newFilePreview: form } }),
    },
    CodeBody,
  )))
  ctx.effect(() => ctx.configForms.whileServed([SETTINGS_ENTRY], () => ctx.slots.inject('settings.general.item', () =>
    ctx.slots.register({
      name: 'settings.general.item', id: 'new-file-preview', order: 31, locale: NS,
      inject: (): SettingsRowInjected => ({
        hooks: { newFilePreview: form },
        setEnabled: enabled => form.set('newFilePreview', enabled),
      }),
    },
    SettingsRow))), 'ui-sidebar-documentpreview: new file preview setting')
}
