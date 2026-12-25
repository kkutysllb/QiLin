// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@qilin-agent/client-store'
import type { ComponentProps, ReactNode } from 'react'
import type { ModelDirectoryState } from '../src/client/directory.ts'
import type { ModelMenuControls, ModelMenuOptions } from '../src/client/slots.ts'
import { ModelSelect as ModelSelectImpl } from '../src/client/ModelSelect.tsx'
import { zh } from '../src/client/locales.ts'
import { zh as commonZh } from '@qilin-agent/client-locale/src/locales/zh.ts'

/** Fixtures deliberately omit fields the subject never reads; cast once at this named point. */
function fixture<T extends object>(value: object): T { return value as T }

const resolveText: ComponentProps<typeof ModelSelectImpl>['resolveText'] = text => typeof text === 'string' ? text : text.en

const t: ComponentProps<typeof ModelSelectImpl>['t'] = (key, params) => {
  const template = (zh as Record<string, string>)[key]
    ?? (commonZh as Record<string, string>)[key]
    ?? key
  return params === undefined
    ? template
    : template.replace(/\{(\w+)\}/g, (match, name: string) => name in params ? String(params[name]) : match)
}

function state(overrides: Partial<ModelDirectoryState> = {}): ModelDirectoryState {
  return {
    current: { provider: 'deepseek-official', model: 'deepseek-flash' },
    routable: true,
    groups: [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [{
        id: 'deepseek-flash',
        name: 'DeepSeek-V4-Flash',
        description: 'Fast catalog description',
        reasoning: {
          efforts: [
            { id: 'off', name: 'Off' },
            { id: 'high', name: 'High' },
          ],
          defaultEffort: 'high',
        },
      }],
    }],
    failures: [],
    status: 'ready',
    pending: null,
    error: null,
    ...overrides,
  }
}

/** Plugin stand-in: one options row drilling into a keyed pane that dismisses and reports. */
const slotStub: ComponentProps<typeof ModelSelectImpl>['renderSlot'] = (name, owner, options): ReactNode => {
  if (name === 'conversation.input.model.options') {
    const { locked, openPane } = fixture<ModelMenuOptions>(owner)
    return (
      <button
        type="button"
        role="menuitem"
        data-model-menu-pane="agent-team"
        data-locked={locked ? '' : undefined}
        onClick={() => { openPane({ key: 'agent-team', title: '智能体团队协作' }) }}
      >智能体团队协作</button>
    )
  }
  if (name === 'conversation.input.model.pane') {
    // The keyed pane dispatches by entryKey; other options never select it.
    if (options?.entryKey !== 'agent-team') return null
    const controls = fixture<ModelMenuControls>(owner)
    return (
      <>
        <button type="button" data-testid="pane-dismiss" onClick={() => { controls.dismiss() }}>面板关闭</button>
        <button type="button" data-testid="pane-fail" onClick={() => { controls.reportFailure('保存失败') }}>面板失败</button>
      </>
    )
  }
  return options?.fallback ?? null
}

afterEach(cleanup)

describe('ModelSelect plugin menu rows and panes', () => {
  function mount(overrides: Partial<ModelDirectoryState> = {}, locked = false) {
    render(<ModelSelectImpl
      locked={locked}
      available
      directory={createSnapshotStore(state(overrides))}
      load={vi.fn()} resolveText={resolveText}
      select={vi.fn()}
      t={t}
      renderSlot={slotStub}
    />)
    const trigger = screen.getByRole('button', { name: /选择模型/ })
    fireEvent.click(trigger)
    return trigger
  }

  it('renders plugin option rows after the built-in cells and drills into the keyed pane', () => {
    mount()
    const cells = screen.getAllByRole('menuitem')
    expect(cells.map(cell => cell.textContent)).toEqual(['模型DeepSeek-V4-Flash', '推理等级High', '智能体团队协作'])
    expect(screen.queryByTestId('pane-dismiss')).toBeNull()
    fireEvent.click(cells[2]!)
    // The pane replaces the root rows; only its keyed entry renders.
    expect(screen.queryByRole('menuitem', { name: /^模型/ })).toBeNull()
    expect(screen.getByRole('group', { name: '智能体团队协作' })).toBeTruthy()
    expect(screen.getByTestId('pane-dismiss')).toBeTruthy()
  })

  it('returns from a detail pane to the root row that opened it with Escape, then closes', () => {
    mount()
    fireEvent.click(screen.getByRole('menuitem', { name: '智能体团队协作' }))
    fireEvent.keyDown(screen.getByTestId('pane-dismiss'), { key: 'Escape' })
    expect(screen.getByRole('menuitem', { name: '智能体团队协作' })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: '智能体团队协作' }))
    expect(screen.getByRole('menu')).toBeTruthy()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('group', { name: '智能体团队协作' })).toBeNull()
  })

  it('returns from a detail pane with Shift+Tab like Escape', () => {
    mount()
    fireEvent.click(screen.getByRole('menuitem', { name: '智能体团队协作' }))
    fireEvent.keyDown(screen.getByTestId('pane-dismiss'), { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: '智能体团队协作' }))
  })

  it('closes the menu and hands focus back to the trigger through dismiss()', () => {
    const trigger = mount()
    fireEvent.click(screen.getByRole('menuitem', { name: '智能体团队协作' }))
    fireEvent.click(screen.getByTestId('pane-dismiss'))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('surfaces a pane-reported failure through the shared toast', async () => {
    mount()
    fireEvent.click(screen.getByRole('menuitem', { name: '智能体团队协作' }))
    fireEvent.click(screen.getByTestId('pane-fail'))
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe('保存失败') })
    // The menu stays open; dismiss inside the same pane still works.
    fireEvent.click(screen.getByTestId('pane-dismiss'))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('carries the composer lock and the in-flight selection into option rows', () => {
    mount({ pending: { provider: 'deepseek-official', model: 'deepseek-flash' } })
    expect(screen.getByRole('menuitem', { name: '智能体团队协作' }).getAttribute('data-locked')).toBe('')
  })

  it('keeps a locked trigger closed so option rows never reach the keyboard', () => {
    mount({}, true)
    expect(screen.getByRole('button', { name: /选择模型/ }).hasAttribute('disabled')).toBe(true)
    expect(screen.queryByRole('menuitem')).toBeNull()
  })
})
