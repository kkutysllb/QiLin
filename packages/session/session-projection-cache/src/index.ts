/**
 * Persisted projection cache (`ctx.sessionProjectionCache`): durable
 * checkpoints of every projection unit's state, one record per session on
 * the `session_projcache` domain (`per-record` layout — the shipped json
 * backend stores one document per session under its root). Reads and writes
 * share ONE coherent state: the domain's in-memory tables serve every read
 * synchronously, and each write lands on the domain's write chain (durability
 * first, then memory), so a read can never observe a disk write the memory
 * has not applied, or a memory value the disk does not hold. The cache is a
 * fold shortcut, never an authority: a row
 * is possibly stale (its `seq` says how stale) but never wrong, so every
 * write path is fail-soft (a lost write costs a longer tail replay on the
 * next cold read) and a `ver` mismatch discards the row instead of migrating
 * it. Design authority: the session-projection RFC
 * (.agents/notes/proposed/architecture/2026-07-27-session-projection-and-command-log.md).
 * @module @qilin-agent/session-projection-cache
 */

import { Context, Service } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import { snapshotJsonValue } from '@qilin-agent/util-values'
import { SessionLogOffset } from '@qilin-agent/session'
import type {
  Session,
  SessionEvent,
  SessionHeader,
  SessionId,
} from '@qilin-agent/session'
import type {
  ProjectionCheckpoint,
  ProjectionSnapshot,
  SessionProjectionMap,
} from '@qilin-agent/session-projection'
import type { KvTable } from '@qilin-agent/storage-domain'
import { projectionCacheDomainSpec } from './spec.ts'
import type { CheckpointIdentity, CheckpointRecord } from './spec.ts'

/**
 * The identity a Session header alone witnesses: the format generation the
 * fold must have run under and the fields that distinguish one lifecycle
 * stored under a session id. The read-only listing face matches exactly this.
 */
type LifecycleIdentity = Omit<CurrentCheckpointIdentity, 'inheritedEventCount'>

/**
 * Complete identity written by the current cache generation: the lifecycle
 * identity plus the exact inherited cut, which only a caller holding the
 * Session or its body knows. The fold face (hydration, checkpoint writes)
 * matches this.
 */
type CurrentCheckpointIdentity = CheckpointIdentity & {
  formatVersion: number
  isSeeded: boolean
  inheritedEventCount: SessionLogOffset
}

const PREDECESSOR_TITLE_KEY = 'title' as Extract<keyof SessionProjectionMap, string>

export { checkpointIdentity, checkpointRecord, projectionCacheDomainSpec } from './spec.ts'
export type { CheckpointIdentity, CheckpointRecord } from './spec.ts'

declare module '@qilin-agent/kylin' {
  interface Context {
    sessionProjectionCache: SessionProjectionCache
  }
}

/**
 * Plugin config. Both throttle triggers are deployment choices with no
 * universally correct value, so the composition states them explicitly
 * (cordis.yml); the three mandatory write points (session creation,
 * `turn/end`, and session disposal) are policy, not tunables, and always
 * fire.
 */
export interface Config {
  /** Committed events per session that force a durable checkpoint write between mandatory points. */
  writeEveryEvents: number
  /** Longest time (milliseconds) a dirty checkpoint may stay unwritten between mandatory points. */
  writeIntervalMs: number
  /**
   * Session records the cache retains, oldest `createdAt` evicted first.
   * Absent keeps every record. A cache record is derived data, so an evicted
   * session simply refolds from its log on the next cold read.
   */
  maxRecords?: number
  /**
   * Largest serialized checkpoint one session may store, in UTF-8 bytes.
   * Absent keeps every unit. The largest unit rows are dropped first: a
   * dropped unit refolds from the log on the next restore, and the record
   * keeps every unit that fits.
   */
  maxRecordBytes?: number
}

export const Config: z<Config> = z.object({
  writeEveryEvents: z.natural().min(1).required(),
  writeIntervalMs: z.natural().min(1).required(),
  maxRecords: z.natural().min(1),
  maxRecordBytes: z.natural().min(1),
})

/** Options of {@link SessionProjectionCache.cachedSnapshot}. */
export interface CachedSnapshotOptions {
  /**
   * Whether the stored record's Session format version must equal the header's.
   * `false` accepts only a record written under an earlier Session format and
   * rejects one written under the header's format; a caller that wants either
   * reads with `true` first and falls back to `false`. `false` does not skip the
   * check: it inverts it, and the caller then names the keys whose meaning it
   * trusts across the format edge, since an omitted selection serves every
   * version- and schema-matching row of the record.
   * @default true
   */
  readonly checkSchemaVersion?: boolean
}

/** Per-session write-behind bookkeeping (live sessions only; dropped at retire). */
interface DirtyState {
  /** Committed events since the last durable write. */
  pending: number
  /** Interval trigger armed at the first dirty event after a clean write. */
  timer: ReturnType<typeof setTimeout> | undefined
}

/**
 * The persisted projection cache service. Opens the `session_projcache`
 * domain at init, checkpoints live sessions on a throttled write-behind
 * (count/interval triggers from {@link Config}) plus three mandatory points —
 * session creation, `turn/end`, and session disposal (the live-to-cold
 * moment) — and serves the
 * cached rows for a session header. Every durable write is fail-soft:
 * failures log a warning and the cache self-heals on the next write.
 */
export class SessionProjectionCache extends Service {
  static inject = ['storageDomain', 'sessionProjections', 'sessions']

  static Config: z<Config> = Config

  private table?: KvTable<SessionId, CheckpointRecord>
  private readonly dirty = new Map<Session, DirtyState>()

  constructor(ctx: Context, public config: Config) {
    super(ctx, 'sessionProjectionCache')
  }

  /** Open the domain and install the write-behind listeners. */
  protected async [Service.init](): Promise<void> {
    // Retention is a deployment choice, so it joins the declared spec at open
    // instead of living in the shared declaration: the medium then loads at
    // most `maxRecords` records and drops the rest before memory holds them.
    const maxRecords = this.config.maxRecords
    const domain = await this.ctx.storageDomain.open(maxRecords === undefined
      ? projectionCacheDomainSpec
      : { ...projectionCacheDomainSpec, retention: { maxRecords } })
    this.ctx.effect(() => () => domain.close(), 'sessionProjectionCache.domainClose')
    this.table = domain.table('sessions')
    this.installWritePath()
    await this.maintain('startup')
  }

  /**
   * The stored record for one session, accepted only when its bound log
   * identity matches `expected`. A session id names a slot, not a lifecycle:
   * a recreated id or a persistence store swapped under a surviving cache
   * must not let an old record seed state folded from an unrelated log.
   * Synchronous from the domain's in-memory state — the same state every
   * write mutated, so a read can never go around the write chain to the
   * medium.
   * @param id - the session whose record is read.
   * @param expected - the log identity the caller holds (live or stored header).
   * @returns the identity-matching record, or `undefined` (absent or unrelated).
   */
  private recordFor(id: SessionId, expected: CurrentCheckpointIdentity): CheckpointRecord | undefined {
    const record = this.requireTable().get(id)
    if (record === undefined) return undefined
    return identityMatches(record.identity, expected) ? record : undefined
  }

  /**
   * The zero-I/O listing read: whole values viewed straight from the stored
   * rows (version-matching keys only) of the record bound to the caller's
   * lifecycle. The header is the only identity witness a listing holds, so
   * this face matches the lifecycle identity (`formatVersion`, `createdAt`,
   * `cwd`, `isSeeded`) and not the inherited cut: within one format
   * generation the cut is fixed at fork time, so it distinguishes no
   * lifecycle the other fields do not, and a viewed value never seeds a fold.
   * With `checkSchemaVersion: false` the record must instead predate the
   * header's Session format: a cache checkpoint can lag the log but cannot
   * lead it because writes flush the log first, so a lifecycle-matching
   * predecessor row is a genuine, possibly stale, fact from this Session, and
   * the registry still requires the current row version and schema of every
   * served key. Format normalization can change the meaning of other
   * predecessor keys, so a caller passes `keys` naming only those whose text is
   * invariant across the adjacent format edges, such as `title`; omitting
   * `keys` serves every matching row.
   * The view is as stale as the last durable checkpoint but never wrong and
   * never from an unrelated log. Its `asOfSeq` is the lowest watermark among
   * the served rows: the stored record's own position, which the header
   * cannot relate to the log the caller later opens. The Session list
   * therefore labels the block as cached, and the client lets every value the
   * connected Session produces supersede it whatever this number says.
   * @param meta - the listed session's header (identity witness; no log read).
   * @param keys - optional projection keys required by the caller's audience.
   * @param options - whether the record's Session format version must equal the header's.
   * @returns the viewed block, or `undefined` when no usable row exists for
   *   this lifecycle at the accepted Session formats.
   */
  cachedSnapshot(
    meta: SessionHeader,
    keys?: readonly Extract<keyof SessionProjectionMap, string>[],
    options?: CachedSnapshotOptions,
  ): ProjectionSnapshot | undefined {
    const expected = lifecycleIdentityOf(meta)
    const record = this.requireTable().get(meta.id)
    if (record === undefined) return undefined
    const accepted = options?.checkSchemaVersion === false
      ? predecessorIdentityMatches(record.identity, expected)
      : currentLifecycleMatches(record.identity, expected)
    if (!accepted) return undefined
    return this.viewRecord(record, keys)
  }

  /**
   * Drop one session's cached checkpoint after its stored log is removed.
   *
   * The cache is derived data, so forgetting is fail-soft and never throws for
   * an absent record. A session whose durable log still exists refolds from it
   * and repopulates the cache on the next cold read, which is why forgetting
   * must accompany log deletion rather than replace a repair.
   * @param sessionId - the session whose cached rows are discarded.
   */
  async forget(sessionId: SessionId): Promise<void> {
    await this.requireTable().delete(sessionId)
  }

  /**
   * Read only a predecessor checkpoint's title as a zero-I/O listing hint.
   *
   * The authoritative Session header supplies the lifecycle identity. A cache
   * checkpoint can lag that log but cannot lead it because writes flush the
   * log first, so a matching predecessor title is a genuine (possibly stale)
   * fact from this Session. The registry still requires the current title
   * projection's row version and schema. No other predecessor projection is
   * exposed: format normalization can change their current meaning, and the
   * {@link cachedSnapshot} / hydration paths continue to reject them.
   * The read is the {@link cachedSnapshot} face with `checkSchemaVersion: false`
   * and the fixed title key; a caller that names its own trusted keys reads
   * that face directly, and this method stays as the compatibility alias for
   * the callers that still name the title key.
   * @param meta - authoritative listed Session header.
   * @returns a title-only block at the stored title row's watermark, or
   *   `undefined` when the record is current, newer, unrelated, missing, or
   *   incompatible with the title unit.
   */
  cachedPredecessorTitle(meta: SessionHeader): ProjectionSnapshot | undefined {
    return this.cachedSnapshot(meta, [PREDECESSOR_TITLE_KEY], { checkSchemaVersion: false })
  }

  /**
   * View selected wire rows as one block bound to the lowest served
   * watermark: the seq every served value has folded through at least. The
   * number is the record's own; whether a consumer may compare it with a
   * live Session's seqs is decided by the face that serves the block, not
   * here.
   */
  private viewRecord(
    record: CheckpointRecord,
    keys?: readonly Extract<keyof SessionProjectionMap, string>[],
  ): ProjectionSnapshot | undefined {
    const values = this.ctx.sessionProjections.viewCheckpoint(record.rows, keys)
    let asOfSeq: ProjectionSnapshot['asOfSeq'] | undefined
    for (const [key, row] of Object.entries(record.rows)) {
      if (!Object.hasOwn(values, key)) continue
      if (asOfSeq === undefined || row.seq < asOfSeq) asOfSeq = row.seq
    }
    return asOfSeq === undefined ? undefined : { asOfSeq, values }
  }

  /**
   * Hydrate projection cells for an already-prepared Session without another
   * persistence read. The cache seeds matching rows; the supplied exact log
   * advances every unit to the observation cut. No checkpoint is written
   * because the logical observation may contain recovery events not yet durable.
   * @param session - exact unpublished Session retained by persistence.
   * @param events - exact logical event prefix represented by the observation.
   * @returns all projection values at the event cut.
   */
  hydratePrepared(
    session: Session,
    events: readonly SessionEvent[],
  ): ProjectionSnapshot {
    const record = this.recordFor(
      session.id,
      identityOf(session.header, session.inheritedEventCount),
    )
    if (record === undefined) {
      return this.ctx.sessionProjections.hydrate(session, {}, events, SessionLogOffset(0))
    }
    try {
      return this.ctx.sessionProjections.hydrate(
        session,
        record.rows,
        events,
        SessionLogOffset(0),
      )
    } catch {
      // Cached rows are disposable derived data. Retry from the exact log so a
      // stale schema cannot make a valid Session unreadable.
      return this.ctx.sessionProjections.hydrate(session, {}, events, SessionLogOffset(0))
    }
  }

  /**
   * Durably checkpoint one live session NOW (all mandatory points call
   * this; tests and carriers may too). The registry cut is snapshotted at
   * this boundary (states are live references), then the session's record is
   * replaced on the domain's write chain. NOT fail-soft — callers on the
   * fail-soft paths contain it.
   * @param session - the live session to checkpoint.
   * @returns resolution after durability and event emission.
   */
  async write(session: Session): Promise<void> {
    const rows = this.ctx.sessionProjections.checkpoint(session)
    this.markClean(session)
    // Durability barrier: the checkpoint cut was taken above, so flushing
    // AFTER it guarantees every event inside the cut is durably logged
    // before the cache row lands — a crash can leave the cache behind the
    // log (longer tail replay) but never ahead of it (phantom values folded
    // from events no stored log contains). At detach the store entry is
    // already gone; persistence's own retirement drain covers that path and
    // any residual overreach is caught by the cold read's anchored floor.
    if (this.ctx.sessions.get(session.id) === session) await this.ctx.sessions.flush(session)
    await this.put(
      session.id,
      identityOf(session.header, session.inheritedEventCount),
      rows,
    )
  }

  /**
   * Cold-read one session's projections from its complete log. Each unit is
   * seeded from the identity-checked cached rows — the registry skips `apply`
   * for the already-folded prefix (events at or below the row's `seq`) — and
   * the refreshed checkpoint is written back (fail-soft, fire-and-forget), so
   * the first cold read creates the cache row and later ones seed from it.
   * The caller supplies the complete log in seq order: this service never
   * consults the persistence layer.
   * @param meta - the stored session header (identity witness).
   * @param inheritedEventCount - exact inherited prefix length for projection initialization and identity.
   * @param events - the session's complete log, in seq order.
   * @returns the projection cut at the log end.
   */
  coldSnapshot(
    meta: SessionHeader,
    inheritedEventCount: SessionLogOffset,
    events: readonly SessionEvent[],
  ): ProjectionSnapshot {
    const identity = identityOf(meta, inheritedEventCount)
    const restored = this.ctx.sessionProjections.restore(
      this.recordFor(meta.id, identity)?.rows ?? {},
      events,
      SessionLogOffset(0),
      meta,
      inheritedEventCount,
    )
    // Refresh the row so the next cold read seeds from it; fail-soft and
    // fire-and-forget — a failed write-back only costs a longer tail replay.
    void this.put(meta.id, identity, restored.checkpoint).catch((error: unknown) => {
      this.ctx.logger.warn(`session projection cache: cold-read write-back for "${meta.id}" failed (cache stays stale): ${String(error)}`)
    })
    return restored.snapshot
  }


  // --- write-behind (throttle + mandatory points) ---

  private installWritePath(): void {
    // Every committed event advances the dirty counter; turn/end is a
    // mandatory point (the durable value most reads want is the turn-final
    // one), count/interval throttle the in-turn stream.
    this.ctx.on('session/event', (session: Session, event: SessionEvent) => {
      if (event.type === 'turn/end') {
        void this.flushSoft(session, 'turn/end')
        return
      }
      const state = this.dirty.get(session) ?? { pending: 0, timer: undefined }
      this.dirty.set(session, state)
      state.pending += 1
      if (state.pending >= this.config.writeEveryEvents) {
        void this.flushSoft(session, 'count threshold')
        return
      }
      state.timer ??= setTimeout(() => {
        void this.flushSoft(session, 'interval')
      }, this.config.writeIntervalMs)
    })

    // Creation is the FIRST mandatory point: a session that never talks (a
    // forked child seeded with its ancestor's title, say) would otherwise
    // get its first row only at detach — so a crash, or a fork held live in
    // the store, would leave the seed-derived values (the title) unreadable
    // on the cold list. The creation write captures the seed-derived cut.
    this.ctx.on('session/created', (session: Session) => {
      void this.flushSoft(session, 'create')
    })

    // Detach (the live-to-cold moment): the final mandatory point. After
    // this write the cold-read ladder serves the session from the cache.
    // flushSoft's synchronous prefix reads and resets the dirty state, so
    // dropping it (timer already cleared by markClean) right after is safe.
    this.ctx.on('session/disposed', (session: Session) => {
      void this.flushSoft(session, 'detach')
      this.markClean(session)
      this.dirty.delete(session)
    })

    // With the plugin (their sessions outlive the cache): clear pending
    // timers and stop accepting new work. The domain-close effect registered
    // in init runs after this disposer and drains already-queued writes, so
    // a late flush can never land after disposal (it rejects `closed` into
    // flushSoft's warning instead).
    this.ctx.effect(() => () => {
      for (const state of this.dirty.values()) {
        if (state.timer !== undefined) clearTimeout(state.timer)
      }
      this.dirty.clear()
    }, 'sessionProjectionCache.timers')
  }

  /**
   * One fail-soft durable checkpoint. Every caller has work by construction:
   * the throttle triggers only fire dirty (markClean clears the timer with
   * the counter) and the mandatory points write unconditionally.
   */
  private async flushSoft(session: Session, trigger: string): Promise<void> {
    try {
      await this.write(session)
    } catch (error) {
      this.ctx.logger.warn(`session projection cache: ${trigger} write for "${session.id}" failed (cache stays stale): ${String(error)}`)
    }
  }

  /** Reset one session's dirty bookkeeping (its checkpoint is being written). */
  private markClean(session: Session): void {
    const state = this.dirty.get(session)
    if (state === undefined) return
    state.pending = 0
    if (state.timer !== undefined) {
      clearTimeout(state.timer)
      state.timer = undefined
    }
  }

  /**
   * Replace one session's stored record with its log identity and a detached
   * snapshot of `rows`. Serializes per unit: one unit whose state violates
   * the plain-JSON contract must not evict the whole session's cache (titles
   * etc. still persist). Offending rows are dropped with a warning — a
   * missing key reads as not-yet-available and a fuller read path refolds it
   * from the log, the same degradation a lost write already costs, bounded
   * to the broken unit. When nothing survives the per-unit pass, the
   * previous record is kept rather than replaced with an empty one.
   */
  private async put(id: SessionId, identity: CheckpointIdentity, rows: ProjectionCheckpoint): Promise<void> {
    const detached: CheckpointRecord['rows'] = {}
    for (const [key, row] of Object.entries(rows)) {
      const value = snapshotJsonValue(row)
      if (value === undefined) {
        this.ctx.logger.warn(`session projection cache: unit "${key}" state for "${id}" violates the plain-JSON contract; persisting without it`)
        continue
      }
      detached[key] = value as CheckpointRecord['rows'][string]
    }
    // Every unit was rejected by the plain-JSON contract: keep the previous
    // record rather than evicting the session cache on a fully broken write.
    if (Object.keys(detached).length === 0) return
    const limited = this.limitRows(detached)
    // A record whose every unit overran the budget is worthless: delete instead
    // of storing an empty shell that would still occupy a table slot.
    if (Object.keys(limited).length === 0) {
      await this.requireTable().delete(id)
      return
    }
    await this.requireTable().put(id, { identity, rows: limited })
    await this.enforceMaxRecords()
  }

  /**
   * Enforce the deployment's retention over already-stored records: cap every
   * record's serialized size, then evict the oldest identities. Runs once at
   * init (a one-time migration for records written before the caps existed)
   * and after each write (a no-op while the cache fits).
   */
  private async maintain(trigger: string): Promise<void> {
    const table = this.requireTable()
    let rewritten = 0
    let removed = 0
    for (const [id, record] of [...table.entries()]) {
      const limited = this.limitRows(record.rows)
      if (Object.keys(limited).length === 0) {
        await table.delete(id)
        removed += 1
        continue
      }
      if (Object.keys(limited).length !== Object.keys(record.rows).length) {
        await table.put(id, { identity: record.identity, rows: limited })
        rewritten += 1
      }
    }
    removed += await this.enforceMaxRecords()
    if (rewritten !== 0 || removed !== 0) {
      this.ctx.logger.debug(
        `session projection cache: ${trigger} retention trimmed ${rewritten} records and dropped ${removed}`,
      )
    }
  }

  /**
   * Drop the largest unit rows until the record fits the configured byte
   * budget. A dropped row is only a lost fold shortcut: its unit refolds from
   * the log on the next restore, while every unit that fits keeps seeding.
   */
  private limitRows(rows: CheckpointRecord['rows']): CheckpointRecord['rows'] {
    const budget = this.config.maxRecordBytes
    if (budget === undefined) return rows
    const entries = Object.entries(rows)
    const sizes = new Map(entries.map(([key, row]) => [key, Buffer.byteLength(key) + Buffer.byteLength(JSON.stringify(row))]))
    let total = [...sizes.values()].reduce((sum, size) => sum + size, 0)
    if (total <= budget) return rows
    const dropped = new Set<string>()
    for (const [key, size] of [...sizes.entries()].sort((left, right) => right[1] - left[1])) {
      if (total <= budget) break
      dropped.add(key)
      total -= size
    }
    return Object.fromEntries(entries.filter(([key]) => !dropped.has(key)))
  }

  /**
   * Delete the oldest records until the retained count fits `maxRecords`.
   * @returns how many records were dropped.
   */
  private async enforceMaxRecords(): Promise<number> {
    const max = this.config.maxRecords
    const table = this.requireTable()
    if (max === undefined || table.size <= max) return 0
    // Re-read the count as deletes land: a concurrent write may have evicted
    // its own overflow, and this pass must not drop records it no longer needs to.
    const ordered = [...table.entries()]
      .sort((left, right) => left[1].identity.createdAt - right[1].identity.createdAt)
    let removed = 0
    for (const [id] of ordered) {
      if (table.size <= max) break
      await table.delete(id)
      removed += 1
    }
    return removed
  }

  private requireTable(): KvTable<SessionId, CheckpointRecord> {
    /* v8 ignore next -- Service.init assigns the table before the service becomes injectable */
    if (this.table === undefined) throw new Error('session projection cache is not initialized')
    return this.table
  }
}

/** Project a header onto the identity fields a header alone can witness. */
function lifecycleIdentityOf(header: SessionHeader): LifecycleIdentity {
  return {
    formatVersion: header.version,
    createdAt: header.createdAt,
    ...header.cwd === undefined ? {} : { cwd: header.cwd },
    isSeeded: header.isSeeded,
  }
}

/** Project a header and its exact inherited cut onto the complete fold identity. */
function identityOf(
  header: SessionHeader,
  inheritedEventCount: SessionLogOffset,
): CurrentCheckpointIdentity {
  const cut = SessionLogOffset(inheritedEventCount)
  if (!header.isSeeded && cut !== 0) {
    throw new Error('unseeded projection-cache identity inherited event count must be 0')
  }
  return { ...lifecycleIdentityOf(header), inheritedEventCount: cut }
}

/**
 * Whether a stored record may seed the caller's fold: the current format
 * generation, the same lifecycle, and the same inherited cut. A record folded
 * under another cut encodes that cut in unit states (`schedule`,
 * `subagentCatalog`, `permissions`) and would carry it into the continued
 * fold and the next checkpoint. Absent lineage fields (records admitted via
 * `compatibleVersions` predate them) read as the unseeded lineage: exact for
 * an unseeded caller, while a seeded caller fails the match.
 */
function identityMatches(stored: CheckpointIdentity, expected: CurrentCheckpointIdentity): boolean {
  return currentLifecycleMatches(stored, expected)
    && (stored.inheritedEventCount ?? 0) === expected.inheritedEventCount
}

/**
 * Whether a stored record was folded from the caller's lifecycle at the
 * current Session format. An absent format generation cannot prove the fold
 * semantics and never matches. This is the whole identity a header-only
 * reader can check, and the whole identity a view needs.
 */
function currentLifecycleMatches(stored: CheckpointIdentity, expected: LifecycleIdentity): boolean {
  return stored.formatVersion === expected.formatVersion
    && lifecycleIdentityMatches(stored, expected)
}

/** Match one predecessor cache record to the authoritative listed lifecycle. */
function predecessorIdentityMatches(
  stored: CheckpointIdentity,
  expected: LifecycleIdentity,
): boolean {
  const predecessor = stored.formatVersion === undefined
    || stored.formatVersion < expected.formatVersion
  return predecessor && lifecycleIdentityMatches(stored, expected)
}

/** Match the format-independent fields that distinguish one Session lifecycle. */
function lifecycleIdentityMatches(
  stored: CheckpointIdentity,
  expected: LifecycleIdentity,
): boolean {
  return stored.createdAt === expected.createdAt
    && stored.cwd === expected.cwd
    && (stored.isSeeded ?? false) === expected.isSeeded
}

export default SessionProjectionCache
