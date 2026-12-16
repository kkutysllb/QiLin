/** Small mail-state glyphs used by the Session context menu. */
import type { ReactElement } from 'react'

/** Props of a menu glyph. */
export interface MailIconProps {
  /** Square edge in pixels; defaults to the menu's 16px slot. */
  readonly size?: number
}

/**
 * Closed-envelope glyph for an unread Session that the menu can mark read.
 * @param props - rendered square size.
 * @returns the inline SVG glyph.
 */
export function MailReadIcon({ size = 16 }: MailIconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 6.5L7.4 2.45C7.756 2.183 8.244 2.183 8.6 2.45L14 6.5V12.5C14 13.052 13.552 13.5 13 13.5H3C2.448 13.5 2 13.052 2 12.5V6.5Z" />
      <path d="M2.5 7L8 10.5L13.5 7M2.5 13L6 9.5M13.5 13L10 9.5" />
    </svg>
  )
}

/**
 * Open-envelope glyph for a read Session that the menu can mark unread.
 * @param props - rendered square size.
 * @returns the inline SVG glyph.
 */
export function MailUnreadIcon({ size = 16 }: MailIconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8.5 3.5H3C2.448 3.5 2 3.948 2 4.5V11.5C2 12.052 2.448 12.5 3 12.5H13C13.552 12.5 14 12.052 14 11.5V7" />
      <path d="M2.5 4.5L8 8.5L10.5 6.7" />
      <circle cx="12.5" cy="3.5" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  )
}
