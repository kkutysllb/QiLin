/**
 * Model-facing Office tools render document pages, convert documents, and recalculate workbooks through the shared
 * Host Office service. Reads use the filesystem backend's read authority; each call reads one source byte before the
 * service runs, so a cached result never answers a call that cannot read the source. Converted files stay in the
 * Office service's private output store; the model copies them into the workspace with the shell, so these tools write
 * no workspace file.
 * @module @qilin-agent/tool-document
 */

import { basename } from 'node:path'
import type { Context } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import type { Agent } from '@qilin-agent/agent'
import { AttachmentError, type ImageAttachmentRef } from '@qilin-agent/attachment'
import { FsError, type FsInfo, type FsTarget } from '@qilin-agent/fs'
import { brandString } from '@qilin-agent/brand'
import {
  OfficeToPdfError,
  type OfficeConvertRequest,
  type OfficeImagesRequest,
  type OfficeRecalculateRequest,
  type OfficeSource,
  type OfficeSourceKey,
  type OfficeToPdf,
} from '@qilin-agent/office-to-pdf'
import { defineTool } from '@qilin-agent/tools'
import {
  checkParameterNames, checkRenderArguments, checkConversionArguments, extensionOf, inputFamily, OUTPUT_FORMATS,
  RECALCULATION_FORMATS,
  type OfficeConvertArgs, type OfficeFamily, type OfficeOperationName, type OfficeRecalculateArgs, type OfficeRenderArgs,
  type OfficeToolName,
} from './formats.ts'
import {
  renderFileContent, renderImagesContent,
  type OfficeFileValue, type OfficeRenderedImage, type OfficeRenderValue,
} from './content.ts'
import { OFFICE_SERVICE_FAILURE_CODES, OfficeToolError } from './error.ts'

export type { OfficeToolErrorCode } from './error.ts'
export { renderFileContent, renderImagesContent } from './content.ts'

/** Cordis plugin name the Loader reports. */
export const name = 'tool-document'

/** Services the tools need: the tool registry and the filesystem backend. */
export const inject = ['tools', 'fs']

/** Render bounds the deployment may narrow. */
export interface Config {
  /** Maximum images one render returns, including worksheet fragments. */
  maxImages: number
  /** Maximum pixels of each image. */
  maxImagePixels: number
  /** Maximum width and height of each image in pixels. */
  maxImageDimension: number
  /** Maximum PNG bytes across all images of one render. */
  maxImageBytes: number
}

/** Validated render bounds. */
export const Config: z<Partial<Config>, Config> = z.object({
  maxImages: z.natural().min(1).max(10_000).default(20),
  maxImagePixels: z.natural().min(1).max(16_777_216).default(8_388_608),
  maxImageDimension: z.natural().min(1).max(16_777_216).default(8192),
  maxImageBytes: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(32 * 1024 * 1024),
})

const RENDER_PARAMETERS = {
  input: { type: 'string', required: true, description: 'Path to doc, docx, odt, xls, xlsx, ods, ppt, pptx, odp, or pdf; not modified.' },
  pages: {
    type: 'array', items: { type: 'integer' },
    description: 'Distinct one-based pages or slides; omit for all. Spreadsheets use sheet and range instead.',
  },
  sheet: {
    type: 'string',
    description: 'Exact worksheet name; omit to render every visible sheet.',
  },
  range: { type: 'string', description: 'A1 range, such as A1:H40; requires sheet. Omit for the used area.' },
  dpi: { type: 'integer', description: 'Resolution from 24 to 600; default 144.' },
} as const

const CONVERT_PARAMETERS = {
  input: { type: 'string', required: true, description: 'Path to doc, docx, odt, xls, xlsx, ods, ppt, pptx, or odp; not modified.' },
  format: {
    type: 'string', required: true, enum: OUTPUT_FORMATS,
    description: 'Word: pdf, docx, odt, txt. Excel: pdf, xlsx, ods, csv. PowerPoint: pdf, pptx, odp.',
  },
  sheet: { type: 'string', description: 'Exact worksheet name for CSV only; required when the workbook has several sheets.' },
} as const

const RECALCULATE_PARAMETERS = {
  input: { type: 'string', required: true, description: 'Path to an xls, xlsx, or ods workbook; not modified.' },
  format: { type: 'string', required: true, enum: RECALCULATION_FORMATS, description: 'Output workbook format.' },
} as const

const PARAMETER_NAMES: Readonly<Record<OfficeToolName, readonly string[]>> = {
  document_render: Object.keys(RENDER_PARAMETERS),
  document_convert: Object.keys(CONVERT_PARAMETERS),
  document_recalculate: Object.keys(RECALCULATE_PARAMETERS),
}

const IMAGE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    page: { type: 'integer' },
    sheet: { type: 'string' },
    range: { type: 'string' },
    attachmentId: { type: 'string', required: true },
    mediaType: { type: 'string', required: true, enum: ['image/png', 'image/jpeg', 'image/webp'] },
    bytes: { type: 'integer', required: true },
    width: { type: 'integer', required: true },
    height: { type: 'integer', required: true },
    originalDimensions: {
      type: 'object', additionalProperties: false,
      properties: { width: { type: 'integer', required: true }, height: { type: 'integer', required: true } },
    },
  },
} as const

const MISSING_FONTS_SCHEMA = { type: 'array', required: true, items: { type: 'string' } } as const

/**
 * Register the three Office tools.
 * @param ctx - registration scope; execution uses its `fs` service and the Office service.
 * @param config - validated render bounds.
 */
export function apply(ctx: Context, config: Config = Config({})): void {
  ctx.tools.register(defineTool({
    name: 'document_render',
    description: 'Render document pages, slides, or worksheet areas as images you can view.',
    parameters: RENDER_PARAMETERS,
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          operation: { type: 'string', const: 'render', required: true },
          path: { type: 'string', required: true, description: 'Canonical absolute input path.' },
          pageCount: { type: 'integer', required: true, description: 'Pages or slides of a document, or visible worksheets.' },
          dpi: { type: 'integer', required: true },
          images: { type: 'array', required: true, items: IMAGE_SCHEMA },
          missingFonts: MISSING_FONTS_SCHEMA,
          renderer: { type: 'string', required: true, enum: ['libreoffice', 'pdfium'] },
        },
      },
      render: (_args, value) => renderImagesContent(value),
      presentationMeta: (_args, value) => ({ path: value.path }),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec): Promise<OfficeRenderValue> {
      checkParameterNames('document_render', args, PARAMETER_NAMES)
      checkRenderArguments(args, inputFamily('render', args.input))
      const { kit, target, source } = await prepareInput(ctx, exec, 'render', args.input)
      return render(ctx, kit, config, exec.agent, exec.signal, args, target, source)
    },
    presentCall: args => ({ card: 'generic', title: `Render ${args.input}`, kind: 'read', locations: [{ path: args.input }] }),
  }))
  ctx.tools.register(defineTool({
    name: 'document_convert',
    description: 'Convert a document to another format. Return a temporary file to copy to its destination with the shell.',
    parameters: CONVERT_PARAMETERS,
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          operation: { type: 'string', const: 'convert', required: true },
          path: { type: 'string', required: true, description: 'Canonical absolute input path.' },
          file: { type: 'string', required: true, description: 'Absolute path of the temporary output file.' },
          format: { type: 'string', required: true, enum: OUTPUT_FORMATS },
          bytes: { type: 'integer', required: true },
          missingFonts: MISSING_FONTS_SCHEMA,
        },
      },
      render: (_args, value) => renderFileContent(value),
      presentationMeta: (_args, value) => ({ path: value.path, file: value.file }),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec): Promise<OfficeFileValue<'convert'>> {
      checkParameterNames('document_convert', args, PARAMETER_NAMES)
      checkConversionArguments(args, inputFamily('convert', args.input) as Exclude<OfficeFamily, 'pdf'>)
      const { kit, target, source } = await prepareInput(ctx, exec, 'convert', args.input)
      return convertFile(ctx, kit, exec.agent, exec.signal, 'convert', args, target, source)
    },
    presentCall: args => ({ card: 'generic', title: `Convert ${args.input} to ${args.format}`, kind: 'other', locations: [{ path: args.input }] }),
  }))
  ctx.tools.register(defineTool({
    name: 'document_recalculate',
    description: 'Recalculate spreadsheet formulas. Return a temporary workbook to copy to its destination with the shell.',
    parameters: RECALCULATE_PARAMETERS,
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          operation: { type: 'string', const: 'recalculate', required: true },
          path: { type: 'string', required: true, description: 'Canonical absolute input path.' },
          file: { type: 'string', required: true, description: 'Absolute path of the temporary output file.' },
          format: { type: 'string', required: true, enum: RECALCULATION_FORMATS },
          bytes: { type: 'integer', required: true },
          missingFonts: MISSING_FONTS_SCHEMA,
        },
      },
      render: (_args, value) => renderFileContent(value),
      presentationMeta: (_args, value) => ({ path: value.path, file: value.file }),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec): Promise<OfficeFileValue<'recalculate'>> {
      checkParameterNames('document_recalculate', args, PARAMETER_NAMES)
      inputFamily('recalculate', args.input)
      const { kit, target, source } = await prepareInput(ctx, exec, 'recalculate', args.input)
      return convertFile(ctx, kit, exec.agent, exec.signal, 'recalculate', args, target, source)
    },
    presentCall: args => ({ card: 'generic', title: `Recalculate ${args.input}`, kind: 'other', locations: [{ path: args.input }] }),
  }))
}

/**
 * Resolve the Office service and authorize the source read before the service runs. A missing service fails before
 * any filesystem access.
 */
async function prepareInput(
  ctx: Context, exec: { agent?: Agent; signal: AbortSignal }, operation: OfficeOperationName, input: string,
): Promise<{ kit: OfficeToPdf; target: FsTarget; source: OfficeSource }> {
  const kit = ctx.get('officeToPdf')
  if (kit === undefined) {
    throw new OfficeToolError(`cannot ${operation} "${input}": the document converter is unavailable`, 'OFFICE_UNAVAILABLE')
  }
  const cwd = exec.agent?.session.header.cwd
  const target = await ctx.fs.resolve(input, { ...cwd === undefined ? {} : { cwd }, signal: exec.signal })
  const info = await ctx.fs.stat(target, exec.signal)
  if (info === undefined) throw new FsError(`cannot read "${target.displayPath}": not found`, 'FS_NOT_FOUND')
  if (info.type !== 'file') throw new FsError(`cannot read "${target.displayPath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
  await authorizeContent(ctx, target, info, exec.signal)
  return { kit, target, source: officeSource(ctx, exec.agent, target, info) }
}

/** Refuse a source whose type or version differs from its authorizing stat. */
async function assertUnchanged(ctx: Context, target: FsTarget, info: FsInfo, signal: AbortSignal): Promise<void> {
  const current = await ctx.fs.stat(target, signal)
  if (current?.type !== 'file' || current.version !== info.version) throw new OfficeToPdfError('source-changed', 'The source changed.')
}

/**
 * Confirm this call may read the source content before the Office service answers. Reads one byte, then refuses a
 * source changed since its authorizing stat.
 */
async function authorizeContent(ctx: Context, target: FsTarget, info: FsInfo, signal: AbortSignal): Promise<void> {
  await ctx.fs.readByteRange(target, { offset: 0, length: 1 }, signal)
  await assertUnchanged(ctx, target, info, signal)
}

/** A deferred bounded read that refuses a source changed since its authorizing stat. */
function officeSource(ctx: Context, agent: Agent | undefined, target: FsTarget, info: FsInfo): OfficeSource {
  return {
    key: brandString<OfficeSourceKey>(JSON.stringify([agent?.session.id ?? 'anonymous', ctx.fs.processPath(target)])),
    version: info.version,
    ...info.size === undefined ? {} : { bytes: info.size },
    read: async (signal: AbortSignal, maxBytes: number) => {
      await assertUnchanged(ctx, target, info, signal)
      const bytes = await ctx.fs.readBytes(target, signal, maxBytes).catch((cause: unknown) => {
        if (codeOf(cause) !== 'FS_TOO_LARGE') throw cause
        throw new OfficeToPdfError('input-too-large', 'The source exceeds the reserved byte capacity.', { cause })
      })
      await assertUnchanged(ctx, target, info, signal)
      return { bytes, version: info.version }
    },
  }
}

/** The stable code of a filesystem failure, or undefined for other failures. */
function codeOf(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
}

/**
 * Model-facing failure for a classified Office service error, with the matching `OfficeToolError` code and the
 * service error as `cause`; other failures pass through unchanged.
 */
function officeFailure(verb: string, path: string, error: unknown): unknown {
  if (!(error instanceof OfficeToPdfError)) return error
  const hint = error.code === 'unavailable'
    ? ' Tell the user this operation is unavailable, or retry later if the cause may be temporary.'
    : error.code === 'busy' ? ' Retry after other document operations finish.'
      : error.code === 'output-too-large' && verb === 'render' ? ' Select fewer pages, a smaller range, or a lower dpi.' : ''
  return new OfficeToolError(`cannot ${verb} "${path}": ${error.message}${hint}`, OFFICE_SERVICE_FAILURE_CODES[error.code], { cause: error })
}

/**
 * Render the authorized source to images and attach them to the tool result.
 * @param ctx - registration scope; the attachment service stores the images.
 * @param kit - the Office service.
 * @param config - render bounds.
 * @param agent - calling Agent, when the call has one.
 * @param signal - caller cancellation.
 * @param args - validated render arguments.
 * @param target - resolved input target.
 * @param source - authorized source descriptor.
 * @returns the canonical render result.
 */
async function render(
  ctx: Context, kit: OfficeKit, config: Config, agent: Agent | undefined, signal: AbortSignal,
  args: OfficeRenderArgs, target: FsTarget, source: OfficeSource,
): Promise<OfficeRenderValue> {
  const attachments = ctx.get('attachments')
  if (attachments === undefined) {
    throw new OfficeToolError(`cannot render "${target.displayPath}": no attachment service is mounted`, 'OFFICE_UNAVAILABLE')
  }
  await assertImageRoute(ctx, agent, signal, target.displayPath)
  const limits = attachments.imageLimits
  const request: OfficeImagesRequest = {
    // `inputFamily` admitted the extension.
    extension: extensionOf(args.input) as OfficeImagesRequest['extension'],
    source,
    ...args.pages === undefined ? {} : { pages: args.pages },
    ...args.sheet === undefined ? {} : { sheet: args.sheet },
    ...args.range === undefined ? {} : { range: args.range },
    ...args.dpi === undefined ? {} : { dpi: args.dpi },
    maxImages: Math.min(config.maxImages, limits.maxImagesPerMessage),
    maxPixels: Math.min(config.maxImagePixels, limits.maxImagePixels),
    maxDimension: Math.min(config.maxImageDimension, limits.maxImageDimension),
    maxBytes: Math.min(config.maxImageBytes, limits.maxMessageImageBytes),
  }
  let result
  try {
    result = await kit.renderImages(request, signal)
  } catch (error) { throw officeFailure('render', target.displayPath, error) }
  const stem = basename(target.displayPath)
  let refs: readonly ImageAttachmentRef[]
  try {
    refs = await attachments.saveImages(result.images.map((image, index) => ({
      data: image.png, mediaType: 'image/png' as const, name: `${stem}-${String(index + 1)}.png`,
    })))
  } catch (error) {
    if (!attachments.isAttachmentError(error)) throw error
    throw new AttachmentError(`cannot render "${target.displayPath}": ${error.message}`, error.code, { cause: error })
  }
  const images: OfficeRenderedImage[] = result.images.map((image, index) => {
    // saveImages returns one reference per input, in input order.
    const ref = refs[index] as ImageAttachmentRef
    const { mediaType } = ref
    // Normalization of a PNG yields PNG, JPEG, or WebP; a GIF is an attachment service defect.
    if (mediaType === 'image/gif') throw new Error(`cannot render "${target.displayPath}": the attachment service stored a rendered PNG as GIF`)
    return {
      ...image.page === undefined ? {} : { page: image.page },
      ...image.sheet === undefined ? {} : { sheet: image.sheet },
      ...image.range === undefined ? {} : { range: image.range },
      attachmentId: ref.attachmentId, mediaType, bytes: ref.bytes, width: ref.width, height: ref.height,
      ...ref.originalDimensions === undefined ? {} : { originalDimensions: { ...ref.originalDimensions } },
    }
  })
  return {
    operation: 'render', path: ctx.fs.processPath(target), pageCount: result.pageCount, dpi: result.dpi,
    missingFonts: result.missingFonts, renderer: result.renderer, images,
  }
}

/**
 * Convert or recalculate the authorized source and keep the result in the Office service's output store.
 * @param ctx - registration scope; its filesystem backend maps the stored file into the execution world.
 * @param kit - the Office service.
 * @param agent - calling Agent, when the call has one.
 * @param signal - caller cancellation.
 * @param operation - conversion or recalculation.
 * @param args - validated arguments.
 * @param target - resolved input target.
 * @param source - authorized source descriptor.
 * @returns the canonical file result.
 */
async function convertFile<Operation extends 'convert' | 'recalculate'>(
  ctx: Context, kit: OfficeKit, agent: Agent | undefined, signal: AbortSignal, operation: Operation,
  args: (OfficeConvertArgs | OfficeRecalculateArgs) & { format: 'pdf' | 'docx' | 'odt' | 'txt' | 'xlsx' | 'ods' | 'csv' | 'pptx' | 'odp' },
  target: FsTarget, source: OfficeSource,
): Promise<OfficeFileValue<Operation>> {
  const extension = extensionOf(args.input)
  const stem = basename(target.displayPath).replace(/\.[^.]*$/u, '')
  const owner = agent?.session.id ?? 'anonymous'
  let result
  try {
    if (operation === 'convert') {
      const request: OfficeConvertRequest = {
        // `inputFamily` and `checkConversionArguments` admitted both extensions.
        extension: extension as OfficeConvertRequest['extension'],
        format: args.format,
        ...'sheet' in args ? { sheet: args.sheet } : {},
        source,
      }
      result = await kit.convertTo(request, owner, `${stem}.${args.format}`, signal)
    } else {
      const request: OfficeRecalculateRequest = {
        extension: extension as OfficeRecalculateRequest['extension'],
        format: args.format as OfficeRecalculateRequest['format'],
        source,
      }
      result = await kit.recalculate(request, owner, `${stem}.${args.format}`, signal)
    }
  } catch (error) { throw officeFailure(operation, target.displayPath, error) }
  const file = ctx.fs.processPathFromHostPath(result.path)
  if (file === undefined) {
    throw new OfficeToolError(
      `cannot ${operation} "${target.displayPath}": converted files are not available when the workspace is on a remote host`,
      'OFFICE_UNSUPPORTED_REMOTE_WORKSPACE',
    )
  }
  return {
    operation, path: ctx.fs.processPath(target), file,
    format: args.format as OfficeFileValue<Operation>['format'],
    bytes: result.bytes, missingFonts: result.missingFonts,
  }
}

/**
 * Refuse a rendering whose model route declares no image input. A route whose capabilities are unknown proceeds: the
 * provider reports an unusable request more precisely than this tool can.
 */
async function assertImageRoute(ctx: Context, agent: Agent | undefined, signal: AbortSignal, displayPath: string): Promise<void> {
  if (agent === undefined) return
  const llm = ctx.get('llm')
  if (llm === undefined) return
  const header = agent.session.requestHeader()?.config
  const provider = header?.provider ?? agent.options.provider
  const model = header?.model ?? agent.options.model
  if (provider === undefined || model === undefined) return
  const { inputModalities } = await llm.resolveModelInfo(provider, model, signal)
  if (inputModalities !== undefined && !inputModalities.includes('image')) {
    throw new OfficeToolError(`cannot render "${displayPath}": model "${model}" does not accept images`, 'MODEL_DOES_NOT_SUPPORT_IMAGES')
  }
}

/** The Office service these tools call. */
type OfficeKit = OfficeToPdf
