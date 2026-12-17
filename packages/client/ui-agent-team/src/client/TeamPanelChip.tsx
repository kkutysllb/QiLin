/**
 * The Session header's Team tag: a pill that opens and closes this package's
 * Team page in the right Sidebar. It is pressed while the page's tab is open.
 */
import type { ReactNode } from 'react'
import type { SessionId } from '@qilin-agent/session/types'
import type { TabId } from '@qilin-agent/client-ui-sidebar-right/client'
import { IconAgentsOutlineRegular, Tooltip } from '@qilin-agent/client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@qilin-agent/client-ui-slots'
import type {} from '@qilin-agent/client-ui-conversation/client'
import { TEAM_KIND } from './definition.tsx'
import type { NS } from './locales.ts'
import css from './TeamPanelChip.module.css'

/** Business face of the header tag. */
export interface TeamPanelChipInjected {
  /** Open tabs of every Session, bound by the renderer as useOpenTabs; the pressed state reads the Team tab of the header's Session. */
  hooks: {
    openTabs: {
      getSnapshot(): readonly { readonly sessionId: SessionId; readonly tabId: TabId; readonly kind: string }[]
      subscribe(listener: () => void): () => void
    }
  }
  /** Open the Team page of one conversation in the right Sidebar. */
  openTeam: (sessionId: SessionId) => void
  /** Close the Team page's tab of one conversation. */
  closeTeam: (sessionId: SessionId, tabId: TabId) => void
}

/** Full props of the header tag. */
export type TeamPanelChipProps =
  PropsRuntime<'conversation.session.header.utilities'>
  & InjectFace<TeamPanelChipInjected>
  & PropsLocale<typeof NS>

/**
 * Draw the Team tag. A press opens the Team page, or closes its tab while that
 * page is open.
 * @param props - the header's Session, the open-tabs hook, the two actions, and copy.
 * @returns the tooltip-wrapped tag.
 */
export function TeamPanelChip({ sessionId, useOpenTabs, openTeam, closeTeam, t }: TeamPanelChipProps): ReactNode {
  const openTabId = useOpenTabs(tabs => tabs.find(tab => tab.sessionId === sessionId && tab.kind === TEAM_KIND)?.tabId)
  const open = openTabId !== undefined
  return (
    <Tooltip label={t(open ? 'chip.hide' : 'chip.show')} delayMs={400} side="bottom">
      <button
        type="button"
        className={css.chip}
        aria-pressed={open}
        aria-label={t('chip.label')}
        data-team-chip={open ? 'open' : 'closed'}
        onClick={() => {
          if (openTabId === undefined) openTeam(sessionId)
          else closeTeam(sessionId, openTabId)
        }}
      >
        <IconAgentsOutlineRegular size={14} />
        <span className={css.label}>{t('chip.label')}</span>
      </button>
    </Tooltip>
  )
}
