// @vitest-environment jsdom
/** Auxiliary preference rows: labels, model/effort writes, and failure recovery. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ModelCatalog, SettingsNamespaceView } from '@qilin-agent/api-remotes/client'
import { AuxiliaryModels } from '../src/client/AuxiliaryModels.tsx'
import type { AuxiliaryActions } from '../src/client/AuxiliaryModels.tsx'
import type { AuxiliarySettings } from '../src/client/store.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en) => en[key]
const schema = { getPath: (value: unknown, path: readonly string[]) =>
  path.reduce<unknown>((node, key) => (typeof node === 'object' && node !== null ? (node as Record<string, unknown>)[key] : undefined), value) } as AuxiliaryActions['schema']

const namespace: SettingsNamespaceView = { autoGenerate: false, ns: 'auxiliary-model', schema: {}, value: {}, base: {}, applies: 'live', secrets: [], revision: 3 }
const taskNamespace: SettingsNamespaceView = { ...namespace, ns: 'auxiliary-model-session-title', revision: 2 }
const catalog: ModelCatalog = {
  default: { provider: 'deepseek-official', model: 'deepseek-flash' },
  routableProviders: ['deepseek-official'],
  groups: [{ id: 'deepseek-official', name: 'DeepSeek', models: [
    { id: 'deepseek-flash', name: 'DeepSeek Chat', reasoning: { efforts: [{ id: 'off', name: 'Off' }, { id: 'low', name: 'Low' }] } },
  ] }],
  failures: [],
  auxiliarySlots: [{ id: 'session-title', settingsNs: 'auxiliary-model-session-title', defaultModel: 'auxiliary', defaultEffort: 'lowest', notice: 'sessionLog' as const, label: { en: 'Session titles' } }],
  auxiliaryAutomatic: { provider: 'deepseek-official', model: 'deepseek-flash' },
}
const data: AuxiliarySettings = {
  catalog,
  namespace,
  tasks: [{ ...catalog.auxiliarySlots![0]!, namespace: taskNamespace }],
}

function actions(save: AuxiliaryActions['save']): AuxiliaryActions {
  return {
    schema,
    slotLabel: label => (typeof label === 'string' ? label : label.en),
    reload: () => Promise.resolve(null),
    save,
  }
}

describe('AuxiliaryModels', () => {
  it('renders the shared default and each built-in task row', () => {
    render(<AuxiliaryModels {...actions(() => Promise.resolve({ kind: 'written', view: namespace }))}
      data={data} tasks={data.tasks} readOnly={false} loading={false} t={t} />)
    expect(screen.getByText(en.auxiliaryDefaultModel)).toBeTruthy()
    expect(screen.getByText(en.sessionTitleModel)).toBeTruthy()
    expect(screen.getByText(en.titlePrivacy)).toBeTruthy()
    expect(screen.getAllByText(en.auxiliaryAutomatic)[0]).toBeTruthy()
  })

  it('writes the chosen route and clears the saved effort', async () => {
    const save = vi.fn(async () => ({ kind: 'written' as const, view: namespace }))
    render(<AuxiliaryModels {...actions(save)} data={data} tasks={data.tasks} readOnly={false} loading={false} t={t} />)
    fireEvent.click(screen.getAllByRole('button', { name: en.auxiliaryDefaultModel })[0]!)
    fireEvent.click(await screen.findByText('DeepSeek Chat · DeepSeek'))
    await waitFor(() => {
      expect(save).toHaveBeenCalledWith(namespace, [
        { op: 'set', path: ['model'], value: { provider: 'deepseek-official', model: 'deepseek-flash' } },
        { op: 'unset', path: ['reasoningEffort'] },
      ])
    })
  })

  it('keeps the failed row editable through Retry after a conflict', async () => {
    let conflicts = 0
    const save = vi.fn(async () => {
      conflicts += 1
      return conflicts === 1
        ? { kind: 'conflict' as const, message: 'stale revision' }
        : { kind: 'written' as const, view: namespace }
    })
    render(<AuxiliaryModels {...actions(save)} data={data} tasks={data.tasks} readOnly={false} loading={false} t={t} />)
    fireEvent.click(screen.getAllByRole('button', { name: en.auxiliaryDefaultModel })[0]!)
    fireEvent.click(await screen.findByText('DeepSeek Chat · DeepSeek'))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(en.auxiliaryConflict)
    fireEvent.click(screen.getAllByText(en.retry)[0]!)
    await waitFor(() => { expect(conflicts).toBe(1) })
  })
})
