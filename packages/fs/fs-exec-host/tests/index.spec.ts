/**
 * Behavior of the execution-host registry and its byte-range file view, over
 * the real local filesystem so the streaming windows and error codes are the
 * ones the transports produce.
 * @module
 */

import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { LocalFileSystem } from '@qilin-agent/fs-local'
import { ExecHostRegistry, ExecHostId, ExecHostUnknownError, unavailableMessage } from '../src/index.ts'
import type { ExecHostAccess } from '../src/types.ts'

const root = async (): Promise<string> => await mkdtemp(join(tmpdir(), 'qilin-fs-exec-host-'))

describe('ExecHostRegistry — declared hosts', () => {
  let dir = ''
  afterEach(async () => { if (dir !== '') await rm(dir, { recursive: true, force: true }); dir = '' })

  it('declares hosts with normalized absolute roots and lists them in order', async () => {
    dir = await root()
    const ctx = new Context()
    await ctx.plugin(LocalFileSystem, { cwd: dir })
    const registry = new ExecHostRegistry(ctx, { hosts: [
      { id: 'a', rootDir: join(dir, 'one') },
      { id: 'b', rootDir: join(dir, 'two') },
    ] })
    const listed = registry.list()
    expect(listed.map(host => host.id)).toEqual(['a', 'b'])
    expect(listed[0]?.rootDir).toBe(join(dir, 'one'))
  })

  it('refuses duplicate ids, relative roots, and NUL ids at load', async () => {
    dir = await root()
    expect(() => new ExecHostRegistry(new Context(), { hosts: [
      { id: 'a', rootDir: dir }, { id: 'a', rootDir: dir },
    ] })).toThrow(/two exec hosts/)
    expect(() => new ExecHostRegistry(new Context(), { hosts: [
      { id: 'a', rootDir: 'relative/path' },
    ] })).toThrow(/absolute rootDir/)
    expect(() => new ExecHostRegistry(new Context(), { hosts: [
      { id: 'a\u0000b', rootDir: dir },
    ] })).toThrow(/nonempty string/)
  })

  it('resolves an unattached host to the Host filesystem rooted at its declared root', async () => {
    dir = await root()
    const ctx = new Context()
    await ctx.plugin(LocalFileSystem, { cwd: dir })
    const registry = new ExecHostRegistry(ctx, { hosts: [{ id: 'a', rootDir: dir }] })
    const access = registry.resolve('a')
    expect(access.rootDir).toBe(dir)
    const target = await access.fs.resolve(dir)
    expect(access.fs.processPath(target)).toBe(await realpath(dir))
  })

  it('serves the attached filesystem view of an attached host', async () => {
    dir = await root()
    const workspace = join(dir, 'attached')
    await mkdir(workspace)
    const ctx = new Context()
    await ctx.plugin(LocalFileSystem, { cwd: dir })
    const registry = new ExecHostRegistry(ctx, { hosts: [{ id: 'a', rootDir: dir }] })
    const attached = new LocalFileSystem(new Context(), { cwd: workspace, diffBasisMaxBytes: 1024 * 1024 })
    const access: ExecHostAccess = { fs: attached, rootDir: workspace }
    registry.attach('a', access)
    expect(registry.resolve('a').rootDir).toBe(workspace)
  })

  it('refuses a resolve, attach, or bind naming an undeclared host', () => {
    const ctx = new Context()
    const registry = new ExecHostRegistry(ctx, { hosts: [] })
    expect(() => registry.resolve('ghost')).toThrow(ExecHostUnknownError)
    expect(() => { registry.attach('ghost', { fs: undefined as never, rootDir: '/' }) }).toThrow(ExecHostUnknownError)
    expect(() => { registry.bind(SessionKey('s'), 'ghost') }).toThrow(ExecHostUnknownError)
  })

  it('binds a live Session to a host, replaces the binding, and unbinds it', () => {
    const ctx = new Context()
    const registry = new ExecHostRegistry(ctx, { hosts: [{ id: 'a', rootDir: '/' }, { id: 'b', rootDir: '/' }] })
    const sessionId = SessionKey('s')
    registry.bind(sessionId, 'a')
    expect(registry.hostOf(sessionId)).toBe(ExecHostId('a'))
    registry.bind(sessionId, 'b')
    expect(registry.hostOf(sessionId)).toBe(ExecHostId('b'))
    registry.unbind(sessionId)
    expect(registry.hostOf(sessionId)).toBeUndefined()
  })

  it('normalizes an availability failure into one message and leaves other failures unnamed', async () => {
    dir = await root()
    const ctx = new Context()
    await ctx.plugin(LocalFileSystem, { cwd: dir })
    const registry = new ExecHostRegistry(ctx, { hosts: [{ id: 'a', rootDir: dir }] })
    const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:22'), { code: 'ECONNREFUSED' })
    expect(registry.unavailableMessage(refused)).toMatch(/unreachable/)
    const wrapped = new Error('wrapped', { cause: Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT' }) })
    expect(registry.unavailableMessage(wrapped)).toMatch(/unreachable/)
    expect(registry.unavailableMessage(new Error('no such file'))).toBeUndefined()
    expect(unavailableMessage(undefined)).toBeUndefined()
  })
})

describe('ExecHostRegistry.files — byte-range text streaming', () => {
  let dir = ''
  afterEach(async () => { if (dir !== '') await rm(dir, { recursive: true, force: true }); dir = '' })

  it('streams decoded text across windows smaller than the file', async () => {
    dir = await root()
    const ctx = new Context()
    await ctx.plugin(LocalFileSystem, { cwd: dir })
    const registry = new ExecHostRegistry(ctx, { hosts: [{ id: 'a', rootDir: dir }] })
    await writeFile(join(dir, 'text.txt'), 'abcdef'.repeat(20000), 'utf8')
    const target = await registry.resolve('a').fs.resolve(join(dir, 'text.txt'))
    const view = registry.files('a')
    const stream = await view.streamText(target)
    let text = ''
    for await (const chunk of stream) text += chunk
    expect(text).toBe('abcdef'.repeat(20000))
  })

  it('refuses a binary file and invalid UTF-8 as FS_NOT_TEXT', async () => {
    dir = await root()
    const ctx = new Context()
    await ctx.plugin(LocalFileSystem, { cwd: dir })
    const registry = new ExecHostRegistry(ctx, { hosts: [{ id: 'a', rootDir: dir }] })
    const fs = registry.resolve('a').fs
    await writeFile(join(dir, 'bin.dat'), Buffer.from([1, 0, 2, 3]))
    await writeFile(join(dir, 'bad.txt'), Buffer.from([0xc3, 0x28]))
    const view = registry.files('a')
    const binary = await view.streamText(await fs.resolve(join(dir, 'bin.dat')))
    await expect(async () => { for await (const c of binary) void c }).rejects.toMatchObject({ code: 'FS_NOT_TEXT' })
    const bad = await view.streamText(await fs.resolve(join(dir, 'bad.txt')))
    await expect(async () => { for await (const c of bad) void c }).rejects.toMatchObject({ code: 'FS_NOT_TEXT' })
  })

  it('contains by POSIX relative paths on remote spellings and passes byte windows through', async () => {
    dir = await root()
    const ctx = new Context()
    await ctx.plugin(LocalFileSystem, { cwd: dir })
    const registry = new ExecHostRegistry(ctx, { hosts: [{ id: 'a', rootDir: dir }] })
    const fs = registry.resolve('a').fs
    const view = registry.files('a')
    await mkdir(join(dir, 'kid'))
    const parent = await fs.resolve(dir)
    const child = await fs.resolve(join(dir, 'kid'))
    expect(view.contains(parent, child)).toBe(true)
    expect(view.contains(child, parent)).toBe(false)
    await writeFile(join(dir, 'bytes.bin'), Buffer.from([1, 2, 3, 4, 5]))
    const window = await view.readByteRange(await fs.resolve(join(dir, 'bytes.bin')), { offset: 1, length: 3 })
    expect([...window]).toEqual([2, 3, 4])
  })
})

/** A plain string cast to the branded SessionId, for registry-key tests that never touch a Session store. */
function SessionKey(id: string): import('@qilin-agent/session/types').SessionId {
  return id as import('@qilin-agent/session/types').SessionId
}
