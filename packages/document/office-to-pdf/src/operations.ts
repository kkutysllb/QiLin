/** Bounded admission and the LibreOffice Kit operations that produce converted files and rendered images. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Converter } from '@deepseek-ai/libreoffice-kit'
import { OfficeToPdfError } from './errors.ts'
import { readOutput } from './output.ts'
import type {
  OfficeConvertRequest, OfficeImagesRequest, OfficeImagesResult, OfficeRecalculateRequest, OfficeRenderedImage,
} from './types.ts'

/** Bounds the admission gate enforces on the operations that read a source and run the engine. */
export interface OperationGateOptions {
  /** Maximum simultaneous engine operations. */
  readonly maxConcurrent: number
  /** Maximum operations waiting for admission. */
  readonly maxQueued: number
  /** Maximum reserved source bytes across admitted operations. */
  readonly maxSourceBytes: number
}

/** One waiting operation and the source capacity it reserves. */
interface QueuedOperation {
  readonly reservation: number
  readonly start: () => void
  readonly cancel: () => void
}

/**
 * Admits engine operations under a concurrency and source-byte budget. A queued operation that is cancelled before it
 * starts leaves the queue without running; a busy queue refuses new work instead of waiting unboundedly.
 */
export class OperationGate {
  private running = 0
  private reservedBytes = 0
  private readonly queue: QueuedOperation[] = []

  /**
   * @param options - concurrency, queue, and source-byte bounds.
   */
  constructor(private readonly options: OperationGateOptions) {}

  /**
   * Run one admitted operation.
   * @param reservation - source bytes the operation reserves while it runs.
   * @param task - the operation body; it starts only after admission.
   * @param signal - caller cancellation; a cancelled operation never starts.
   * @returns the operation's result.
   * @throws {OfficeToPdfError} `busy` when the queue is full, and the task's own failure otherwise.
   */
  async run<T>(reservation: number, task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted()
    if (this.queue.length >= this.options.maxQueued) {
      throw new OfficeToPdfError('busy', 'The document converter has reached its admission limit.')
    }
    return await new Promise<T>((resolve, reject) => {
      const operation: QueuedOperation = {
        reservation,
        cancel: () => {
          const index = this.queue.indexOf(operation)
          if (index >= 0) this.queue.splice(index, 1)
          reject(signal?.reason instanceof Error ? signal.reason : new Error('Office operation cancelled'))
        },
        start: () => {
          signal?.removeEventListener('abort', operation.cancel)
          this.running += 1
          this.reservedBytes += reservation
          void task().then(resolve, reject).finally(() => {
            this.running -= 1
            this.reservedBytes -= reservation
            this.drain()
          })
        },
      }
      this.queue.push(operation)
      signal?.addEventListener('abort', operation.cancel, { once: true })
      this.drain()
    })
  }

  /** Start the queued operations the concurrency and source-byte budgets admit. */
  private drain(): void {
    while (this.running < this.options.maxConcurrent) {
      const next = this.queue.find(item => this.reservedBytes + item.reservation <= this.options.maxSourceBytes)
      if (next === undefined) return
      this.queue.splice(this.queue.indexOf(next), 1)
      next.start()
    }
  }
}

/** Bounds one conversion or recalculation shares with the provider's PDF conversion. */
export interface OperationBounds {
  /** Maximum bytes the produced file may have. */
  readonly maxOutputBytes: number
}

/**
 * Convert an authorized source into another format with the engine.
 * @param converter - engine converter owned by the provider.
 * @param request - source, target format, and optional worksheet name.
 * @param directory - private scratch directory the provider owns.
 * @param bounds - output size bound.
 * @param signal - operation lifetime.
 * @returns the produced file bytes and the fonts the engine substituted.
 */
export async function convertDocument(
  converter: Converter, request: OfficeConvertRequest, directory: string, bounds: OperationBounds, signal: AbortSignal,
): Promise<{ readonly bytes: Uint8Array; readonly missingFonts: string[] }> {
  const inputPath = join(directory, `source.${request.extension}`)
  const outputPath = join(directory, `converted.${request.format}`)
  const result = await converter.convert({
    inputPath, outputPath, ...request.sheet === undefined ? {} : { sheet: request.sheet },
  }, signal)
  const bytes = await readOutput(outputPath, bounds.maxOutputBytes, signal)
  return { bytes, missingFonts: result.missingFonts }
}

/**
 * Recalculate an authorized workbook with the engine.
 * @param converter - engine converter owned by the provider.
 * @param request - source and target workbook format.
 * @param directory - private scratch directory the provider owns.
 * @param bounds - output size bound.
 * @param signal - operation lifetime.
 * @returns the recalculated workbook bytes and the fonts the engine substituted.
 */
export async function recalculateWorkbook(
  converter: Converter, request: OfficeRecalculateRequest, directory: string, bounds: OperationBounds, signal: AbortSignal,
): Promise<{ readonly bytes: Uint8Array; readonly missingFonts: string[] }> {
  const inputPath = join(directory, `source.${request.extension}`)
  const outputPath = join(directory, `recalculated.${request.format}`)
  const result = await converter.recalculate({ inputPath, outputPath }, signal)
  const bytes = await readOutput(outputPath, bounds.maxOutputBytes, signal)
  return { bytes, missingFonts: result.missingFonts }
}

/**
 * Render an authorized source to images with the engine.
 * @param converter - engine converter owned by the provider.
 * @param request - source, page selection, worksheet selection, and image bounds.
 * @param directory - private scratch directory the provider owns; the engine writes into a child of it.
 * @param signal - operation lifetime.
 * @returns the rendered images, the page count, and the fonts the engine substituted.
 * @throws {OfficeToPdfError} `output-too-large` when the produced images exceed the request's byte budget.
 */
export async function renderDocumentImages(
  converter: Converter, request: OfficeImagesRequest, directory: string, signal: AbortSignal,
): Promise<OfficeImagesResult> {
  const inputPath = join(directory, `source.${request.extension}`)
  const outputDir = join(directory, 'images')
  const result = await converter.renderImages({
    inputPath, outputDir,
    ...request.pages === undefined ? {} : { pages: [...request.pages] },
    ...request.sheet === undefined ? {} : { sheet: request.sheet },
    ...request.range === undefined ? {} : { range: request.range },
    ...request.dpi === undefined ? {} : { dpi: request.dpi },
    maxPages: request.maxImages, maxPixels: request.maxPixels, maxDimension: request.maxDimension,
  }, signal)
  if (result.images.length > request.maxImages) {
    throw new OfficeToPdfError('output-too-large', 'The rendering produced more images than the request allows.')
  }
  const total = result.images.reduce((sum, image) => sum + image.byteLength, 0)
  if (total > request.maxBytes) {
    throw new OfficeToPdfError('output-too-large', 'The rendered images exceed the request byte budget.')
  }
  const images: OfficeRenderedImage[] = []
  for (const image of result.images) {
    const png = await readFile(image.path)
    images.push({
      png: new Uint8Array(png),
      ...image.page === undefined ? {} : { page: image.page },
      ...image.sheet === undefined ? {} : { sheet: image.sheet },
      ...image.range === undefined ? {} : { range: image.range },
      width: image.width, height: image.height,
    })
  }
  return {
    images, pageCount: result.pageCount, dpi: result.dpi, missingFonts: result.missingFonts,
    renderer: result.rasterEngine,
  }
}
