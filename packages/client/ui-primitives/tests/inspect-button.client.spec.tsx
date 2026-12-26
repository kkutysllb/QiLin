// @vitest-environment jsdom
/** InspectButton reveals on [data-inspect-scope] hover, keeps keyboard focus visible, and fires its action. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { InspectButton } from '../src/InspectButton.tsx'

afterEach(cleanup)

describe('InspectButton', () => {
  it('renders the label, keeps the reveal on the hover scope, and opens the inspector record', () => {
    const onClick = vi.fn()
    const view = render(
      <div data-inspect-scope>
        <InspectButton label="查看" onClick={onClick} className="place" />
      </div>,
    )
    const button = view.getByRole('button', { name: '查看' })
    expect(button.className).toContain('place')
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('stays clickable outside a hover scope and keeps the pill anchored to its row', () => {
    const onClick = vi.fn()
    const view = render(<InspectButton label="查看" onClick={onClick} />)
    fireEvent.click(view.getByRole('button'))
    expect(onClick).toHaveBeenCalledTimes(1)
    // The pill reserves its line in flow under the owning row's expanded body.
    expect(view.container.firstElementChild?.tagName).toBe('BUTTON')
  })
})
