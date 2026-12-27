// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { rangeToMarkdown, useMarkdownNodeRef } from '../src/markdown/range-to-markdown.ts'
import { MarkdownDelegateProvider } from '../src/index.ts'
import { MarkdownText } from '../src/markdown/MarkdownText.tsx'

afterEach(cleanup)

function wholeRange(root: HTMLElement): Range {
  const range = document.createRange()
  range.selectNodeContents(root)
  return range
}

function findText(root: HTMLElement, substring: string): Text {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let current = walker.nextNode()
  while (current !== null) {
    if ((current.textContent ?? '').includes(substring)) return current as Text
    current = walker.nextNode()
  }
  throw new Error('missing text node')
}

const labels = { code: { copyLabel: 'Copy', copiedLabel: 'Copied' }, footnotes: 'Footnotes' }

function renderSource(markdown: string, openFile?: (path: string, options?: { line?: number }) => void): {
  readonly source: HTMLElement
} {
  const view = render(
    <MarkdownDelegateProvider openFile={openFile}>
      <MarkdownText text={markdown} labels={labels} textInteractionSource />
    </MarkdownDelegateProvider>,
  )
  const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
  return { source }
}

describe('rangeToMarkdown residual branches', () => {
  it('degrades multiline literal quotes and nested formatting back to the blockquote', () => {
    const view = render(
      <div data-text-interaction-source="">
        <blockquote>
          <p>
            <span data-quote-preview="" style={{ whiteSpace: 'pre-wrap' }}>{'one\ntwo'}</span>
          </p>
          <p>
            <strong>a<br />b</strong>
          </p>
        </blockquote>
      </div>,
    )
    const sourceRoot = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const paragraphs = sourceRoot.querySelectorAll('blockquote p')
    const first = document.createRange()
    first.selectNodeContents(paragraphs[0]!)
    const firstText = rangeToMarkdown(sourceRoot, first)!
    expect(firstText.startsWith('>')).toBe(true)
    const second = document.createRange()
    second.selectNodeContents(paragraphs[1]!)
    const secondText = rangeToMarkdown(sourceRoot, second)!
    expect(secondText.startsWith('>')).toBe(true)
  })

  it('drops an empty atomic formula from the inline walk', () => {
    const view = render(
      <div data-text-interaction-source="">
        <p><span className="katex"><span className="katex-html" /></span> tail</p>
      </div>,
    )
    const sourceRoot = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const formula = sourceRoot.querySelector('.katex')!
    const range = document.createRange()
    range.selectNodeContents(formula)
    expect(rangeToMarkdown(sourceRoot, range)).toBeNull()
  })

  it('handles empty metadata formulas with an annotation that trims to nothing', () => {
    const view = render(
      <div data-text-interaction-source="">
        <p>
          <span className="katex">
            <span className="katex-mathml" dangerouslySetInnerHTML={{ __html: '<math><annotation encoding="application/x-tex">   </annotation></math>' }} />
            <span className="katex-html">z</span>
          </span>
        </p>
      </div>,
    )
    const sourceRoot = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const formula = sourceRoot.querySelector('.katex')!
    const range = document.createRange()
    range.selectNodeContents(formula)
    expect(rangeToMarkdown(sourceRoot, range)).toBe('z')
  })

  it('drops tables without rows and pads short rows of aligned tables', () => {
    const view = render(
      <div data-text-interaction-source="">
        <table><caption>empty table</caption></table>
        <table>
          <thead><tr><th style={{ textAlign: 'left' }}>H1</th><th>H2</th><th>H3</th></tr></thead>
          <tbody><tr><td>only</td></tr></tbody>
        </table>
      </div>,
    )
    const sourceRoot = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const emptyTable = sourceRoot.querySelector('table')!
    const emptyRange = document.createRange()
    emptyRange.selectNodeContents(emptyTable)
    expect(rangeToMarkdown(sourceRoot, emptyRange)).toBeNull()
    const fullTable = sourceRoot.querySelectorAll('table')[1]!
    const rowRange = document.createRange()
    rowRange.selectNodeContents(fullTable)
    const rowText = rangeToMarkdown(sourceRoot, rowRange)!
    expect(rowText).toContain('| H1 | H2 | H3 |')
    expect(rowText).toContain('| only | | |')
  })

  it('suppresses excluded wrappers over rendered fences and infos pre without code', () => {
    const view = render(
      <div data-text-interaction-source="">
        <FenceMetaSpan>
          <div data-text-interaction-exclude="">
            <pre>raw text without code element</pre>
          </div>
        </FenceMetaSpan>
        <p>prose</p>
      </div>,
    )
    const sourceRoot = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    expect(rangeToMarkdown(sourceRoot, wholeRange(sourceRoot))).toBe('prose')
  })

  it('keeps plain images, bare chips, and empty inline code inert', () => {
    const view = render(
      <div data-text-interaction-source="">
        <p>
          <img />
          <span data-ref-chip="" />
          <span data-ref-chip="" data-chip-text>named</span>
          <code />
          end
        </p>
      </div>,
    )
    const sourceRoot = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    expect(rangeToMarkdown(sourceRoot, wholeRange(sourceRoot))).toBe('namedend')
  })

  it('treats chrome-only table cells as touched and degrades their interiors to nothing', () => {
    const view = render(
      <div data-text-interaction-source="">
        <table><tbody><tr><td><button type="button">chrome</button> text</td><td><button type="button">only</button></td></tr></tbody></table>
      </div>,
    )
    const sourceRoot = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const cells = sourceRoot.querySelectorAll('td')
    const secondCell = document.createRange()
    secondCell.selectNodeContents(cells[1]!)
    expect(rangeToMarkdown(sourceRoot, secondCell)).toBeNull()
    const rowRange = document.createRange()
    rowRange.selectNodeContents(sourceRoot.querySelector('tr')!)
    const rowText = rangeToMarkdown(sourceRoot, rowRange)!
    expect(rowText).toContain('| text | |')
  })

  it('resolves ordered starts from attributes, defaults, and invalid values', () => {
    const view = render(
      <div data-text-interaction-source="">
        <ol><li>first</li><li>second</li></ol>
        <div dangerouslySetInnerHTML={{ __html: '<ol start="abc"><li>fallback</li></ol>' }} />
      </div>,
    )
    const sourceRoot = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const lists = sourceRoot.querySelectorAll('ol')
    const firstItem = document.createRange()
    firstItem.selectNodeContents(lists[0]!.querySelector('li')!)
    expect(rangeToMarkdown(sourceRoot, firstItem)).toBe('1. first')
    const secondItem = document.createRange()
    secondItem.selectNodeContents(lists[0]!.querySelectorAll('li')[1]!)
    expect(rangeToMarkdown(sourceRoot, secondItem)).toBe('2. second')
    const fallbackItem = document.createRange()
    fallbackItem.selectNodeContents(lists[1]!.querySelector('li')!)
    expect(rangeToMarkdown(sourceRoot, fallbackItem)).toBe('1. fallback')
  })

  it('drops blockquotes, lists, and table cells that carry only chrome', () => {
    const view = render(
      <div data-text-interaction-source="">
        <blockquote><button type="button">chrome</button></blockquote>
        <ul><span>loose span</span></ul>
      </div>,
    )
    const sourceRoot = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const quoteRange = document.createRange()
    quoteRange.selectNodeContents(sourceRoot.querySelector('blockquote')!)
    expect(rangeToMarkdown(sourceRoot, quoteRange)).toBeNull()
    const listRange = document.createRange()
    listRange.selectNodeContents(sourceRoot.querySelector('ul')!)
    expect(rangeToMarkdown(sourceRoot, listRange)).toBeNull()
  })

  it('keeps hashed file links, alt-only images, nonempty fallback formulas, and titled-empty chips', () => {
    const openFile = vi.fn()
    const { source } = renderSource([
      'Hashed [notes](/tmp/notes.md#L3) here.',
      '',
      '![ghost alt](/tmp/missing.png)',
    ].join('\n'), openFile)
    const hashed = source.querySelector('button')!
    const hashedRange = document.createRange()
    hashedRange.selectNodeContents(hashed)
    expect(rangeToMarkdown(source, hashedRange)).toBe('[notes](/tmp/notes.md#L3)')
    const view = render(
      <div data-text-interaction-source="">
        <img alt="only alt" />
        <span className="katex"><span className="katex-html">zz</span></span>
        <span data-ref-chip="" title="">named2</span>
      </div>,
    )
    const holder = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    expect(rangeToMarkdown(holder, wholeRange(holder))).toBe('only altzznamed2')
  })

  it('pads alignment from short leading rows and renders non-excluded meta fences without code elements', () => {
    const view = render(
      <div data-text-interaction-source="">
        <table><tbody>
          <tr><td style={{ textAlign: 'left' }}>a</td></tr>
          <tr><td>b</td><td>c</td></tr>
        </tbody></table>
        <FenceMetaSpan lang={undefined}>
          <pre>raw text without code element</pre>
        </FenceMetaSpan>
      </div>,
    )
    const holder = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const tableRange = document.createRange()
    tableRange.selectNodeContents(holder.querySelector('table')!)
    const tableText = rangeToMarkdown(holder, tableRange)!
    expect(tableText).toContain('| a | |')
    expect(tableText).toContain('| :- | - |')
    expect(tableText).toContain('| b | c |')
    expect(rangeToMarkdown(holder, wholeRange(holder))).toContain(
      '```txt keep\nraw text without code element\n```',
    )
  })
})

it('expands an atomic link entered from inside and degrades single-line blockquote paragraphs', () => {
  const view = render(
    <div data-text-interaction-source="">
      <p>See <a href="https://example.com/one">docs</a> here.</p>
      <blockquote>
        <p>only paragraph</p>
        <p>second paragraph</p>
      </blockquote>
    </div>,
  )
  const holder = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
  const linkText = findText(holder, 'docs')
  const inside = document.createRange()
  inside.setStart(linkText, 1)
  inside.setEnd(linkText, 3)
  expect(rangeToMarkdown(holder, inside)).toBe('[docs](https://example.com/one)')
  const leaving = document.createRange()
  leaving.setStart(linkText, 2)
  const tailText = findText(holder, 'here.')
  leaving.setEnd(tailText, 2)
  expect(rangeToMarkdown(holder, leaving)).toBe('[docs](https://example.com/one) h')
  const firstQuote = holder.querySelectorAll('blockquote p')[0]!
  const quoteRange = document.createRange()
  quoteRange.selectNodeContents(firstQuote)
  expect(rangeToMarkdown(holder, quoteRange)).toBe('only paragraph')
})

it('keeps partially touched table rows and explicit ordered starts', () => {
  const view = render(
    <div data-text-interaction-source="">
      <table><tbody><tr><td>alpha</td><td>beta</td></tr></tbody></table>
      <ol start={4}><li>resumed</li></ol>
    </div>,
  )
  const holder = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
  const row = holder.querySelector('tr')!
  const firstCellText = row.querySelector('td')!.firstChild as Text
  const partial = document.createRange()
  partial.setStart(row, 0)
  partial.setEnd(firstCellText, 2)
  const partialText = rangeToMarkdown(holder, partial)!
  expect(partialText).toContain('| al |')
  const resumedItem = holder.querySelector('ol li')!
  const itemRange = document.createRange()
  itemRange.selectNodeContents(resumedItem)
  expect(rangeToMarkdown(holder, itemRange)).toBe('4. resumed')
})

/** A hand-annotated fence seat: the shape a delegate-rendered fence block presents. */
function FenceMetaSpan({ children, lang = 'txt' }: { readonly children: ReactNode; readonly lang?: string | undefined }): ReactNode {
  const register = useMarkdownNodeRef({ kind: 'fence', lang, meta: 'keep', code: 'raw text without code element' })
  return <span data-meta-span="" ref={register}>{children}</span>
}
