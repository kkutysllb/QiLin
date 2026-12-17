// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@qilin-agent/client-store'
import { bindSnapshotSelector, makeTranslate } from '@qilin-agent/client-test-runtime'
import type { SessionId } from '@qilin-agent/session/types'
import type { TabId } from '@qilin-agent/client-ui-sidebar-right/client'
import { TeamPanelChip, type TeamPanelChipProps } from '../src/client/TeamPanelChip.tsx'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const SESSION = 'lead' as SessionId
const OTHER = 'other' as SessionId
const TEAM_TAB = 'team-tab' as TabId

/** One open-tab record as the Sidebar publishes it. */
type OpenTab = { sessionId: SessionId; tabId: TabId; kind: string }

/** One open-tab list as the Sidebar publishes it, with the selector hook the renderer would bind. */
function openTabsOf(...tabs: readonly OpenTab[]) {
  const store = createSnapshotStore<readonly OpenTab[]>(tabs)
  return { store, useOpenTabs: bindSnapshotSelector(store) }
}

const t = makeTranslate(zh) as TeamPanelChipProps['t']

/** The chip's props for one Session; the Session standard props it never reads stay unset. */
function chipProps(sessionId: SessionId, useOpenTabs: TeamPanelChipProps['useOpenTabs'], openTeam: TeamPanelChipProps['openTeam'], closeTeam: TeamPanelChipProps['closeTeam']): TeamPanelChipProps {
  return { sessionId, useOpenTabs, openTeam, closeTeam, t } as TeamPanelChipProps
}

describe('TeamPanelChip', () => {
  it('is raised while the Session has no Team tab, and a press opens the Team page', () => {
    const openTeam = vi.fn()
    const closeTeam = vi.fn()
    // Another Session's Team tab does not press this header's tag.
    const { useOpenTabs } = openTabsOf({ sessionId: OTHER, tabId: TEAM_TAB, kind: 'agent-team' })
    render(<TeamPanelChip {...chipProps(SESSION, useOpenTabs, openTeam, closeTeam)} />)
    const tag = screen.getByRole('button', { name: zh['chip.label'] })
    expect(tag.getAttribute('aria-pressed')).toBe('false')
    expect(tag.textContent).toContain(zh['chip.label'])
    fireEvent.click(tag)
    expect(openTeam).toHaveBeenCalledExactlyOnceWith(SESSION)
    expect(closeTeam).not.toHaveBeenCalled()
  })

  it('is pressed while the Session has a Team tab, follows that tab, and a press closes it', () => {
    const openTeam = vi.fn()
    const closeTeam = vi.fn()
    const { store, useOpenTabs } = openTabsOf({ sessionId: SESSION, tabId: TEAM_TAB, kind: 'agent-team' })
    const view = render(<TeamPanelChip {...chipProps(SESSION, useOpenTabs, openTeam, closeTeam)} />)
    const tag = screen.getByRole('button', { name: zh['chip.label'] })
    expect(tag.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(tag)
    expect(closeTeam).toHaveBeenCalledExactlyOnceWith(SESSION, TEAM_TAB)
    expect(openTeam).not.toHaveBeenCalled()
    // A tab of another kind in the same Session does not press the tag.
    store.set([{ sessionId: SESSION, tabId: TEAM_TAB, kind: 'trajectory' }])
    view.rerender(<TeamPanelChip {...chipProps(SESSION, useOpenTabs, openTeam, closeTeam)} />)
    expect(screen.getByRole('button', { name: zh['chip.label'] }).getAttribute('aria-pressed')).toBe('false')
  })
})
