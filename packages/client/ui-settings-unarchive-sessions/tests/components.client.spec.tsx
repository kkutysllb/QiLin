// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionListState, SessionSummary } from '@qilin-agent/api-session-controller/client'
import type { WorkspaceSnapshot, WorkspaceView } from '@qilin-agent/api-workspace-controller/client'
import type { SessionId } from '@qilin-agent/session/types'
import { ArchivedSessionsSection } from '../src/client/ArchivedSessionsSection.tsx'
import type {
  ArchivedSessionDeleteResult,
  ArchivedSessionsSectionProps,
} from '../src/client/ArchivedSessionsSection.tsx'
import { en, type ArchivedSessionsLocaleKey } from '../src/client/locales.ts'

afterEach(cleanup)

const DAY = 86_400_000
const sid = (id: string): SessionId => id as SessionId

const t = ((key: ArchivedSessionsLocaleKey, params?: Record<string, string | number>): string =>
  Object.entries(params ?? {}).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    en[key],
  )) as ArchivedSessionsSectionProps['t']

function summary(id: string, title: string, updatedAt: number): SessionSummary {
  return { id: sid(id), displayTitle: title, running: false, retainedBy: {}, blank: false, updatedAt }
}

function sessionState(sessions: readonly SessionSummary[], phase: SessionListState['phase'] = 'ready'): SessionListState {
  return {
    ids: sessions.map(session => session.id),
    byId: Object.fromEntries(sessions.map(session => [session.id, session])),
    phase,
    projectionsBySession: {},
  }
}

function snapshot(archivedSessionIds: readonly string[], items: readonly WorkspaceView[] = []): WorkspaceSnapshot {
  return { items, archivedSessionIds: archivedSessionIds.map(sid), pinnedSessionIds: [], deletingSessionIds: [], capabilities: { sessionDelete: true }, state: 'idle', phase: 'ready', error: null }
}

function workspace(title: string, sessionIds: readonly string[]): WorkspaceView {
  return {
    workspaceId: title as WorkspaceView['workspaceId'],
    defaultEnvironmentId: `env-${title}` as WorkspaceView['defaultEnvironmentId'],
    path: `/work/${title}`,
    kind: 'directory',
    title,
    sessionIds: sessionIds.map(sid),
    pinned: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function props(options: {
  sessions: SessionListState
  workspaces: WorkspaceSnapshot
  unarchive?: (sessionId: SessionId) => Promise<void>
  deleteSession?: (sessionId: SessionId) => Promise<ArchivedSessionDeleteResult>
}): ArchivedSessionsSectionProps {
  return {
    t,
    unarchive: options.unarchive ?? (async () => {}),
    deleteSession: options.deleteSession ?? (async () => ({ ok: true })),
    useSessions: ((select: (state: SessionListState) => unknown) => select(options.sessions)),
    useWorkspaces: ((select: (state: WorkspaceSnapshot) => unknown) => select(options.workspaces)),
  } as ArchivedSessionsSectionProps
}

/** Two archived sessions in one Workspace, archived oldest first. */
function twoRows(): ArchivedSessionsSectionProps {
  return props({
    sessions: sessionState([
      summary('older', 'Older session', Date.now() - 2 * DAY),
      summary('newer', 'Newer session', Date.now()),
    ]),
    workspaces: snapshot(['older', 'newer'], [workspace('Project', ['older', 'newer'])]),
  })
}

describe('ArchivedSessionsSection', () => {
  it('lists the newest archive first with its Workspace and last activity', () => {
    render(<ArchivedSessionsSection {...twoRows()} />)

    expect(screen.getAllByRole('listitem').map(row => row.textContent)).toEqual([
      'Newer sessionProject · nowUnarchive',
      'Older sessionProject · 2dUnarchive',
    ])
    expect(screen.getAllByRole('button', { name: /^Unarchive/ }).map(button => button.getAttribute('aria-label')))
      .toEqual(['Unarchive Newer session', 'Unarchive Older session'])
    expect(screen.getByText('2 archived')).toBeTruthy()
  })

  it('labels a session outside every Workspace and hides an entry whose session is gone', () => {
    render(<ArchivedSessionsSection {...props({
      sessions: sessionState([summary('loose', 'Loose session', Date.now())]),
      workspaces: snapshot(['gone', 'loose']),
    })} />)

    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText('Loose session')).toBeTruthy()
    expect(screen.getByText('Ungrouped · now')).toBeTruthy()
  })

  it('reads sessions until the list arrives, then reports an empty archive', () => {
    const pending = render(<ArchivedSessionsSection {...props({
      sessions: sessionState([], 'pending'),
      workspaces: snapshot([]),
    })} />)
    expect(screen.getByText(en.loading)).toBeTruthy()
    expect(screen.queryByRole('searchbox')).toBeNull()
    pending.unmount()

    render(<ArchivedSessionsSection {...props({ sessions: sessionState([]), workspaces: snapshot([]) })} />)
    expect(screen.getByText(en.empty)).toBeTruthy()
    expect(screen.queryByRole('listitem')).toBeNull()
  })

  it('does not report an empty archive while every entry lacks a Session summary', () => {
    render(<ArchivedSessionsSection {...props({
      sessions: sessionState([]),
      workspaces: snapshot(['gone', 'vanished']),
    })} />)

    expect(screen.getByText(en.unavailable)).toBeTruthy()
    expect(screen.queryByText(en.empty)).toBeNull()
    expect(screen.queryByText(en.emptySearch)).toBeNull()
  })

  it('filters by title and Workspace and reports a query with no match', () => {
    render(<ArchivedSessionsSection {...twoRows()} />)
    const search = screen.getByRole('searchbox', { name: en.search })

    fireEvent.change(search, { target: { value: 'older' } })
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText('Older session')).toBeTruthy()

    fireEvent.change(search, { target: { value: 'project' } })
    expect(screen.getAllByRole('listitem')).toHaveLength(2)

    fireEvent.change(search, { target: { value: 'absent' } })
    expect(screen.getByText(en.emptySearch)).toBeTruthy()
    expect(screen.queryByRole('listitem')).toBeNull()
    expect(screen.queryByText(en.empty)).toBeNull()
  })

  it('unarchives the clicked row and keeps a rejection as a console diagnostic', async () => {
    const unarchive = vi.fn(async () => {})
    render(<ArchivedSessionsSection {...twoRows()} unarchive={unarchive} />)
    fireEvent.click(screen.getByRole('button', { name: 'Unarchive Newer session' }))
    expect(unarchive).toHaveBeenCalledWith('newer')

    cleanup()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const failure = new Error('transport down')
    render(<ArchivedSessionsSection {...props({
      sessions: sessionState([summary('older', 'Older session', Date.now())]),
      workspaces: snapshot(['older']),
      unarchive: async () => { throw failure },
    })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Unarchive Older session' }))
    await waitFor(() => { expect(warn).toHaveBeenCalledWith('session unarchive rejected:', failure) })
    warn.mockRestore()
  })

  it('asks for an acknowledgement before deleting the chosen row', async () => {
    const remove = vi.fn(async (): Promise<ArchivedSessionDeleteResult> => ({ ok: true }))
    render(<ArchivedSessionsSection {...twoRows()} deleteSession={remove} />)

    fireEvent.click(screen.getByRole('button', { name: 'Delete Newer session' }))
    expect(screen.getByRole('dialog', { name: en.deleteTitle })).toBeTruthy()
    const confirm = screen.getByRole('button', { name: en.deleteConfirm }) as HTMLButtonElement
    expect(confirm.disabled).toBe(true)

    fireEvent.click(screen.getByRole('checkbox', { name: en.deleteAcknowledge }))
    expect(confirm.disabled).toBe(false)
    fireEvent.click(confirm)

    await waitFor(() => { expect(remove).toHaveBeenCalledWith('newer') })
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
  })

  it('explains a refused delete and keeps the row on screen', async () => {
    const remove = vi.fn(async (): Promise<ArchivedSessionDeleteResult> => ({ ok: false, reason: 'busy' }))
    render(<ArchivedSessionsSection {...twoRows()} deleteSession={remove} />)

    fireEvent.click(screen.getByRole('button', { name: 'Delete Newer session' }))
    fireEvent.click(screen.getByRole('checkbox', { name: en.deleteAcknowledge }))
    fireEvent.click(screen.getByRole('button', { name: en.deleteConfirm }))

    await waitFor(() => { expect(screen.getByText(en['deleteFailed.busy'])).toBeTruthy() })
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
  })
})

/** Forty-five archived sessions, archived oldest first so the highest index shows first. */
function manyArchived(count: number): ArchivedSessionsSectionProps {
  const ids = Array.from({ length: count }, (_, index) => `s-${index}`)
  const now = Date.now()
  return props({
    sessions: sessionState(ids.map((id, index) => summary(id, `Session ${index}`, now - index * DAY))),
    workspaces: snapshot(ids, [workspace('Project', ids)]),
  })
}

describe('ArchivedSessionsSection pagination', () => {
  it('shows twenty rows per page with range, page position, and prev/next controls', () => {
    render(<ArchivedSessionsSection {...manyArchived(45)} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(20)
    expect(screen.getAllByRole('listitem')[0]?.textContent).toContain('Session 44')
    expect(screen.getAllByRole('listitem')[19]?.textContent).toContain('Session 25')
    expect(screen.getByText('45 archived')).toBeTruthy()
    expect(screen.getByRole('navigation', { name: en.pagination })).toBeTruthy()
    expect(screen.getByText('1–20 of 45')).toBeTruthy()
    expect(screen.getByText('Page 1 / 3')).toBeTruthy()
    const previous = screen.getByRole<HTMLButtonElement>('button', { name: en.pagePrevious })
    const next = screen.getByRole<HTMLButtonElement>('button', { name: en.pageNext })
    expect(previous.disabled).toBe(true)
    expect(next.disabled).toBe(false)

    fireEvent.click(next)
    expect(screen.getAllByRole('listitem')).toHaveLength(20)
    expect(screen.getAllByRole('listitem')[0]?.textContent).toContain('Session 24')
    expect(screen.getAllByRole('listitem')[19]?.textContent).toContain('Session 5')
    expect(screen.getByText('21–40 of 45')).toBeTruthy()
    expect(screen.getByText('Page 2 / 3')).toBeTruthy()

    fireEvent.click(next)
    expect(screen.getAllByRole('listitem')).toHaveLength(5)
    expect(screen.getAllByRole('listitem')[0]?.textContent).toContain('Session 4')
    expect(screen.getAllByRole('listitem')[4]?.textContent).toContain('Session 0')
    expect(screen.getByText('41–45 of 45')).toBeTruthy()
    expect(screen.getByText('Page 3 / 3')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: en.pageNext }).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: en.pagePrevious }))
    expect(screen.getByText('Page 2 / 3')).toBeTruthy()
    expect(screen.getAllByRole('listitem')[0]?.textContent).toContain('Session 24')
  })

  it('returns to the first page when the search changes', () => {
    render(<ArchivedSessionsSection {...manyArchived(45)} />)
    fireEvent.click(screen.getByRole('button', { name: en.pageNext }))
    expect(screen.getByText('Page 2 / 3')).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox', { name: en.search }), { target: { value: 'Session 4' } })
    const filtered = screen.getAllByRole('listitem')
    expect(filtered).toHaveLength(6)
    expect(filtered.slice(0, 5).map(row => row.textContent?.slice(0, 10))).toEqual(
      ['Session 44', 'Session 43', 'Session 42', 'Session 41', 'Session 40'],
    )
    expect(filtered[5]?.textContent).toContain('Session 4')
    expect(screen.getByText('45 archived')).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: en.pagination })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: en.search }), { target: { value: 'absent' } })
    expect(screen.getByText(en.emptySearch)).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: en.pagination })).toBeNull()
  })

  it('clamps the page when archive changes shrink the list, and omits controls for one page', () => {
    const view = render(<ArchivedSessionsSection {...manyArchived(41)} />)
    fireEvent.click(screen.getByRole('button', { name: en.pageNext }))
    fireEvent.click(screen.getByRole('button', { name: en.pageNext }))
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText('Page 3 / 3')).toBeTruthy()
    view.rerender(<ArchivedSessionsSection {...manyArchived(20)} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(20)
    expect(screen.queryByRole('navigation', { name: en.pagination })).toBeNull()
    cleanup()
    render(<ArchivedSessionsSection {...twoRows()} />)
    expect(screen.queryByRole('navigation', { name: en.pagination })).toBeNull()
  })
})
