/** Locale-owned code renderer name across the shipped languages. */
import type {} from '@qilin-agent/client-ui-slots'

declare module '@qilin-agent/client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Code document renderer name shown in the viewer switcher. */
    sidebarCodePreview: keyof typeof zh
  }
}

/** Simplified Chinese dictionary and key source. */
export const zh = {
  title: '代码',
}

/** English dictionary with the same keys. */
export const en = {
  title: 'Code',
} satisfies Record<keyof typeof zh, string>
