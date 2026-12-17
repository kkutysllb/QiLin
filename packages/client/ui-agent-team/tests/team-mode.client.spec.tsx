// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@qilin-agent/client-store'
import { bindSnapshotSelector } from '@qilin-agent/client-test-runtime'
import { SessionId } from '@qilin-agent/session/types'
import type { ComponentProps } from 'react'
import { TeamModePane, TeamModeToggle } from '../src/client/TeamModeToggle.tsx'
import { TeamDisableConfirmation, type TeamDisableRequest } from '../src/client/TeamDisableConfirmation.tsx'
import { zh } from '../src/client/locales.ts'

const sessionId = SessionId('team-toggle')

const t = ((key: string, params?: Record<string, string>) => {
  const template = (zh as Record<string, string>)[key] ?? key
  return params === undefined
    ? template
    : template.replace(/\{(\w+)\}/g, (match, name: string) => name in params ? String(params[name]) : match)
}) as ComponentProps<typeof TeamModeToggle>['t']

/** Mutable fixture store the stub hooks read on every render. */
function fixture(options: {
  mode?: 'off' | 'on'
  lastUsed?: { provider: string; model: string } | null
  subagentSnapshot?: boolean
  listedSubagent?: boolean
} = {}) {
  const state = {
    session: { subagent: options.subagentSnapshot === true ? { address: {} } : null },
    sessions: {
      byId: { [sessionId]: { origin: options.listedSubagent === true ? 'subagent' : undefined } },
      projectionsBySession: {
        [sessionId]: {
          values: {
            agentTeam: { members: [], tasks: [], ...(options.mode === undefined ? {} : { mode: options.mode }) },
            modelSelection: {
              lastUsed: options.lastUsed === undefined ? null : options.lastUsed,
              pending: null,
            },
          },
        },
      },
    },
  }
  return {
    state,
    useSession: (selector: (snapshot: typeof state.session) => unknown) => selector(state.session),
    useSessions: (selector: (snapshot: typeof state.sessions) => unknown) => selector(state.sessions),
  }
}

afterEach(cleanup)

describe('TeamModeToggle row', () => {
  function renderRow(options?: Parameters<typeof fixture>[0]) {
    const fx = fixture(options)
    const openPane = vi.fn()
    render(<TeamModeToggle
      {...({ sessionId, t, locked: false, openPane, dismiss: vi.fn(), reportFailure: vi.fn(),
        useSession: fx.useSession, useSessions: fx.useSessions } as unknown as ComponentProps<typeof TeamModeToggle>)}
    />)
    return { openPane }
  }

  it('shows the saved mode and opens the pane under the agent-team key', () => {
    const { openPane } = renderRow({ mode: 'on' })
    const row = screen.getByRole('menuitem', { name: /智能体团队协作\s*开启/ })
    expect(row.getAttribute('data-model-menu-pane')).toBe('agent-team')
    fireEvent.click(row)
    expect(openPane).toHaveBeenCalledWith({ key: 'agent-team', title: '智能体团队协作' })
  })

  it('reads the off mode through the same localized states', () => {
    renderRow({ mode: 'off' })
    expect(screen.getByRole('menuitem', { name: /智能体团队协作\s*关闭/ })).toBeTruthy()
  })

  it('renders nothing for an addressed subagent session', () => {
    renderRow({ mode: 'on', subagentSnapshot: true })
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  it('renders nothing for a session listed as a subagent', () => {
    renderRow({ mode: 'on', listedSubagent: true })
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  it('renders nothing before the Host projects the Team mode', () => {
    renderRow({})
    expect(screen.queryByRole('menuitem')).toBeNull()
  })
})

describe('TeamModePane switch', () => {
  function renderPane(options?: Parameters<typeof fixture>[0]) {
    const fx = fixture(options)
    const dismiss = vi.fn()
    const reportFailure = vi.fn()
    const selectTeamMode = vi.fn(async (_enabled: boolean) => null as string | null)
    const requestDisableConfirmation = vi.fn()
    render(<TeamModePane
      {...({ sessionId, t, locked: false, dismiss, reportFailure, selectTeamMode, requestDisableConfirmation,
        useSession: fx.useSession, useSessions: fx.useSessions } as unknown as ComponentProps<typeof TeamModePane>)}
    />)
    return { dismiss, reportFailure, selectTeamMode, requestDisableConfirmation }
  }

  const theSwitch = () => screen.getByRole('switch', { name: '开启智能体团队协作' })

  it('renders the mode, the explanation, and enables direct submission', async () => {
    const { selectTeamMode } = renderPane({ mode: 'on' })
    expect(screen.getByText('开启后，本会话的 Lead 可以在共享任务板上创建任务，并与成员通过消息协调推进。')).toBeTruthy()
    expect(theSwitch().getAttribute('aria-checked')).toBe('true')
    expect(theSwitch().hasAttribute('disabled')).toBe(false)
    fireEvent.click(theSwitch())
    await waitFor(() => { expect(selectTeamMode).toHaveBeenCalledWith(false) })
  })

  it('keeps the switch disabled without a model selection projection', () => {
    const fx = fixture({ mode: 'off' })
    delete (fx.state.sessions.projectionsBySession[sessionId]!.values as Record<string, unknown>).modelSelection
    render(<TeamModePane
      {...({ sessionId, t, locked: false, dismiss: vi.fn(), reportFailure: vi.fn(), selectTeamMode: vi.fn(),
        requestDisableConfirmation: vi.fn(), useSession: fx.useSession, useSessions: fx.useSessions,
      } as unknown as ComponentProps<typeof TeamModePane>)}
    />)
    expect(theSwitch().hasAttribute('disabled')).toBe(true)
  })

  it('routes a mid-conversation disable through the confirmation instead of the wire', () => {
    const { selectTeamMode, dismiss, requestDisableConfirmation } = renderPane({ mode: 'on', lastUsed: { provider: 'p', model: 'm' } })
    fireEvent.click(theSwitch())
    expect(selectTeamMode).not.toHaveBeenCalled()
    expect(dismiss).toHaveBeenCalledTimes(1)
    expect(requestDisableConfirmation).toHaveBeenCalledTimes(1)
  })

  it('submits a disable directly before the session has used a model', async () => {
    const { selectTeamMode, requestDisableConfirmation } = renderPane({ mode: 'on' })
    fireEvent.click(theSwitch())
    await waitFor(() => { expect(selectTeamMode).toHaveBeenCalledWith(false) })
    expect(requestDisableConfirmation).not.toHaveBeenCalled()
  })

  it('reports a rejected write through the menu failure channel', async () => {
    const fx = fixture({ mode: 'off' })
    const reportFailure = vi.fn()
    const selectTeamMode = vi.fn(async () => 'gateway down')
    render(<TeamModePane
      {...({ sessionId, t, locked: false, dismiss: vi.fn(), reportFailure, selectTeamMode,
        requestDisableConfirmation: vi.fn(), useSession: fx.useSession, useSessions: fx.useSessions,
      } as unknown as ComponentProps<typeof TeamModePane>)}
    />)
    fireEvent.click(screen.getByRole('switch', { name: '开启智能体团队协作' }))
    await waitFor(() => {
      expect(reportFailure).toHaveBeenCalledWith('无法确认智能体团队协作设置已保存，请重试：gateway down')
    })
  })
})

describe('TeamDisableConfirmation', () => {
  function renderConfirmation(options: {
    request?: TeamDisableRequest | null
    disableTeam?: (sessionId: SessionId) => Promise<string | null>
  } = {}) {
    const requests = createSnapshotStore<TeamDisableRequest | null>(options.request ?? null)
    const cancelDisable = vi.fn((id: SessionId) => {
      if (requests.getSnapshot()?.sessionId === id) requests.set(null)
    })
    const disableTeam = options.disableTeam ?? vi.fn(async () => null as string | null)
    render(<TeamDisableConfirmation
      {...({
        sessionId,
        t,
        useDisableRequest: bindSnapshotSelector(requests),
        cancelDisable,
        disableTeam,
      } as unknown as ComponentProps<typeof TeamDisableConfirmation>)}
    />)
    return { cancelDisable, disableTeam, requests }
  }

  it('renders nothing without a pending request', () => {
    renderConfirmation()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('cancels without touching the wire', () => {
    const { cancelDisable, disableTeam } = renderConfirmation({ request: { sessionId } })
    // The modal chrome and the footer both offer the cancel label.
    fireEvent.click(screen.getAllByRole('button', { name: '取消' })[0]!)
    expect(cancelDisable).toHaveBeenCalledWith(sessionId)
    expect(disableTeam).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('disables the team on confirm and clears the request on success', async () => {
    const { cancelDisable, disableTeam } = renderConfirmation({ request: { sessionId } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '关闭' }))
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(disableTeam).toHaveBeenCalledWith(sessionId)
      expect(cancelDisable).toHaveBeenCalledWith(sessionId)
    })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the dialog open with the failure visible when the write is rejected', async () => {
    const { cancelDisable } = renderConfirmation({
      request: { sessionId },
      disableTeam: vi.fn(async () => 'gateway down'),
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '关闭' }))
      await Promise.resolve()
    })
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('无法确认智能体团队协作设置已保存，请重试：gateway down')
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(cancelDisable).not.toHaveBeenCalled()
    // A failed confirm keeps the buttons enabled for the retry.
    expect(screen.getByRole('button', { name: '关闭' }).hasAttribute('disabled')).toBe(false)
  })
})
