/** Unit tests for the other-directory selection rule. */
import { describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { usableDirectories, within } from '../src/directories.ts'

describe('within', () => {
  it('accepts the root itself and children, and refuses siblings, parents, and escape spellings', () => {
    expect(within('/work', '/work')).toBe(true)
    expect(within('/work', '/work/inner/file')).toBe(true)
    expect(within('/work', '/worker')).toBe(false)
    expect(within('/work', '/work/../elsewhere')).toBe(false)
    expect(within('/work', '/other')).toBe(false)
    expect(within('/work', '/work/sub/../../outside')).toBe(false)
  })
})

describe('usableDirectories', () => {
  let base: string | undefined

  /** Path-preserving existence probe: a candidate counts as present only at its own spelling. */
  const inspect = async (path: string): Promise<string | undefined> => {
    try {
      const { stat } = await import('node:fs/promises')
      return (await stat(path)).isDirectory() ? path : undefined
    } catch { return undefined }
  }

  it('drops missing and relative candidates and directories inside a chosen one, and deduplicates repeats', async () => {
    base = await mkdtemp(join(tmpdir(), 'session-env-'))
    const other = join(base, 'other')
    const nested = join(base, 'other', 'nested')
    const gone = join(base, 'gone')
    await mkdir(other, { recursive: true })
    await mkdir(nested, { recursive: true })
    await mkdir(gone, { recursive: true })
    await rm(gone, { recursive: true })
    expect(await usableDirectories(inspect, undefined, [other, nested, gone, 'relative/path', other]))
      .toEqual([other])
    await rm(base, { recursive: true, force: true })
    base = undefined
  })

  it('drops a directory inside the main folder and keeps the unrelated ones', async () => {
    base = await mkdtemp(join(tmpdir(), 'session-env-'))
    const main = join(base, 'main')
    const inside = join(main, 'inside')
    const other = join(base, 'outside')
    await mkdir(inside, { recursive: true })
    await mkdir(other, { recursive: true })
    expect(await usableDirectories(inspect, main, [other, inside])).toEqual([other])
    await rm(base, { recursive: true, force: true })
    base = undefined
  })

  it('reports an empty list without candidates', async () => {
    expect(await usableDirectories(async () => undefined, undefined, [])).toEqual([])
  })
})
