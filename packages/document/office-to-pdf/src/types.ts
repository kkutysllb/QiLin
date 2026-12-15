/** Authorized Office input and the outputs the shared Host converter produces. */
import type { WorkspaceFileBytes } from '@qilin-agent/api-workspace-files/types'
import type {} from '@qilin-agent/typert-protocol'
import type { OfficeSourceKey, OfficeToPdfGeneration, OfficeToPdfKey } from './identity.ts'
export type { OfficeSourceKey, OfficeToPdfGeneration, OfficeToPdfKey } from './identity.ts'

/** Binary Office and Office Open XML formats supported by Office-to-PDF conversion. */
export type OfficeExtension = 'doc' | 'docx' | 'xls' | 'xlsx' | 'ppt' | 'pptx'

/** Office document formats the shared converter reads, including OpenDocument formats. */
export type OfficeDocumentExtension = 'doc' | 'docx' | 'odt' | 'xls' | 'xlsx' | 'ods' | 'ppt' | 'pptx' | 'odp'

/** Workbook formats a recalculation reads. */
export type OfficeWorkbookExtension = 'xls' | 'xlsx' | 'ods'

/** Formats the shared converter renders to images. */
export type OfficeImageInputExtension = OfficeDocumentExtension | 'pdf'

/** Formats a conversion writes. */
export type OfficeConversionFormat = 'pdf' | 'docx' | 'odt' | 'txt' | 'xlsx' | 'ods' | 'csv' | 'pptx' | 'odp'

/** Formats a recalculated workbook is written in. */
export type OfficeRecalculationFormat = 'xlsx' | 'ods'

/** Foreground previews and explicit QA precede speculative background conversion. */
export type OfficeToPdfPriority = 'foreground' | 'background'

/**
 * Authorized source metadata and the deferred bounded read that supplies its bytes. The caller authorizes the source
 * before the request is built; the provider reads the bytes only after it admits the request.
 */
export interface OfficeSource {
  readonly key: OfficeSourceKey
  readonly version: string
  /** Authorized stat size; omission reserves the provider's entire input limit. */
  readonly bytes?: number
  /**
   * Read only after provider admission; do not capture already-buffered input in queued production requests.
   * @param signal - shared operation lifetime, independent of an individual reader.
   * @param maxBytes - reserved source capacity; read at most this plus one overflow sentinel byte.
   * @returns owned bytes and the actual read version; a changed version rejects the operation.
   */
  read(signal: AbortSignal, maxBytes: number): Promise<{ readonly bytes: Uint8Array; readonly version: string }>
}

/** Source authorization and metadata lookup must finish before submitting a request. */
export interface OfficeToPdfRequest {
  readonly extension: OfficeExtension
  readonly priority: OfficeToPdfPriority
  readonly source: OfficeSource
}

/** Successful conversion; failed and interrupted conversions reject instead. */
export interface OfficeToPdfResult {
  /** Caller-owned complete PDF, valid after provider disposal. */
  readonly pdf: Uint8Array
  /** Requested OOXML font families unavailable to this conversion; binary Office formats return an empty list. */
  readonly missingFonts: string[]
  readonly cacheKey: OfficeToPdfKey
  readonly generation: OfficeToPdfGeneration
}

/** One conversion or recalculation of an authorized source. */
export interface OfficeFileRequest {
  /** Format of the source file. */
  readonly extension: OfficeDocumentExtension | OfficeWorkbookExtension
  /** Authorized source metadata and its deferred bounded read. */
  readonly source: OfficeSource
}

/** One conversion of an authorized source into another format. */
export interface OfficeConvertRequest extends OfficeFileRequest {
  /** Format the converted file is written in. */
  readonly format: OfficeConversionFormat
  /** Exact worksheet name; required for CSV export from a workbook with several sheets. */
  readonly sheet?: string
}

/** One recalculation of an authorized workbook. */
export interface OfficeRecalculateRequest extends OfficeFileRequest {
  /** Format the recalculated workbook is written in. */
  readonly format: OfficeRecalculationFormat
}

/** A converted or recalculated file kept in the provider's private output store. */
export interface OfficeFileResult {
  /** Absolute path of the stored file in the harness host filesystem. */
  readonly path: string
  /** Size of the stored file in bytes. */
  readonly bytes: number
  /** Requested OOXML font families unavailable to the operation. */
  readonly missingFonts: string[]
}

/** One rendering of an authorized source to images. */
export interface OfficeImagesRequest {
  /** Format of the source file. */
  readonly extension: OfficeImageInputExtension
  /** Authorized source metadata and its deferred bounded read. */
  readonly source: OfficeSource
  /** Distinct one-based pages or slides; omission renders every page. */
  readonly pages?: readonly number[]
  /** Exact worksheet name; omission renders every visible worksheet. */
  readonly sheet?: string
  /** A1 rectangle; requires `sheet`. */
  readonly range?: string
  /** Raster resolution in DPI. */
  readonly dpi?: number
  /** Maximum images one rendering returns, including worksheet fragments. */
  readonly maxImages: number
  /** Maximum pixels of each image. */
  readonly maxPixels: number
  /** Maximum width and height of each image in pixels. */
  readonly maxDimension: number
  /** Maximum bytes across all images of one rendering. */
  readonly maxBytes: number
}

/** One rendered image and the document location it shows. */
export interface OfficeRenderedImage {
  /** Complete PNG bytes of the image. */
  readonly png: Uint8Array
  /** One-based page or slide; absent for worksheet areas. */
  readonly page?: number
  /** Worksheet of a worksheet area. */
  readonly sheet?: string
  /** A1 rectangle of a worksheet area. */
  readonly range?: string
  /** Width of the image in pixels. */
  readonly width: number
  /** Height of the image in pixels. */
  readonly height: number
}

/** The images one rendering produced. */
export interface OfficeImagesResult {
  /** Rendered images in document order. */
  readonly images: readonly OfficeRenderedImage[]
  /** Total physical pages or slides, or visible worksheets. */
  readonly pageCount: number
  /** Raster resolution the images were produced at. */
  readonly dpi: number
  /** Requested OOXML font families unavailable to the rendering. */
  readonly missingFonts: string[]
  /** Raster engine the provider used; PDF sources raster through PDFium. */
  readonly renderer: 'libreoffice' | 'pdfium'
}

/** Failures a conversion consumer can present without exposing engine diagnostics. */
export type OfficeToPdfErrorCode =
  | 'input-too-large' | 'output-too-large' | 'invalid-document' | 'unsupported-format'
  | 'invalid-output' | 'timeout' | 'unavailable' | 'failed' | 'busy' | 'source-changed'

/** PDF content carries the original Office file's absolute path and version. */
export interface RenderedDocumentBytes extends WorkspaceFileBytes {
  readonly missingFonts: string[]
  readonly generation: OfficeToPdfGeneration
}

declare module '@qilin-agent/typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** The source was authorized, but its conversion failed. */
    'document-render/failed': { readonly reason: OfficeToPdfErrorCode }
  }
}
