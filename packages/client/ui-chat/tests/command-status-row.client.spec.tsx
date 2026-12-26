// @vitest-environment jsdom
/** CommandStatusRow states: running announcement, settled summary, and the expandable multiline body. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CommandStatusRow } from '../src/client/chat/CommandStatusRow.tsx'
import { zh } from '../src/client/locale.ts'

afterEach(cleanup)

const t = (key: string): string => (zh as Record<string, string>)[key] ?? key

function renderRow(state: 'running' | 'ok' | 'error', body: string | null) {
  return render(<CommandStatusRow title="compact" state={state} summary="已完成" body={body} t={t as never} />)
}

describe('CommandStatusRow', () => {
  it('announces a running state with the shimmer summary and no body access', () => {
    const view = renderRow('running', null)
    expect(screen.getByText('运行中', { selector: 'span' })).toBeTruthy()
    expect(view.container.querySelector('[data-state="running"]')).not.toBeNull()
    expect(view.container.querySelector('pre')).toBeNull()
  })

  it('announces a failed state', () => {
    renderRow('error', null)
    expect(screen.getByText('失败', { selector: 'span' })).toBeTruthy()
    expect(screen.getByText('已完成').closest('[data-error]')).not.toBeNull()
  })

  it('expands the multiline body on row toggle and collapses again', () => {
    const view = renderRow('ok', 'first line\nsecond line')
    expect(view.container.querySelector('pre')).toBeNull()
    const control = view.container.querySelector('[aria-expanded]') as HTMLElement
    expect(control).not.toBeNull()
    fireEvent.click(control)
    const body = view.container.querySelector('pre')
    expect(body?.textContent).toBe('first line\nsecond line')
    expect(view.container.querySelector('[data-state="ok"]')).not.toBeNull()
    fireEvent.click(view.container.querySelector('[aria-expanded]') as HTMLElement)
    expect(view.container.querySelector('pre')).toBeNull()
    expect(vi.isMockFunction(() => {})).toBe(false)
  })
})
