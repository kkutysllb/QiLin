// @vitest-environment jsdom
/** CodeBody delegates to the `code.viewer` Factory while the new preview is on, falling back to plain text on absence or failure. */
import { createElement } from 'react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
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

const SESSION = 'code-fallback' as never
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

function enabledForm(enabled: boolean): Stub {
  const form = stubConfigForm<NewFilePreviewSettings>()
  form.publish({ status: 'ready', value: { newFilePreview: enabled }, writable: true, revision: 1 })
  return form
}

function contents(text: string, eof = false): DocumentContent {
  return { kind: 'text', text, eof, pages: [{ offset: 1, text, lines: text.split('\n').length }] }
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
  fallback?: unknown
}


function stubFactory(options: { failPaths?: ReadonlySet<string> } = {}) {
  const calls: StubCall[] = []
  const failures = options.failPaths ?? new Set<string>()
  const scrollportRef = vi.fn()
  const renderFactorySlot = (name: keyof SlotFactoryMap, input: FactoryInputs, opts?: { fallback?: ReactNode }): ReactNode => {
    if (name !== 'code.viewer' || !('code' in input) || !('onLoadFailure' in input)) return null
    calls.push({ code: input.code, path: input.path, wrap: input.wrap, partial: input.partial, fallback: opts?.fallback })
    if (input.path !== undefined && failures.has(input.path)) input.onLoadFailure()
    return createElement('div', { 'data-stub-code-viewer': input.path }, input.code)
  }
  return { calls, scrollportRef, renderFactorySlot }
}

function props(
  content: DocumentContent,
  stub: ReturnType<typeof stubFactory>,
  t: TranslateNS<'sidebarCodePreview'>,
  options: { enabled?: boolean; resourceAddress?: string; wrap?: boolean } = {},
  overrides: Partial<CodeBodyProps> = {},
): CodeBodyProps {
  // The text-preview harness carries the toolbar's tab-aware resource writers;
  // the code body reads the body-owner's narrower writer face.
  const { addResource: _tabAddResource, setResources: _tabSetResources, ...harnessProps } = harness().props()
  const bodyProps: CodeBodyProps = {
    ...harnessProps,
    addResource: vi.fn(),
    setResources: vi.fn(),
    resourceAddress: options.resourceAddress ?? sessionFileAddress(SESSION, 'source.ts'),
    content,
    wrap: options.wrap ?? false,
    scrollportRef: stub.scrollportRef,
    renderFactorySlot: stub.renderFactorySlot,
    useNewFilePreview: useSection(enabledForm(options.enabled ?? true)),
    t,
    ...overrides,
  }
  return bodyProps
}

describe('CodeBody delegation and fallback while the new preview is enabled', () => {
  it('rejects malformed file addresses and renders nothing for non-text content', async () => {
    const t = await boot()
    const stub = stubFactory()
    expect(() => CodeBody(props(contents('plain'), stub, t, { resourceAddress: 'not-a-file-address' }))).toThrow('not a file address')
    const view = render(CodeBody(props({ kind: 'bytes', data: new Uint8Array() }, stub, t)))
    expect(view.container.textContent).toBe('')
    view.unmount()
  })

  it('delegates accumulated text to the factory with path, wrap, and partial flags', async () => {
    const t = await boot()
    const stub = stubFactory()
    const view = render(CodeBody(props(contents('const a = 1;', true), stub, t, { wrap: true })))
    expect(stub.calls).toHaveLength(1)
    expect(stub.calls[0]).toMatchObject({ code: 'const a = 1;', path: 'source.ts', wrap: true, partial: false })
    expect(view.container.querySelector('[data-stub-code-viewer="source.ts"]')?.textContent).toBe('const a = 1;')
    view.unmount()
  })

  it('marks streaming pages as partial for the viewer', async () => {
    const t = await boot()
    const stub = stubFactory()
    render(CodeBody(props(contents('partial page'), stub, t)))
    expect(stub.calls[0]?.partial).toBe(true)
  })

  it('renders the factory fallback body when the factory slot is unregistered', async () => {
    const t = await boot()
    const stub = stubFactory()
    stub.renderFactorySlot = (_name, _input, opts) => (opts?.fallback as never)
    const view = render(CodeBody(props(contents(text, true), stub, t)))
    expect(view.container.querySelector('[data-textpreview-plain]')).not.toBeNull()
    expect(view.container.textContent).toContain(text)
    view.unmount()
  })

  it('switches to plain text on onLoadFailure, releases the scrollport, and resets on the next file', async () => {
    const t = await boot()
    const stub = stubFactory({ failPaths: new Set(['source.ts']) })
    const view = render(CodeBody(props(contents(text, true), stub, t)))
    expect(view.container.querySelector('[data-textpreview-plain]')).not.toBeNull()
    expect(view.container.querySelector('[data-stub-code-viewer]')).toBeNull()
    expect(stub.scrollportRef).toHaveBeenCalledWith(null)
    view.unmount()
    const next = stubFactory({ failPaths: new Set(['source.ts']) })
    const second = render(CodeBody(props(contents(text, true), next, t, { resourceAddress: sessionFileAddress(SESSION, 'next.ts') })))
    expect(second.container.querySelector('[data-stub-code-viewer="next.ts"]')).not.toBeNull()
    second.unmount()
  })
})
