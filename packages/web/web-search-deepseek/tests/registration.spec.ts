/** Provider registration facts for the Messages-search provider: picker description and route readiness. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { credentialRef } from '@qilin-agent/credentials'
import LocalCredentialProvider from '@qilin-agent/credentials-local'
import { QILIN_LAUNCH_ENVIRONMENT_KEY, createLaunchEnvironmentSnapshot } from '@qilin-agent/launch-environment'
import WebRuntime from '@qilin-agent/web'
import * as searchPlugin from '@qilin-agent/web-search-deepseek'

/** Mount the web seam and the search plugin with a fixed launch environment, so no ambient key leaks in. */
async function mount(ctx: Context, config: Record<string, unknown> = {}, environment: Record<string, string> = {}): Promise<void> {
  ctx.provide(QILIN_LAUNCH_ENVIRONMENT_KEY, createLaunchEnvironmentSnapshot([{ source: 'process', values: environment }]))
  await ctx.plugin(WebRuntime, { searchProvider: 'deepseek-official' })
  await ctx.plugin(searchPlugin, config)
}

afterEach(() => { vi.unstubAllGlobals() })

describe('DeepSeek search provider registration', () => {
  it('lists the provider with a localized description that names no account', async () => {
    const ctx = new Context()
    try {
      await mount(ctx, { apiKey: 'ds-key' })
      const list = ctx.web.listProviders()
      expect(list.search.map(p => p.id)).toEqual(['deepseek-official'])
      const description = list.search[0]?.description
      expect(typeof description === 'object' ? description.en : description).toContain('API key')
      expect(JSON.stringify(list.search[0]?.description)).not.toMatch(/account/i)
    } finally { await ctx.fiber.dispose() }
  })

  it('is ready with a literal key and not ready without any credential', async () => {
    const ctx = new Context()
    try {
      await mount(ctx, { apiKey: 'ds-key' })
      await expect(ctx.web.searchReady('deepseek-official')).resolves.toBe(true)
      await ctx.fiber.dispose()

      const empty = new Context()
      try {
        await mount(empty)
        await expect(empty.web.searchReady('deepseek-official')).resolves.toBe(false)
      } finally { await empty.fiber.dispose() }
    } finally { await ctx.fiber.dispose() }
  })

  it('follows the credential plane for the configured reference', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'qilin-web-search-deepseek-ready-'))
    const ctx = new Context()
    try {
      await ctx.plugin(LocalCredentialProvider, { path: join(dir, '.credentials.yaml'), watch: false })
      await mount(ctx, { apiKeyEnv: 'SEARCH_KEY' })
      await expect(ctx.web.searchReady('deepseek-official')).resolves.toBe(false)
      await ctx.credentials.set(credentialRef('SEARCH_KEY'), 'stored-key')
      await expect(ctx.web.searchReady('deepseek-official')).resolves.toBe(true)
    } finally {
      await ctx.fiber.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('falls back to the launching environment for presence', async () => {
    const ctx = new Context()
    try {
      await mount(ctx, {}, { DEEPSEEK_API_KEY: 'env-key' })
      await expect(ctx.web.searchReady('deepseek-official')).resolves.toBe(true)
      await ctx.fiber.dispose()

      const blank = new Context()
      try {
        await mount(blank, {}, { DEEPSEEK_API_KEY: '' })
        await expect(blank.web.searchReady('deepseek-official')).resolves.toBe(false)
      } finally { await blank.fiber.dispose() }
    } finally { await ctx.fiber.dispose() }
  })
})
