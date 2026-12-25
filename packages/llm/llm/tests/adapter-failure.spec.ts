import { describe, expect, it } from 'vitest'
import { AttachmentError } from '@qilin-agent/attachment'
import { normalizeLlmFailure } from '../src/adapter-failure.ts'
import { LlmError, ProviderRequestId } from '../src/index.ts'
import { brandString } from '@qilin-agent/brand'
import type { ProviderTraceId } from '../src/brand.ts'

describe('adapter failure normalization', () => {
  it('keeps an attachment failure code instead of collapsing to UNKNOWN', () => {
    expect(normalizeLlmFailure(new AttachmentError('Image attachment is missing.', 'ATTACHMENT_NOT_FOUND')))
      .toEqual({ message: 'Image attachment is missing.', code: 'ATTACHMENT_NOT_FOUND' })
  })

  it('contains hostile non-Error coercion', () => {
    const thrown = { [Symbol.toPrimitive]: () => { throw new Error('coercion failed') } }
    expect(normalizeLlmFailure(thrown)).toEqual({ message: 'LLM adapter failed', code: 'UNKNOWN' })
  })

  it('normalizes empty primitive throws and data descriptors without values', () => {
    expect(normalizeLlmFailure('')).toEqual({ message: 'LLM adapter failed', code: 'UNKNOWN' })
    expect(normalizeLlmFailure(null)).toEqual({ message: 'null', code: 'UNKNOWN' })

    const error = new Error('provider failed')
    Object.defineProperty(error, 'failure', { get: () => ({ message: 'ignored', code: 'IGNORED' }) })
    Object.defineProperty(error, 'code', { get: () => 'IGNORED' })
    expect(normalizeLlmFailure(error)).toEqual({ message: 'provider failed', code: 'UNKNOWN' })

    const accessorCode = Object.assign(new Error('provider failed'), {
      failure: { message: 'provider failed', code: 'FOREIGN' },
    })
    Object.defineProperty(accessorCode, 'code', { get: () => 'FOREIGN' })
    expect(normalizeLlmFailure(accessorCode)).toEqual({ message: 'provider failed', code: 'UNKNOWN' })

    const primitiveFailure = Object.assign(new Error('provider failed'), {
      failure: null,
      code: 'FOREIGN',
    })
    expect(normalizeLlmFailure(primitiveFailure)).toEqual({ message: 'provider failed', code: 'UNKNOWN' })
  })

  it('contains hostile Error property reflection', () => {
    const withFailure = new Error('provider failed') as Error & { failure: unknown; code: string }
    withFailure.failure = { message: 'provider failed', code: 'FOREIGN' }
    withFailure.code = 'FOREIGN'
    const hostileCode = new Proxy(withFailure, {
      getOwnPropertyDescriptor(target, property) {
        if (property === 'code') throw new Error('code descriptor failed')
        return Reflect.getOwnPropertyDescriptor(target, property)
      },
    })
    expect(normalizeLlmFailure(hostileCode)).toEqual({ message: 'provider failed', code: 'UNKNOWN' })

    const hostileFailure = new Proxy(new Error('provider failed'), {
      getOwnPropertyDescriptor() { throw new Error('failure descriptor failed') },
    })
    expect(normalizeLlmFailure(hostileFailure)).toEqual({ message: 'provider failed', code: 'UNKNOWN' })
  })

  it('rejects malformed or accessor-backed failure snapshots', () => {
    const malformed = new Error('provider failed') as Error & { failure: unknown; code: string }
    malformed.failure = { message: 'provider failed', code: 'FOREIGN', requestId: '' }
    malformed.code = 'FOREIGN'
    expect(normalizeLlmFailure(malformed)).toEqual({ message: 'provider failed', code: 'UNKNOWN' })

    const accessorBacked = new Error('provider failed') as Error & { failure: unknown }
    accessorBacked.failure = Object.defineProperty({}, 'message', {
      get() { throw new Error('failure getter failed') },
    })
    expect(normalizeLlmFailure(accessorBacked)).toEqual({ message: 'provider failed', code: 'UNKNOWN' })
  })

  it('keeps a valid trace identifier beside the request identifier', () => {
    const error = new Error('provider failed') as Error & { failure: unknown; code: string }
    error.code = 'FOREIGN'
    error.failure = { message: 'provider failed', code: 'FOREIGN', requestId: 'req', traceId: 'trace' }
    expect(normalizeLlmFailure(error)).toMatchObject({ requestId: 'req', traceId: 'trace' })
    const blank = new Error('provider failed') as Error & { failure: unknown; code: string }
    blank.code = 'FOREIGN'
    blank.failure = { message: 'provider failed', code: 'FOREIGN', traceId: '' }
    // A rejected snapshot drops the carried facts entirely: the fallback neither keeps the
    // valid fields nor invents a code from the untrusted own property.
    const failure = normalizeLlmFailure(blank)
    expect(failure).toMatchObject({ message: 'provider failed', code: 'UNKNOWN' })
    expect(failure.traceId).toBeUndefined()
  })

  it('raises structured failure facts through LlmError.fromFailure', () => {
    const error = LlmError.fromFailure({ message: 'boom', code: 'SERVER', requestId: ProviderRequestId('r1'), traceId: brandString<ProviderTraceId>('t1') })
    expect(error.failure).toMatchObject({ message: 'boom', code: 'SERVER', requestId: 'r1', traceId: 't1' })
  })

  it('falls back when an Error message accessor throws', () => {
    const error = new Error('provider failed')
    Object.defineProperty(error, 'message', { get() { throw new Error('message getter failed') } })
    expect(normalizeLlmFailure(error)).toEqual({ message: 'LLM adapter failed', code: 'UNKNOWN' })
  })
})
