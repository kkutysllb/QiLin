/** The change summary route and the changed-file and common-folder native opens over the Host-served summaries. */
import { mkdtemp, rm, writeFile, mkdir, realpath, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LocalFileSystem } from '@qilin-agent/fs-local'
import { WorkspaceFiles } from '@qilin-agent/api-workspace-files'
import { Context } from '@qilin-agent/kylin'
import { HostConnectionService } from '@qilin-agent/client-connection'
import type { BrowserAuth } from '@qilin-agent/client-connection/src/browser-auth.ts'
import { SessionId } from '@qilin-agent/session'
import { SessionQueryError } from '@qilin-agent/session-query'
import type { SessionEventReadRequest } from '@qilin-agent/session-query'
import type {
  WorkspaceChangedFile, WorkspaceChangesSummary, WorkspaceFileDiff, WorkspaceSessionChanges,
} from '@qilin-agent/workspace-changes/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerPresentOpen } from '../src/present-open.ts'
import {
  changedFileUrl, changesDiffUrl, changesSessionUrl, changesSummaryUrl, CHANGES_DIFF_PATH, CHANGES_OPEN_PATH,
  CHANGES_SESSION_PATH, CHANGED_FILES_PATH, isChangedFile, isChangesDiff, isChangesEvent, isChangesSession,
  isChangesSummary, isSessionChangedFile,
} from '../src/changes.ts'

const cleanups: Array<() => Promise<unknown>> = []
afterEach(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup()
  cleanups.length = 0
  vi.restoreAllMocks()
})

const changed = (path: string, display = path): WorkspaceChangedFile => ({ path, display, added: 1, deleted: 0 })

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'qilin-changes-open-'))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  const cwd = join(root, 'workspace')
  await mkdir(join(cwd, 'src', 'lib'), { recursive: true })
  await writeFile(join(cwd, 'src', 'lib', 'a.ts'), 'a')
  await writeFile(join(cwd, 'src', 'b.ts'), 'b')
  const outside = join(root, 'outside.txt')
  await writeFile(outside, 'outside')
  const data: WorkspaceChangesSummary = {
    turn: 1, cwd, total: 3, added: 3, deleted: 0, snapshot: { before: 'a'.repeat(40), after: 'b'.repeat(40) },
    files: [changed('src/lib/a.ts'), changed('src/b.ts'), changed(outside, '~/outside.txt')],
  }
  const ctx = new Context()
  cleanups.push(() => ctx.fiber.dispose())
  await ctx.plugin(LocalFileSystem, { cwd })
  ctx.provide('sandboxPolicy', { workspaceRoot: cwd } as never)
  await ctx.plugin({
    inject: ['fs', 'sandboxPolicy'],
    apply: (scope) => { new WorkspaceFiles(scope,
      {
        maxBytes: 1024, maxFileBytes: 1024, maxLines: 100, maxEntries: 100,
        maxSearchMatches: 100, maxSearchVisited: 100_000, searchExcludedDirectories: [],
      },
    ) },
  })
  // scopeOf resolves the addressed Session's authorized root from its header (live or stored).
  ctx.provide('sessionPersistence', { stat: async (id: SessionId) =>
    id === 'owner' ? { header: { id, cwd } } : undefined } as never)
  const readEvent = vi.fn(async (_request: SessionEventReadRequest) => {
    throw new SessionQueryError('missing', 'SESSION_QUERY_EVENT_NOT_FOUND')
  })
  ctx.provide('sessionQuery', { readEvent } as never)
  const summary = vi.fn((sessionId: SessionId, seq: number) => sessionId === 'owner' && seq === 9 ? data : undefined)
  const comparison: WorkspaceFileDiff = {
    kind: 'text', path: 'src/lib/a.ts', display: 'src/lib/a.ts', before: true, after: true, coarse: false,
    hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-a', '+b'] }],
  }
  const diff = vi.fn(async (sessionId: SessionId, seq: number, index: number, _signal: AbortSignal) =>
    sessionId === 'owner' && seq === 9 && index === 0 ? comparison : undefined)
  const folded: WorkspaceSessionChanges = {
    cwd, total: 2, added: 5, deleted: 1,
    files: [
      { path: 'src/lib/a.ts', display: 'src/lib/a.ts', added: 3, deleted: 1, turns: 2, lastTurn: 2, lastSeq: 11, lastIndex: 0 },
      { path: 'src/b.ts', display: 'src/b.ts', added: 2, deleted: 0, turns: 1, lastTurn: 2, lastSeq: 11, lastIndex: 1 },
    ],
  }
  const session = vi.fn((sessionId: SessionId) => sessionId === 'owner' ? folded : undefined)
  ctx.provide('workspaceChanges', { summary, diff, session })
  const opener = vi.fn(async (_request: { path: string; action?: 'reveal' }, _signal: AbortSignal) => ({ opened: true as const }))
  ctx.provide('sessionController', { openWorkspacePath: opener, workspaceDesktop: () => ({ name: 'desktop', available: true, fileManager: 'finder' }) } as never)
  const connection = new HostConnectionService(ctx, [], {} as BrowserAuth)
  await ctx.plugin({
    inject: ['connection', 'sessionQuery', 'sessionController', 'workspaceFiles', 'fs', 'sandboxPolicy', 'workspaceChanges'],
    apply: registerPresentOpen,
  })
  const handler = connection.createSharedFetchHandler('/api')
  const open = (query = '?sessionId=owner&seq=9&index=0') => handler.fetch(new Request(`http://localhost${CHANGES_OPEN_PATH}${query}`, { method: 'POST' }), connection.browserPeer)
  const read = (query = '?sessionId=owner&seq=9') => handler.fetch(new Request(`http://localhost${CHANGED_FILES_PATH}${query}`), connection.browserPeer)
  const compare = (query = '?sessionId=owner&seq=9&index=0') => handler.fetch(new Request(`http://localhost${CHANGES_DIFF_PATH}${query}`), connection.browserPeer)
  const fold = (query = '?sessionId=owner') => handler.fetch(new Request(`http://localhost${CHANGES_SESSION_PATH}${query}`), connection.browserPeer)
  return {
    browserPeer: connection.browserPeer, root, cwd, ctx, data, readEvent, open, read, compare, fold,
    comparison, diff, opener, outside, summary, session, folded,
  }
}

describe('change summary route', () => {
  it('serves the Host-held summary without its working directory, and 404 once it is gone', async () => {
    const { read, data, summary } = await fixture()
    expect(changesSummaryUrl(SessionId('owner'), 9)).toBe('api/changes.summary?sessionId=owner&seq=9')
    const response = await read()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    // The working directory and snapshot ids stay on the Host.
    expect(await response.json()).toEqual({ turn: 1, total: 3, added: 3, deleted: 0, files: data.files })
    expect((await read('?sessionId=owner&seq=8')).status).toBe(404)
    expect((await read('?sessionId=other&seq=9')).status).toBe(404)
    for (const bad of ['', '?seq=9', '?sessionId=owner', '?sessionId=owner&seq=x', '?sessionId=owner&seq=1.5']) {
      expect((await read(bad)).status).toBe(400)
    }
    expect(summary).toHaveBeenCalledTimes(3)
  })
})

describe('change session route', () => {
  it('serves the Session’s folded list without its working directory, and 404 once the recorder is gone', async () => {
    const { fold, session, folded } = await fixture()
    expect(changesSessionUrl(SessionId('owner'))).toBe('api/changes.session?sessionId=owner')
    const response = await fold()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    // The working directory stays on the Host; the list carries only what the page draws.
    expect(await response.json()).toEqual({ files: folded.files, total: 2, added: 5, deleted: 1 })
    expect((await fold('?sessionId=other')).status).toBe(404)
    for (const bad of ['', '?sessionId=']) expect((await fold(bad)).status).toBe(400)
    // Only the served and the refused Session reached the Host service.
    expect(session).toHaveBeenCalledTimes(2)
  })
})

describe('change comparison route', () => {
  it('serves the Host-computed comparison, 404 once it is gone, and 500 when the read fails', async () => {
    const { compare, comparison, diff } = await fixture()
    expect(changesDiffUrl(SessionId('owner'), 9, 0)).toBe('api/changes.diff?sessionId=owner&seq=9&index=0')
    const response = await compare()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual(comparison)
    expect(diff).toHaveBeenLastCalledWith('owner', 9, 0, expect.any(AbortSignal))
    expect((await compare('?sessionId=owner&seq=9&index=1')).status).toBe(404)
    expect((await compare('?sessionId=owner&seq=8&index=0')).status).toBe(404)
    expect((await compare('?sessionId=other&seq=9&index=0')).status).toBe(404)
    for (const bad of ['', '?seq=9&index=0', '?sessionId=owner&seq=9', '?sessionId=owner&seq=9&index=-1', '?sessionId=owner&seq=x&index=0']) {
      expect((await compare(bad)).status).toBe(400)
    }
    diff.mockRejectedValueOnce(new Error('/private/objects'))
    const failed = await compare()
    expect(failed.status).toBe(500)
    expect(await failed.text()).not.toContain('/private/objects')
  })

  it('validates served comparisons', () => {
    const text = { kind: 'text', path: 'a', display: 'a', before: true, after: false, coarse: true, hunks: [] }
    expect(isChangesDiff(text)).toBe(true)
    expect(isChangesDiff({ ...text, hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 0, lines: ['-x', ' y', '+z'] }] })).toBe(true)
    expect(isChangesDiff({ kind: 'binary', path: 'a', display: 'a' })).toBe(true)
    expect(isChangesDiff({ kind: 'oversized', path: 'a', display: 'a' })).toBe(true)
    expect(isChangesDiff({ kind: 'other', path: 'a', display: 'a' })).toBe(false)
    expect(isChangesDiff({ kind: 'binary', path: '', display: 'a' })).toBe(false)
    expect(isChangesDiff({ ...text, before: 'yes' })).toBe(false)
    expect(isChangesDiff({ ...text, hunks: [{ oldStart: -1, oldLines: 1, newStart: 1, newLines: 0, lines: [] }] })).toBe(false)
    expect(isChangesDiff({ ...text, hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 0, lines: ['x'] }] })).toBe(false)
    expect(isChangesDiff({ ...text, hunks: [null] })).toBe(false)
    expect(isChangesDiff(null)).toBe(false)
  })
})

describe('changed files native open route', () => {
  it('opens a listed file inside or outside the workspace with its verified Host path', async () => {
    const { cwd, open, opener, outside } = await fixture()
    expect(changedFileUrl(SessionId('owner'), 9, 0)).toBe('api/changes.open?sessionId=owner&seq=9&index=0')
    const response = await open()
    expect(response.status).toBe(204)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(opener).toHaveBeenLastCalledWith({ path: await realpath(join(cwd, 'src', 'lib', 'a.ts')) }, expect.any(AbortSignal))
    expect((await open('?sessionId=owner&seq=9&index=2')).status).toBe(204)
    expect(opener.mock.lastCall?.[0].path).toBe(await realpath(outside))
  })

  it.each(['', '?seq=9', '?sessionId=owner', '?sessionId=owner&seq=9', '?sessionId=owner&seq=9&index=-1', '?sessionId=owner&seq=9&index=1.5', '?sessionId=owner&seq=x'])(
    'rejects invalid coordinates before reading: %s', async (query) => {
      const { open, readEvent } = await fixture()
      expect((await open(query)).status).toBe(400)
      expect(readEvent).not.toHaveBeenCalled()
    })

  it('refuses unrelated Sessions, forgotten summaries, unknown indices, and missing files', async () => {
    const { open, readEvent, opener, cwd } = await fixture()
    expect((await open('?sessionId=other&seq=9&index=0')).status).toBe(404)
    expect((await open('?sessionId=owner&seq=8&index=0')).status).toBe(404)
    expect((await open('?sessionId=owner&seq=9&index=5')).status).toBe(404)
    expect(readEvent).not.toHaveBeenCalled()
    await unlink(join(cwd, 'src', 'lib', 'a.ts'))
    expect((await open()).status).toBe(404)
    expect(opener).not.toHaveBeenCalled()
  })

  it('refuses opening without a desktop or a verified Host mapping and reports launcher failures', async () => {
    const { ctx, open, opener } = await fixture()
    const desktop = vi.spyOn(ctx.sessionController, 'workspaceDesktop').mockReturnValue({ name: 'desktop', available: false, fileManager: null })
    expect((await open()).status).toBe(409)
    desktop.mockRestore()
    const mapping = vi.spyOn(ctx.fs, 'processPathFromHostPath').mockReturnValue(undefined)
    expect((await open()).status).toBe(422)
    mapping.mockRestore()
    opener.mockRejectedValueOnce(new Error('/private/host/path'))
    const failed = await open()
    expect(failed.status).toBe(500)
    expect(await failed.text()).not.toContain('/private/host/path')
    expect((await open()).status).toBe(204)
  })

  it('validates served summaries and logged announcements', () => {
    expect(isChangedFile({ path: 'a', display: 'a', added: 1, deleted: 2, binary: true })).toBe(true)
    expect(isChangedFile({ path: 'a', display: 'a', added: 1, deleted: 2, binary: false })).toBe(false)
    expect(isChangedFile({ path: 'a', display: 'a', added: 0, deleted: 0, oversized: true })).toBe(true)
    expect(isChangedFile({ path: 'a', display: 'a', added: 0, deleted: 0, oversized: 1 })).toBe(false)
    expect(isChangedFile({ path: '', display: 'a', added: 1, deleted: 2 })).toBe(false)
    expect(isChangedFile({ path: 'a', display: '', added: 1, deleted: 2 })).toBe(false)
    expect(isChangedFile({ path: 'a', display: 'a', added: 1.5, deleted: 2 })).toBe(false)
    expect(isChangedFile([])).toBe(false)
    expect(isChangesSummary({ turn: 1, total: 0, added: 0, deleted: 0, files: [] })).toBe(true)
    expect(isChangesSummary({ turn: 1, total: 1, added: 1, deleted: 0, files: [{ path: 'a', display: 'a', added: 1, deleted: 0 }] })).toBe(true)
    expect(isChangesSummary({ turn: '1', total: 0, added: 0, deleted: 0, files: [] })).toBe(false)
    expect(isChangesSummary({ turn: 0, total: 0, added: 0, deleted: 0, files: [] })).toBe(false)
    expect(isChangesSummary({ turn: 1, total: 1.5, added: 0, deleted: 0, files: [] })).toBe(false)
    expect(isChangesSummary({ turn: 1, total: 0, files: [] })).toBe(false)
    expect(isChangesSummary({ turn: 1, total: 0, added: 0, deleted: 'x', files: [] })).toBe(false)
    expect(isChangesSummary({ turn: 1, total: 1, added: 1, deleted: 0, files: [{ path: 'a' }] })).toBe(false)
    expect(isChangesSummary([])).toBe(false)
    expect(isChangesEvent({ turn: 1 })).toBe(true)
    expect(isChangesEvent({ turn: 1, extra: true })).toBe(true)
    expect(isChangesEvent({ turn: 0 })).toBe(false)
    expect(isChangesEvent({ turn: '1' })).toBe(false)
    expect(isChangesEvent(null)).toBe(false)
  })

  it('validates the Session change list and its folded records', () => {
    const folded = {
      path: '/work/app/src/app.ts', display: 'src/app.ts', added: 12, deleted: 3,
      turns: 2, lastTurn: 4, lastSeq: 9, lastIndex: 1,
    }
    expect(isSessionChangedFile(folded)).toBe(true)
    expect(isSessionChangedFile({ ...folded, binary: true })).toBe(true)
    expect(isSessionChangedFile({ ...folded, oversized: true })).toBe(true)
    expect(isSessionChangedFile({ ...folded, binary: false })).toBe(false)
    expect(isSessionChangedFile({ ...folded, oversized: 'yes' })).toBe(false)
    // A record must name a path and a display path, and its coordinates must be
    // whole non-negative numbers with at least one turn behind them.
    expect(isSessionChangedFile({ ...folded, path: 7 })).toBe(false)
    expect(isSessionChangedFile({ ...folded, path: '' })).toBe(false)
    expect(isSessionChangedFile({ ...folded, display: 7 })).toBe(false)
    expect(isSessionChangedFile({ ...folded, display: '' })).toBe(false)
    expect(isSessionChangedFile({ ...folded, added: -1 })).toBe(false)
    expect(isSessionChangedFile({ ...folded, deleted: 1.5 })).toBe(false)
    expect(isSessionChangedFile({ ...folded, turns: 0 })).toBe(false)
    expect(isSessionChangedFile({ ...folded, lastTurn: 0 })).toBe(false)
    expect(isSessionChangedFile({ ...folded, lastSeq: -2 })).toBe(false)
    expect(isSessionChangedFile({ ...folded, lastIndex: 0.5 })).toBe(false)
    expect(isSessionChangedFile([])).toBe(false)

    expect(isChangesSession({ total: 0, added: 0, deleted: 0, files: [] })).toBe(true)
    expect(isChangesSession({ total: 1, added: 12, deleted: 3, files: [folded] })).toBe(true)
    expect(isChangesSession({ total: '0', added: 0, deleted: 0, files: [] })).toBe(false)
    expect(isChangesSession({ total: 0, added: 0, deleted: 'x', files: [] })).toBe(false)
    expect(isChangesSession({ total: 0, added: 0, deleted: 0 })).toBe(false)
    expect(isChangesSession({ total: 2, added: 12, deleted: 3, files: [folded] })).toBe(false)
    expect(isChangesSession({ total: 1, added: 12, deleted: 3, files: [{ path: 'a' }] })).toBe(false)
    expect(isChangesSession(null)).toBe(false)
  })
})
