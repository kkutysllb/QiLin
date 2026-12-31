/** Host LibreOffice kit provider with reusable converters, interactive document sessions, and private disk input/output. */
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, isAbsolute, join } from 'node:path'
import { Context } from '@qilin-agent/kylin'
import { createConverter, type Converter, type ConverterOptions, type RuntimeInfo } from '@deepseek-ai/libreoffice-kit'
import type { EditorDocument, OpenDocumentOptions } from '@deepseek-ai/libreoffice-kit/editor'
import z from '@qilin-agent/schemastery'
import type { WorkspaceFileScope, WorkspaceFileStat, WorkspaceLocation } from '@qilin-agent/api-workspace-files'
import { brandString } from '@qilin-agent/brand'
import { Remote, RemoteError, TypertRemoteService } from '@qilin-agent/typert-protocol'
import { qilinHomePath } from '@qilin-agent/home-paths'
import { OfficeToPdfError } from './errors.ts'
import { OfficeToPdfGeneration, type OfficeSourceKey } from './identity.ts'
import type {
  OfficeConvertRequest, OfficeExtension, OfficeFileResult, OfficeImagesRequest, OfficeImagesResult, OfficeRecalculateRequest,
  OfficeToPdfRequest, OfficeToPdfResult, OfficeToPdfPriority, OfficeSource, RenderedDocumentBytes,
} from './types.ts'
import { readPdf } from './output.ts'
import { OutputStore } from './outputs.ts'
import { OperationGate, convertDocument, recalculateWorkbook, renderDocumentImages } from './operations.ts'
import { ConversionQueue } from './queue.ts'
import { resolveKitModule } from './locate.ts'

export * from './errors.ts'
export * from './identity.ts'
export * from './types.ts'
export { OutputStore } from './outputs.ts'
export type { RuntimeInfo } from '@deepseek-ai/libreoffice-kit'
export type {
  EditorDocument, EditorEvent, EditorInfo, EditorViewport, OpenDocumentOptions, PresentationControl,
} from '@deepseek-ai/libreoffice-kit/editor'
export type { EnginePackageResolver, KitEntryLookup, KitModuleResolution } from './locate.ts'

/** Caller-owned options for opening an interactive native document through the provider's Kit installation. */
export interface OfficeEditorRequest extends Omit<OpenDocumentOptions, 'options'> {
  /** Per-document limit overrides applied on top of this provider's configured Kit options; engine resolution belongs to the provider. */
  readonly options?: Omit<ConverterOptions, 'resolveEnginePackage'>
}

/** Kit operations loaded from the provider's Kit entry. */
type KitModule = Pick<typeof import('@deepseek-ai/libreoffice-kit'), 'ConversionError' | 'discoverRuntime'>

/** Interactive editor operations loaded lazily from the provider's Kit installation. */
type KitEditorModule = Pick<typeof import('@deepseek-ai/libreoffice-kit/editor'), 'openDocument'>

/** Imported Kit operations with the engine resolver anchored at the same Kit entry. */
interface LoadedKit {
  readonly module: KitModule
  readonly resolveEnginePackage: NonNullable<ConverterOptions['resolveEnginePackage']>
}

const KIT_INSTALL_HINT = 'This deployment does not provide LibreOffice Kit; install or enable it as this deployment requires, then retry.'

declare module '@qilin-agent/kylin' {
  interface Context {
    /** Shared Office conversion and authorized workspace-file rendering. */
    officeToPdf: OfficeToPdf
  }
}

/** Provider concurrency and kit rendering/font configuration. */
export interface Config {
  /** Maximum simultaneous conversions; queued callers remain cancellable. */
  maxConcurrentConversions: number
  /** Maximum metadata-only jobs awaiting source admission. */
  maxQueuedJobs: number
  /** Maximum outstanding conversion readers. */
  maxReaders: number
  /** Maximum reserved bytes across admitted source reads and conversions. */
  maxSourceBytes: number
  /** Maximum concurrent background jobs; zero refuses speculative work. */
  maxBackgroundConversions: number
  /** Maximum retained content-addressed PDFs. */
  maxCachedEntries: number
  /** Maximum retained PDF bytes. */
  maxCachedBytes: number
  /** Maximum retained source-version aliases to cached content. */
  maxSourceEntries: number
  /**
   * Milliseconds per remote authorization, admitted remote source read, and conversion, excluding queue waits.
   */
  timeoutMs: number
  /** Maximum authorized source bytes. */
  maxInputBytes: number
  /** Maximum complete PDF bytes. */
  maxOutputBytes: number
  /** Exported raster-image DPI. */
  maxImageResolution: number
  /** Maximum OOXML ZIP entries. */
  maxArchiveEntries: number
  /** Maximum total declared uncompressed OOXML bytes. */
  maxUncompressedBytes: number
  /** Absolute font roots; omission uses the kit's platform defaults. */
  fontDirectories?: string[]
  /** Ordered font-family preference groups; omission retains the kit defaults. */
  fontFallbacks?: string[][]
  /** Maximum physical font files indexed by each converter. */
  maxFontFiles: number
  /** Maximum individual font-file bytes. */
  maxFontFileBytes: number
  /** Maximum original font bytes loaded for a conversion. */
  maxLoadedFontBytes: number
  /** Absolute directory holding converted and recalculated files, with one subdirectory per owner. */
  outputDirectory: string
  /** Milliseconds a converted or recalculated file is kept. */
  outputRetentionMs: number
  /** Maximum bytes across retained converted and recalculated files; the oldest leave first. */
  maxOutputStoreBytes: number
}

/** Deployment defaults resolved before provider construction. */
export const Config: z<Partial<Config>, Config> = z.object({
  maxConcurrentConversions: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(2),
  maxQueuedJobs: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(8),
  maxReaders: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(32),
  maxSourceBytes: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(104857600),
  maxBackgroundConversions: z.natural().min(0).max(Number.MAX_SAFE_INTEGER).default(1),
  maxCachedEntries: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(8),
  maxCachedBytes: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(134217728),
  maxSourceEntries: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(64),
  timeoutMs: z.natural().min(1).max(2_147_483_647).default(60_000),
  maxInputBytes: z.natural().min(1).max(Number.MAX_SAFE_INTEGER - 1).default(50 * 1024 * 1024),
  maxOutputBytes: z.natural().min(1).max(Number.MAX_SAFE_INTEGER - 1).default(100 * 1024 * 1024),
  maxImageResolution: z.natural().min(1).max(2_147_483_647).default(192),
  maxArchiveEntries: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(10_000),
  maxUncompressedBytes: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(250 * 1024 * 1024),
  fontDirectories: z.array(z.string().min(1)).extra('default', undefined),
  fontFallbacks: z.array(z.array(z.string().pattern(/\S/)).min(2)).extra('default', undefined),
  maxFontFiles: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(20_000),
  maxFontFileBytes: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(256 * 1024 * 1024),
  maxLoadedFontBytes: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(512 * 1024 * 1024),
  outputDirectory: z.string().min(1).default(qilinHomePath('office', 'outputs')),
  outputRetentionMs: z.natural().min(1).max(2_147_483_647).default(24 * 60 * 60 * 1000),
  maxOutputStoreBytes: z.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(512 * 1024 * 1024),
})

interface Slot {
  busy: boolean
  converter?: Promise<Converter>
}

/** A provider lifetime owns all converters, queued calls, and temporary files. */
export class OfficeToPdf extends TypertRemoteService {
  static Config = Config
  /** Changes whenever engine, font, or conversion configuration is replaced. */
  readonly generation: OfficeToPdfGeneration = OfficeToPdfGeneration(randomUUID())
  private readonly remoteLifetime = new AbortController()
  private readonly remoteRequests = new Set<Promise<RenderedDocumentBytes>>()
  private readonly slots: Slot[] = []
  private readonly queue: ConversionQueue
  private readonly options: ConverterOptions
  /** Absolute Host directory holding converted and recalculated files. */
  readonly outputDirectory: string
  private readonly outputs: OutputStore
  private readonly gate: OperationGate
  private loadedKit?: Promise<LoadedKit>
  private loadedEditor?: Promise<KitEditorModule>
  private readonly reportedKitFailures = new Set<string>()

  /**
   * @param ctx - owning Host context.
   * @param config - resolved rendering, font, and concurrency limits.
   */
  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'officeToPdf')
    if (config.fontDirectories?.some(path => !isAbsolute(path))) throw new Error('fontDirectories must contain absolute paths.')
    if (config.maxSourceBytes < config.maxInputBytes) throw new Error('maxSourceBytes must be at least maxInputBytes.')
    const { fontDirectories, fontFallbacks, timeoutMs, maxInputBytes, maxOutputBytes, maxImageResolution,
      maxArchiveEntries, maxUncompressedBytes, maxFontFiles, maxFontFileBytes, maxLoadedFontBytes } = config
    this.options = { timeoutMs, maxInputBytes, maxOutputBytes, maxImageResolution, maxArchiveEntries, maxUncompressedBytes,
      maxFontFiles, maxFontFileBytes, maxLoadedFontBytes,
      ...(fontDirectories === undefined ? {} : { fontDirectories }),
      ...(fontFallbacks === undefined ? {} : { fontFallbacks }),
    }
    this.queue = new ConversionQueue(config, this.generation, (bytes, extension, signal) => this.convertBytes(bytes, extension, signal))
    if (!isAbsolute(config.outputDirectory)) throw new Error('outputDirectory must be an absolute path.')
    this.outputDirectory = config.outputDirectory
    this.outputs = new OutputStore({
      root: config.outputDirectory, retentionMs: config.outputRetentionMs, maxBytes: config.maxOutputStoreBytes,
    }, (message) => { ctx.logger.warn(message) })
    this.gate = new OperationGate({
      maxConcurrent: config.maxConcurrentConversions, maxQueued: config.maxQueuedJobs, maxSourceBytes: config.maxSourceBytes,
    })
    ctx.effect(() => async () => {
      this.remoteLifetime.abort()
      await this.queue.dispose()
      await Promise.allSettled(this.remoteRequests)
      const results = await Promise.allSettled(this.slots.map(async (slot) => {
        const converter = await slot.converter
        await converter?.dispose()
      }))
      await this.outputs.dispose()
      const failures = results.filter(result => result.status === 'rejected')
      if (failures.length > 0) throw new AggregateError(failures.map((result): unknown => result.reason), 'LibreOffice converter disposal failed.')
    })
  }

  /**
   * Convert an authorized Office source into another format and keep the result in the provider's output store.
   * @param request - authorized source, target format, and optional worksheet name.
   * @param owner - opaque owner identity of the stored file, such as a Session id.
   * @param name - file name the consumer sees; only its final path component is used.
   * @param signal - caller cancellation; provider disposal also stops active work.
   * @returns the stored file's absolute path, its size, and the fonts the engine substituted.
   * @throws {OfficeToPdfError} Invalid input, unusable output, or engine failure.
   */
  async convertTo(
    request: OfficeConvertRequest, owner: string, name: string, signal?: AbortSignal,
  ): Promise<OfficeFileResult> {
    const produced = await this.runOperation(request, signal, (converter, directory, upstream) =>
      convertDocument(converter, request, directory, { maxOutputBytes: this.config.maxOutputBytes }, upstream))
    const path = await this.outputs.save(owner, name, produced.bytes)
    return { path, bytes: produced.bytes.byteLength, missingFonts: produced.missingFonts }
  }

  /**
   * Recalculate an authorized workbook and keep the result in the provider's output store.
   * @param request - authorized source and target workbook format.
   * @param owner - opaque owner identity of the stored file, such as a Session id.
   * @param name - file name the consumer sees; only its final path component is used.
   * @param signal - caller cancellation; provider disposal also stops active work.
   * @returns the stored file's absolute path, its size, and the fonts the engine substituted.
   * @throws {OfficeToPdfError} Invalid input, unusable output, or engine failure.
   */
  async recalculate(
    request: OfficeRecalculateRequest, owner: string, name: string, signal?: AbortSignal,
  ): Promise<OfficeFileResult> {
    const produced = await this.runOperation(request, signal, (converter, directory, upstream) =>
      recalculateWorkbook(converter, request, directory, { maxOutputBytes: this.config.maxOutputBytes }, upstream))
    const path = await this.outputs.save(owner, name, produced.bytes)
    return { path, bytes: produced.bytes.byteLength, missingFonts: produced.missingFonts }
  }

  /**
   * Render an authorized Office or PDF source to images.
   * @param request - authorized source, page and worksheet selection, and image bounds.
   * @param signal - caller cancellation; provider disposal also stops active work.
   * @returns the rendered images, the page count, the raster resolution, and the fonts the engine substituted.
   * @throws {OfficeToPdfError} Invalid input, an unreadable source, or an output beyond the request's bounds.
   */
  renderImages(request: OfficeImagesRequest, signal?: AbortSignal): Promise<OfficeImagesResult> {
    return this.runOperation(request, signal, (converter, directory, upstream) =>
      renderDocumentImages(converter, request, directory, upstream))
  }

  /**
   * Inspect installed LibreOffice Kit runtime metadata without starting an engine.
   * @returns Runtime metadata when Kit and an engine are available; `undefined` when the provider is disposed,
   * Kit is missing or unloadable, or Kit reports its runtime unavailable (each distinct failure is logged once).
   * @throws Unexpected discovery or non-`unavailable` Kit errors.
   */
  async discoverRuntime(): Promise<RuntimeInfo | undefined> {
    if (this.remoteLifetime.signal.aborted) return undefined
    const kit = await this.loadKit().catch(() => undefined)
    if (kit === undefined) return undefined
    try {
      return await kit.module.discoverRuntime({ resolveEnginePackage: kit.resolveEnginePackage })
    } catch (cause) {
      if (cause instanceof kit.module.ConversionError && cause.code === 'unavailable') {
        this.unavailableKit('LibreOffice Kit reported its runtime unavailable.', cause)
        return undefined
      }
      throw cause
    }
  }

  /**
   * Open an interactive native Office document through the provider's Kit installation without using the conversion
   * queue or cache. The caller owns the returned document and must call `close()` when finished.
   * @param request - Document bytes, format, rendering backend, cancellation signal, progress callback, and optional
   * per-document limit overrides applied on top of this provider's configured Kit font and archive settings.
   * @returns Caller-owned interactive editor document.
   * @throws {OfficeToPdfError} `unavailable` when the provider is disposed or Kit cannot be loaded; cancellation
   * rejects with its signal reason; engine opening failures propagate from Kit.
   */
  async openDocument(request: OfficeEditorRequest): Promise<EditorDocument> {
    const checkActive = (): void => {
      if (this.remoteLifetime.signal.aborted) throw new OfficeToPdfError('unavailable', 'Office kit has been disposed.')
      request.signal?.throwIfAborted()
    }
    checkActive()
    const { resolveEnginePackage } = await this.loadKit()
    checkActive()
    const { openDocument } = await this.loadEditor()
    checkActive()
    return openDocument({
      ...request,
      options: { ...this.options, ...request.options, resolveEnginePackage },
    })
  }

  /**
   * Locate and import Kit for a converter. A successful import is reused for the provider lifetime; a missing or
   * unloadable Kit rejects as `unavailable` without being retained, so the next converter request locates Kit again.
   */
  private loadKit(): Promise<LoadedKit> {
    if (this.loadedKit !== undefined) return this.loadedKit
    const loading = this.importKit()
    this.loadedKit = loading
    loading.catch(() => { delete this.loadedKit })
    return loading
  }

  private async importEntry(
    lookup: () => string | URL, subject: string,
  ): Promise<{ readonly module: unknown; readonly resolveEnginePackage: LoadedKit['resolveEnginePackage'] }> {
    const kit = resolveKitModule(lookup)
    if (kit.kind === 'missing') throw this.unavailableKit(`${subject} is not installed.`, kit.error)
    try {
      const module: unknown = await import(kit.entry)
      return { module, resolveEnginePackage: kit.resolveEnginePackage }
    } catch (cause) {
      throw this.unavailableKit(`${subject} could not be loaded.`, cause)
    }
  }

  private async importKit(): Promise<LoadedKit> {
    const { module, resolveEnginePackage } = await this.importEntry(
      () => import.meta.resolve('@deepseek-ai/libreoffice-kit'), 'LibreOffice Kit',
    )
    return { module: module as KitModule, resolveEnginePackage }
  }

  /**
   * Locate and import Kit's interactive editor entry lazily. A successful import is reused for the provider lifetime;
   * a missing or unloadable entry rejects as `unavailable` without being retained, so a later open retries.
   */
  private loadEditor(): Promise<KitEditorModule> {
    if (this.loadedEditor !== undefined) return this.loadedEditor
    const loading = this.importEditor()
    this.loadedEditor = loading
    loading.catch(() => { delete this.loadedEditor })
    return loading
  }

  private async importEditor(): Promise<KitEditorModule> {
    const { module } = await this.importEntry(
      () => import.meta.resolve('@deepseek-ai/libreoffice-kit/editor'), 'LibreOffice Kit editor',
    )
    return { openDocument: (module as KitEditorModule).openDocument }
  }

  /** Classify a Kit failure as `unavailable`, logging each distinct message and cause once per provider lifetime. */
  private unavailableKit(message: string, cause: unknown): OfficeToPdfError {
    const error = new OfficeToPdfError('unavailable', `${message} ${KIT_INSTALL_HINT}`, { cause })
    const key = `${message}\n${cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause)}`
    if (!this.reportedKitFailures.has(key)) {
      this.reportedKitFailures.add(key)
      this.ctx.logger.warn(error)
    }
    return error
  }

  /**
   * Delete every stored file of one owner.
   * @param owner - owner whose files are released.
   * @returns completion after deletion settles.
   */
  releaseOutputs(owner: string): Promise<void> {
    return this.outputs.release(owner)
  }

  /**
   * Admit one engine operation, read its source, and run it in a private scratch directory.
   * @param request - authorized source and its format.
   * @param signal - caller cancellation.
   * @param task - the engine operation; it runs with the admitted converter and the scratch directory.
   * @returns the operation's result.
   * @throws {OfficeToPdfError} Invalid input, a busy provider, or engine failure.
   */
  private async runOperation<T>(
    request: { extension: string; source: OfficeSource }, signal: AbortSignal | undefined,
    task: (converter: Converter, directory: string, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    signal?.throwIfAborted()
    const bytes = request.source.bytes
    if (bytes !== undefined && bytes > this.config.maxInputBytes) {
      throw new OfficeToPdfError('input-too-large', 'The Office source exceeds maxInputBytes.')
    }
    const reservation = bytes ?? this.config.maxInputBytes
    return await this.gate.run(reservation, async () => {
      const controller = new AbortController()
      const upstream = signal === undefined ? controller.signal : AbortSignal.any([signal, controller.signal])
      const release = await this.acquireConverter()
      let directory: string | undefined
      try {
        upstream.throwIfAborted()
        directory = await mkdtemp(join(tmpdir(), 'qilin-office-operation-'))
        const input = await request.source.read(upstream, reservation)
        upstream.throwIfAborted()
        if (input.version !== request.source.version) {
          throw new OfficeToPdfError('source-changed', 'The source changed while waiting for the operation.')
        }
        if (input.bytes.byteLength > reservation) {
          throw new OfficeToPdfError('input-too-large', 'The source exceeds its reserved read capacity.')
        }
        await writeFile(join(directory, `source.${request.extension}`), input.bytes, { flag: 'wx', mode: 0o600, signal: upstream })
        upstream.throwIfAborted()
        return await task(release.converter, directory, upstream)
      } catch (cause) {
        if (cause instanceof OfficeToPdfError) throw cause
        const code = typeof cause === 'object' && cause !== null && 'code' in cause ? cause.code : undefined
        switch (code) {
          case 'input-too-large': case 'output-too-large': case 'invalid-document': case 'unsupported-format':
          case 'invalid-output': case 'timeout': case 'unavailable':
            throw new OfficeToPdfError(code, 'The LibreOffice operation failed.', { cause })
          default: throw new OfficeToPdfError('failed', 'The LibreOffice operation failed.', { cause })
        }
      } finally {
        controller.abort()
        try { if (directory !== undefined) await rm(directory, { recursive: true, force: true }) }
        finally { release.release() }
      }
    }, signal)
  }

  /**
   * Take one converter slot, creating a converter when every slot is busy.
   * @returns the converter and the function that frees its slot.
   */
  private async acquireConverter(): Promise<{ converter: Converter; release: () => void }> {
    let slot = this.slots.find(candidate => !candidate.busy)
    if (slot === undefined) { slot = { busy: false }; this.slots.push(slot) }
    slot.busy = true
    try {
      if (slot.converter === undefined) {
        slot.converter = createConverter(this.options).catch((error: unknown) => {
          delete slot.converter
          throw error
        })
      }
      const converter = await slot.converter
      return { converter, release: () => { slot.busy = false } }
    } catch (error) {
      slot.busy = false
      throw error
    }
  }

  /**
   * Convert Office bytes without modifying the source or writing Session events.
   * @param request - authorized metadata and deferred bounded source read.
   * @param signal - caller cancellation; provider disposal also stops active work.
   * @returns caller-owned PDF bytes after conversion and scratch cleanup settle; canceled readers reject independently.
   * @throws {OfficeToPdfError} Invalid input, unusable output, or engine failure; cancellation rejects with its reason.
   */
  convert(request: OfficeToPdfRequest, signal?: AbortSignal): Promise<OfficeToPdfResult> {
    return this.queue.read(request, signal)
  }

  /**
   * Read and convert one Office file using the Session's authorized execution-host roots.
   * Remote authorization and the admitted source read each have a timeout independent of conversion.
   * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
   * @param location - target host and absolute Office path.
   * @param priority - foreground preview or speculative background work.
   * @param signal - Remote cancellation; disposal also cancels outstanding reads and conversions.
   * @returns complete base64 PDF with original source identity and missing font families.
   */
  @Remote
  async render(
    workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, priority: OfficeToPdfPriority, signal: AbortSignal,
  ): Promise<RenderedDocumentBytes> {
    const upstream = AbortSignal.any([signal, this.remoteLifetime.signal])
    const operation = this.renderFile(workspaceFileScope, location, priority, upstream)
    this.remoteRequests.add(operation)
    try { return await operation } finally { this.remoteRequests.delete(operation) }
  }

  /**
   * Read the current rendering generation before reusing a Client PDF.
   * @param signal - Remote caller cancellation.
   * @returns provider lifetime, replaced with rendering, font, or engine configuration.
   */
  @Remote('generation')
  getGeneration(signal: AbortSignal): OfficeToPdfGeneration { signal.throwIfAborted(); return this.generation }

  private async readWithinDeadline<T>(
    location: WorkspaceLocation, signal: AbortSignal, read: (active: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (location.hostId === undefined) return read(signal)
    const { timeoutMs } = this.config
    const deadline = new AbortController()
    const timer = setTimeout(() => {
      deadline.abort(new OfficeToPdfError('timeout', `Remote Office read exceeded ${timeoutMs} ms.`))
    }, timeoutMs)
    const active = AbortSignal.any([signal, deadline.signal])
    try {
      return await read(active)
    } finally {
      clearTimeout(timer)
      active.throwIfAborted()
    }
  }

  private async renderFile(
    scope: WorkspaceFileScope, location: WorkspaceLocation, priority: OfficeToPdfPriority, signal: AbortSignal,
  ): Promise<RenderedDocumentBytes> {
    try {
      signal.throwIfAborted()
      const { path } = location
      if (path.includes('\0') || !(path.startsWith('/') || path.startsWith('\\\\') || /^[A-Za-z]:[/\\]/u.test(path))) {
        throw new RemoteError('gateway/bad-request', 'Office path must be absolute.', {})
      }
      const extension = extname(path).slice(1).toLowerCase()
      if (extension !== 'doc' && extension !== 'docx' && extension !== 'xls'
        && extension !== 'xlsx' && extension !== 'ppt' && extension !== 'pptx') {
        throw new OfficeToPdfError('unsupported-format', 'The path must end in doc, docx, xls, xlsx, ppt, or pptx.')
      }
      const files = this.ctx.get('workspaceFiles')
      if (files === undefined) throw new OfficeToPdfError('unavailable', 'Office file rendering requires workspaceFiles.')
      const [authorized, source] = await this.readWithinDeadline(location, signal, async active => [
        await files.readBytes(scope, location, { offset: 0, length: 1 }, active),
        await files.stat(scope, location, active),
      ] as const)
      const assertUnchanged = (current: WorkspaceFileStat): void => {
        if (current.absolutePath !== source.absolutePath || current.version !== source.version) {
          throw new OfficeToPdfError('source-changed', 'The source changed.')
        }
      }
      assertUnchanged(authorized)
      signal.throwIfAborted()
      const result = await this.convert({ extension, priority, source: {
        key: brandString<OfficeSourceKey>(JSON.stringify([scope.sessionId, location.hostId ?? null, source.absolutePath])),
        version: source.version, ...(source.bytes === undefined ? {} : { bytes: source.bytes }),
        read: (reader, maxBytes) => this.readWithinDeadline(location, reader, async (upstream) => {
          const read = await files.readFileBytes(scope, location, maxBytes, upstream).catch(async (cause: unknown) => {
            if (cause instanceof RemoteError && cause.code === 'workspace-file/too-large') {
              assertUnchanged(await files.stat(scope, location, upstream))
              throw new OfficeToPdfError('input-too-large', 'The source exceeds the reserved byte capacity.', { cause })
            }
            if (cause instanceof RemoteError && cause.code === 'workspace-file/changed') {
              throw new OfficeToPdfError('source-changed', 'The source changed.', { cause })
            }
            throw cause
          })
          upstream.throwIfAborted()
          assertUnchanged(read)
          assertUnchanged(await files.stat(scope, location, upstream))
          return { bytes: read.data, version: source.version }
        }),
      } }, signal)
      signal.throwIfAborted()
      return { absolutePath: source.absolutePath, version: source.version,
        offset: 0, eof: true, bytes: result.pdf.byteLength, data: Buffer.from(result.pdf).toString('base64'), missingFonts: result.missingFonts, generation: result.generation }
    } catch (cause) {
      if (signal.aborted) throw new RemoteError('gateway/cancelled', 'The document preview was cancelled.', {}, { cause })
      if (cause instanceof OfficeToPdfError) {
        throw new RemoteError('document-render/failed', 'Office conversion failed.', { reason: cause.code }, { cause })
      }
      throw cause
    }
  }

  private async convertBytes(bytes: Uint8Array, extension: OfficeExtension, signal: AbortSignal): Promise<Pick<OfficeToPdfResult, 'pdf' | 'missingFonts'>> {
    signal.throwIfAborted()
    const release = await this.acquireConverter()
    let directory: string | undefined
    try {
      const converter = release.converter
      signal.throwIfAborted()
      directory = await mkdtemp(join(tmpdir(), 'qilin-office-to-pdf-'))
      const inputPath = join(directory, `source.${extension}`)
      const outputPath = join(directory, 'converted.pdf')
      await writeFile(inputPath, bytes, { flag: 'wx', mode: 0o600, signal })
      signal.throwIfAborted()
      const result = await converter.render({ inputPath, outputPath }, signal)
      signal.throwIfAborted()
      let pdf: Uint8Array
      try { pdf = await readPdf(outputPath, this.config.maxOutputBytes, signal) }
      catch (cause) {
        if (cause instanceof OfficeToPdfError) throw cause
        throw new OfficeToPdfError('invalid-output', 'The converter PDF could not be read.', { cause })
      }
      signal.throwIfAborted()
      return { pdf, missingFonts: result.missingFonts }
    } catch (cause) {
      signal.throwIfAborted()
      if (cause instanceof OfficeToPdfError) throw cause
      const code = typeof cause === 'object' && cause !== null && 'code' in cause ? cause.code : undefined
      switch (code) {
        case 'input-too-large': case 'output-too-large': case 'invalid-document': case 'unsupported-format':
        case 'invalid-output': case 'timeout': case 'unavailable':
          throw new OfficeToPdfError(code, 'LibreOffice conversion failed.', { cause })
        default: throw new OfficeToPdfError('failed', 'LibreOffice conversion failed.', { cause })
      }
    } finally {
      try { if (directory !== undefined) await rm(directory, { recursive: true, force: true }) }
      finally { release.release() }
    }
  }
}

export default OfficeToPdf
