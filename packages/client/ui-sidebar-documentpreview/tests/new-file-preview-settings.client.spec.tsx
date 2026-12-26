// @vitest-environment jsdom
/** The General settings row reflects the accepted Host section and writes the switch through the config form. */
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { contextMenuHook, responsiveHooks, SlotTestRuntime, stubConfigForm, themeHooks } from '@qilin-agent/client-test-runtime'
import { LocaleRuntime } from '@qilin-agent/client-locale/client'
import type { TranslateNS } from '@qilin-agent/client-locale/client'
import type { GlobalStandardProps } from '@qilin-agent/client-ui-slots'
import { SettingsRow } from '../src/client/code/SettingsRow.tsx'
import type { SettingsRowProps } from '../src/client/code/SettingsRow.tsx'
import type { ConfigFormSnapshot } from '@qilin-agent/client-ui-settings/client'
import type { NewFilePreviewSettings } from '../src/client/code/SettingsRow.tsx'
import { en, zh } from '../src/client/code/locales.ts'

type Stub = ReturnType<typeof stubConfigForm<NewFilePreviewSettings>>

let runtime: SlotTestRuntime | undefined

afterEach(async () => {
  cleanup()
  await runtime?.dispose()
  runtime = undefined
})

async function boot(): Promise<TranslateNS<'sidebarCodePreview'>> {
  const rt = await SlotTestRuntime.create()
  runtime = rt
  const locale = new LocaleRuntime(rt.ctx)
  rt.ctx.provide('locale', locale)
  locale.register('sidebarCodePreview', { zh, en })
  return locale.bind('sidebarCodePreview')
}

/** Selector-bound stub of the renderer's framework hook over the stub form. */
function useSection(form: Stub): SettingsRowProps['useNewFilePreview'] {
  return <S,>(selector: (snapshot: ConfigFormSnapshot<NewFilePreviewSettings>) => S): S =>
    selector(form.scope.getSnapshot())
}

/** Fail-loud stand-ins for framework hooks an isolated settings row never reads. */
const unused = (): never => { throw new Error('This isolated settings row does not consume framework hooks') }
const standard: GlobalStandardProps = {
  ...themeHooks(),
  ...responsiveHooks(),
  useSessions: unused, useSessionRetainInfo: unused, useSessionAccess: unused,
  useWorkspaces: unused, usePanelInfo: unused, useRemoteAccess: unused,
  useResource: unused, useSessionStatus: unused, useWorkspaceAccess: unused,
  useContextMenu: contextMenuHook(),
}

function props(t: TranslateNS<'sidebarCodePreview'>, form: Stub): SettingsRowProps {
  return {
    ...standard,
    useNewFilePreview: useSection(form),
    setEnabled: (enabled: boolean) => form.scope.set('newFilePreview', enabled),
    t,
  }
}

function ready(form: Stub, value: NewFilePreviewSettings, writable = true): void {
  form.publish({ status: 'ready', value, writable, revision: 1 })
}

describe('new file preview settings row', () => {
  it('renders the title-only row with a switch reflecting the accepted value', async () => {
    const t = await boot()
    const form = stubConfigForm<NewFilePreviewSettings>()
    ready(form, { newFilePreview: false })
    const view = render(createElement(SettingsRow, props(t, form)))
    expect(screen.getByRole('switch', { name: t('settings.title') })).toBeDefined()
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false')
    expect(view.container.textContent).not.toContain(t('settings.error'))
    view.unmount()
  })

  it('renders the accepted on value', async () => {
    const t = await boot()
    const form = stubConfigForm<NewFilePreviewSettings>()
    ready(form, { newFilePreview: true })
    const view = render(createElement(SettingsRow, props(t, form)))
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
    view.unmount()
  })

  it('writes the config form on change and keeps the accepted value until the Host folds the answer', async () => {
    const t = await boot()
    const form = stubConfigForm<NewFilePreviewSettings>()
    ready(form, { newFilePreview: false })
    const view = render(createElement(SettingsRow, props(t, form)))
    fireEvent.click(screen.getByRole('switch'))
    expect(form.set).toHaveBeenCalledWith('newFilePreview', true)
    await act(async () => {})
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false')
    view.unmount()
  })

  it('disables the switch while a write is pending and while the section is not ready or not writable', async () => {
    const t = await boot()
    const form = stubConfigForm<NewFilePreviewSettings>()
    ready(form, { newFilePreview: true })
    let settle: ((accepted: boolean) => void) | undefined
    form.set.mockReturnValue(new Promise<boolean>((resolve) => { settle = resolve }))
    const view = render(createElement(SettingsRow, props(t, form)))
    expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(false)
    fireEvent.click(screen.getByRole('switch'))
    expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(true)
    await act(async () => { settle?.(true) })
    expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(false)
    view.unmount()

    const loading = stubConfigForm<NewFilePreviewSettings>()
    const loadingView = render(createElement(SettingsRow, props(t, loading)))
    expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(true)
    loadingView.unmount()

    const readonly = stubConfigForm<NewFilePreviewSettings>()
    ready(readonly, { newFilePreview: true }, false)
    const readonlyView = render(createElement(SettingsRow, props(t, readonly)))
    expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(true)
    readonlyView.unmount()
  })

  it('keeps the accepted value and shows a localized error when the Host refuses or the write fails', async () => {
    const t = await boot()
    const refused = stubConfigForm<NewFilePreviewSettings>()
    ready(refused, { newFilePreview: false })
    refused.set.mockResolvedValue(false)
    const refusedView = render(createElement(SettingsRow, props(t, refused)))
    fireEvent.click(screen.getByRole('switch'))
    await act(async () => {})
    expect(screen.getByRole('alert').textContent).toBe(t('settings.error'))
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false')
    refusedView.unmount()

    const failed = stubConfigForm<NewFilePreviewSettings>()
    ready(failed, { newFilePreview: false })
    failed.set.mockRejectedValue(new Error('transport down'))
    const failedView = render(createElement(SettingsRow, props(t, failed)))
    fireEvent.click(screen.getByRole('switch'))
    await act(async () => {})
    expect(screen.getByRole('alert').textContent).toBe(t('settings.error'))
    failedView.unmount()
  })
})
