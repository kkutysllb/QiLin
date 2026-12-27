// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarkdownDelegateProvider, MarkdownText } from '../src/index.ts'
import { CodeBlock } from '../src/markdown/CodeBlock.tsx'
import { rangeToMarkdown } from '../src/markdown/range-to-markdown.ts'
import type { MarkdownDelegateProviderProps } from '../src/markdown/MarkdownDelegate.tsx'
import type { MarkdownLabels } from '../src/markdown/MarkdownText.tsx'

const labels: MarkdownLabels = {
  code: { copyLabel: 'Copy', copiedLabel: 'Copied' },
  footnotes: 'Footnotes',
}

afterEach(cleanup)

function findTextNode(root: Node, substring: string): Text {
  const walker = root.ownerDocument!.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let current = walker.nextNode()
  while (current !== null) {
    if ((current.textContent ?? '').includes(substring)) return current as Text
    current = walker.nextNode()
  }
  throw new Error(`Text node containing ${JSON.stringify(substring)} not found`)
}

type ProviderProps = Omit<ComponentProps<typeof MarkdownDelegateProvider>, 'children'> & {
  readonly fileMentions?: ComponentProps<typeof MarkdownText>['fileMentions']
}

function renderSource(markdown: string, props?: ProviderProps) {
  const view = render(
    <MarkdownDelegateProvider
      openExternalLink={props?.openExternalLink}
      openFile={props?.openFile}
      fileImages={props?.fileImages}
      renderCode={props?.renderCode}
    >
      <MarkdownText text={markdown} labels={labels} fileMentions={props?.fileMentions} textInteractionSource />
    </MarkdownDelegateProvider>,
  )
  const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
  return { ...view, source }
}

function rangeOfText(root: HTMLElement, substring: string): Range {
  const range = document.createRange()
  range.selectNodeContents(findTextNode(root, substring))
  return range
}

function wholeRange(root: HTMLElement): Range {
  const range = document.createRange()
  range.selectNodeContents(root)
  return range
}

describe('rangeToMarkdown', () => {
  it('restores inline formatting, inline code, and soft-break spaces in one paragraph', () => {
    const { source } = renderSource('some **bold**, *em*, ~~gone~~ and `ls -la` text')
    expect(rangeToMarkdown(source, rangeOfText(source, 'bold'))).toBe('**bold**')
    expect(rangeToMarkdown(source, rangeOfText(source, 'em'))).toBe('*em*')
    expect(rangeToMarkdown(source, rangeOfText(source, 'gone'))).toBe('~~gone~~')
    expect(rangeToMarkdown(source, rangeOfText(source, 'ls -la'))).toBe('`ls -la`')
    expect(rangeToMarkdown(source, wholeRange(source))).toBe(
      'some **bold**, *em*, ~~gone~~ and `ls -la` text',
    )
  })

  it('serializes headings fully and degrades partial heading selections to paragraphs', () => {
    const { source } = renderSource('## Release Plan\n\nbody text')
    const heading = source.querySelector('h2')!
    expect(rangeToMarkdown(source, wholeRange(heading))).toBe('## Release Plan')
    const partial = document.createRange()
    const text = findTextNode(heading, 'Release')
    partial.setStart(text, 0)
    partial.setEnd(text, 7)
    expect(rangeToMarkdown(source, partial)).toBe('Release')
  })

  it('serializes lists with ordered starts, nesting, and task checkboxes', () => {
    const { source } = renderSource(
      [
        '3. third',
        '4. fourth',
        '',
        '- parent',
        '  - nested child',
        '',
        '- [x] done task',
        '- [ ] open task',
      ].join('\n'),
    )
    const markdown = rangeToMarkdown(source, wholeRange(source))!
    expect(markdown).toContain('3. third\n4. fourth')
    expect(markdown).toContain('- parent')
    expect(markdown).toContain('- nested child')
    expect(markdown).toContain('- [x] done task')
    expect(markdown).toContain('- [ ] open task')
    const item = source.querySelector('li')!
    expect(rangeToMarkdown(source, wholeRange(item))).toBe('3. third')
  })

  it('rebuilds tables with alignment and repeats the header row for body selections', () => {
    const { source } = renderSource(
      [
        '| Left | Center | Right |',
        '| :--- | :----: | ----: |',
        '| a | b | c |',
        '| d | e | f |',
      ].join('\n'),
    )
    expect(rangeToMarkdown(source, wholeRange(source))).toBe(
      '| Left | Center | Right |\n| :- | :-: | -: |\n| a | b | c |\n| d | e | f |',
    )
    const secondRow = source.querySelectorAll('tr')[1]!
    expect(rangeToMarkdown(source, wholeRange(secondRow))).toBe(
      '| Left | Center | Right |\n| :- | :-: | -: |\n| a | b | c |',
    )
  })

  it('preserves authored fence language and meta for full selections and trims partial ones', () => {
    const { source } = renderSource('Before\n\n```ts strict\nconst a = 1\nconst b = 2\n```\n\nAfter')
    const pre = source.querySelector('pre')!
    expect(rangeToMarkdown(source, wholeRange(pre))).toBe('```ts strict\nconst a = 1\nconst b = 2\n```')
    // The highlighter splits each line into token spans; the line wrapper is the stable unit.
    const line = pre.querySelector('span.line')!
    const partial = document.createRange()
    partial.selectNodeContents(line)
    expect(rangeToMarkdown(source, partial)).toBe('```ts strict\nconst a = 1\n```')
  })

  it('serializes a full single-line code selection as a fenced block with its language', () => {
    const { source } = renderSource('Prose\n\n```python\nprint(1)\n```')
    const pre = source.querySelector('pre')!
    expect(rangeToMarkdown(source, wholeRange(pre))).toBe('```python\nprint(1)\n```')
    const codeText = findTextNode(pre, 'print(1)')
    const range = document.createRange()
    range.setStart(codeText, 0)
    range.setEnd(codeText, codeText.data.length)
    expect(rangeToMarkdown(source, range)).toBe('```python\nprint(1)\n```')
  })

  it('suppresses unrendered delegated fences and restores rendered custom fence sources', () => {
    const { source } = renderSource('Text\n\n```diagram custom-data\nraw body\n```', {
      renderCode: () => null,
    })
    // The delegate rendered nothing, so selecting around it yields the prose only.
    expect(rangeToMarkdown(source, wholeRange(source))).toBe('Text')
    const rendered = renderSource('Text\n\n```diagram keep\nraw body\n```', {
      renderCode: fence => (
        <CodeBlock code={`${fence.code}\n`} lang={fence.lang} streaming={fence.streaming}
          copyLabel="Copy" copiedLabel="Copied" className="custom-fence" />
      ),
    })
    expect(rangeToMarkdown(rendered.source, wholeRange(rendered.source))).toBe(
      'Text\n\n```diagram keep\nraw body\n```',
    )
  })

  it('restores authored link destinations and lifts partial link selections to the full link', () => {
    const { source } = renderSource('See [docs](https://example.com/a(1)) here.')
    const partial = document.createRange()
    const linkText = findTextNode(source, 'docs')
    partial.setStart(linkText, 1)
    partial.setEnd(linkText, 3)
    expect(rangeToMarkdown(source, partial)).toBe('[docs](https://example.com/a\\(1\\))')
  })

  it('restores file-link destinations from the rendered mention buttons', () => {
    const openFile = vi.fn()
    const { source } = renderSource('Open [notes](</tmp/meeting notes.md>) now.', { openFile })
    const button = source.querySelector('button')!
    const text = findTextNode(button, 'notes')
    const range = document.createRange()
    range.selectNodeContents(text)
    expect(rangeToMarkdown(source, range)).toBe('[notes](</tmp/meeting notes.md>)')
  })

  it('restores authored image targets and keeps alt-only fallbacks as plain text', () => {
    const { source } = renderSource('![badge](https://example.com/b.png) and ![ghost](/tmp/missing.png)')
    const markdown = rangeToMarkdown(source, wholeRange(source))!
    expect(markdown).toContain('![badge](https://example.com/b.png)')
    // A local image without a resolvable URL renders its alt text; the selection keeps it inert.
    expect(markdown).toContain('ghost')
    expect(markdown).not.toContain('/tmp/missing.png')
  })

  it('exports rendered formulas as TeX without escaping literal dollars in prose', () => {
    const { source } = renderSource(['Inline $a_1$ and display', '', '$$', 'E = mc^2', '$$', '', 'costs $5'].join('\n'))
    const markdown = rangeToMarkdown(source, wholeRange(source))!
    expect(markdown).toContain('$a_1$')
    expect(markdown).toContain('$$E = mc^2$$')
    expect(markdown).toContain('costs $5')
  })

  it('keeps blockquotes and thematic breaks', () => {
    const { source } = renderSource('> quoted line\n> continued\n\n---')
    expect(rangeToMarkdown(source, wholeRange(source))).toBe('> quoted line continued\n\n---')
  })

  it('excludes chrome: code banner copy controls and hidden content stay out of the projection', () => {
    const { source } = renderSource('Text\n\n```js\nvalue\n```')
    const banner = source.querySelector<HTMLElement>('[data-code-block-banner]')!
    expect(rangeToMarkdown(source, wholeRange(banner))).toBeNull()
    const hidden = render(
      <div data-text-interaction-source="">
        <span hidden>secret</span>
        <span>visible</span>
      </div>,
    )
    const hiddenSource = hidden.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    expect(rangeToMarkdown(hiddenSource, wholeRange(hiddenSource))).toBe('visible')
  })

  it('returns null for collapsed ranges, outside ranges, and excluded sources', () => {
    const { source } = renderSource('hello')
    const text = findTextNode(source, 'hello')
    const collapsed = document.createRange()
    collapsed.setStart(text, 2)
    collapsed.setEnd(text, 2)
    expect(rangeToMarkdown(source, collapsed)).toBeNull()
    const foreign = document.createElement('div')
    foreign.textContent = 'elsewhere'
    document.body.append(foreign)
    const outside = document.createRange()
    outside.selectNodeContents(foreign)
    expect(rangeToMarkdown(source, outside)).toBeNull()
    const excluded = render(
      <div data-text-interaction-source="" data-text-interaction-exclude="">
        <span>kept out</span>
      </div>,
    )
    const excludedSource = excluded.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    expect(rangeToMarkdown(excludedSource, wholeRange(excludedSource))).toBeNull()
    foreign.remove()
  })

  it('keeps user bubble selections literal instead of re-parsing them as Markdown', () => {
    const view = render(
      <div data-text-interaction-source="" data-message-bubble="">
        {'1. not a list * really'}
      </div>,
    )
    const bubble = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    expect(rangeToMarkdown(bubble, wholeRange(bubble))).toBe('1. not a list * really')
  })

  it('keeps quoted-preview content literal so quote text survives re-quoting', () => {
    const view = render(
      <div data-text-interaction-source="">
        <span data-quote-preview="">[ Reference ]</span>
        <p>answer body</p>
      </div>,
    )
    const source = view.container.querySelector<HTMLElement>('[data-text-interaction-source]')!
    expect(rangeToMarkdown(source, wholeRange(source))).toBe('[ Reference ]\n\nanswer body')
  })

  it('lifts inline code containing buttons or links to the whole atomic token', () => {
    const openFile = vi.fn()
    const { source } = renderSource('Edit `src/app.ts` first.', {
      openFile,
      fileMentions: {
        resolve: value => value === 'src/app.ts'
          ? { open: () => {}, label: 'Open app.ts', title: 'src/app.ts' }
          : undefined,
      },
    })
    const code = source.querySelector('code')!
    const mention = code.querySelector('button')!
    const range = document.createRange()
    range.selectNodeContents(mention)
    // The selection is expanded to the atomic inline code root before serialization.
    expect(rangeToMarkdown(source, range)).toBe('`src/app.ts`')
  })

  it('exposes rangeToMarkdown through the provider selection ref', () => {
    const ref: { current: NonNullable<MarkdownDelegateProviderProps['selectionRef']>['current'] } = { current: null }
    render(
      <MarkdownDelegateProvider selectionRef={ref}>
        <p>plain</p>
      </MarkdownDelegateProvider>,
    )
    expect(ref.current).not.toBeNull()
    const holder = document.createElement('div')
    holder.setAttribute('data-text-interaction-source', '')
    holder.textContent = 'plain text'
    document.body.append(holder)
    const range = document.createRange()
    range.selectNodeContents(holder)
    expect(ref.current?.readText(holder, range) ?? null).toBe('plain text')
  })
})
