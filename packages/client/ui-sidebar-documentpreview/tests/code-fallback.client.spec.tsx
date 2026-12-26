// @vitest-environment jsdom
/** CodeBody delegates to the `code.viewer` Factory and falls back to plain text on absence or load failure. */
import { createElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { sessionFileAddress } from '@qilin-agent/util-workspace-path'
import { CodeBody } from '../src/client/code/CodeBody.tsx'
import type { CodeBodyProps } from '../src/client/code/CodeBody.tsx'
import type { DocumentContent } from '../src/client/document/contract.ts'
import { harness } from './fixtures.client.ts'

const SESSION = 'code-fallback' as never
const text = 'const answer = 42'

function contents(text: string, eof = false): DocumentContent {
  return { kind: 'text', text, eof, pages: [{ offset: 1, text, lines: text.split('\n').length }] }
}

/** One recorded stub Factory occurrence for `code.viewer`. */
interface StubCall {
  code: string
  path?: string | undefined
  wrap?: boolean | undefined
  partial?: boolean | undefined
  fallback?: unknown
}

interface FactoryInput {
  code: string
  path?: string | undefined
  wrap?: boolean | undefined
  partial?: boolean | undefined
  onLoadFailure: () => void
}

function stubFactory(options: { failPaths?: ReadonlySet<string> } = {}) {
  const calls: StubCall[] = []
  const failures = options.failPaths ?? new Set<string>()
  const scrollportRef = vi.fn()
  const renderFactorySlot = (name: string, input: FactoryInput, opts: { fallback?: unknown }) => {
    if (name !== 'code.viewer') return null
    calls.push({ code: input.code, path: input.path, wrap: input.wrap, partial: input.partial, fallback: opts.fallback })
    if (input.path !== undefined && failures.has(input.path)) input.onLoadFailure()
    return createElement('div', { 'data-stub-code-viewer': input.path }, input.code)
  }
  return { calls, scrollportRef, renderFactorySlot }
}

function props(
  content: DocumentContent,
  stub: ReturnType<typeof stubFactory>,
  overrides: Partial<CodeBodyProps> = {},
): CodeBodyProps {
  return {
    ...harness().props(),
    resourceAddress: sessionFileAddress(SESSION, 'source.ts'),
    content,
    wrap: false,
    scrollportRef: stub.scrollportRef,
    renderFactorySlot: stub.renderFactorySlot,
    ...overrides,
  } as unknown as CodeBodyProps
}

describe('CodeBody delegation and fallback', () => {
  it('rejects malformed file addresses and renders nothing for non-text content', () => {
    const stub = stubFactory()
    expect(() => CodeBody(props(contents('plain'), stub, { resourceAddress: 'not-a-file-address' }))).toThrow('not a file address')
    const view = render(CodeBody(props({ kind: 'bytes', data: new Uint8Array() } as DocumentContent, stub)))
    expect(view.container.textContent).toBe('')
    view.unmount()
  })

  it('delegates accumulated text to the factory with path, wrap, and partial flags', () => {
    const stub = stubFactory()
    const view = render(CodeBody(props(contents('const a = 1;', true), stub, { wrap: true })))
    expect(stub.calls).toHaveLength(1)
    expect(stub.calls[0]).toMatchObject({ code: 'const a = 1;', path: 'source.ts', wrap: true, partial: false })
    expect(view.container.querySelector('[data-stub-code-viewer="source.ts"]')?.textContent).toBe('const a = 1;')
    view.unmount()
  })

  it('marks streaming pages as partial for the viewer', () => {
    const stub = stubFactory()
    render(CodeBody(props(contents('partial page'), stub)))
    expect(stub.calls[0]?.partial).toBe(true)
  })

  it('renders the factory fallback body when the factory slot is unregistered', () => {
    const stub = stubFactory()
    stub.renderFactorySlot = (_name, _input, opts) => (opts.fallback as never)
    const view = render(CodeBody(props(contents(text, true), stub)))
    expect(view.container.querySelector('[data-textpreview-plain]')).not.toBeNull()
    expect(view.container.textContent).toContain(text)
    view.unmount()
  })

  it('switches to plain text on onLoadFailure, releases the scrollport, and resets on the next file', () => {
    const stub = stubFactory({ failPaths: new Set(['source.ts']) })
    const view = render(CodeBody(props(contents(text, true), stub)))
    expect(view.container.querySelector('[data-textpreview-plain]')).not.toBeNull()
    expect(view.container.querySelector('[data-stub-code-viewer]')).toBeNull()
    expect(stub.scrollportRef).toHaveBeenCalledWith(null)
    view.unmount()
    const next = stubFactory({ failPaths: new Set(['source.ts']) })
    const second = render(CodeBody(props(contents(text, true), next, { resourceAddress: sessionFileAddress(SESSION, 'next.ts') })))
    expect(second.container.querySelector('[data-stub-code-viewer="next.ts"]')).not.toBeNull()
    second.unmount()
  })
})
