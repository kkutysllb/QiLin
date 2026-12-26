// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FailureNotice, useRetryNotice } from '../src/FailureNotice.tsx'
import { RetryLabel } from '../src/RetryLabel.tsx'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('RetryLabel', () => {
  it('reserves the label width while busy and draws the pending dot', () => {
    const view = render(<RetryLabel label="Retry" busy={false} />)
    expect(screen.getByText('Retry')).toBeTruthy()
    expect(view.container.querySelector('svg')).toBeNull()
    view.rerender(<RetryLabel label="Retry" busy />)
    expect(screen.getByText('Retry')).toBeTruthy()
    expect(view.container.querySelector('svg')).not.toBeNull()
  })
})

describe('FailureNotice', () => {
  it('shows the message, expands diagnostics from the message button, and reports a retry press', () => {
    const onRetry = vi.fn()
    const view = render(
      <FailureNotice message="Read failed" retryLabel="Retry" onRetry={onRetry} className="extra">
        <p>Detail line</p>
      </FailureNotice>,
    )
    const toggle = screen.getByRole('button', { name: /Read failed/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('Detail line').parentElement?.hasAttribute('hidden')).toBe(true)
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(view.container.querySelector('.extra')).not.toBeNull()
    const retry = screen.getByRole('button', { name: 'Retry' })
    // Not busy: no pending state is written on the action.
    expect(retry.getAttribute('aria-busy')).toBeNull()
    fireEvent.click(retry)
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('renders the plain message with an accessible retry name and state, and passes data attributes through', () => {
    const onRetry = vi.fn()
    const view = render(
      <FailureNotice message="Refresh failed" role="status" retryLabel="Refresh" retryAriaLabel="Refresh plugins"
        retryBusy retryDisabled onRetry={onRetry} data-plugin-read-error />,
    )
    expect(screen.getByRole('status').textContent).toBe('Refresh failed')
    const retry = screen.getByRole('button', { name: 'Refresh plugins' })
    expect(retry.getAttribute('aria-busy')).toBe('true')
    expect(retry.hasAttribute('disabled')).toBe(true)
    expect(retry.querySelector('svg')).not.toBeNull()
    fireEvent.click(retry)
    expect(onRetry).not.toHaveBeenCalled()
    expect(view.container.firstElementChild?.hasAttribute('data-plugin-read-error')).toBe(true)
  })

  it('renders no retry action without a callback and no toggle without children', () => {
    render(<FailureNotice message="No action" retryLabel="Retry" />)
    expect(screen.getByRole('alert').textContent).toBe('No action')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('announces a failed manual retry once and clears the toast after its lifetime', () => {
    vi.useFakeTimers()
    const view = render(<FailureNotice message="Refresh failed" retryFailed retryLabel="Retry" onRetry={vi.fn()} />)
    expect(screen.getAllByRole('alert')).toHaveLength(2)
    act(() => { vi.advanceTimersByTime(4000) })
    // The toast reports done: the notice stays, only the transient announcement goes.
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert').textContent).toContain('Refresh failed')
    // A later retry failure announces again.
    view.rerender(<FailureNotice message="Refresh failed" retryFailed={false} retryLabel="Retry" onRetry={vi.fn()} />)
    view.rerender(<FailureNotice message="Refresh failed" retryFailed retryLabel="Retry" onRetry={vi.fn()} />)
    expect(screen.getAllByRole('alert')).toHaveLength(2)
  })
})

/** Props shared by the retry-notice hook cases; a message is absent while the read reloads and after recovery. */
interface RetryHookProps { message?: string | undefined; loading: boolean }

/** Mount the hook over a fixed retry callback with a failing read that clears on load. */
function renderRetry(retry: () => void) {
  const initial: RetryHookProps = { message: 'Read failed', loading: false }
  return renderHook((props: RetryHookProps) => useRetryNotice(props.message, props.loading, retry), { initialProps: initial })
}

describe('useRetryNotice', () => {
  it('reports a ready notice and holds the message while a manual retry loads', () => {
    const retry = vi.fn()
    const hook = renderRetry(retry)
    expect(hook.result.current).toMatchObject({ message: 'Read failed', retryBusy: false, retryFailed: false })
    act(() => { hook.result.current.onRetry() })
    expect(retry).toHaveBeenCalledTimes(1)
    expect(hook.result.current).toMatchObject({ message: 'Read failed', retryBusy: true, retryFailed: false })
    hook.rerender({ message: undefined, loading: true })
    expect(hook.result.current).toMatchObject({ message: 'Read failed', retryBusy: true, retryFailed: false })
  })

  it('clears the held message once the retry settles without another failure', () => {
    vi.useFakeTimers()
    const retry = vi.fn()
    const hook = renderRetry(retry)
    act(() => { hook.result.current.onRetry() })
    hook.rerender({ message: 'Read failed', loading: false })
    expect(hook.result.current).toMatchObject({ message: 'Read failed', retryBusy: true, retryFailed: false })
    act(() => { vi.advanceTimersByTime(400) })
    expect(hook.result.current).toMatchObject({ message: 'Read failed', retryBusy: false, retryFailed: true })
    // The owner cleared the message after recovery: the failed flag goes with it.
    hook.rerender({ message: undefined, loading: false })
    expect(hook.result.current).toMatchObject({ retryBusy: false, retryFailed: false })
  })

  it('does not mark a retry failed when the message disappeared before it settled', () => {
    const retry = vi.fn()
    const hook = renderRetry(retry)
    act(() => { hook.result.current.onRetry() })
    hook.rerender({ message: undefined, loading: false })
    expect(hook.result.current).toMatchObject({ retryBusy: false, retryFailed: false })
    expect(hook.result.current.message).toBeUndefined()
  })

  it('clears the failed announcement on the next load and holds the original message', () => {
    vi.useFakeTimers()
    const retry = vi.fn()
    const hook = renderRetry(retry)
    act(() => { hook.result.current.onRetry() })
    hook.rerender({ message: 'Read failed', loading: false })
    act(() => { vi.advanceTimersByTime(400) })
    expect(hook.result.current.retryFailed).toBe(true)
    // A second manual retry clears the failure before its read starts.
    act(() => { hook.result.current.onRetry() })
    expect(hook.result.current).toMatchObject({ retryBusy: true, retryFailed: false })
    hook.rerender({ message: undefined, loading: true })
    hook.rerender({ message: undefined, loading: false })
    expect(hook.result.current.retryFailed).toBe(false)
  })
})
