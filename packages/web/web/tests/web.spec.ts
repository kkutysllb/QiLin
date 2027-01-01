import { describe, expect, it } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import WebRuntime, {
  WebError,
  type WebFetchProvider,
  type WebFetchResult,
  type WebImageSearchRequest,
  type WebImageSearchResult,
  type WebSearchProvider,
  type WebSearchRequest,
  type WebSearchResult,
} from '@qilin-agent/web'

/** A scripted search provider for contract tests. */
function makeSearchProvider(
  id: string,
  available: boolean,
  search: (request: WebSearchRequest) => Promise<WebSearchResult>,
): WebSearchProvider {
  return { id, available: () => available, search: request => search(request) }
}

function makeFetchProvider(id: string, available: boolean, result: WebFetchResult): WebFetchProvider {
  return { id, available: () => available, fetch: () => Promise.resolve(result) }
}

const available = true
const unavailable = false

function searchResult(marker: string, overrides: Partial<WebSearchResult> = {}): WebSearchResult {
  return { content: marker, sources: [], truncated: false, ...overrides }
}

function fetchResult(marker: string): WebFetchResult {
  return { url: 'https://example.com', statusCode: 200, body: { kind: 'text', content: marker }, truncated: false }
}

/** Mount a WebRuntime on a fresh root context with the given config. */
async function mountWeb(config: { searchProvider?: string; fetchProvider?: string } = {}): Promise<{ ctx: Context; web: WebRuntime }> {
  const ctx = new Context()
  await ctx.use(WebRuntime, config)
  return { ctx, web: ctx.web }
}

describe('WebRuntime registration', () => {
  it('registers a search provider and unregisters it via the returned disposer', async () => {
    const { web } = await mountWeb()

    const dispose = web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(searchResult('exa'))))
    await expect(web.search({ query: 'q' })).resolves.toMatchObject({ content: 'exa' })

    dispose()
    await expect(web.search({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_UNAVAILABLE' }))
  })

  it('throws WEB_DUPLICATE_PROVIDER on a duplicate search id', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(searchResult('exa'))))
    expect(() => web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(searchResult('exa')))))
      .toThrow(expect.objectContaining({ code: 'WEB_DUPLICATE_PROVIDER' }))
  })

  it('keeps search and fetch id namespaces independent', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeSearchProvider('shared', available, () => Promise.resolve(searchResult('shared'))))
    expect(() => web.registerFetchProvider(makeFetchProvider('shared', available, fetchResult('shared')))).not.toThrow()
  })

  it('disposes provider registrations when the contributing fiber is disposed (HMR safety)', async () => {
    const { ctx, web } = await mountWeb()
    const fiber = ctx.use(Object.assign((inner: Context) => {
      inner.web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(searchResult('exa'))))
    }, { inject: ['web'] }))
    await fiber
    await expect(web.search({ query: 'q' })).resolves.toMatchObject({ content: 'exa' })
    await fiber.dispose()
    await expect(web.search({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_UNAVAILABLE' }))
  })
})

describe('WebRuntime execution resolution', () => {
  it('throws WEB_PROVIDER_UNAVAILABLE when nothing is registered', async () => {
    const { web } = await mountWeb()
    await expect(web.search({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_UNAVAILABLE' }))
  })

  it('throws WEB_PROVIDER_UNAVAILABLE when providers exist but none are usable', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeSearchProvider('exa', unavailable, () => Promise.resolve(searchResult('exa'))))
    await expect(web.search({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_UNAVAILABLE' }))
  })

  it('throws WEB_PROVIDER_CONFIGURED_MISSING for an unregistered configured id', async () => {
    const { web } = await mountWeb({ searchProvider: 'perplexity' })
    web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(searchResult('exa'))))
    await expect(web.search({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_CONFIGURED_MISSING' }))
  })

  it('throws WEB_PROVIDER_CONFIGURED_UNAVAILABLE for an unusable configured id', async () => {
    const { web } = await mountWeb({ searchProvider: 'exa' })
    web.registerSearchProvider(makeSearchProvider('exa', unavailable, () => Promise.resolve(searchResult('exa'))))
    await expect(web.search({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_CONFIGURED_UNAVAILABLE' }))
  })

  it('throws WEB_PROVIDER_AMBIGUOUS rather than picking by order', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(searchResult('exa'))))
    web.registerSearchProvider(makeSearchProvider('perplexity', available, () => Promise.resolve(searchResult('perplexity'))))
    await expect(web.search({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_AMBIGUOUS' }))
  })

  it('prefers the DeepSeek Search API while no provider is configured', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeSearchProvider('deepseek-official', available, () => Promise.resolve(searchResult('messages'))))
    web.registerSearchProvider(makeSearchProvider('deepseek-search-api', available, () => Promise.resolve(searchResult('search-api'))))
    await expect(web.search({ query: 'q' })).resolves.toMatchObject({ content: 'search-api' })
  })

  it('keeps a configured provider over the Search API preference', async () => {
    const { web } = await mountWeb({ searchProvider: 'deepseek-official' })
    web.registerSearchProvider(makeSearchProvider('deepseek-official', available, () => Promise.resolve(searchResult('messages'))))
    web.registerSearchProvider(makeSearchProvider('deepseek-search-api', available, () => Promise.resolve(searchResult('search-api'))))
    await expect(web.search({ query: 'q' })).resolves.toMatchObject({ content: 'messages' })
  })

  it('falls back to the single usable provider when the preferred one is unavailable', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeSearchProvider('deepseek-official', available, () => Promise.resolve(searchResult('messages'))))
    web.registerSearchProvider(makeSearchProvider('deepseek-search-api', unavailable, () => Promise.resolve(searchResult('search-api'))))
    await expect(web.search({ query: 'q' })).resolves.toMatchObject({ content: 'messages' })
  })

  it('fails as ambiguous beside another usable provider when the Search API is not registered', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeSearchProvider('deepseek-official', available, () => Promise.resolve(searchResult('messages'))))
    web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(searchResult('exa'))))
    await expect(web.search({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_AMBIGUOUS' }))
  })

  it('runs the configured provider even when another usable provider is registered', async () => {
    const { web } = await mountWeb({ searchProvider: 'perplexity' })
    web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(searchResult('exa'))))
    web.registerSearchProvider(makeSearchProvider('perplexity', available, () => Promise.resolve(searchResult('perplexity'))))
    await expect(web.search({ query: 'q' })).resolves.toMatchObject({ content: 'perplexity' })
  })

  it('ignores unusable providers when auto-selecting', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(searchResult('exa'))))
    web.registerSearchProvider(makeSearchProvider('perplexity', unavailable, () => Promise.resolve(searchResult('perplexity'))))
    await expect(web.search({ query: 'q' })).resolves.toMatchObject({ content: 'exa' })
  })

  it('does not let registration order change auto-selection', async () => {
    const a = await mountWeb()
    a.web.registerSearchProvider(makeSearchProvider('exa', unavailable, () => Promise.resolve(searchResult('exa'))))
    a.web.registerSearchProvider(makeSearchProvider('perplexity', available, () => Promise.resolve(searchResult('perplexity'))))
    await expect(a.web.search({ query: 'q' })).resolves.toMatchObject({ content: 'perplexity' })

    const b = await mountWeb()
    b.web.registerSearchProvider(makeSearchProvider('perplexity', available, () => Promise.resolve(searchResult('perplexity'))))
    b.web.registerSearchProvider(makeSearchProvider('exa', unavailable, () => Promise.resolve(searchResult('exa'))))
    await expect(b.web.search({ query: 'q' })).resolves.toMatchObject({ content: 'perplexity' })
  })

  it('runs the selected provider and returns its result', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(
      searchResult('exa', { content: 'answer', sources: [{ url: 'https://a' }] }),
    )))
    const result = await web.search({ query: 'q' })
    expect(result.content).toBe('answer')
    expect(result.sources).toEqual([{ url: 'https://a' }])
  })

  it('propagates the abort signal to the provider', async () => {
    const { web } = await mountWeb()
    const seen: (AbortSignal | undefined)[] = []
    web.registerSearchProvider({
      id: 'exa',
      available: () => available,
      search: (_request, signal) => { seen.push(signal); return Promise.resolve(searchResult('exa')) },
    })
    const controller = new AbortController()
    await web.search({ query: 'q' }, controller.signal)
    expect(seen[0]).toBe(controller.signal)
  })
})

describe('WebRuntime maxResults enforcement', () => {
  it('truncates sources and sets truncated when a provider over-returns', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(searchResult('exa', {
      sources: [{ url: 'https://1' }, { url: 'https://2' }, { url: 'https://3' }],
    }))))
    const result = await web.search({ query: 'q', maxResults: 2 })
    expect(result.sources).toHaveLength(2)
    expect(result.truncated).toBe(true)
  })

  it('leaves truncated false when within the bound', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(searchResult('exa', {
      sources: [{ url: 'https://1' }],
    }))))
    const result = await web.search({ query: 'q', maxResults: 8 })
    expect(result.sources).toHaveLength(1)
    expect(result.truncated).toBe(false)
  })

  it('does not bound when maxResults is omitted', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(searchResult('exa', {
      sources: [{ url: 'https://1' }, { url: 'https://2' }],
    }))))
    const result = await web.search({ query: 'q' })
    expect(result.sources).toHaveLength(2)
    expect(result.truncated).toBe(false)
  })
})

describe('WebRuntime image search', () => {
  const image = { url: 'https://img.test/a.png' }

  /** A search provider that also answers image searches and records their requests. */
  function imageProvider(id: string, sources: WebImageSearchResult['sources'], seen: WebImageSearchRequest[] = []): WebSearchProvider {
    return {
      ...makeSearchProvider(id, available, () => Promise.resolve(searchResult('pages'))),
      searchImages: (request) => {
        seen.push(request)
        return Promise.resolve({ sources, truncated: false })
      },
    }
  }

  it('runs the image search of the provider search() selects and passes the request through', async () => {
    const { web } = await mountWeb()
    const seen: WebImageSearchRequest[] = []
    web.registerSearchProvider(imageProvider('deepseek-search-api', [{ url: 'https://page.test', image }], seen))
    web.registerSearchProvider(makeSearchProvider('deepseek-official', available, () => Promise.resolve(searchResult('messages'))))
    const request: WebImageSearchRequest = { query: 'q', image: { kind: 'url', url: 'https://query.test/q.png' }, maxResults: 5 }
    await expect(web.searchImages(request)).resolves.toEqual({ sources: [{ url: 'https://page.test', image }], truncated: false })
    expect(seen).toEqual([request])
  })

  it('fails as WEB_IMAGE_SEARCH_UNSUPPORTED when the selected provider has no image search, without trying another', async () => {
    const { web } = await mountWeb({ searchProvider: 'deepseek-official' })
    const seen: WebImageSearchRequest[] = []
    web.registerSearchProvider(imageProvider('deepseek-search-api', [], seen))
    web.registerSearchProvider(makeSearchProvider('deepseek-official', available, () => Promise.resolve(searchResult('messages'))))
    await expect(web.searchImages({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_IMAGE_SEARCH_UNSUPPORTED' }))
    expect(seen).toEqual([])
  })

  it('reports the selection failure of search()', async () => {
    const { web } = await mountWeb()
    await expect(web.searchImages({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_UNAVAILABLE' }))
  })

  it('truncates sources to maxResults and sets truncated', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(imageProvider('img', [
      { url: 'https://1', image }, { url: 'https://2', image }, { url: 'https://3', image },
    ]))
    const result = await web.searchImages({ query: 'q', maxResults: 2 })
    expect(result.sources.map(source => source.url)).toEqual(['https://1', 'https://2'])
    expect(result.truncated).toBe(true)
  })

  it('propagates the abort signal to the provider', async () => {
    const { web } = await mountWeb()
    let received: AbortSignal | undefined
    web.registerSearchProvider({
      ...makeSearchProvider('img', available, () => Promise.resolve(searchResult('pages'))),
      searchImages: (_request, signal) => {
        received = signal
        return Promise.resolve({ sources: [], truncated: false })
      },
    })
    const controller = new AbortController()
    await web.searchImages({ query: 'q' }, controller.signal)
    expect(received).toBe(controller.signal)
  })
})

describe('WebRuntime fetch capability', () => {
  it('resolves and runs the fetch provider independently of search', async () => {
    const { web } = await mountWeb()
    web.registerFetchProvider(makeFetchProvider('http', available, fetchResult('http')))
    const result = await web.fetch({ url: 'https://example.com' })
    expect(result.body.content).toBe('http')
    expect(result.statusCode).toBe(200)
  })

  it('throws WEB_PROVIDER_UNAVAILABLE for fetch when no fetch provider is registered', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeSearchProvider('exa', available, () => Promise.resolve(searchResult('exa'))))
    await expect(web.fetch({ url: 'https://example.com' })).rejects.toThrow(
      expect.objectContaining({ code: 'WEB_PROVIDER_UNAVAILABLE' }),
    )
  })
})

describe('WebError', () => {
  it('is a HarnessError carrying its code', () => {
    const error = new WebError('boom', 'WEB_INVALID_URL')
    expect(error.code).toBe('WEB_INVALID_URL')
    expect(error.name).toBe('WebError')
  })
})

describe('live provider selection', () => {
  it('applies a saved search and fetch selection to the next operation without remounting', async () => {
    const { liveConfig } = await import('../../../settings/settings/tests/live-config.ts')
    const ctx = new Context()
    try {
      const live = await liveConfig(ctx, WebRuntime, { searchProvider: 'first', fetchProvider: 'first' })
      const fiber = live.fiber
      for (const id of ['first', 'second']) {
        ctx.web.registerSearchProvider(makeSearchProvider(id, true, () => Promise.resolve(searchResult(id))))
        ctx.web.registerFetchProvider(makeFetchProvider(id, true, fetchResult(id)))
      }
      await expect(ctx.web.search({ query: 'q' })).resolves.toMatchObject({ content: 'first' })
      await expect(ctx.web.fetch({ url: 'https://example.com' })).resolves.toMatchObject({ body: { content: 'first' } })
      await live.update({ searchProvider: 'second', fetchProvider: 'second' })
      expect(Object.is(live.entry.fiber, fiber)).toBe(true)
      await expect(ctx.web.search({ query: 'q' })).resolves.toMatchObject({ content: 'second' })
      await expect(ctx.web.fetch({ url: 'https://example.com' })).resolves.toMatchObject({ body: { content: 'second' } })
    } finally { await ctx.fiber.dispose() }
  })
})

describe('provider registry and readiness', () => {
  /** A search provider with an optional ready() answer and picker metadata. */
  function makeReadySearchProvider(
    id: string,
    options: { ready?: (llmProvider: string | undefined) => Promise<boolean>; title?: string; description?: { en: string } } = {},
  ): WebSearchProvider {
    return {
      id,
      available: () => available,
      ...options.title === undefined ? {} : { title: options.title },
      ...options.description === undefined ? {} : { description: options.description },
      ...options.ready === undefined ? {} : { ready: options.ready },
      search: () => Promise.resolve(searchResult(id)),
    }
  }

  it('lists providers with title and description in registration order', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeReadySearchProvider('second', { title: 'Second', description: { en: 'Second provider.' } }))
    web.registerSearchProvider(makeReadySearchProvider('first'))
    web.registerFetchProvider(makeFetchProvider('http', available, fetchResult('http')))
    expect(web.listProviders()).toEqual({
      search: [
        { id: 'second', title: 'Second', description: { en: 'Second provider.' } },
        { id: 'first' },
      ],
      fetch: [{ id: 'http' }],
    })
  })

  it('emits web/providers-changed on registration and disposal, containing listener failures', async () => {
    const { ctx, web } = await mountWeb()
    const changes: number[] = []
    ctx.on('web/providers-changed', () => { changes.push(changes.length + 1) })
    ctx.on('web/providers-changed', () => { throw new Error('observer failure') })
    const dispose = web.registerSearchProvider(makeReadySearchProvider('exa'))
    dispose()
    expect(changes).toEqual([1, 2])
  })

  it('searchReady asks the Search API on every route when none is configured', async () => {
    const { web } = await mountWeb()
    const legacyAsked: (string | undefined)[] = []
    const apiAsked: (string | undefined)[] = []
    web.registerSearchProvider(makeReadySearchProvider('deepseek-official', {
      ready: (llmProvider) => { legacyAsked.push(llmProvider); return Promise.resolve(false) },
    }))
    web.registerSearchProvider(makeReadySearchProvider('deepseek-search-api', {
      ready: (llmProvider) => { apiAsked.push(llmProvider); return Promise.resolve(true) },
    }))
    await expect(web.searchReady('deepseek-official')).resolves.toBe(true)
    await expect(web.searchReady('openai')).resolves.toBe(true)
    await expect(web.searchReady()).resolves.toBe(true)
    expect(legacyAsked).toEqual([])
    expect(apiAsked).toEqual(['deepseek-official', 'openai', undefined])
  })

  it('searchReady answers true when the selected provider has no ready()', async () => {
    const { web } = await mountWeb()
    web.registerSearchProvider(makeReadySearchProvider('deepseek-search-api'))
    await expect(web.searchReady()).resolves.toBe(true)
  })

  it('fetchReady asks the selected fetch provider and treats a providerless selection as ready', async () => {
    const { web } = await mountWeb()
    await expect(web.fetchReady()).resolves.toBe(true)
    web.registerFetchProvider({
      id: 'http',
      available: () => available,
      ready: () => Promise.resolve(false),
      fetch: () => Promise.resolve(fetchResult('http')),
    })
    await expect(web.fetchReady()).resolves.toBe(false)
  })

  it('keeps the sources summary field on the search result verbatim', async () => {
    const { web } = await mountWeb({ searchProvider: 'summary' })
    web.registerSearchProvider({
      id: 'summary',
      available: () => available,
      search: () => Promise.resolve(searchResult('summary', { sources: [{ url: 'https://a', snippet: 's', summary: 'longer model-facing text' }] })),
    })
    const result = await web.search({ query: 'q' })
    expect(result.sources[0]?.summary).toBe('longer model-facing text')
  })
})
