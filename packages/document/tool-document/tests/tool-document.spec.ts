import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { ToolCallId } from '@qilin-agent/llm'
import ToolRuntime from '@qilin-agent/tools'
import SystemPrompt from '@qilin-agent/system-prompt'
import LocalFileSystem from '@qilin-agent/fs-local'
import LocalAttachmentStore from '@qilin-agent/attachment-local'
import { OfficeToPdfError } from '@qilin-agent/office-to-pdf'
import { apply } from '../src/index.ts'

/** Working directory for one spec, outside the repository tree. */
let dir = ''
/** Counter making each tool call id unique. */
let calls = 0

/** A one-pixel PNG the attachment store accepts. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

/** What one fake Office service call observed. */
interface Call {
  readonly operation: 'render' | 'convert' | 'recalculate'
  readonly extension: string
  readonly format?: string
  readonly sheet?: string
  readonly pages?: number[]
  readonly owner: string
  readonly name: string
  readonly bytes: Uint8Array
}

/** The source descriptor a fake Office service receives, reduced to the read it performs. */
type FakeSource = { read: (signal: AbortSignal, maxBytes: number) => Promise<{ bytes: Uint8Array; version: string }> }

/** Request shapes the fake Office service accepts. */
interface FakeRenderRequest { extension: string; source: FakeSource }
interface FakeConvertRequest { extension: string; format: string; sheet?: string; source: FakeSource }
interface FakeRecalculateRequest { extension: string; format: string; source: FakeSource }

/** A fake Office service recording its calls and answering with fixed results. */
class FakeOffice {
  readonly calls: Call[] = []
  /** Fails every call with this error when set. */
  failure: Error | undefined

  async renderImages(request: FakeRenderRequest, signal?: AbortSignal) {
    const bytes = await request.source.read(signal ?? new AbortController().signal, 1024 * 1024)
    this.calls.push({ operation: 'render', extension: request.extension, owner: 'session', name: '', bytes: bytes.bytes })
    if (this.failure !== undefined) throw this.failure
    return {
      images: [{ png: new Uint8Array(PNG), page: 1, width: 1, height: 1 }],
      pageCount: 1, dpi: 144, missingFonts: [], renderer: 'libreoffice' as const,
    }
  }

  async convertTo(request: FakeConvertRequest, owner: string, name: string, signal?: AbortSignal) {
    const bytes = await request.source.read(signal ?? new AbortController().signal, 1024 * 1024)
    this.calls.push({
      operation: 'convert', extension: request.extension, format: request.format,
      ...request.sheet === undefined ? {} : { sheet: request.sheet }, owner, name, bytes: bytes.bytes,
    })
    if (this.failure !== undefined) throw this.failure
    return { path: join(dir, 'outputs', name), bytes: bytes.bytes.byteLength, missingFonts: [] }
  }

  async recalculate(request: FakeRecalculateRequest, owner: string, name: string, signal?: AbortSignal) {
    const bytes = await request.source.read(signal ?? new AbortController().signal, 1024 * 1024)
    this.calls.push({ operation: 'recalculate', extension: request.extension, format: request.format, owner, name, bytes: bytes.bytes })
    if (this.failure !== undefined) throw this.failure
    return { path: join(dir, 'outputs', name), bytes: bytes.bytes.byteLength, missingFonts: [] }
  }
}

/**
 * Context with the tool registry, the local filesystem, and the attachment store mounted.
 * @param office - fake Office service; omit to leave the service unmounted.
 */
async function harness(office?: FakeOffice): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime, { mode: 'native' })
  await ctx.plugin(LocalFileSystem, { cwd: dir })
  await ctx.plugin(LocalAttachmentStore, { qilinHome: join(dir, 'home') })
  if (office !== undefined) ctx.provide('officeToPdf', office as never)
  ctx.inject(['tools', 'fs'], (toolCtx) => { apply(toolCtx) })
  return ctx
}

/** Tool registry of one harness, failing loud when the service is not mounted. */
function registry(ctx: Context) {
  const tools = ctx.get('tools')
  if (tools === undefined) throw new Error('tools service is not mounted')
  return tools
}

/** Execute one tool call against the harness. */
async function call(ctx: Context, name: string, args: Record<string, unknown>) {
  return registry(ctx).execute({
    name,
    callId: ToolCallId(`document-call-${String(++calls)}`),
    arguments: args,
    signal: new AbortController().signal,
    agent: { session: { id: 'session-1', header: { cwd: dir } } },
  } as never)
}

beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'document-tool-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

describe('document tool registration', () => {
  it('publishes the three Office tools with their presentation', async () => {
    const ctx = await harness(new FakeOffice())
    const names = registry(ctx).schemas().map(candidate => candidate.name)
    expect(names).toEqual(expect.arrayContaining(['document_render', 'document_convert', 'document_recalculate']))
    expect(registry(ctx).get('document_convert')?.presentCall?.({ input: 'plan.docx', format: 'pdf' })).toMatchObject({ kind: 'other' })
  })
})

describe('document_convert', () => {
  it('converts an authorized source and names the temporary file for the shell copy', async () => {
    const office = new FakeOffice()
    const ctx = await harness(office)
    await writeFile(join(dir, 'plan.docx'), 'docx bytes')
    const result = await call(ctx, 'document_convert', { input: 'plan.docx', format: 'pdf' })
    expect(result.isError).toBe(false)
    expect(result.value).toMatchObject({ operation: 'convert', format: 'pdf', file: join(dir, 'outputs', 'plan.pdf') })
    expect(JSON.stringify(result.content)).toContain('Copy this temporary file to its destination with the shell now')
    expect(office.calls).toHaveLength(1)
    expect(office.calls[0]).toMatchObject({ operation: 'convert', extension: 'docx', format: 'pdf', name: 'plan.pdf' })
    expect(new TextDecoder().decode(office.calls[0]?.bytes)).toBe('docx bytes')
  })

  it('refuses a format the input family does not support', async () => {
    const ctx = await harness(new FakeOffice())
    await writeFile(join(dir, 'plan.docx'), 'docx bytes')
    const result = await call(ctx, 'document_convert', { input: 'plan.docx', format: 'xlsx' })
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('this file converts to pdf, docx, odt, txt')
  })

  it('refuses a parameter another tool owns', async () => {
    const ctx = await harness(new FakeOffice())
    await writeFile(join(dir, 'plan.docx'), 'docx bytes')
    const result = await call(ctx, 'document_convert', { input: 'plan.docx', format: 'pdf', pages: [1] })
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('pages applies only to document_render')
  })
})

describe('document_recalculate', () => {
  it('recalculates a workbook and returns a temporary workbook', async () => {
    const office = new FakeOffice()
    const ctx = await harness(office)
    await writeFile(join(dir, 'data.xlsx'), 'xlsx bytes')
    const result = await call(ctx, 'document_recalculate', { input: 'data.xlsx', format: 'xlsx' })
    expect(result.isError).toBe(false)
    expect(result.value).toMatchObject({ operation: 'recalculate', format: 'xlsx' })
    expect(office.calls[0]).toMatchObject({ operation: 'recalculate', extension: 'xlsx' })
  })

  it('refuses a document that is not a workbook', async () => {
    const ctx = await harness(new FakeOffice())
    await writeFile(join(dir, 'plan.docx'), 'docx bytes')
    const result = await call(ctx, 'document_recalculate', { input: 'plan.docx', format: 'xlsx' })
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('recalculate accepts xls, xlsx, or ods workbooks')
  })
})

describe('document_render', () => {
  it('renders the authorized source and attaches the produced image', async () => {
    const office = new FakeOffice()
    const ctx = await harness(office)
    await writeFile(join(dir, 'plan.docx'), 'docx bytes')
    const result = await call(ctx, 'document_render', { input: 'plan.docx' })
    expect(result.isError).toBe(false)
    const value = result.value as { images: { attachmentId: string; mediaType: string }[]; pageCount: number }
    expect(value.pageCount).toBe(1)
    expect(value.images[0]?.mediaType).toBe('image/png')
    expect(JSON.stringify(result.content)).toContain('Rendered 1 image of')
  })

  it('refuses a page selection on a spreadsheet', async () => {
    const ctx = await harness(new FakeOffice())
    await writeFile(join(dir, 'data.xlsx'), 'xlsx bytes')
    const result = await call(ctx, 'document_render', { input: 'data.xlsx', pages: [1] })
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('pages does not apply to spreadsheets')
  })
})

describe('Office service failures', () => {
  it('reports an unmounted Office service as unavailable', async () => {
    const ctx = await harness()
    await writeFile(join(dir, 'plan.docx'), 'docx bytes')
    const result = await call(ctx, 'document_convert', { input: 'plan.docx', format: 'pdf' })
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('the document converter is unavailable')
  })

  it('reports a source that is not a file', async () => {
    const ctx = await harness(new FakeOffice())
    const result = await call(ctx, 'document_convert', { input: 'missing.docx', format: 'pdf' })
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('not found')
  })

  it('reports a classified service failure with its code', async () => {
    const office = new FakeOffice()
    office.failure = new OfficeToPdfError('busy', 'The document converter has reached its admission limit.')
    const ctx = await harness(office)
    await writeFile(join(dir, 'plan.docx'), 'docx bytes')
    const result = await call(ctx, 'document_convert', { input: 'plan.docx', format: 'pdf' })
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('Retry after other document operations finish')
  })
})
