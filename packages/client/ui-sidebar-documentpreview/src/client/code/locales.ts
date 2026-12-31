/** Locale-owned code document renderer copy across shipped languages. */
import type { PropsLocale } from '@qilin-agent/client-ui-slots'

/** Translation binding for the source renderer's title and failure notice. */
export type CodeBodyLocale = PropsLocale<'sidebarCodePreview'>

declare module '@qilin-agent/client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Code document renderer name and its failure notice. */
    sidebarCodePreview: keyof typeof zh
  }
}

/** Simplified Chinese dictionary and key source. */
export const zh = {
  title: '代码',
  failed: '代码查看器加载失败',
}

/** English dictionary with the same keys. */
export const en = {
  title: 'Code',
  failed: 'Could not load the code viewer',
} satisfies Record<keyof typeof zh, string>
