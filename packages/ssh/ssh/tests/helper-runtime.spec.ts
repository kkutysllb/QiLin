/** Real helper dispatch over private in-memory transport, without changing the Harness process cwd. */
import { stat, symlink, writeFile } from 'node:fs/promises'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { SshFileSystem } from '@qilin-agent/fs-ssh'
import { LocalSandboxProvider } from '@qilin-agent/sandbox-local'
import { z } from 'zod'
import { createHelperHarness as helper } from './fixtures/helper.ts'
import { deleteResultSchema, moveResultSchema, targetSchema, writeResultSchema, editResultSchema, infoSchema, entriesSchema } from '../src/schemas.ts'


const policy = (workspaceRoot: string) => ({ mode: 'workspace-write', workspaceRoot })

describe.skipIf(process.platform === 'win32')('SSH helper runtime', () => {
  it('binds relative filesystem operations to the negotiated workspace without chdir', async () => {
    const before = process.cwd()
    const test = await helper(false)
    try {
      await expect(test.client.request('heartbeat', {}, z.null())).rejects.toThrow('not accepting')
      const facts = await test.hello()
      expect(facts.workspace).toBe(test.root)
      expect(process.cwd()).toBe(before)
      await expect(test.hello()).rejects.toThrow('already completed')
      await expect(test.client.request('unrecognized', {}, z.unknown())).rejects.toThrow('Unknown SSH helper operation')
      await test.client.request('heartbeat', {}, z.null())
      expect(await test.client.request('fs.resolve', { path: '.' }, targetSchema)).toMatchObject({ targetKey: test.root })
      await test.client.request('close', {}, z.null())
      await expect(test.client.request('fs.stat', {}, z.unknown())).rejects.toThrow('not accepting')
    } finally { await test.close() }
  })

  it('preserves guarded write/edit outcomes and filesystem error codes across RPC', async () => {
    const test = await helper()
    try {
      const target = await test.client.request('fs.resolve', { path: 'file.txt' }, targetSchema)
      const created = await test.client.request('fs.write', { target, content: 'first text', policy: policy(test.root), options: { createMode: 0o644, expected: { kind: 'createIfAbsent' } } }, writeResultSchema)
      expect(created).toMatchObject({ operation: 'create', before: null, after: 'first text' })
      await expect(test.client.request('fs.write', { target, content: 'stale', policy: policy(test.root), options: { createMode: 0o644, expected: { kind: 'replaceIfVersion', version: 'stale' } } }, writeResultSchema)).rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
      const updated = await test.client.request('fs.write', { target, content: 'second text', policy: policy(test.root), options: { createMode: 0o644, expected: { kind: 'replaceIfVersion', version: created.version } } }, writeResultSchema)
      const edited = await test.client.request('fs.edit', { target, edit: { oldString: 'second', newString: 'third', replaceAll: false }, expected: { version: updated.version }, policy: policy(test.root) }, editResultSchema)
      expect(edited.after).toBe('third text')
      await test.client.request('fs.edit', { target, edit: { oldString: 'third', newString: 'fourth', replaceAll: false }, policy: policy(test.root) }, editResultSchema)
      expect(await test.client.request('fs.readText', { target }, z.string())).toBe('fourth text')
      await expect(test.client.request('fs.write', { target, content: 'denied', options: { createMode: 0o644 }, policy: { mode: 'read-only', workspaceRoot: test.root } }, writeResultSchema)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    } finally { await test.close() }
  })

  it('reports malformed SSH write requests and invalid write options before creating files', async () => {
    const test = await helper()
    try {
      const target = await test.client.request('fs.resolve', { path: 'file.txt' }, targetSchema)
      const sandbox = policy(test.root)
      const write = { target, content: 'x', options: { createMode: 0o644 }, policy: sandbox }
      await expect(test.client.request('fs.write', { ...write, target: null }, writeResultSchema))
        .rejects.toMatchObject({ code: 'FS_IO_ERROR', message: 'cannot write: supply a valid SSH file target' })
      for (const [field, payload] of [
        ['root', { ...write, extra: 1 }],
        ['content', { ...write, content: 1 }],
        ['policy', { ...write, policy: null }],
        ['policy', { ...write, policy: null, options: {} }],
      ] as const) {
        await expect(test.client.request('fs.write', payload, writeResultSchema)).rejects.toMatchObject({
          code: 'FS_IO_ERROR', message: expect.stringContaining(`invalid SSH write request at ${field}`) as string,
        })
      }
      const invalidModes = [-1, 0.5, 0o1000, '644'].map(createMode => ({ createMode }))
      const invalidGuards = [
        null, { version: 'v' }, { kind: 'other' }, { kind: 'createIfAbsent', version: 'v' },
        { kind: 'replaceIfVersion' }, { kind: 'replaceIfVersion', version: 1 }, { kind: 'replaceIfVersion', version: 'v', extra: 0 },
      ].map(expected => ({ createMode: 0o600, expected }))
      for (const options of [undefined, null, {}, ...invalidModes, ...invalidGuards, { createMode: 0o644, kind: 'createIfAbsent' }]) {
        await expect(test.client.request('fs.write', { target, content: 'x', options, policy: sandbox }, writeResultSchema))
          .rejects.toMatchObject({ code: 'FS_INVALID_ARGUMENT', message: expect.stringContaining('0o000 through 0o777') as string })
      }
      await expect(stat(`${test.root}/file.txt`)).rejects.toMatchObject({ code: 'ENOENT' })
    } finally { await test.close() }
  })

  it('reports the same invalid remote policy as an I/O failure for writes and edits', async () => {
    const test = await helper()
    onTestFinished(test.close)
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    ctx.provide('ssh', test.connection)
    ctx.provide('sandboxPolicy', { resolve: () => policy('relative') })
    await ctx.use(SshFileSystem)
    const target = await ctx.fs.resolve('file.txt')
    const failure = { name: 'FsError', code: 'FS_IO_ERROR' }
    await expect(ctx.fs.writeText(target, 'x', { createMode: 0o644 })).rejects.toMatchObject(failure)
    await expect(ctx.fs.editText(target, { oldString: 'x', newString: 'y', replaceAll: false })).rejects.toMatchObject(failure)
    await expect(stat(`${test.root}/file.txt`)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('applies the remote text creation mode subject to the host umask', async () => {
    const test = await helper()
    try {
      const sandbox = policy(test.root)
      for (const createMode of [0o000, 0o600, 0o644, 0o777] as const) {
        const target = await test.client.request('fs.resolve', { path: `${createMode}.txt` }, targetSchema)
        await test.client.request('fs.write', { target, content: 'x', options: { createMode }, policy: sandbox }, writeResultSchema)
        const reference = `${test.root}/${createMode}.reference`
        await writeFile(reference, '', { mode: createMode })
        expect((await stat(`${test.root}/${createMode}.txt`)).mode & 0o777).toBe((await stat(reference)).mode & 0o777)
      }
    } finally { await test.close() }
  })

  it('performs remote removal, move, and directory creation under the call policy', async () => {
    const test = await helper()
    try {
      await writeFile(`${test.root}/a.txt`, 'first')
      const source = await test.client.request('fs.resolve', { path: 'a.txt' }, targetSchema)
      const destination = await test.client.request('fs.resolve', { path: 'b.txt' }, targetSchema)
      const directory = await test.client.request('fs.resolve', { path: 'dir' }, targetSchema)
      const removeResult = z.object({ directory: z.boolean() }).strict()
      const moveResult = z.object({ version: z.string().optional(), replaced: z.boolean() }).strict()
      expect(await test.client.request('fs.createDirectory', { target: directory, recursive: true, policy: policy(test.root) }, z.null())).toBeNull()
      expect(await test.client.request('fs.stat', { target: directory }, infoSchema)).toMatchObject({ type: 'directory' })
      expect(await test.client.request('fs.rename', { from: source, to: destination, overwrite: false, policy: policy(test.root) }, moveResult)).toMatchObject({ replaced: false })
      expect(await test.client.request('fs.stat', { target: source }, z.null())).toBeNull()
      expect(await test.client.request('fs.readText', { target: destination }, z.string())).toBe('first')
      expect(await test.client.request('fs.remove', { target: destination, recursive: false, policy: policy(test.root) }, removeResult)).toEqual({ directory: false })
      expect(await test.client.request('fs.remove', { target: directory, recursive: true, policy: policy(test.root) }, removeResult)).toEqual({ directory: true })
      await expect(test.client.request('fs.remove', { target: destination, recursive: false, policy: policy(test.root) }, z.unknown())).rejects.toMatchObject({ code: 'FS_NOT_FOUND' })
      await expect(test.client.request('fs.createDirectory', { target: directory, recursive: false, policy: { mode: 'read-only', workspaceRoot: test.root } }, z.unknown())).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    } finally { await test.close() }
  })

  it('patches, deletes, and moves files with independent guards under the call policy', async () => {
    const test = await helper()
    try {
      await writeFile(`${test.root}/a.txt`, 'old\n')
      const source = await test.client.request('fs.resolve', { path: 'a.txt' }, targetSchema)
      const hunks = [{ lineNumber: 3, oldLines: ['old'], newLines: ['patched'], isEndOfFile: false }]
      const patched = await test.client.request('fs.patch', { target: source, hunks, policy: policy(test.root) }, editResultSchema)
      expect(patched).toMatchObject({ before: 'old\n', after: 'patched\n' })
      expect(await test.client.request('fs.readText', { target: source }, z.string())).toBe('patched\n')
      const destination = await test.client.request('fs.resolve', { path: 'b.txt' }, targetSchema)
      expect(await test.client.request('fs.move', { source, destination, options: {}, policy: policy(test.root) }, moveResultSchema)).toMatchObject({ sourceDeleted: true, destination: { after: 'patched\n' }, sourceBefore: 'patched\n' })
      await expect(test.client.request('fs.readText', { target: source }, z.string())).rejects.toMatchObject({ code: 'FS_NOT_FOUND' })
      expect(await test.client.request('fs.delete', { target: destination, policy: policy(test.root) }, deleteResultSchema)).toEqual({ before: 'patched\n' })
      await expect(test.client.request('fs.delete', { target: destination, policy: policy(test.root) }, deleteResultSchema)).rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
      await expect(test.client.request('fs.patch', { target: destination, hunks, policy: { mode: 'read-only', workspaceRoot: test.root } }, editResultSchema)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    } finally { await test.close() }
  })

  it('carries move hunks and both independent version guards into the operation', async () => {
    const test = await helper()
    try {
      await writeFile(`${test.root}/a.txt`, 'old\n')
      const source = await test.client.request('fs.resolve', { path: 'a.txt' }, targetSchema)
      const destination = await test.client.request('fs.resolve', { path: 'b.txt' }, targetSchema)
      const hunks = [{ lineNumber: 1, oldLines: ['old'], newLines: ['new'], isEndOfFile: false }]
      // A move patch carries its own hunks plus guards for both ends; a stale
      // source version rejects before anything is written.
      await expect(test.client.request('fs.move', {
        source,
        destination,
        options: {
          hunks,
          expectedSource: { version: 'stale' },
          expectedDestination: { kind: 'replaceIfVersion', version: 'stale' },
        },
        policy: policy(test.root),
      }, moveResultSchema)).rejects.toThrow()
      // The guard rejected before either end of the move was written.
      await expect(test.client.request('fs.stat', { target: destination }, z.null())).resolves.toBeNull()
    } finally { await test.close() }
  })

  it('returns metadata, byte ranges and canonical symlink observations', async () => {
    const test = await helper()
    try {
      await writeFile(`${test.root}/bytes`, 'abcdef')
      await symlink(`${test.root}/bytes`, `${test.root}/link`)
      const target = await test.client.request('fs.resolve', { path: 'link', cwd: test.root }, targetSchema)
      expect(target.targetKey).toBe(`${test.root}/bytes`)
      expect(await test.client.request('fs.lstat', { path: 'link', cwd: test.root }, z.unknown())).toMatchObject({ type: 'symlink' })
      expect(await test.client.request('fs.lstat', { path: 'absent' }, z.null())).toBeNull()
      expect(await test.client.request('fs.stat', { target }, infoSchema)).toMatchObject({ type: 'file', size: 6 })
      const missing = await test.client.request('fs.resolve', { path: 'absent' }, targetSchema)
      expect(await test.client.request('fs.stat', { target: missing }, z.null())).toBeNull()
      expect(Buffer.from(await test.client.request('fs.readBytes', { target, maxBytes: 16 }, z.string()), 'base64').toString()).toBe('abcdef')
      expect(Buffer.from(await test.client.request('fs.readRange', { target, offset: 1, length: 3 }, z.string()), 'base64').toString()).toBe('bcd')
      const directory = await test.client.request('fs.resolve', { path: '.' }, targetSchema)
      expect((await test.client.request('fs.list', { target: directory }, entriesSchema)).map(entry => entry.name)).toContain('bytes')
      await expect(test.client.request('fs.readRange', { target, offset: -1, length: 3 }, z.string())).rejects.toThrow()
    } finally { await test.close() }
  })

  it('closes remote text iterators after completion and explicit early return', async () => {
    const test = await helper()
    try {
      await writeFile(`${test.root}/text`, 'streamed')
      const target = await test.client.request('fs.resolve', { path: 'text' }, targetSchema)
      const nextSchema = z.object({ done: z.boolean(), value: z.string() })
      const id = await test.client.request('fs.stream', { target }, z.string())
      expect(await test.client.request('fs.next', { id }, nextSchema)).toEqual({ done: false, value: 'streamed' })
      let next = await test.client.request('fs.next', { id }, nextSchema)
      while (!next.done) {
        expect(next.value).toBe('')
        next = await test.client.request('fs.next', { id }, nextSchema)
      }
      expect(next.value).toBe('')
      await expect(test.client.request('fs.next', { id }, nextSchema)).rejects.toThrow('Unknown SSH text stream')
      const early = await test.client.request('fs.stream', { target }, z.string())
      await test.client.request('fs.streamClose', { id: early }, z.null())
      await expect(test.client.request('fs.next', { id: early }, nextSchema)).rejects.toThrow('Unknown SSH text stream')
    } finally { await test.close() }
  })

  it('refuses unconfined sandbox requests and resolves executables in the helper world', async () => {
    const test = await helper()
    const confine = vi.spyOn(LocalSandboxProvider.prototype, 'confine').mockImplementation(async argv => ({
      argv: ['confined', ...argv], enforcement: 'full', denialSignatures: [], runnerFailureRules: [],
    }))
    try {
      await expect(test.client.request('sandbox', { argv: ['true'], policy: { mode: 'danger-full-access', workspaceRoot: test.root } }, z.unknown())).rejects.toThrow('does not need')
      expect(await test.client.request('executable', { command: process.execPath, env: { REMOVED: null } }, z.string())).toBe(process.execPath)
      expect(await test.client.request('executable', { command: process.execPath }, z.string())).toBe(process.execPath)
      expect(await test.client.request('terminal.environment', {}, z.unknown())).toMatchObject({ platform: 'posix' })
      await expect(test.client.request('executable', { command: `${test.root}/absent` }, z.string())).rejects.toMatchObject({ code: 'SUBPROCESS_EXECUTABLE_NOT_FOUND' })
      await expect(test.client.request('executable', { command: './relative' }, z.string())).rejects.toThrow('relative')
      const wrapped = await test.client.request('sandbox', { argv: ['true'], policy: policy(test.root) }, z.looseObject({ argv: z.array(z.string()), enforcement: z.enum(['full', 'partial']) }))
      expect(wrapped.argv).toEqual(['confined', 'true'])
      expect(confine).toHaveBeenCalledWith(['true'], policy(test.root), expect.any(AbortSignal))
    } finally { confine.mockRestore(); await test.close() }
  })
})
