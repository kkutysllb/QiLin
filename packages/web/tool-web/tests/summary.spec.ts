import { describe, expect, it } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { ToolCallId } from '@qilin-agent/llm'
import type { Agent } from '@qilin-agent/agent'
import SystemPrompt from '@qilin-agent/system-prompt'
import ToolRuntime from '@qilin-agent/tools'
import WebRuntime from '@qilin-agent/web'
import type { WebSearchProvider, WebSearchResult } from '@qilin-agent/web'
import * as ToolWeb from '@qilin-agent/tool-web'
import { WEB_SEARCH_SUMMARY_MAX_CHARS, formatSearchOutput, parseFetchArgs } from '@qilin-agent/tool-web'
import { parseSearchArgs } from '../src/search.ts'
import { ToolArgsError } from '@qilin-agent/tools'

/** Fixtures deliberately omit fields the subject never reads; cast once at this named point. */
function fixture<T extends object>(value: object): T { return value as T }

const testToolSignal = new AbortController().signal

/** Minimal calling Agent stub with no recorded route. */
const stubAgent = fixture<Agent>({ session: { requestContext: () => undefined } })

/** Mount the real registry, seam, and tool-web over one scripted search provider. */
async function mount(search: WebSearchProvider, config: ToolWeb.Config = {}) {
  const ctx = new Context()
  await ctx.use(SystemPrompt)
  await ctx.use(ToolRuntime)
  await ctx.use(WebRuntime, { searchProvider: search.id })
  ctx.web.registerSearchProvider(search)
  const fiber = ctx.use(ToolWeb, config)
  await fiber
  let counter = 0
  const call = (name: string, args: unknown) => ctx.tools.execute({
    signal: testToolSignal, callId: ToolCallId(`call-${++counter}`), name, arguments: args, agent: stubAgent,
  })
  return { ctx, fiber, call }
}

describe('search summary support', () => {
  it('prefers the summary over the snippet when formatting output', () => {
    const out = formatSearchOutput({ truncated: false, sources: [{ url: 'https://a.test', snippet: 'short snippet', summary: 'longer summary text' }] })
    expect(out).toContain('longer summary text')
    expect(out).not.toContain('short snippet')
  })

  it('keeps the snippet when no summary exists', () => {
    const out = formatSearchOutput({ truncated: false, sources: [{ url: 'https://a.test', snippet: 'only snippet' }] })
    expect(out).toContain('only snippet')
  })

  it('declares summary in the output schema', async () => {
    const provider: WebSearchProvider = { id: 'stub', available: () => true, search: () => Promise.resolve({ sources: [], truncated: false }) }
    const { ctx, fiber } = await mount(provider)
    const definition = ctx.tools.get('web_search')
    expect(JSON.stringify(definition?.output?.schema)).toContain('"summary"')
    await fiber.dispose()
  })

  it('collapses summary whitespace, caps it with an ellipsis, and never splits a surrogate pair', async () => {
    const summary = 'a  b\n\tc ' + '😀'.repeat(400) + ' tail'
    const provider: WebSearchProvider = {
      id: 'stub',
      available: () => true,
      search: () => Promise.resolve({ sources: [{ url: 'https://a.test', summary }], truncated: false } as WebSearchResult),
    }
    const { fiber, call } = await mount(provider)
    const out = await call('web_search', { queries: ['q'] })
    const value = out.value as { sources: { summary?: string }[] }
    const bounded = value.sources[0]?.summary ?? ''
    expect(bounded.length).toBeLessThanOrEqual(WEB_SEARCH_SUMMARY_MAX_CHARS)
    expect(bounded.endsWith('…')).toBe(true)
    expect(bounded.startsWith('a b c 😀😀')).toBe(true)
    expect(bounded).not.toContain('\n')
    // No lone surrogate half survives the cap.
    expect(/(?:[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF])/u.test(bounded)).toBe(false)
    await fiber.dispose()
  })

  it('leaves an at-cap summary unmarked', async () => {
    const summary = 'x'.repeat(WEB_SEARCH_SUMMARY_MAX_CHARS)
    const provider: WebSearchProvider = {
      id: 'stub',
      available: () => true,
      search: () => Promise.resolve({ sources: [{ url: 'https://a.test', summary }], truncated: false }),
    }
    const { fiber, call } = await mount(provider)
    const out = await call('web_search', { queries: ['q'] })
    const value = out.value as { sources: { summary?: string }[] }
    expect(value.sources[0]?.summary).toBe(summary)
    await fiber.dispose()
  })

  it('applies a configured searchSummaryMaxChars', async () => {
    const provider: WebSearchProvider = {
      id: 'stub',
      available: () => true,
      search: () => Promise.resolve({ sources: [{ url: 'https://a.test', summary: 'y'.repeat(50) }], truncated: false }),
    }
    const { fiber, call } = await mount(provider, { searchSummaryMaxChars: 10 })
    const out = await call('web_search', { queries: ['q'] })
    const value = out.value as { sources: { summary?: string }[] }
    expect(value.sources[0]?.summary).toBe(`${'y'.repeat(9)}…`)
    await fiber.dispose()
  })

  it('defaults the result and query caps to 10 and the summary cap to 800', () => {
    expect(ToolWeb.WEB_SEARCH_MAX_RESULTS).toBe(10)
    expect(ToolWeb.WEB_SEARCH_MAX_QUERIES).toBe(10)
    expect(WEB_SEARCH_SUMMARY_MAX_CHARS).toBe(800)
  })

  it.each([0, -1, 1.5])('rejects an invalid searchSummaryMaxChars value %s at load', async (value) => {
    const ctx = new Context()
    await ctx.use(SystemPrompt)
    await ctx.use(ToolRuntime)
    await ctx.use(WebRuntime, {})
    await expect(ctx.use(ToolWeb, { searchSummaryMaxChars: value }))
      .rejects.toThrow(/tool-web: searchSummaryMaxChars must be a positive integer/)
  })
})

describe('structured argument and context errors', () => {
  it('raises ToolArgsError with violations from parseSearchArgs', () => {
    try { parseSearchArgs({ queries: [] }, 10); throw new Error('expected a throw') }
    catch (error) {
      expect(error).toBeInstanceOf(ToolArgsError)
      expect((error as ToolArgsError).violations).toEqual(['queries must contain at least one query unless image is set'])
    }
  })

  it('raises ToolArgsError from parseFetchArgs for a blank url', () => {
    try { parseFetchArgs({ url: '   ' }); throw new Error('expected a throw') }
    catch (error) {
      expect(error).toBeInstanceOf(ToolArgsError)
    }
  })

  it('raises ToolContextUnavailableError when web_search runs without a calling agent', async () => {
    const provider: WebSearchProvider = { id: 'stub', available: () => true, search: () => Promise.resolve({ sources: [], truncated: false }) }
    const { ctx, fiber } = await mount(provider)
    const outcome = await ctx.tools.execute({ signal: testToolSignal, callId: ToolCallId('no-agent'), name: 'web_search', arguments: { queries: ['q'] } })
    expect(outcome.isError).toBe(true)
    expect(outcome.error?.info?.code).toBe('TOOL_CONTEXT_UNAVAILABLE')
    await fiber.dispose()
  })
})
