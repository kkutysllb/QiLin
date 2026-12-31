// @vitest-environment jsdom
/** RiskConfirmation gates the primary action on the acknowledgement and carries optional extras. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { RiskConfirmation } from '../src/RiskConfirmation.tsx'

afterEach(cleanup)

function props(overrides: Partial<Parameters<typeof RiskConfirmation>[0]> = {}) {
  return {
    open: true,
    title: 'Enable Full access?',
    description: 'Sensitive operations.',
    acknowledgeLabel: 'I understand',
    cancelLabel: 'Cancel',
    closeLabel: 'Close',
    confirmLabel: 'Enable',
    acknowledged: false,
    onAcknowledgedChange: vi.fn(),
    onCancel: vi.fn(),
    onConfirm: vi.fn(),
    ...overrides,
  }
}

it('renders middle content and the opt-out checkbox without gating confirm on the opt-out', () => {
  const onRemember = vi.fn()
  const onConfirm = vi.fn()
  render(
    <RiskConfirmation
      {...props({ acknowledged: true, onConfirm })}
      remember={{ label: 'Don’t remind me next time', checked: false, onChange: onRemember }}
    >
      <p>Extra content</p>
    </RiskConfirmation>,
  )
  expect(screen.getByText('Extra content')).toBeTruthy()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Don’t remind me next time' }))
  expect(onRemember).toHaveBeenLastCalledWith(true)
  fireEvent.click(screen.getByRole('button', { name: 'Enable' }))
  expect(onConfirm).toHaveBeenCalledOnce()
})

it('disables both checkboxes and the confirm button while the dialog is disabled', () => {
  render(
    <RiskConfirmation
      {...props({ disabled: true })}
      remember={{ label: 'Don’t remind me next time', checked: false, onChange: vi.fn() }}
    />,
  )
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'I understand' }).disabled).toBe(true)
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Don’t remind me next time' }).disabled).toBe(true)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Enable' }).disabled).toBe(true)
})
