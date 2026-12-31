# Office to PDF

English | [中文](office-to-pdf.zh.md)

The [document package family](../../packages/document/README.md) converts Office files to PDFs on the Node Host. Consumers authorize source reads and own presentation; the shared provider owns conversion, bounded admission, and transient PDF reuse. This subsystem creates no model-facing tool or Session event.

## Ownership

| Owner | Responsibility |
|---|---|
| [office-to-pdf](../../packages/document/office-to-pdf/README.md) | `ctx.officeToPdf`: shared LibreOffice conversion, bounded admission, and PDF caching |
| [Web bundle](../../packages/bundle/web-app/README.md) | One configurable conversion provider shared by Host consumers |
| [Office preview Client](../../packages/client/ui-sidebar-documentpreview/README.md#office-preview) | Office extension selection, PDF reuse, and missing-font notices |
| [Experimental Desktop Office preview](../../packages/experimental/client-ui-office-frame-forwarding/README.md) | `ctx.officePreview`: native read-only document sessions over Desktop frame forwarding |

## Requests and results

[`OfficeToPdfRequest`](../../packages/document/office-to-pdf/src/types.ts) contains an already-authorized source key/version, optional stat size, a deferred `read(signal, maxBytes)` callback, foreground/background priority, and a `OfficeExtension`: `doc`, `docx`, `xls`, `xlsx`, `ppt`, or `pptx`. `OfficeToPdf.convert(request, signal?)` returns one complete PDF result. Cancellation follows the caller and provider lifetimes; validation, output, and engine failures reject with a classified `OfficeToPdfError`.

`OfficeToPdfPriority` is `foreground` for requested preview/QA and `background` for speculation. `OfficeSourceKey` brands the caller-owned authorized source locator. `OfficeToPdfGeneration` brands a provider lifetime, and `OfficeToPdfKey` brands its content identity; neither opaque value is parsed by consumers.

| Result field | Meaning |
|---|---|
| `pdf` | Caller-owned `Uint8Array` containing the complete PDF |
| `missingFonts` | Requested document font families unavailable to this conversion |
| `cacheKey` | Opaque converter generation plus extension/source-content identity |
| `generation` | Provider lifetime; replacement invalidates cached PDF reuse |

The provider admits the deferred read before allocating source bytes, shares conversions by content identity, and removes its private scratch directory before returning. Returned PDF bytes remain valid after provider disposal. Source and PDF bytes do not enter Session storage. Consumers can use [Workspace Files](../../packages/api/workspace-files/README.md) for authorized bounded reads.

## Preview reads

`RenderedDocumentBytes` extends the workspace byte response with `missingFonts` and `generation`; the original source identity accompanies the converted PDF.

The `officeToPdf.render` Remote method checks source authorization and versions through the Session's [Workspace Files](../../packages/api/workspace-files/README.md) service. After conversion admission, `fs.readBytes` supplies raw input within the reserved byte capacity; Office input limits govern this read. The response carries base64 PDF bytes with the source absolute path and freshness version. Source access failures pass through; size and engine failures expose a classified reason without diagnostics. Conversion does not activate an Agent or append events.

The `api/remotes` assembly mounts the conversion service's generated Remote descriptor. The shared Document Preview package registers Office formats with complete-byte loading and its existing PDF.js Worker. Each preview read rechecks renderer generation, source authorization, and version before sharing an in-flight conversion or cached PDF. Connection resets and plugin disposal cancel requests and clear cached bytes. Missing services show localized configuration guidance.

## Engine selection and limits

The external [`@deepseek-ai/libreoffice-kit`](https://github.com/deepseek-harness/libreoffice-kit) Node API selects its precompiled engines. The kit has an independent version and release workflow, defined by the [release ownership decision](../../.agents/notes/implemented/architecture/2026-09-14-independent-libreoffice-kit.md). Application builds install the published npm packages. Application packaging requires the target’s declared native engine, or Node WASM when the kit declares no native engine for that target. The [platform engine decision](../../.agents/notes/implemented/architecture/2026-09-15-platform-office-engines.md) defines installation and packaging. Invalid metadata, missing required assets, and conversion errors reject without switching engines. Conversion uses disk input and output paths on the Host, with no browser conversion engine or font RPC.

The [Host provider configuration](../../packages/document/office-to-pdf/README.md#use-this-package) owns concurrency, deadlines, input/output limits, archive limits, image resolution, and font access. Native/WASM implementation and asset distribution belong to the kit workspace. System LibreOffice discovery, runtime engine downloads, persistent PDF caching, and model-facing rendering are outside this provider.

## Interactive editor sessions

`OfficeToPdf.openDocument(request)` opens one interactive native DOCX, XLSX, or PPTX document directly through the provider's Kit installation, without the conversion queue or cache; the caller owns the returned editor document and closes it. `discoverRuntime()` reports whether the installed Kit offers native preview, so callers can pick the interactive path only on a capable Host. Kit and its editor entry load lazily and per provider lifetime; a missing or unloadable Kit rejects as an `unavailable` `OfficeToPdfError` without changing converter behavior. The [experimental Desktop Office preview](../../packages/experimental/client-ui-office-frame-forwarding/README.md) is the only consumer and renders through the Desktop frame-forwarding transport.

<!-- BEGIN GENERATED kylin-surface (gen-kylin-catalog.ts) — do not edit between markers -->

<a id="kylin-surface"></a>

## Cordis API

Generated from source by `scripts/gen-kylin-catalog.ts` (verified fresh by `pnpm run verify-kylin-catalog` in doc-sync; regenerate with `pnpm run gen-kylin-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../kylin-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [kylin-api/inherited.md](../kylin-api/inherited.md).

<a id="ctxofficetopdf--officetopdf"></a>

### `ctx.officeToPdf` — `OfficeToPdf`

A provider lifetime owns all converters, queued calls, and temporary files.

```ts cordis-catalog
/**
 * Convert an authorized Office source into another format and keep the result in the provider's output store.
 * @param request - authorized source, target format, and optional worksheet name.
 * @param owner - opaque owner identity of the stored file, such as a Session id.
 * @param name - file name the consumer sees; only its final path component is used.
 * @param signal - caller cancellation; provider disposal also stops active work.
 * @returns the stored file's absolute path, its size, and the fonts the engine substituted.
 * @throws {OfficeToPdfError} Invalid input, unusable output, or engine failure.
 */
async convertTo( request: OfficeConvertRequest, owner: string, name: string, signal?: AbortSignal, ): Promise<OfficeFileResult>

/**
 * Recalculate an authorized workbook and keep the result in the provider's output store.
 * @param request - authorized source and target workbook format.
 * @param owner - opaque owner identity of the stored file, such as a Session id.
 * @param name - file name the consumer sees; only its final path component is used.
 * @param signal - caller cancellation; provider disposal also stops active work.
 * @returns the stored file's absolute path, its size, and the fonts the engine substituted.
 * @throws {OfficeToPdfError} Invalid input, unusable output, or engine failure.
 */
async recalculate( request: OfficeRecalculateRequest, owner: string, name: string, signal?: AbortSignal, ): Promise<OfficeFileResult>

/**
 * Render an authorized Office or PDF source to images.
 * @param request - authorized source, page and worksheet selection, and image bounds.
 * @param signal - caller cancellation; provider disposal also stops active work.
 * @returns the rendered images, the page count, the raster resolution, and the fonts the engine substituted.
 * @throws {OfficeToPdfError} Invalid input, an unreadable source, or an output beyond the request's bounds.
 */
renderImages(request: OfficeImagesRequest, signal?: AbortSignal): Promise<OfficeImagesResult>

/**
 * Inspect installed LibreOffice Kit runtime metadata without starting an engine.
 * @returns Runtime metadata when Kit and an engine are available; `undefined` when the provider is disposed,
 * Kit is missing or unloadable, or Kit reports its runtime unavailable (each distinct failure is logged once).
 * @throws Unexpected discovery or non-`unavailable` Kit errors.
 */
async discoverRuntime(): Promise<RuntimeInfo | undefined>

/**
 * Open an interactive native Office document through the provider's Kit installation without using the conversion
 * queue or cache. The caller owns the returned document and must call `close()` when finished.
 * @param request - Document bytes, format, rendering backend, cancellation signal, progress callback, and optional
 * per-document limit overrides applied on top of this provider's configured Kit font and archive settings.
 * @returns Caller-owned interactive editor document.
 * @throws {OfficeToPdfError} `unavailable` when the provider is disposed or Kit cannot be loaded; cancellation
 * rejects with its signal reason; engine opening failures propagate from Kit.
 */
async openDocument(request: OfficeEditorRequest): Promise<EditorDocument>

/**
 * Delete every stored file of one owner.
 * @param owner - owner whose files are released.
 * @returns completion after deletion settles.
 */
releaseOutputs(owner: string): Promise<void>

/**
 * Convert Office bytes without modifying the source or writing Session events.
 * @param request - authorized metadata and deferred bounded source read.
 * @param signal - caller cancellation; provider disposal also stops active work.
 * @returns caller-owned PDF bytes after conversion and scratch cleanup settle; canceled readers reject independently.
 * @throws {OfficeToPdfError} Invalid input, unusable output, or engine failure; cancellation rejects with its reason.
 */
convert(request: OfficeToPdfRequest, signal?: AbortSignal): Promise<OfficeToPdfResult>

/**
 * Read and convert one Office file using the Session's authorized execution-host roots.
 * Remote authorization and the admitted source read each have a timeout independent of conversion.
 * @param workspaceFileScope - authorized Session roots resolved at the lookup gate.
 * @param location - target host and absolute Office path.
 * @param priority - foreground preview or speculative background work.
 * @param signal - Remote cancellation; disposal also cancels outstanding reads and conversions.
 * @returns complete base64 PDF with original source identity and missing font families.
 */
@Remote async render( workspaceFileScope: WorkspaceFileScope, location: WorkspaceLocation, priority: OfficeToPdfPriority, signal: AbortSignal, ): Promise<RenderedDocumentBytes>

/**
 * Read the current rendering generation before reusing a Client PDF.
 * @param signal - Remote caller cancellation.
 * @returns provider lifetime, replaced with rendering, font, or engine configuration.
 */
@Remote('generation') getGeneration(signal: AbortSignal): OfficeToPdfGeneration
```

Source: [`packages/document/office-to-pdf/src/index.ts`](../../packages/document/office-to-pdf/src/index.ts)
<!-- END GENERATED kylin-surface -->
