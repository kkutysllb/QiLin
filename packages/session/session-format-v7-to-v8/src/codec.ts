/** V8 framing reusing the released V7 physical rows and admission. */

import { SessionFormatError, isSessionFormatJsonObject } from '@qilin-agent/session-format'
import type { SessionFormatCodec, SessionFormatCurrentEncoder, SessionFormatHeader } from '@qilin-agent/session-format'
import { releasedV7SessionFormatCodec } from '@qilin-agent/session-format-v6-to-v7'
import { assertReleasedV8Header } from './validation.ts'

/** Origin values the released V8 writer published. */
const RELEASED_V8_ORIGINS = new Set(['subagent', 'side', 'rewind'])

/** The validated origin value of an untrusted V8 header record, or undefined. */
function releasedV8OriginOf(value: unknown): SessionFormatHeader['origin'] | undefined {
  if (!isSessionFormatJsonObject(value)) return undefined
  const origin = value['origin']
  return origin === undefined ? undefined : origin as SessionFormatHeader['origin']
}

function physicalV7Fields(value: unknown): SessionFormatHeader {
  if (!isSessionFormatJsonObject(value) || value['version'] !== 8) throw new SessionFormatError('expected format v8 physical header')
  const { origin, ...fields } = value
  if (origin !== undefined && !RELEASED_V8_ORIGINS.has(origin as string)) {
    throw new SessionFormatError('format v8 header origin must be "subagent", "side", or "rewind"')
  }
  // The released V7 decode admission predates the `side` and `rewind` origin
  // values, so the V8 edge carries the origin across the delegated framing itself.
  return { ...fields, version: 7 } as SessionFormatHeader
}

/**
 * V8 physical encoder and decoder reuse the released V7 row framing and
 * admission: V8 moves the writer version literal and the coding preset label,
 * so the packed rows keep their V7 framing. The released V8 `origin` union
 * travels beside the delegated framing because the released V7 admission is
 * narrower than what the V8 writer published.
 */
export const releasedV8SessionFormatCodec = Object.freeze({
  version: 8,
  decodeHeader(value: unknown) {
    const origin = releasedV8OriginOf(value)
    const decoded = releasedV7SessionFormatCodec.decodeHeader(physicalV7Fields(value))
    const header: SessionFormatHeader = { ...decoded, version: 8 }
    return origin === undefined ? header : { ...header, origin }
  },
  createDecoder(value: unknown, recovery) {
    const origin = releasedV8OriginOf(value)
    const decoder = releasedV7SessionFormatCodec.createDecoder(physicalV7Fields(value), recovery)
    return {
      ...decoder,
      header: origin === undefined ? { ...decoder.header, version: 8 } : { ...decoder.header, version: 8, origin },
      decodeRow(row, context) {
        decoder.decodeRow(row, { emitRun: context.emitRun.bind(context), emitEvent: context.emitEvent.bind(context) })
      },
    }
  },
  encodeHeader(header, inheritedEventCount) {
    assertReleasedV8Header(header)
    const { origin, ...fields } = header
    const encoded = releasedV7SessionFormatCodec.encodeHeader({ ...fields, version: 7 }, inheritedEventCount)
    return origin === undefined ? { ...encoded, version: 8 } : { ...encoded, version: 8, origin }
  },
  encodeEvent(event) {
    return releasedV7SessionFormatCodec.encodeEvent(event)
  },
} satisfies SessionFormatCodec & SessionFormatCurrentEncoder)
