// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { SessionListState } from '@qilin-agent/api-session-controller/client'
import type { WorkspaceSnapshot } from '@qilin-agent/api-workspace-controller/client'
import type { SessionStatusSnapshot } from '@qilin-agent/client-ui-session-status/client'
import type { GlobalStandardProps } from '@qilin-agent/client-ui-slots'
import { createSnapshotStore } from '@qilin-agent/client-store'
import { allowAllAccess, bindSnapshotSelector, contextMenuHook, makeTranslate, responsiveHooks, themeHooks } from '@qilin-agent/client-test-runtime'
import { TranscriptViewRow, type TranscriptViewRowProps } from '../src/client/settings/TranscriptViewRow.tsx'
import type { TranscriptViewMode } from '../src/chat-settings.ts'
import type { CollapseTiming } from '../src/client/presentation-policy.ts'
import { en, zh } from '../src/client/locale.ts'

afterEach(cleanup)

function emptySessions() {
  return bindSnapshotSelector(createSnapshotStore<SessionListState>({
    ids: [], byId: {}, phase: 'ready', projectionsBySession: {},
  }))
}

function emptyWorkspaces() {
  return bindSnapshotSelector(createSnapshotStore<WorkspaceSnapshot>({
    items: [], archivedSessionIds: [], pinnedSessionIds: [], deletingSessionIds: [], capabilities: { sessionDelete: false }, state: 'idle', phase: 'ready', error: null,
  }))
}

function noPendingInteraction() {
  return bindSnapshotSelector(createSnapshotStore<SessionStatusSnapshot>(new Map()))
}

// The resource hook the resources plugin merges into GlobalStandardProps; this row reads no address.
const useResource = (() => ({ status: 'none' as const, value: undefined, failure: undefined })) as GlobalStandardProps['useResource']

function mount(mode: TranscriptViewMode = 'compact', dictionary: typeof en | typeof zh = en) {
  const source = createSnapshotStore(mode)
  const setTranscriptView = vi.fn((next: TranscriptViewMode) => { source.set(next) })
  const collapseTiming = createSnapshotStore<CollapseTiming>('completion')
  const setCollapseTiming = vi.fn((next: CollapseTiming) => { collapseTiming.set(next) })
  const props: TranscriptViewRowProps = {
    ...themeHooks(),
    ...responsiveHooks(),
    usePanelInfo: selector => selector({ activePanelId: null }),
    useSessions: emptySessions(),
    useSessionStatus: noPendingInteraction(),
    useWorkspaces: emptyWorkspaces(),
    useSessionRetainInfo: () => undefined,
    useContextMenu: contextMenuHook(),
    useResource,
    ...allowAllAccess,
    useTranscriptView: bindSnapshotSelector(source),
    setTranscriptView,
    useCollapseTiming: bindSnapshotSelector(collapseTiming),
    setCollapseTiming,
    t: makeTranslate(dictionary),
  }
  render(<TranscriptViewRow {...props} />)
  return { setTranscriptView, setCollapseTiming }
}

describe('TranscriptViewRow', () => {
  it('explains the preference and shows Compact by default', () => {
    mount()
    expect(screen.getByText('Work details')).toBeDefined()
    expect(screen.getByText('Choose how much tool-call detail to show')).toBeDefined()
    expect(screen.getByRole('button', { name: /Compact/ }).getAttribute('aria-expanded')).toBe('false')
  })

  it('selects Verbose and follows the mirrored value', () => {
    const b = mount()
    fireEvent.click(screen.getByRole('button', { name: /Compact/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Full detail' }))
    expect(b.setTranscriptView).toHaveBeenCalledWith('verbose')
    const trigger = screen.getByRole('button', { name: /Full detail/ })
    fireEvent.click(trigger)
    expect(screen.getByRole('menuitem', { name: 'Compact' })).toBeDefined()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menuitem', { name: 'Compact' })).toBeNull()
  })

  it('offers the four work-details modes', () => {
    mount('standard')
    fireEvent.click(screen.getByRole('button', { name: /Standard/ }))
    for (const label of ['Compact', 'Standard', 'Detailed', 'Full detail']) {
      expect(screen.getByRole('menuitem', { name: label })).toBeDefined()
    }
  })

  it('offers both collapse timings and publishes the browser-local choice', () => {
    const b = mount('compact')
    fireEvent.click(screen.getByRole('button', { name: new RegExp(en['settings.collapse.completion']) }))
    fireEvent.click(screen.getByRole('menuitem', { name: en['settings.collapse.nextInput'] }))
    expect(b.setCollapseTiming).toHaveBeenCalledWith('next-input')
  })

  it('shows the work-details values in Chinese', () => {
    mount('compact', zh)
    fireEvent.click(screen.getByRole('button', { name: '简洁' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '标准' }))
    expect(screen.getByRole('button', { name: '标准' })).toBeDefined()
  })
})
