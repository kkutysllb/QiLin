/** Unit tests for the followed-environment directory listing. */
import { describe, expect, it } from 'vitest'
import { otherDirectories } from '../src/follow.ts'

const registry = {
  environments: {
    get: (id: string) => id === 'env-1'
      ? { resources: [{ kind: 'dir', path: '/main' }, { kind: 'dir', path: '/a' }, { kind: 'dir', path: '/b' }] }
      : undefined,
  },
  resolveBySession: () => undefined,
} as never

describe('otherDirectories', () => {
  it('lists the other directories in environment order, without the Session main folder', () => {
    expect(otherDirectories(registry, 'env-1', '/main')).toEqual(['/a', '/b'])
  })

  it('keeps every directory when the header records none, and answers empty for an unknown environment or no registry', () => {
    expect(otherDirectories(registry, 'env-1', undefined)).toEqual(['/main', '/a', '/b'])
    expect(otherDirectories(registry, 'env-unknown', '/main')).toEqual([])
    expect(otherDirectories(undefined, 'env-1', '/main')).toEqual([])
  })
})
