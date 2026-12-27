// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createSnapshotStore } from '@qilin-agent/client-store'
import { bindSnapshotSelector } from '@qilin-agent/client-test-runtime'
import { SessionId } from '@qilin-agent/session/types'
import type { ComponentProps } from 'react'
import { TeamModeControl } from '../src/client/TeamModeControl.tsx'
import { TeamDisableConfirmation, type TeamDisableRequest } from '../src/client/TeamDisableConfirmation.tsx'
import { zh } from '../src/client/locales.ts'

/** Fixtures deliberately omit fields the subject never reads; cast once at this named point. */
function asFixture<T extends object>(value: object): T { return value as T }

const sessionId = SessionId('team-toggle')

const t = ((key: string, params?: Record<string, string>) => {
  const template = (zh as Record<string, string>)[key] ?? key
  return params === undefined
    ? template
    : template.replace(/\{(\w+)\}/g, (match, name: string) => name in params ? String(params[name]) : match)
}) as ComponentProps<typeof TeamModeControl>['t']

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

describe('TeamModeControl', () => {
  function renderControl(options?: Parameters<typeof fixture>[0] & { locked?: boolean }) {
    const fx = fixture(options)
    const selectTeamMode = vi.fn(async (_enabled: boolean) => null as string | null)
    const requestDisableConfirmation = vi.fn()
    const { container } = render(<TeamModeControl
      {...(asFixture<ComponentProps<typeof TeamModeControl>>({
        sessionId, t, locked: options?.locked ?? false, selectTeamMode, requestDisableConfirmation,
        useSession: fx.useSession, useSessions: fx.useSessions,
      }))}
    />)
    return { selectTeamMode, requestDisableConfirmation, container }
  }

  const theSwitch = () => screen.getByRole('switch', { name: '开启智能体团队协作' })

  it('renders an icon label and the saved on state in a switch', () => {
    const { container } = renderControl({ mode: 'on' })
    const group = screen.getByRole('group', { name: '智能体团队协作' })
    expect(group.textContent).toContain('团队协作')
    expect(group.querySelector('svg')).not.toBeNull()
    expect(theSwitch().getAttribute('aria-checked')).toBe('true')
    expect(container.textContent).not.toContain('开启后，本会话')
  })

  it('reads the off state through the same switch', () => {
    renderControl({ mode: 'off' })
    expect(theSwitch().getAttribute('aria-checked')).toBe('false')
  })

  it('renders nothing for an addressed subagent session', () => {
    renderControl({ mode: 'on', subagentSnapshot: true })
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('renders nothing for a session listed as a subagent', () => {
    renderControl({ mode: 'on', listedSubagent: true })
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('renders nothing before the Host projects the Team mode', () => {
    renderControl({})
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('enables directly through the wire and updates from pending to idle', async () => {
    const { selectTeamMode } = renderControl({ mode: 'off' })
    fireEvent.click(theSwitch())
    expect(theSwitch().hasAttribute('disabled')).toBe(true)
    await waitFor(() => { expect(selectTeamMode).toHaveBeenCalledWith(true) })
    await waitFor(() => { expect(theSwitch().hasAttribute('disabled')).toBe(false) })
  })

  it('keeps the switch disabled without a model selection projection', () => {
    const fx = fixture({ mode: 'off' })
    delete (fx.state.sessions.projectionsBySession[sessionId]!.values as Record<string, unknown>).modelSelection
    render(<TeamModeControl
      {...(asFixture<ComponentProps<typeof TeamModeControl>>({
        sessionId, t, locked: false, selectTeamMode: vi.fn(), requestDisableConfirmation: vi.fn(),
        useSession: fx.useSession, useSessions: fx.useSessions,
      }))}
    />)
    expect(theSwitch().hasAttribute('disabled')).toBe(true)
  })

  it('routes a mid-conversation disable through the confirmation instead of the wire', () => {
    const { selectTeamMode, requestDisableConfirmation } = renderControl({ mode: 'on', lastUsed: { provider: 'p', model: 'm' } })
    fireEvent.click(theSwitch())
    expect(selectTeamMode).not.toHaveBeenCalled()
    expect(requestDisableConfirmation).toHaveBeenCalledTimes(1)
  })

  it('submits a disable directly before the session has used a model', async () => {
    const { selectTeamMode, requestDisableConfirmation } = renderControl({ mode: 'on' })
    fireEvent.click(theSwitch())
    await waitFor(() => { expect(selectTeamMode).toHaveBeenCalledWith(false) })
    expect(requestDisableConfirmation).not.toHaveBeenCalled()
  })

  it('shows a rejected write in an alert and leaves retry enabled', async () => {
    const fx = fixture({ mode: 'off' })
    const selectTeamMode = vi.fn(async () => { throw new Error('gateway down') })
    render(<TeamModeControl
      {...(asFixture<ComponentProps<typeof TeamModeControl>>({
        sessionId, t, locked: false, selectTeamMode, requestDisableConfirmation: vi.fn(),
        useSession: fx.useSession, useSessions: fx.useSessions,
      }))}
    />)
    fireEvent.click(theSwitch())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('无法确认智能体团队协作设置已保存，请重试：gateway down')
    expect(theSwitch().hasAttribute('disabled')).toBe(false)
  })

  it('shows a default-save warning verbatim without wrapping it as a failure', async () => {
    const fx = fixture({ mode: 'off' })
    const selectTeamMode = vi.fn(async () => zh['mode.defaultFailed'])
    render(<TeamModeControl
      {...(asFixture<ComponentProps<typeof TeamModeControl>>({
        sessionId, t, locked: false, selectTeamMode, requestDisableConfirmation: vi.fn(),
        useSession: fx.useSession, useSessions: fx.useSessions,
      }))}
    />)
    fireEvent.click(theSwitch())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(zh['mode.defaultFailed'])
  })

  it('stays disabled while the composer is locked', () => {
    renderControl({ mode: 'on', locked: true })
    expect(theSwitch().hasAttribute('disabled')).toBe(true)
  })
})
describe('TeamDisableConfirmation', () => {
  function renderConfirmation(options: {
    request?: TeamDisableRequest | null
    disableTeam?: (sessionId: SessionId) => Promise<string | null>
  } = {}) {
    const requests = createSnapshotStore<TeamDisableRequest | null>(options.request ?? null)
    const cancelDisable = vi.fn((id: SessionId, warning?: string) => {
      if (requests.getSnapshot()?.sessionId !== id) return
      requests.set(warning === undefined ? null : { sessionId: id, warning })
    })
    const disableTeam = options.disableTeam ?? vi.fn(async () => null as string | null)
    render(<TeamDisableConfirmation
      {...(asFixture<ComponentProps<typeof TeamDisableConfirmation>>({
        sessionId,
        t,
        useDisableRequest: bindSnapshotSelector(requests),
        cancelDisable,
        disableTeam,
      }))}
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

  it('keeps the dialog open with the failure visible when the write throws', async () => {
    const { cancelDisable } = renderConfirmation({
      request: { sessionId },
      disableTeam: vi.fn(async () => { throw new Error('gateway down') }),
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

  it('replaces the dialog with a warning toast when only the default failed to save', async () => {
    vi.useFakeTimers()
    onTestFinished(() => { vi.useRealTimers() })
    const { cancelDisable, requests } = renderConfirmation({
      request: { sessionId },
      disableTeam: vi.fn(async () => zh['mode.defaultFailed']),
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '关闭' }))
      await Promise.resolve()
    })
    expect(cancelDisable).toHaveBeenCalledWith(sessionId, zh['mode.defaultFailed'])
    expect(requests.getSnapshot()).toEqual({ sessionId, warning: zh['mode.defaultFailed'] })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('alert').textContent).toBe(zh['mode.defaultFailed'])
    await act(async () => { vi.advanceTimersByTime(4_100) })
    expect(cancelDisable).toHaveBeenLastCalledWith(sessionId)
    expect(requests.getSnapshot()).toBeNull()
  })
})
