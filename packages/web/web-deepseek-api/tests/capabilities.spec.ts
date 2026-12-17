/** Registration facts for the Search/Fetch API providers: split capability config, descriptions, readiness. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { credentialRef } from '@qilin-agent/credentials'
import LocalCredentialProvider from '@qilin-agent/credentials-local'
import { QILIN_LAUNCH_ENVIRONMENT_KEY, createLaunchEnvironmentSnapshot } from '@qilin-agent/launch-environment'
import WebRuntime from '@qilin-agent/web'
import * as webApiPlugin from '@qilin-agent/web-deepseek-api'

const BASE = 'https://api.deepseek.test/v1/tools'

/** Mount the web seam and the plugin with a fixed launch environment, so no ambient key leaks in. */
async function mount(ctx: Context, config: Record<string, unknown>, environment: Record<string, string> = {}): Promise<void> {
  ctx.provide(QILIN_LAUNCH_ENVIRONMENT_KEY, createLaunchEnvironmentSnapshot([{ source: 'process', values: environment }]))
  await ctx.plugin(WebRuntime, {})
  await ctx.plugin(webApiPlugin, { baseURL: BASE, ...config })
}

/** A one-shot Search API JSON response. */
function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}

afterEach(() => { vi.unstubAllGlobals() })

describe('split capability configuration', () => {
  it.each([
    ['search', 'searchBaseURL', '/search'],
    ['fetch', 'fetchBaseURL', '/fetch'],
  ] as const)('routes %s through its own base when configured', async (_capability, field, path) => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse(field === 'searchBaseURL'
      ? { results: [{ url: 'https://a.test', title: '', snippet: '', date: null }] }
      : { content: 'body' }))
    vi.stubGlobal('fetch', fetchMock)
    const ctx = new Context()
    try {
      await mount(ctx, { apiKey: 'ds-key', [field]: 'https://own.test/api/v1/tools' })
      if (field === 'searchBaseURL') await ctx.web.search({ query: 'q' })
      else await ctx.web.fetch({ url: 'https://page.test' })
      expect(fetchMock.mock.calls[0]?.[0]).toBe(`https://own.test/api/v1/tools${path}`)
    } finally { await ctx.fiber.dispose() }
  })

  it('keeps the shared base for the capability without its own override', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ content: 'body' }))
    vi.stubGlobal('fetch', fetchMock)
    const ctx = new Context()
    try {
      await mount(ctx, { apiKey: 'ds-key', searchBaseURL: 'https://own.test/api/v1/tools' })
      await ctx.web.fetch({ url: 'https://page.test' })
      expect(fetchMock.mock.calls[0]?.[0]).toBe(`${BASE}/fetch`)
    } finally { await ctx.fiber.dispose() }
  })

  it.each([
    ['searchApiKeyEnv', 'search'],
    ['fetchApiKeyEnv', 'fetch'],
  ] as const)('resolves %s through the credential service', async (field, capability) => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      void new Headers(init?.headers).get('authorization')
      return jsonResponse(capability === 'search'
        ? { results: [{ url: 'https://a.test', title: '', snippet: '', date: null }] }
        : { content: 'body' })
    })
    vi.stubGlobal('fetch', fetchMock)
    const dir = await mkdtemp(join(tmpdir(), 'qilin-web-deepseek-api-split-'))
    const ctx = new Context()
    try {
      await ctx.plugin(LocalCredentialProvider, { path: join(dir, '.credentials.yaml'), watch: false })
      await mount(ctx, { [field]: 'OWN_API_KEY' })
      const run = (): Promise<unknown> => capability === 'search'
        ? ctx.web.search({ query: 'q' })
        : ctx.web.fetch({ url: 'https://page.test' })
      await expect(run()).rejects.toMatchObject({ code: 'WEB_PROVIDER_CREDENTIAL_MISSING' })
      await ctx.credentials.set(credentialRef('OWN_API_KEY'), 'own-key')
      await run()
      const authorization = fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get('authorization'))
      expect(authorization).toEqual(['Bearer own-key'])
    } finally {
      await ctx.fiber.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('provider descriptions', () => {
  it('lists both providers with localized descriptions and no account wording', async () => {
    const ctx = new Context()
    try {
      await mount(ctx, { apiKey: 'ds-key' })
      const list = ctx.web.listProviders()
      expect(list.search.map(p => p.id)).toEqual(['deepseek-search-api'])
      expect(list.fetch.map(p => p.id)).toEqual(['deepseek-fetch-api'])
      for (const entry of [...list.search, ...list.fetch]) {
        expect(typeof entry.description === 'object' ? entry.description.en : entry.description).toBeTruthy()
        expect(JSON.stringify(entry.description)).not.toMatch(/account/i)
      }
    } finally { await ctx.fiber.dispose() }
  })
})

describe('readiness', () => {
  it('reports not ready without any credential plane value', async () => {
    const ctx = new Context()
    try {
      await mount(ctx, {}, {})
      await expect(ctx.web.searchReady()).resolves.toBe(false)
      await expect(ctx.web.fetchReady()).resolves.toBe(false)
    } finally { await ctx.fiber.dispose() }
  })

  it('reports ready with a literal key, per capability with its own reference', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'qilin-web-deepseek-api-ready-'))
    const ctx = new Context()
    try {
      await ctx.plugin(LocalCredentialProvider, { path: join(dir, '.credentials.yaml'), watch: false })
      await mount(ctx, { searchApiKeyEnv: 'SEARCH_KEY', fetchApiKeyEnv: 'FETCH_KEY' })
      await expect(ctx.web.searchReady()).resolves.toBe(false)
      await ctx.credentials.set(credentialRef('SEARCH_KEY'), 'search-key')
      await expect(ctx.web.searchReady()).resolves.toBe(true)
      await expect(ctx.web.fetchReady()).resolves.toBe(false)
      await ctx.credentials.set(credentialRef('FETCH_KEY'), 'fetch-key')
      await expect(ctx.web.fetchReady()).resolves.toBe(true)
    } finally {
      await ctx.fiber.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })
})
