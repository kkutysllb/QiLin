/** V9 framing reusing the released V8 physical rows and admission. */

import { SessionFormatError, isSessionFormatJsonObject } from '@qilin-agent/session-format'
import type { SessionFormatCodec, SessionFormatCurrentEncoder, SessionFormatHeader } from '@qilin-agent/session-format'
import { releasedV8SessionFormatCodec } from '@qilin-agent/session-format-v7-to-v8'
import { assertReleasedV9Header } from './validation.ts'

function physicalV8(value: unknown): SessionFormatHeader {
  if (!isSessionFormatJsonObject(value) || value['version'] !== 9) throw new SessionFormatError('expected format v9 physical header')
  return { ...value, version: 8 } as SessionFormatHeader
}

/**
 * V9 physical encoder and decoder reuse the released V8 row framing and
 * admission: V9 is the identity version successor for the already-released
 * rewind origin value, so the packed rows keep their V8 framing.
 */
export const releasedV9SessionFormatCodec = Object.freeze({
  version: 9,
  decodeHeader(value: unknown) {
    return { ...releasedV8SessionFormatCodec.decodeHeader(physicalV8(value)), version: 9 }
  },
  createDecoder(value: unknown, recovery) {
    const decoder = releasedV8SessionFormatCodec.createDecoder(physicalV8(value), recovery)
    return {
      ...decoder,
      header: { ...decoder.header, version: 9 },
      decodeRow(row, context) {
        decoder.decodeRow(row, { emitRun: context.emitRun.bind(context), emitEvent: context.emitEvent.bind(context) })
      },
    }
  },
  encodeHeader(header, inheritedEventCount) {
    assertReleasedV9Header(header)
    return { ...releasedV8SessionFormatCodec.encodeHeader({ ...header, version: 8 }, inheritedEventCount), version: 9 }
  },
  encodeEvent(event) {
    return releasedV8SessionFormatCodec.encodeEvent(event)
  },
} satisfies SessionFormatCodec & SessionFormatCurrentEncoder)
