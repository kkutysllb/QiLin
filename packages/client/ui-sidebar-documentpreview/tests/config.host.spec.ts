/** Host configuration supplies bounded Office reuse settings and the new-preview switch to browser pages. */
import { Context } from '@qilin-agent/kylin'
import type { IndexInjection } from '@qilin-agent/host-webserver'
import { expect, it, onTestFinished } from 'vitest'
import { Config } from '../src/config.ts'
import * as host from '../src/index.ts'

it('exposes Client cache and spreadsheet limits on the Host entry', () => {
  expect(host.Config).toBe(Config)
  const resolved = Config({})
  expect(resolved.office).toEqual({
    maxCachedEntries: 8, maxCachedBytes: 64 * 1024 * 1024, maxPending: 8, maxReaders: 32, remoteReadTimeoutMs: 60_000,
  })
  expect(resolved.excel).toEqual({ maxBytes: 16 * 1024 * 1024, maxCells: 250_000, timeoutMs: 15_000 })
  for (const key of ['maxCachedEntries', 'maxCachedBytes']) expect(() => Config({ office: { [key]: 0 } })).toThrow()
  for (const key of ['maxBytes', 'maxCells', 'timeoutMs']) expect(() => Config({ excel: { [key]: 0 } })).toThrow()
  expect(() => Config({ excel: { timeoutMs: 2_147_483_648 } })).toThrow()
})

it('defaults the new-preview switch to off and accepts explicit values', () => {
  expect(Config({}).newFilePreview.get()).toBe(false)
  expect(Config({ newFilePreview: true }).newFilePreview.get()).toBe(true)
  expect(Config({ newFilePreview: false }).newFilePreview.get()).toBe(false)
  // The Host config arrives as untyped YAML; the invalid shape reaches the
  // validator with its declared input type from that boundary.
  const malformed: unknown = JSON.parse('{"newFilePreview":"yes"}')
  expect(() => Config(malformed as { newFilePreview?: boolean })).toThrow()
})

it('embeds YAML cache settings in browser pages and withdraws them on disposal', async () => {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  const fiber = ctx.use(host, { office: { maxCachedEntries: 2 } })
  await fiber.await()
  const rows: IndexInjection[] = []
  ctx.emit('webserver/index-inject', rows)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ kind: 'global', name: '__QILIN_DOCUMENT_PREVIEW_CONFIG__' })
  const embedded = (rows[0] as { value: Omit<Config, 'newFilePreview'> & { newFilePreview: boolean } }).value
  expect(embedded.office).toEqual({
    maxCachedEntries: 2, maxCachedBytes: 64 * 1024 * 1024, maxPending: 8, maxReaders: 32, remoteReadTimeoutMs: 60_000,
  })
  expect(embedded.newFilePreview).toBe(false)
  await fiber.dispose()
  const after: IndexInjection[] = []
  ctx.emit('webserver/index-inject', after)
  expect(after).toEqual([])
})
