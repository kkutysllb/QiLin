/** Locale-owned code renderer name, CodeBlock controls, and the new-preview settings row. */
import type {} from '@qilin-agent/client-ui-slots'

declare module '@qilin-agent/client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Code document renderer name, its legacy copy controls, and the new-preview settings row. */
    sidebarCodePreview: keyof typeof zh
  }
}

/** Simplified Chinese dictionary and key source. */
export const zh = {
  title: '代码',
  copy: '复制',
  copied: '已复制',
  'settings.title': '启用新版文件预览',
  'settings.error': '设置未保存，请重试',
}

/** English dictionary with the same keys. */
export const en = {
  title: 'Code',
  copy: 'Copy',
  copied: 'Copied',
  'settings.title': 'Enable new file preview',
  'settings.error': 'Setting was not saved, try again',
} satisfies Record<keyof typeof zh, string>
