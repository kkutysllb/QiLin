/**
 * Session deletion through the JSONL backend: deletion reservations that
 * exclude every writer while readers continue, release without deletion,
 * removal of every stored generation, header identity checking, and residue
 * sweeping after an interrupted removal. Filesystem refusals are injected
 * through the module mock below.
 */

import { mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { SESSION_FORMAT_VERSION, SessionId } from '@qilin-agent/session'
import {
  SessionAlreadyExistsError, SessionAlreadyOwnedError, SessionPersistenceNotFoundError,
} from '@qilin-agent/session-persistence'
import { oneTurnLog } from '../../session-persistence/tests/contract.ts'
import JsonlSessionPersistence from '../src/index.ts'
import { DELETION_RESIDUE_INFIX, isDeletionResidue } from '../src/deletion.ts'
import { projectDir, sessionDir } from '../src/format.ts'

const refuse = vi.hoisted(() => ({
  /** Next rename of a session directory fails EBUSY. */
  rename: false,
  /** Removals of residue directories fail EACCES while set. */
  residueRemoval: false,
}))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  const fail = (code: string, syscall: string): never => {
    throw Object.assign(new Error(`${code}: injected ${syscall} refusal`), { code })
  }
  return {
    ...actual,
    rename: (async (from: string, to: string) => {
      if (refuse.rename) {
        refuse.rename = false
        fail('EBUSY', 'rename')
      }
      return actual.rename(from, to)
    }) as typeof actual.rename,
    rm: (async (path: string, options: Parameters<typeof actual.rm>[1]) => {
      if (refuse.residueRemoval && path.includes(DELETION_RESIDUE_INFIX)) {
        refuse.residueRemoval = false
        fail('EACCES', 'residue removal')
      }
      return actual.rm(path, options)
    }) as typeof actual.rm,
  }
})

const directories: string[] = []
const contexts: Context[] = []

/** Mount one backend over a fresh root and return the exposed persistence service. */
async function mounted(requested?: string) {
  const dir = requested ?? await mkdtemp(join(tmpdir(), 'qilin-jsonl-delete-'))
  directories.push(dir)
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(JsonlSessionPersistence, { root: dir, compression: 'none' })
  return { dir, persistence: ctx.sessionPersistence, context: ctx }
}

/** Store one header-only session through the normal create path. */
const PROJECT_CWD = '/tmp/qilin-jsonl-delete-project-a'

async function storeSession(dir: string, rawId: string, cwd = PROJECT_CWD): Promise<void> {
  const { persistence } = await mounted(dir)
  const handle = await persistence.create({
    version: SESSION_FORMAT_VERSION,
    id: SessionId(rawId),
    createdAt: 1000,
    isSeeded: false,
    cwd,
  })
  await handle.append(oneTurnLog())
  await handle.close()
}

beforeEach(() => {
  refuse.rename = false
  refuse.residueRemoval = false
})

afterEach(async () => {
  vi.restoreAllMocks()
  const results = await Promise.allSettled(contexts.map(ctx => ctx.fiber.dispose()))
  contexts.length = 0
  const swept = directories.splice(0)
  for (const dir of swept) await rm(dir, { recursive: true, force: true })
  const failures = results.flatMap((result): unknown[] => result.status === 'rejected' ? [result.reason] : [])
  if (failures.length > 0) throw new AggregateError(failures, 'deletion fixture cleanup failed')
})

describe('JsonlSessionPersistence deletion reservations', () => {
  it('reports deletion support', async () => {
    const { persistence } = await mounted()
    expect(persistence.capabilities()).toEqual({ delete: true })
  })

  it('refuses a reservation while any writer holds the session', async () => {
    const { dir, persistence } = await mounted()
    await storeSession(dir, 'delete-held-writer')
    const handle = await persistence.open(SessionId('delete-held-writer'), 'write')
    await expect(persistence.reserveDeletion(SessionId('delete-held-writer')))
      .rejects.toBeInstanceOf(SessionAlreadyOwnedError)
    await handle.close()
  })

  it('excludes every writer while reserved and keeps reads working', async () => {
    const { dir, persistence } = await mounted()
    await storeSession(dir, 'delete-excludes-writers')
    const reservation = await persistence.reserveDeletion(SessionId('delete-excludes-writers'))
    await expect(persistence.open(SessionId('delete-excludes-writers'), 'write'))
      .rejects.toBeInstanceOf(SessionAlreadyOwnedError)
    const reader = await persistence.open(SessionId('delete-excludes-writers'), 'read')
    expect(await persistence.stat(SessionId('delete-excludes-writers'))).toBeDefined()
    await reader.close()
    await expect(persistence.create({
      version: SESSION_FORMAT_VERSION, id: SessionId('delete-excludes-writers'), createdAt: 1000, isSeeded: false,
    })).rejects.toBeInstanceOf(SessionAlreadyExistsError)
    expect(await persistence.stat(SessionId('delete-excludes-writers'))).toBeDefined()
    await reservation.release()
    const writer = await persistence.open(SessionId('delete-excludes-writers'), 'write')
    await writer.close()
  })

  it('deletes every stored generation and forgets the session', async () => {
    const { dir, persistence, context } = await mounted()
    const id = SessionId('delete-removes-generations')
    await storeSession(dir, 'delete-removes-generations')
    // A second generation: opening the write handle rewrites the current log,
    // publishing a new generation beside the first.
    const writer = await persistence.open(id, 'write')
    await writer.close()
    const batches: (readonly SessionId[])[] = []
    context.on('session-persistence/flush', (ids) => { batches.push(ids) })
    persistence.drainFlushed()
    batches.length = 0
    const reservation = await persistence.reserveDeletion(id)
    await reservation.delete()
    // Derived indexes learn of the removal through the coalesced flush notification.
    persistence.drainFlushed()
    expect(batches).toEqual([[id]])
    expect(await persistence.stat(id)).toBeUndefined()
    const listed = await persistence.list()
    expect(listed.some(snapshot => snapshot.header.id === id)).toBe(false)
    await expect(persistence.open(id, 'read')).rejects.toBeInstanceOf(SessionPersistenceNotFoundError)
    // Nothing but removed directories remains: no residue survives the delete.
    for (const project of await readdir(dir)) {
      const entries = await readdir(join(dir, project))
      expect(entries.some(entry => isDeletionResidue(entry))).toBe(false)
    }
  })

  it('deletes a session with no stored history without touching storage', async () => {
    const { persistence } = await mounted()
    const reservation = await persistence.reserveDeletion(SessionId('delete-no-history'))
    await reservation.delete()
    expect(await persistence.stat(SessionId('delete-no-history'))).toBeUndefined()
  })

  it('keeps the session and the reservation when the rename fails', async () => {
    const { dir, persistence } = await mounted()
    await storeSession(dir, 'delete-rename-failure')
    const reservation = await persistence.reserveDeletion(SessionId('delete-rename-failure'))
    refuse.rename = true
    await expect(reservation.delete()).rejects.toMatchObject({ code: 'EBUSY' })
    expect(await persistence.stat(SessionId('delete-rename-failure'))).toBeDefined()
    // The reservation is still held: writers stay excluded until release.
    await expect(persistence.open(SessionId('delete-rename-failure'), 'write'))
      .rejects.toBeInstanceOf(SessionAlreadyOwnedError)
    await reservation.release()
    const writer = await persistence.open(SessionId('delete-rename-failure'), 'write')
    await writer.close()
  })

  it('refuses a reservation whose stored log names another session', async () => {
    const { dir, persistence } = await mounted()
    // The stored log lives under the requested id's directory but its header
    // names another session: directory lookup found it, the header rejects it.
    await storeSession(dir, 'delete-identity-stored')
    await rename(
      sessionDir(dir, PROJECT_CWD, SessionId('delete-identity-stored')),
      sessionDir(dir, PROJECT_CWD, SessionId('delete-identity')),
    )
    // The stored header names another session, so the reservation refuses
    // rather than deleting a directory that belongs to a different id.
    await expect(persistence.reserveDeletion(SessionId('delete-identity')))
      .rejects.toThrow(/header id "delete-identity-stored"/)
  })

  it('reports residue it cannot remove and removes it at a later listing', async () => {
    const { dir, persistence } = await mounted()
    const id = SessionId('delete-residue')
    await storeSession(dir, 'delete-residue')
    const reservation = await persistence.reserveDeletion(id)
    refuse.residueRemoval = true
    await reservation.delete()
    expect(await persistence.stat(id)).toBeUndefined()
    // A later listing sweeps the residue that the failed removal left behind.
    const second = await mounted(dir)
    await second.persistence.list()
    for (const project of await readdir(dir)) {
      const entries = await readdir(join(dir, project))
      expect(entries.every(entry => !isDeletionResidue(entry))).toBe(true)
    }
  })

  it('removes residue that a crash left after the rename', async () => {
    const { dir, persistence } = await mounted()
    await storeSession(dir, 'delete-crash-residue')
    const id = SessionId('delete-crash-residue')
    const sessionPath = sessionDir(dir, PROJECT_CWD, id)
    const residue = `${sessionPath}${DELETION_RESIDUE_INFIX}deadbeef`
    await rename(sessionPath, residue)
    expect(await persistence.stat(id)).toBeUndefined()
    await persistence.list()
    const entries = await readdir(projectDir(dir, PROJECT_CWD))
    expect(entries.some(entry => entry.includes(DELETION_RESIDUE_INFIX))).toBe(false)
  })
})
