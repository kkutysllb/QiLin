/** `errorMessage` renders thrown values as total, readable text. @module */
import { describe, expect, it } from 'vitest'
import { errorMessage, HarnessError } from '../src/index.ts'

describe('errorMessage', () => {
  it('uses an Error message', () => {
    expect(errorMessage(new HarnessError('boom', 'X'))).toBe('boom')
  })

  it('uses a string message from a non-Error object', () => {
    expect(errorMessage({ message: 'reason' })).toBe('reason')
  })

  it('renders objects as JSON and primitives by coercion', () => {
    expect(errorMessage({ code: 'aborted', seq: 3 })).toBe('{"code":"aborted","seq":3}')
    expect(errorMessage(7)).toBe('7')
    expect(errorMessage(null)).toBe('null')
  })

  it('labels values without JSON text', () => {
    expect(errorMessage({ toJSON: undefined })).toBe('{}')
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(errorMessage(cyclic)).toBe('<unrepresentable thrown value>')
  })

  it('stays total for hostile thrown values', () => {
    const hostile = { get message(): string { throw new Error('trap') } }
    expect(errorMessage(hostile)).toBe('<unprintable thrown value>')
    expect(errorMessage(Symbol('s'))).not.toBe('')
  })
})
