// @vitest-environment jsdom
/** CodeBody branches between the legacy CodeBlock body and the `code.viewer` Factory on the new-preview switch. */
import { createElement } from 'react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { SlotTestRuntime, stubConfigForm } from '@qilin-agent/client-test-runtime'
import { LocaleRuntime } from '@qilin-agent/client-locale/client'
import type { TranslateNS } from '@qilin-agent/client-locale/client'
import type { SlotFactoryMap } from '@qilin-agent/client-ui-slots'
import { sessionFileAddress } from '@qilin-agent/util-workspace-path'
import { CodeBody } from '../src/client/code/CodeBody.tsx'
import type { CodeBodyProps } from '../src/client/code/CodeBody.tsx'
import type { DocumentContent } from '../src/client/document/contract.ts'
import type { ConfigFormSnapshot } from '@qilin-agent/client-ui-settings/client'
import type { NewFilePreviewSettings } from '../src/client/code/SettingsRow.tsx'
import { en, zh } from '../src/client/code/locales.ts'
import { harness } from './fixtures.client.ts'

const SESSION = 'preview-switch' as never
const ADDRESS = sessionFileAddress(SESSION, 'source.ts')
const text = 'const answer = 42'

let runtime: SlotTestRuntime | undefined

afterEach(async () => {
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

type Stub = ReturnType<typeof stubConfigForm<NewFilePreviewSettings>>

/** Selector-bound stub of the renderer's framework hook over the stub form. */
function useSection(form: Stub): CodeBodyProps['useNewFilePreview'] {
  return <S,>(selector: (snapshot: ConfigFormSnapshot<NewFilePreviewSettings>) => S): S =>
    selector(form.scope.getSnapshot())
}

/** Every Factory input props visible to this program, for `'in'` narrowing in the stub dispatcher. */
type FactoryInputOf<F extends keyof SlotFactoryMap> =
  SlotFactoryMap[F] extends { props: infer P extends object } ? P : object
type FactoryInputs = { [F in keyof SlotFactoryMap]: FactoryInputOf<F> }[keyof SlotFactoryMap]

/** One recorded stub Factory occurrence for `code.viewer`. */
interface StubCall {
  code: string
  path?: string | undefined
  wrap?: boolean | undefined
  partial?: boolean | undefined
  scrollportRef?: unknown
}


function stubFactory(options: { failPaths?: ReadonlySet<string>; absent?: boolean } = {}) {
  const calls: StubCall[] = []
  const failures = options.failPaths ?? new Set<string>()
  const scrollportRef = vi.fn()
  const renderFactorySlot = (name: keyof SlotFactoryMap, input: FactoryInputs, opts?: { fallback?: ReactNode }): ReactNode => {
    if (name !== 'code.viewer' || !('code' in input) || !('onLoadFailure' in input)) return null
    calls.push({ code: input.code, path: input.path, wrap: input.wrap, partial: input.partial, scrollportRef: input.scrollportRef })
    if (options.absent === true) return opts?.fallback
    if (input.path !== undefined && failures.has(input.path)) input.onLoadFailure()
    return createElement('div', { 'data-stub-code-viewer': input.path }, input.code)
  }
  return { calls, scrollportRef, renderFactorySlot }
}

function contents(text: string, eof = false): DocumentContent {
  return { kind: 'text', text, eof, pages: [{ offset: 1, text, lines: text.split('\n').length }] }
}

function props(
  t: TranslateNS<'sidebarCodePreview'>,
  stub: ReturnType<typeof stubFactory>,
  form: Stub,
  overrides: Partial<CodeBodyProps> = {},
): CodeBodyProps {
  // The text-preview harness carries the toolbar's tab-aware resource writers;
  // the code body reads the body-owner's narrower writer face.
  const { addResource: _tabAddResource, setResources: _tabSetResources, ...harnessProps } = harness().props()
  const bodyProps: CodeBodyProps = {
    ...harnessProps,
    addResource: vi.fn(),
    setResources: vi.fn(),
    resourceAddress: ADDRESS,
    content: contents(text, true),
    wrap: true,
    scrollportRef: stub.scrollportRef,
    renderFactorySlot: stub.renderFactorySlot,
    useNewFilePreview: useSection(form),
    t,
    ...overrides,
  }
  return bodyProps
}

describe('code preview switching on the new-preview switch', () => {
  it('renders the legacy highlighted CodeBlock while the switch is off and while the section is unavailable', async () => {
    const t = await boot()
    const stub = stubFactory()
    const off = stubConfigForm<NewFilePreviewSettings>()
    off.publish({ status: 'ready', value: { newFilePreview: false }, writable: true, revision: 1 })
    const view = render(createElement(CodeBody, props(t, stub, off)))
    expect(view.container.querySelector('[data-code-preview]')).not.toBeNull()
    expect(view.container.querySelector('[data-stub-code-viewer]')).toBeNull()
    expect(stub.calls).toEqual([])
    // The legacy banner copy button and the line-numbered content carry the localized labels.
    expect(view.container.querySelector('[data-code-block-banner]')?.textContent).toContain(t('copy'))
    expect(view.container.querySelector('[data-code-block-content]')?.textContent).toContain(text)
    view.unmount()

    const unavailable = stubConfigForm<NewFilePreviewSettings>()
    const unavailableView = render(createElement(CodeBody, props(t, stub, unavailable)))
    expect(unavailableView.container.querySelector('[data-code-preview]')).not.toBeNull()
    expect(unavailableView.container.querySelector('[data-stub-code-viewer]')).toBeNull()
    unavailableView.unmount()
  })

  it('wires the tab scrollport through the legacy body and releases it on unmount', async () => {
    const t = await boot()
    const stub = stubFactory()
    const off = stubConfigForm<NewFilePreviewSettings>()
    off.publish({ status: 'ready', value: { newFilePreview: false }, writable: true, revision: 1 })
    const view = render(createElement(CodeBody, props(t, stub, off)))
    const content = view.container.querySelector('[data-code-block-content]')
    expect(stub.scrollportRef).toHaveBeenCalledWith(content)
    view.unmount()
    expect(stub.scrollportRef.mock.calls.at(-1)?.[0]).toBeNull()
  })

  it('renders the code viewer occurrence while the switch is on and hands it the scrollport ref', async () => {
    const t = await boot()
    const stub = stubFactory()
    const on = stubConfigForm<NewFilePreviewSettings>()
    on.publish({ status: 'ready', value: { newFilePreview: true }, writable: true, revision: 1 })
    const view = render(createElement(CodeBody, props(t, stub, on)))
    expect(stub.calls).toHaveLength(1)
    expect(stub.calls[0]).toMatchObject({ code: text, path: 'source.ts', wrap: true, partial: false })
    expect(view.container.querySelector('[data-stub-code-viewer="source.ts"]')).not.toBeNull()
    expect(view.container.querySelector('[data-code-block-banner]')).toBeNull()
    // The editor body owns the scrollport; the body itself never publishes one.
    expect(stub.scrollportRef).not.toHaveBeenCalled()
    expect(stub.calls[0]?.scrollportRef).toBe(stub.scrollportRef)
    view.unmount()
  })

  it('switches an open preview live when the toggle publishes', async () => {
    const t = await boot()
    const stub = stubFactory()
    const form = stubConfigForm<NewFilePreviewSettings>()
    form.publish({ status: 'ready', value: { newFilePreview: false }, writable: true, revision: 1 })
    const view = render(createElement(CodeBody, props(t, stub, form)))
    expect(view.container.querySelector('[data-code-preview]')).not.toBeNull()
    form.publish({ status: 'ready', value: { newFilePreview: true }, writable: true, revision: 2 })
    await act(async () => { view.rerender(createElement(CodeBody, props(t, stub, form))) })
    expect(stub.calls).toHaveLength(1)
    expect(view.container.querySelector('[data-stub-code-viewer="source.ts"]')).not.toBeNull()
    form.publish({ status: 'ready', value: { newFilePreview: false }, writable: true, revision: 3 })
    await act(async () => { view.rerender(createElement(CodeBody, props(t, stub, form))) })
    expect(view.container.querySelector('[data-stub-code-viewer]')).toBeNull()
    expect(view.container.querySelector('[data-code-preview]')).not.toBeNull()
    view.unmount()
  })

  it('falls back to plain text when the factory is absent while enabled', async () => {
    const t = await boot()
    const stub = stubFactory({ absent: true })
    const on = stubConfigForm<NewFilePreviewSettings>()
    on.publish({ status: 'ready', value: { newFilePreview: true }, writable: true, revision: 1 })
    const view = render(createElement(CodeBody, props(t, stub, on)))
    expect(view.container.querySelector('[data-textpreview-plain]')).not.toBeNull()
    expect(view.container.textContent).toContain(text)
    view.unmount()
  })

  it('falls back per address on editor failure and resets the address when the toggle remounts the viewer', async () => {
    const t = await boot()
    const stub = stubFactory({ failPaths: new Set(['source.ts']) })
    const form = stubConfigForm<NewFilePreviewSettings>()
    form.publish({ status: 'ready', value: { newFilePreview: true }, writable: true, revision: 1 })
    const view = render(createElement(CodeBody, props(t, stub, form)))
    expect(view.container.querySelector('[data-textpreview-plain]')).not.toBeNull()
    expect(stub.scrollportRef).toHaveBeenCalledWith(null)
    form.publish({ status: 'ready', value: { newFilePreview: false }, writable: true, revision: 2 })
    await act(async () => { view.rerender(createElement(CodeBody, props(t, stub, form))) })
    expect(view.container.querySelector('[data-code-preview]')).not.toBeNull()
    form.publish({ status: 'ready', value: { newFilePreview: true }, writable: true, revision: 3 })
    await act(async () => { view.rerender(createElement(CodeBody, props(t, stub, form))) })
    // A fresh mount forgets the failed address and retries the editor, which fails again for this address.
    expect(stub.calls).toHaveLength(2)
    expect(view.container.querySelector('[data-textpreview-plain]')).not.toBeNull()
    view.unmount()
  })
})
