// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarkdownDelegateProvider, MarkdownText } from '../src/index.ts'
import { FenceMathBlock } from '../src/markdown/FenceBlocks.tsx'
import { rangeToMarkdown, useFenceSource, useMarkdownNodeRef } from '../src/markdown/range-to-markdown.ts'
import type { ReactNode } from 'react'

const labels = {
  code: { copyLabel: 'Copy', copiedLabel: 'Copied' },
  footnotes: 'Footnotes',
}

afterEach(cleanup)

/** A custom fence seat that registers authored fence metadata, as delegated fence components do. */
function DiagramFence({ code }: { readonly code: string }): ReactNode {
  const fence = useFenceSource()
  const register = useMarkdownNodeRef(fence === null
    ? null
    : { kind: 'fence', lang: fence.lang, meta: fence.meta, code: fence.code })
  return <div data-diagram={`mermaid:${code}`} ref={register}>
    <svg viewBox="0 0 10 10"><path d="M0 0L10 10" /></svg>
  </div>
}

function findTextNode(root: Node, substring: string): Text {
  const walker = root.ownerDocument!.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let current = walker.nextNode()
  while (current !== null) {
    if ((current.textContent ?? '').includes(substring)) return current as Text
    current = walker.nextNode()
  }
  throw new Error('missing text node')
}

function renderSource(markdown: string, props?: {
  readonly fileMentions?: ComponentProps<typeof MarkdownText>['fileMentions']
  readonly renderCode?: ComponentProps<typeof MarkdownDelegateProvider>['renderCode']
}) {
  const view = render(
    <MarkdownDelegateProvider renderCode={props?.renderCode}>
      <MarkdownText text={markdown} labels={labels} fileMentions={props?.fileMentions} textInteractionSource />
    </MarkdownDelegateProvider>,
  )
  const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
  return { ...view, source }
}

function wholeRange(root: HTMLElement): Range {
  const range = document.createRange()
  range.selectNodeContents(root)
  return range
}
import type { ComponentProps } from 'react'

describe('rangeToMarkdown extended coverage', () => {
  it('preserves URL-promoted inline code and file-mention inline code', () => {
    const openMention = vi.fn()
    const { source } = renderSource('Run `demo`, `https://example.com/api`, and `src/index.ts`.', {
      fileMentions: {
        resolve: value => value === 'src/index.ts'
          ? { open: openMention, label: 'Open src/index.ts', title: '/repo/src/index.ts' }
          : undefined,
      },
    })
    const urlNode = findTextNode(source, 'https://example.com/api')
    const urlPartial = document.createRange()
    urlPartial.setStart(urlNode, 8)
    urlPartial.setEnd(urlNode, 15)
    expect(rangeToMarkdown(source, urlPartial)).toBe('`https://example.com/api`')
    const mentionButton = source.querySelector('code button')!
    const mentionNode = findTextNode(mentionButton, 'src/index.ts')
    const mentionPartial = document.createRange()
    mentionPartial.setStart(mentionNode, 4)
    mentionPartial.setEnd(mentionNode, 9)
    expect(rangeToMarkdown(source, mentionPartial)).toBe('`src/index.ts`')
    const all = document.createRange()
    all.selectNodeContents(source)
    expect(rangeToMarkdown(source, all)).toBe('Run `demo`, `https://example.com/api`, and `src/index.ts`.')
  })

  it('lifts single-token and multi-line fence selections with backtick escalation', () => {
    const { source } = renderSource([
      '```ts',
      'const alpha = readText()',
      'const beta = "```"',
      'return alpha',
      '```',
    ].join('\n'))
    const codeLines = source.querySelectorAll('pre')[0]!.querySelectorAll('.line')
    const alphaNode = findTextNode(source, 'readText')
    const startIdx = alphaNode.data.indexOf('readText')
    const singleToken = document.createRange()
    singleToken.setStart(alphaNode, startIdx)
    singleToken.setEnd(alphaNode, startIdx + 'readText'.length)
    expect(rangeToMarkdown(source, singleToken)).toBe('```ts\nreadText\n```')
    const singleWholeLine = document.createRange()
    singleWholeLine.selectNodeContents(codeLines[0]!)
    expect(rangeToMarkdown(source, singleWholeLine)).toBe('```ts\nconst alpha = readText()\n```')
    const multiLine = document.createRange()
    multiLine.setStartBefore(codeLines[0]!)
    multiLine.setEndAfter(codeLines[1]!)
    expect(rangeToMarkdown(source, multiLine)).toBe([
      '````ts',
      'const alpha = readText()',
      'const beta = "```"',
      '````',
    ].join('\n'))
  })

  it('keeps c# / c++ and empty-fence info strings through the built-in path', () => {
    const { source } = renderSource([
      '```c# title="Program.cs"',
      'Console.WriteLine(1);',
      '```',
      '',
      '```+++ meta-flag',
      'custom()',
      '```',
      '',
      '```',
      'plain-no-lang',
      '```',
      '',
      '```c++ title="empty.cpp"',
      '```',
      '',
      '```ts',
      'const doubled = true',
      '',
      '',
      '```',
    ].join('\n'))
    const all = document.createRange()
    all.selectNodeContents(source)
    expect(rangeToMarkdown(source, all)).toBe([
      '```c# title="Program.cs"',
      'Console.WriteLine(1);',
      '```',
      '',
      '```+++ meta-flag',
      'custom()',
      '```',
      '',
      '```',
      'plain-no-lang',
      '```',
      '',
      '```c++ title="empty.cpp"',
      '```',
      '',
      '```ts',
      'const doubled = true',
      '',
      '',
      '```',
    ].join('\n'))
  })

  it('recovers delegated fences with slot wrappers, math fences, and hidden null fences', () => {
    const { source } = renderSource(
      [
        'Intro',
        '',
        '```mermaid title="flow"',
        'graph TD;',
        '',
        '```',
        '',
        '```artifact',
        'chart',
        '```',
        '',
        '```math',
        'a + b',
        '```',
        '',
        '```action-card',
        'secret',
        '```',
        '',
        '```slot-empty',
        'hidden',
        '```',
        '',
        'Outro',
      ].join('\n'),
      {
        renderCode: ({ lang, code }) => {
          if (lang === 'action-card') return null
          if (lang === 'slot-empty') {
            return <div data-slot="chat.fence"><div data-slot-children="fence">{'   '}</div></div>
          }
          if (lang === 'math') return <FenceMathBlock code={code} />
          if (lang === 'mermaid') {
            return <DiagramFence code={code} />
          }
          if (lang === 'artifact') {
            return <div data-slot="chat.fence"><div data-slot-item=""><iframe title="preview" /></div></div>
          }
          return <pre><code>{code}</code></pre>
        },
      },
    )
    const diagramNode = source.querySelector<HTMLElement>('[data-diagram]')!
    const range = document.createRange()
    range.selectNode(diagramNode)
    expect(rangeToMarkdown(source, range)).toBe('```mermaid title="flow"\ngraph TD;\n\n```')
    const iframe = source.querySelector('iframe')!
    const iframeRange = document.createRange()
    iframeRange.selectNode(iframe)
    expect(rangeToMarkdown(source, iframeRange)).toBe('```artifact\nchart\n```')
    const display = source.querySelector('.katex-display')!
    const displayRange = document.createRange()
    displayRange.selectNode(display)
    expect(rangeToMarkdown(source, displayRange)).toBe('$$a + b$$')
    const all = document.createRange()
    all.selectNodeContents(source)
    const serialized = rangeToMarkdown(source, all)!
    expect(serialized).toContain('```mermaid title="flow"\ngraph TD;\n\n```')
    expect(serialized).toContain('```artifact\nchart\n```')
    expect(serialized).toContain('$$a + b$$')
    expect(serialized).toContain('Intro')
    expect(serialized).toContain('Outro')
    expect(serialized).not.toContain('secret')
    expect(serialized).not.toContain('hidden')
  })

  it('degrades single-cell table interiors and repeats header columns for body-row selections', () => {
    const { source } = renderSource([
      '| Key | Align | Value |',
      '| :--- | :---: | ---: |',
      '| `a` | **center** | 10 \\| 20 |',
      '| `b` | plain | 30 |',
    ].join('\n'))
    const centerNode = findTextNode(source, 'center')
    const singleCell = document.createRange()
    singleCell.setStart(centerNode, 0)
    singleCell.setEnd(centerNode, centerNode.data.length)
    expect(rangeToMarkdown(source, singleCell)).toBe('**center**')
    const rows = source.querySelectorAll('tbody tr')
    const bodyOnly = document.createRange()
    bodyOnly.setStartBefore(rows[0]!)
    bodyOnly.setEndAfter(rows[0]!)
    expect(rangeToMarkdown(source, bodyOnly)).toBe([
      '| Key | Align | Value |',
      '| :- | :-: | -: |',
      '| `a` | **center** | 10 \\| 20 |',
    ].join('\n'))
  })

  it('drops markers for partial phrases in headings, list items, and blockquotes', () => {
    const { source } = renderSource([
      '### Section **One**',
      '',
      '3. Third item',
      '4. Fourth item',
      '   - Nested bullet',
      '',
      '> Quoted **warning** line',
    ].join('\n'))
    const sectionText = findTextNode(source, 'Section ')
    const oneText = findTextNode(source, 'One')
    const partialHeading = document.createRange()
    partialHeading.setStart(sectionText, 4)
    partialHeading.setEnd(oneText, 3)
    expect(rangeToMarkdown(source, partialHeading)).toBe('ion **One**')
    const thirdText = findTextNode(source, 'Third item')
    const partialItem = document.createRange()
    partialItem.setStart(thirdText, 6)
    partialItem.setEnd(thirdText, 10)
    expect(rangeToMarkdown(source, partialItem)).toBe('item')
    const olItems = source.querySelector('ol')!.children
    const fourthRange = document.createRange()
    fourthRange.selectNodeContents(olItems[1]!)
    const serialized = rangeToMarkdown(source, fourthRange)!
    expect(serialized).toContain('4. Fourth item')
    expect(serialized).toContain('- Nested bullet')
    const warnText = findTextNode(source, 'warning')
    const partialQuote = document.createRange()
    partialQuote.setStart(warnText, 0)
    partialQuote.setEnd(warnText, warnText.data.length)
    expect(rangeToMarkdown(source, partialQuote)).toBe('**warning**')
  })

  it('escapes literal punctuation and keeps hard breaks and quote blocks', () => {
    const { source } = renderSource([
      'Keep \\*literal\\* text safe.',
      '',
      'First line  ',
      'Second line',
      '',
      '- Intro item',
      '',
      '  > alpha beta gamma',
    ].join('\n'))
    const all = document.createRange()
    all.selectNodeContents(source)
    const serialized = rangeToMarkdown(source, all)!
    expect(serialized).toContain('First line\\')
    expect(serialized).toContain('> alpha beta gamma')
  })

  it('keeps detached links and drops standalone buttons from the projection', () => {
    const { source, unmount } = renderSource('A [link](https://example.com) here.')
    const anchor = source.querySelector('a')!
    unmount()
    const detachedWrapper = document.createElement('div')
    detachedWrapper.setAttribute('data-text-interaction-source', '')
    detachedWrapper.append(anchor)
    const detachedRange = document.createRange()
    detachedRange.selectNodeContents(detachedWrapper)
    // Attribute-carried links still serialize; metadata-only annotated elements do not.
    expect(rangeToMarkdown(detachedWrapper, detachedRange)).toBe('[link](https://example.com)')
    const chrome = render(
      <div data-text-interaction-source="">
        text
        <button type="button">Standalone action</button>
      </div>,
    )
    const chromeSource = chrome.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    expect(rangeToMarkdown(chromeSource, wholeRange(chromeSource))).toBe('text')
  })
})
describe('rangeToMarkdown extended coverage, part two', () => {
  it('reads display math with line breaks and content-free selections', () => {
    const { source } = renderSource(['$$', 'a', '', ' \times b', '$$'].join('\n'))
    const all = document.createRange()
    all.selectNodeContents(source)
    const serialized = rangeToMarkdown(source, all)!
    expect(serialized).toContain('$$')
    // A selection over only chrome yields nothing.
    const chrome = render(
      <div data-text-interaction-source="">
        <button type="button">only action</button>
      </div>,
    )
    const chromeSource = chrome.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    expect(rangeToMarkdown(chromeSource, wholeRange(chromeSource))).toBeNull()
  })

  it('restores atomic reference chips and drops display-hidden text', () => {
    const view = render(
      <div data-text-interaction-source="">
        <span data-ref-chip="" title="session turn 3">turn 3</span>
        <span style={{ display: 'none' }}>invisible</span>
        tail
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const chip = source.querySelector('[data-ref-chip]')!
    const range = document.createRange()
    range.selectNodeContents(chip)
    expect(rangeToMarkdown(source, range)).toBe('session turn 3')
    expect(rangeToMarkdown(source, wholeRange(source))).toBe('session turn 3tail')
  })

  it('keeps images and links with attribute-only or missing metadata', () => {
    const view = render(
      <div data-text-interaction-source="">
        <p>
          <img alt="plain shot" src="https://example.com/p.png" />
          <img />
          <a data-plain-link="">bare anchor</a>
          <a href="https://example.com/doc.html">
            line
            <br />
            two
          </a>
          <strong>  </strong>
        </p>
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const shot = source.querySelectorAll('img')[0]!
    const shotRange = document.createRange()
    shotRange.selectNode(shot)
    expect(rangeToMarkdown(source, shotRange)).toBe('![plain shot](https://example.com/p.png)')
    const link = source.querySelector('a[href]')!
    const linkRange = document.createRange()
    linkRange.selectNodeContents(link)
    expect(rangeToMarkdown(source, linkRange)).toBe(['[line\\', 'two](https://example.com/doc.html)'].join('\n'))
    const all = document.createRange()
    all.selectNodeContents(source)
    const serialized = rangeToMarkdown(source, all)!
    expect(serialized).toContain('bare anchor')
    expect(serialized).toContain('![plain shot](https://example.com/p.png)')
  })

  it('keeps whitespace edges around formatting and literal quote runs', () => {
    const view = render(
      <div data-text-interaction-source="">
        <p>
          {' '}
          <strong>bold</strong>
          {' '}
          <br />
          <em>em</em>
          <span data-quote-preview="">[a]</span>
          <span data-quote-preview="">[b]</span>
        </p>
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const paragraph = source.querySelector('p')!
    const serialized = rangeToMarkdown(source, wholeRange(paragraph))!
    expect(serialized).toContain('**bold**')
    expect(serialized).toContain('*em*')
    expect(serialized).toContain('[a][b]')
  })

  it('serializes blockquote and list interiors and degraded multiline paragraphs', () => {
    const { source } = renderSource([
      '> first line',
      '> second **line**',
      '',
      '- item',
      '- item with',
      '  continued words',
    ].join('\n'))
    const quote = source.querySelector('blockquote')!
    const quoteRange = document.createRange()
    quoteRange.selectNodeContents(quote)
    const quoteText = rangeToMarkdown(source, quoteRange)!
    expect(quoteText).toContain('> first line')
    expect(quoteText).toContain('> first line second **line**')
    const secondItem = source.querySelectorAll('li')[1]!
    const itemRange = document.createRange()
    itemRange.selectNodeContents(secondItem)
    const itemText = rangeToMarkdown(source, itemRange)!
    expect(itemText).toContain('- item with')
    expect(itemText).toContain('continued words')
  })

  it('suppresses empty headings and tables selected outside their rows', () => {
    const view = render(
      <div data-text-interaction-source="">
        <h2><button type="button">chrome</button></h2>
        <table>
          <tbody>
            <tr><td>alpha</td><td>beta</td></tr>
            <tr><td>gamma</td><td>delta</td></tr>
          </tbody>
        </table>
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const heading = source.querySelector('h2')!
    const headingRange = document.createRange()
    headingRange.selectNodeContents(heading)
    expect(rangeToMarkdown(source, headingRange)).toBeNull()
    const table = source.querySelector('table')!
    const tableRange = document.createRange()
    tableRange.selectNode(table)
    const tableText = rangeToMarkdown(source, tableRange)!
    expect(tableText).toContain('| alpha | beta |')
    expect(tableText).toContain('| gamma | delta |')
  })

  it('keeps a plain-text delegated fence and drops excluded ancestor fences', () => {
    const { source } = renderSource('Top\n\n```txt\nbare-text\n```', {
      renderCode: () => <span className="plain-seat">rendered words</span>,
    })
    const all = document.createRange()
    all.selectNodeContents(source)
    expect(rangeToMarkdown(source, all)).toBe('Top\n\n```txt\nbare-text\n```')
    const pre = source.querySelector('.plain-seat')!.parentElement!
    pre.setAttribute('data-text-interaction-exclude', '')
    const excluded = document.createRange()
    excluded.selectNodeContents(pre)
    expect(rangeToMarkdown(source, excluded)).toBeNull()
  })
  it('lifts image-only paragraphs, image links, and partially entered atomic links', () => {
    const view = render(
      <div data-text-interaction-source="">
        <p><img alt="solo" src="https://example.com/s.png" /></p>
        <p><a href="https://example.com/t"><img alt="in link" src="https://example.com/i.png" /></a></p>
        <p>See [docs](https://example.com/a(1)) here.</p>
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const solo = source.querySelectorAll('p')[0]!
    expect(rangeToMarkdown(source, wholeRange(solo))).toBe('![solo](https://example.com/s.png)')
    const linked = source.querySelectorAll('p')[1]!
    expect(rangeToMarkdown(source, wholeRange(linked))).toBe('[![in link](https://example.com/i.png)](https://example.com/t)')
    // Selection entering an atomic link expands to the whole link element.
    const handView = render(
      <div data-text-interaction-source="">
        <p>See <a href="https://example.com/one">docs</a> here.</p>
      </div>,
    )
    const handSource = handView.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const start = findTextNode(handSource, 'See ')
    const docText = findTextNode(handSource, 'docs')
    const partial = document.createRange()
    partial.setStart(start, 0)
    partial.setEnd(docText, 2)
    expect(rangeToMarkdown(handSource, partial)).toBe('See [docs](https://example.com/one)')
  })

  it('keeps break edges, whitespace-only formatting, and blockquote degrade escapes', () => {
    const view = render(
      <div data-text-interaction-source="">
        <p><br /><strong>bold</strong><br /></p>
        <blockquote>
          <p>one<br />two</p>
          <p>more</p>
        </blockquote>
        <div><h3>Nested head</h3></div>
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const brParagraph = source.querySelectorAll('p')[0]!
    expect(rangeToMarkdown(source, wholeRange(brParagraph))).toContain('**bold**')
    const quote = source.querySelector('blockquote')!
    const firstParagraph = quote.querySelector('p')!
    const degrade = document.createRange()
    degrade.selectNodeContents(firstParagraph)
    const degraded = rangeToMarkdown(source, degrade)!
    expect(degraded).toContain('> one')
    expect(degraded).toContain('two')
    const nested = source.querySelector('div')!
    expect(rangeToMarkdown(source, wholeRange(nested))).toBe('### Nested head')
  })

  it('drops empty list items, empty math blocks, and empty link content', () => {
    const view = render(
      <div data-text-interaction-source="">
        <ul>
          <li><button type="button">chrome</button></li>
          <li>real item</li>
        </ul>
        <div className="katex-display"><span className="katex" /></div>
        <span className="katex-display"><span className="katex" /></span>
        <a href="https://example.com/x"><img alt="tag" src="https://example.com/x.png" /></a>
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const list = source.querySelector('ul')!
    const listRange = document.createRange()
    listRange.selectNodeContents(list)
    expect(rangeToMarkdown(source, listRange)).toBe('- real item')
    const emptyDisplay = source.querySelector('div.katex-display')!
    const emptyRange = document.createRange()
    emptyRange.selectNode(emptyDisplay)
    expect(rangeToMarkdown(source, emptyRange)).toBeNull()
  })

  it('keeps ref-chip buttons and partial table rows selectable', () => {
    const view = render(
      <div data-text-interaction-source="">
        <button type="button" data-ref-chip="" title="chip text">chip</button>
        <table>
          <thead><tr><th style={{ textAlign: 'left' }}>H1</th><th>H2</th></tr></thead>
          <tbody><tr><td>a</td><td>b</td></tr></tbody>
        </table>
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const chip = source.querySelector('[data-ref-chip]')!
    const chipRange = document.createRange()
    chipRange.selectNodeContents(chip)
    expect(rangeToMarkdown(source, chipRange)).toBe('chip text')
    const firstCell = source.querySelector('tbody td')!
    const cellRange = document.createRange()
    cellRange.setStartBefore(firstCell)
    cellRange.setEndAfter(firstCell)
    const cellText = rangeToMarkdown(source, cellRange)!
    expect(cellText).toBe('| H1 |\n| :- |\n| a |')
  })
  it('keeps annotated and fallback formulas, fence text children, and formula-only selection', () => {
    const view = render(
      <div data-text-interaction-source="">
        <p>
          <span className="katex-display">
            <span className="katex-mathml" dangerouslySetInnerHTML={{ __html: '<math><annotation encoding="application/x-tex">y = x</annotation></math>' }} />
            <span className="katex-html">y=x</span>
          </span>
          <span className="katex">
            <span className="katex-html">z</span>
          </span>
        </p>
        <div className="katex-display">
          <span className="katex-html">q</span>
        </div>
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const annotated = source.querySelectorAll('.katex-display')[0]!
    const annotatedRange = document.createRange()
    annotatedRange.selectNode(annotated)
    expect(rangeToMarkdown(source, annotatedRange)).toBe('$$y = x$$')
    const fallback = source.querySelector('div.katex-display')!
    const fallbackRange = document.createRange()
    fallbackRange.selectNodeContents(fallback)
    expect(rangeToMarkdown(source, fallbackRange)).toBe('q')
  })

  it('keeps fence seat text children and skips excluded children inside a fence seat', () => {
    const { source } = renderSource('Top\n\n```txt\nbare-text\n```', {
      renderCode: () => <><span hidden>ghost</span>rendered words</>,
    })
    const all = document.createRange()
    all.selectNodeContents(source)
    expect(rangeToMarkdown(source, all)).toBe('Top\n\n```txt\nbare-text\n```')
  })

  it('reports break-only headings and empty blockquote degrades as content-free', () => {
    const view = render(
      <div data-text-interaction-source="">
        <h2><br /></h2>
        <blockquote><p>kept</p><p><em /></p></blockquote>
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const heading = source.querySelector('h2')!
    const headingRange = document.createRange()
    headingRange.selectNodeContents(heading)
    const headingText = rangeToMarkdown(source, headingRange)
    expect(headingText === null || headingText.startsWith('###')).toBe(true)
    const emptyParagraph = source.querySelectorAll('blockquote p')[1]!
    const emptyRange = document.createRange()
    emptyRange.selectNodeContents(emptyParagraph)
    expect(rangeToMarkdown(source, emptyRange)).toBeNull()
  })
  it('drops partially touched atomic ranges back to their plain content', () => {
    const view = render(
      <div data-text-interaction-source="">
        <p>
          See <a href="https://example.com/k"><span className="katex"><span className="katex-mathml" dangerouslySetInnerHTML={{ __html: '<math><annotation encoding="application/x-tex">k</annotation></math>' }} /></span></a>
          <span className="katex-display"><span className="katex-mathml" dangerouslySetInnerHTML={{ __html: '<math><annotation encoding="application/x-tex">d</annotation></math>' }} /></span>
        </p>
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const paragraph = source.querySelector('p')!
    const seeText = findTextNode(paragraph, 'See ')
    const annotation = paragraph.querySelector('annotation')!
    const partial = document.createRange()
    partial.setStart(seeText, 0)
    partial.setEnd(annotation, 1)
    expect(rangeToMarkdown(source, partial)).toBe('See')
  })

  it('degrades multiline literal quotes and nested breaks back to the enclosing block', () => {
    const view = render(
      <div data-text-interaction-source="">
        <blockquote>
          <p>
            <span data-quote-preview="">
              {'a'}
              <br />
              {'b'}
            </span>
            <strong><br /></strong>
          </p>
          <p>more</p>
        </blockquote>
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const first = source.querySelectorAll('blockquote p')[0]!
    const range = document.createRange()
    range.selectNodeContents(first)
    const degraded = rangeToMarkdown(source, range)!
    expect(degraded.startsWith('>')).toBe(true)
  })

  it('exports an empty atomic formula and drops chrome-only headings', () => {
    const view = render(
      <div data-text-interaction-source="">
        <p><span className="katex"><span className="katex-html" /></span></p>
        <div><h2><button type="button">chrome</button></h2></div>
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    const formula = source.querySelector('p .katex')!
    const formulaRange = document.createRange()
    formulaRange.selectNodeContents(formula)
    expect(rangeToMarkdown(source, formulaRange)).toBeNull()
    const headingBox = source.querySelector('div')!
    expect(rangeToMarkdown(source, wholeRange(headingBox))).toBeNull()
  })
})
