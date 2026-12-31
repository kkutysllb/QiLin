/** Authorized source identity and cancellation survive Host rendering. */
import { Context } from '@qilin-agent/kylin'
import { SessionId } from '@qilin-agent/session/types'
import type { WorkspaceFiles } from '@qilin-agent/api-workspace-files'
import { OfficeToPdfError, OfficeToPdfKey, type OfficeToPdfResult } from '../src/index.ts'
import { RemoteError } from '@qilin-agent/typert-protocol'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import OfficeToPdf from '../src/index.ts'

const scope = { sessionId: SessionId('document-test'), roots: [{ host: { kind: 'local' as const }, rootDir: '/workspace' }] }
const source = { absolutePath: '/workspace/report.DOCX', version: 'source-v1', bytes: 4 }
const rawSource = { ...source, data: new Uint8Array([80, 75, 3, 4]) }
const wireSource = { ...source, offset: 0, eof: true, data: 'UEsDBA==' }
let generation: OfficeToPdf['generation']
const cacheKey = OfficeToPdfKey('test-result')
const pdf = new Uint8Array([37, 80, 68, 70, 45])
let ctx: Context
let authorize: ReturnType<typeof vi.fn<WorkspaceFiles['readBytes']>>
let metadata: ReturnType<typeof vi.fn<WorkspaceFiles['stat']>>
let read: ReturnType<typeof vi.fn<WorkspaceFiles['readFileBytes']>>
let render: ReturnType<typeof vi.fn<OfficeToPdf['convert']>>

beforeEach(async () => {
  ctx = new Context()
  authorize = vi.fn<WorkspaceFiles['readBytes']>().mockResolvedValue(wireSource)
  metadata = vi.fn<WorkspaceFiles['stat']>().mockResolvedValue(source)
  read = vi.fn<WorkspaceFiles['readFileBytes']>().mockResolvedValue(rawSource)
  await ctx.use(OfficeToPdf)
  generation = ctx.officeToPdf.generation
  render = vi.spyOn(ctx.officeToPdf, 'convert').mockImplementation(async (request, signal) => {
    const loaded = await request.source.read(signal!, 4)
    expect(loaded.bytes).toBe(rawSource.data)
    return { pdf, missingFonts: ['Missing Serif'], generation, cacheKey }
  })
  ctx.provide('workspaceFiles', { stat: metadata, readBytes: authorize, readFileBytes: read } as never)
})
afterEach(async () => { await ctx.fiber.dispose() })

const locationOf = (path: string) => ({ path })

it.each(['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'])('converts authorized %s bytes and returns the PDF under source identity', async (extension) => {
  const path = `/workspace/report.${extension.toUpperCase()}`
  const result = await ctx.officeToPdf.render(scope, locationOf(path), 'foreground', new AbortController().signal)
  expect(read).toHaveBeenCalledExactlyOnceWith(scope, { path }, 4, expect.any(AbortSignal))
  expect(authorize).toHaveBeenCalledExactlyOnceWith(scope, { path }, { offset: 0, length: 1 }, expect.any(AbortSignal))
  expect(render).toHaveBeenCalledOnce()
  expect(render.mock.calls[0]?.[0]).toMatchObject({ extension, priority: 'foreground', source: { version: source.version, bytes: 4 } })
  expect(result).toEqual({ ...wireSource, data: Buffer.from(pdf).toString('base64'), bytes: pdf.length, missingFonts: ['Missing Serif'], generation })
  expect(ctx.get('agents')).toBeUndefined()
})

it('routes a remote execution-host location through the same authorization and bounded read', async () => {
  const remote = { hostId: 'dev-01', path: '/remote/report.docx' }
  authorize.mockResolvedValue({ ...wireSource, absolutePath: remote.path })
  metadata.mockResolvedValue({ ...source, absolutePath: remote.path })
  read.mockResolvedValue({ ...rawSource, absolutePath: remote.path })
  await ctx.officeToPdf.render(scope, remote, 'foreground', new AbortController().signal)
  expect(authorize).toHaveBeenLastCalledWith(scope, remote, { offset: 0, length: 1 }, expect.any(AbortSignal))
  expect(metadata).toHaveBeenLastCalledWith(scope, remote, expect.any(AbortSignal))
  expect(read).toHaveBeenCalledExactlyOnceWith(scope, remote, 4, expect.any(AbortSignal))
  expect(render.mock.calls[0]?.[0].source.key).toContain('dev-01')
})

it('preserves authorization failures without starting conversion', async () => {
  const failure = new RemoteError('workspace-file/not-found', 'File missing', { path: 'report.DOCX' })
  metadata.mockRejectedValueOnce(failure)
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.DOCX'), 'foreground', new AbortController().signal)).rejects.toBe(failure)
  expect(render).not.toHaveBeenCalled()
})

it('keeps an unknown source size absent so the provider can reserve its input limit', async () => {
  const { bytes: _bytes, ...unknownSize } = source
  metadata.mockResolvedValue(unknownSize)
  await ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', new AbortController().signal)
  expect(render.mock.calls[0]![0].source).not.toHaveProperty('bytes')
  expect(read).toHaveBeenCalledExactlyOnceWith(scope, { path: '/workspace/report.docx' }, 4, expect.any(AbortSignal))
})

it('refuses a cached PDF when source metadata remains readable but content access is denied', async () => {
  let cached: OfficeToPdfResult | undefined
  render.mockImplementation(async (request, signal) => {
    if (cached !== undefined) return cached
    await request.source.read(signal!, 4)
    cached = { pdf, missingFonts: [], generation, cacheKey }
    return cached
  })
  await ctx.officeToPdf.render(scope, locationOf('/workspace/report.DOCX'), 'foreground', new AbortController().signal)
  const failure = new Error('read denied')
  authorize.mockRejectedValueOnce(failure)
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.DOCX'), 'foreground', new AbortController().signal)).rejects.toBe(failure)
  expect(render).toHaveBeenCalledOnce()
  expect(read).toHaveBeenCalledOnce()
})

it('refuses a source replaced while checking read access before cache lookup', async () => {
  metadata.mockResolvedValueOnce({ ...source, version: 'v2' })
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', new AbortController().signal))
    .rejects.toMatchObject({ code: 'document-render/failed', details: { reason: 'source-changed' } })
  expect(render).not.toHaveBeenCalled()
})

it('rejects unsupported extensions before reading a source', async () => {
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.odt'), 'foreground', new AbortController().signal))
    .rejects.toMatchObject({ code: 'document-render/failed', details: { reason: 'unsupported-format' } })
  expect(read).not.toHaveBeenCalled()
})

it.each(['invalid-document', 'output-too-large', 'timeout', 'invalid-output'] as const)('maps %s without returning source or diagnostic bytes', async (code) => {
  render.mockRejectedValueOnce(new OfficeToPdfError(code, 'private engine detail'))
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', new AbortController().signal))
    .rejects.toMatchObject({ code: 'document-render/failed', message: 'Office conversion failed.', details: { reason: code } })
})

it('cancels before reading and refuses a late authorized read after cancellation', async () => {
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', AbortSignal.abort())).rejects.toMatchObject({ code: 'gateway/cancelled' })
  expect(read).not.toHaveBeenCalled()
  const entered = Promise.withResolvers<undefined>()
  const release = Promise.withResolvers<Uint8Array>()
  read.mockImplementationOnce(() => { entered.resolve(undefined); return release.promise as never })
  const controller = new AbortController()
  const work = ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', controller.signal)
  const rejected = expect(work).rejects.toMatchObject({ code: 'gateway/cancelled' })
  await entered.promise
  controller.abort()
  release.resolve(rawSource.data)
  await rejected
  expect(render).toHaveBeenCalledOnce()
})

it('cancels and joins an outstanding conversion when the provider unloads', async () => {
  const entered = Promise.withResolvers<AbortSignal>()
  const release = Promise.withResolvers<OfficeToPdfResult>()
  render.mockImplementationOnce((_input, signal) => { entered.resolve(signal!); return release.promise })
  const work = ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', new AbortController().signal)
  const rejected = expect(work).rejects.toMatchObject({ code: 'gateway/cancelled' })
  const signal = await entered.promise
  let disposed = false
  const closing = ctx.fiber.dispose().then(() => { disposed = true })
  try {
    await vi.waitFor(() => { expect(signal.aborted).toBe(true) })
    expect(disposed).toBe(false)
  } finally { release.resolve({ pdf, missingFonts: [], generation, cacheKey }); await rejected; await closing }
})

it('exposes the current renderer generation and refuses busy work before loading source bytes', async () => {
  expect(ctx.officeToPdf.getGeneration(new AbortController().signal)).toBe(generation)
  render.mockRejectedValueOnce(new OfficeToPdfError('busy', 'capacity'))
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'background', new AbortController().signal))
    .rejects.toMatchObject({ code: 'document-render/failed', details: { reason: 'busy' } })
  expect(metadata).toHaveBeenCalledOnce()
  expect(read).not.toHaveBeenCalled()
})

it.each([{ absolutePath: '/workspace/replaced.docx' }, { version: 'v2' }])('refuses bytes when source metadata changes during the bounded read: %j', async (change) => {
  metadata.mockResolvedValueOnce(source).mockResolvedValueOnce({ ...source, ...change })
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', new AbortController().signal))
    .rejects.toMatchObject({ code: 'document-render/failed', details: { reason: 'source-changed' } })
})

it('classifies a grown queued source as changed without increasing its read reservation', async () => {
  read.mockRejectedValueOnce(new RemoteError('workspace-file/too-large', 'too large', { path: '/workspace/report.docx', limit: 4 }))
  metadata.mockResolvedValueOnce(source).mockResolvedValueOnce({ ...source, bytes: 8, version: 'v2' })
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', new AbortController().signal))
    .rejects.toMatchObject({ code: 'document-render/failed', details: { reason: 'source-changed' } })
  expect(read).toHaveBeenCalledExactlyOnceWith(scope, { path: '/workspace/report.docx' }, 4, expect.any(AbortSignal))
})

it('classifies a size failure when source identity is unchanged', async () => {
  read.mockRejectedValueOnce(new RemoteError('workspace-file/too-large', 'too large', { path: '/workspace/report.docx', limit: 4 }))
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', new AbortController().signal))
    .rejects.toMatchObject({ code: 'document-render/failed', details: { reason: 'input-too-large' } })
  expect(metadata).toHaveBeenCalledTimes(2)
})

it('classifies a mid-read change reported by the host read as source-changed', async () => {
  read.mockRejectedValueOnce(new RemoteError('workspace-file/changed', 'changed', { path: '/workspace/report.docx' }))
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', new AbortController().signal))
    .rejects.toMatchObject({ code: 'document-render/failed', details: { reason: 'source-changed' } })
})

it.each([
  new Error('Source read denied'),
  new RemoteError('workspace-file/not-found', 'Source missing', { path: 'report.docx' }),
])('preserves a non-size bounded-read failure without another metadata query: %s', async (failure) => {
  read.mockRejectedValueOnce(failure)
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', new AbortController().signal)).rejects.toBe(failure)
  expect(metadata).toHaveBeenCalledOnce()
})

it.each([
  new Error('Current source metadata denied'),
  new RemoteError('workspace-file/not-found', 'Current source missing', { path: 'report.docx' }),
])('preserves a source metadata failure during the size recheck: %s', async (failure) => {
  read.mockRejectedValueOnce(new RemoteError('workspace-file/too-large', 'too large', { path: '/workspace/report.docx', limit: 4 }))
  metadata.mockResolvedValueOnce(source).mockRejectedValueOnce(failure)
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', new AbortController().signal)).rejects.toBe(failure)
  expect(metadata).toHaveBeenCalledTimes(2)
})

it.each([{ absolutePath: '/workspace/replaced.docx' }, { version: 'v2' }])('refuses a different bounded-read source even if the final metadata matches: %j', async (change) => {
  read.mockResolvedValueOnce({ ...rawSource, ...change })
  await expect(ctx.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', new AbortController().signal))
    .rejects.toMatchObject({ code: 'document-render/failed', details: { reason: 'source-changed' } })
})

it('reports unavailable file access when workspaceFiles is absent', async () => {
  const independent = new Context()
  try {
    await independent.use(OfficeToPdf)
    expect(independent.get('workspaceFiles')).toBeUndefined()
    await expect(independent.officeToPdf.render(scope, locationOf('/workspace/report.docx'), 'foreground', new AbortController().signal))
      .rejects.toMatchObject({ code: 'document-render/failed', details: { reason: 'unavailable' } })
    expect(() => independent.officeToPdf.getGeneration(AbortSignal.abort())).toThrow()
  } finally { await independent.fiber.dispose() }
})
