/** Conversation header More button that opens the shared Session actions menu. */
import { useCallback, type MouseEvent } from 'react'
import { IconEllipsisOutlineRegular } from '@qilin-agent/client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@qilin-agent/client-ui-slots'
import type {} from '@qilin-agent/client-ui-conversation/client'
import css from './rows/Rows.module.css'

/** Opens the shared menu for the header's captured Session. */
export interface SessionHeaderMenuInjected {
  /** Open the menu below the activated button. */
  open: (point: { readonly x: number; readonly y: number }) => void
}

/** Props of the conversation header More button. */
export type SessionHeaderMenuProps = PropsRuntime<'conversation.session.header.utilities'>
  & PropsLocale<'workspace'>
  & InjectFace<SessionHeaderMenuInjected>

/**
 * Render the header's context-menu trigger.
 * @param props - localized label and the menu opener for the current Session.
 * @returns the ellipsis button.
 */
export function SessionHeaderMenu({ open, t }: SessionHeaderMenuProps) {
  const show = useCallback((event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation()
    const rect = event.currentTarget.getBoundingClientRect()
    open({ x: rect.left, y: rect.bottom })
  }, [open])
  return (
    <button type="button" className={css.iconButton} aria-label={t('header.more')} aria-haspopup="menu" onClick={show}>
      <IconEllipsisOutlineRegular />
    </button>
  )
}
