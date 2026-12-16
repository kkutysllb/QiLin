/** QiLin test seams for the session fixtures these specs use: live Sessions and projection checkpoint rows. */

import type { Context } from '@qilin-agent/kylin'
import type { ProjectionCheckpoint } from '@qilin-agent/session-projection'
import { Session, SessionLogOffset, type SessionEvent, type SessionHeader, type SessionId, type SessionSeedEventState } from '@qilin-agent/session'

/** Options of {@link createLiveSession}. */
export interface LiveSessionOptions {
  /** Session identity. */
  readonly id: SessionId
}

/**
 * Create and publish one store Session.
 * @param ctx - context with the Session store mounted.
 * @param options - the Session identity.
 * @returns the live Session.
 */
export async function createLiveSession(ctx: Context, options: LiveSessionOptions): Promise<Session> {
  return ctx.sessions.create(options.id)
}

/** A Session's projection checkpoint rows, as a durable write would store them. */
export type CheckpointRows = ProjectionCheckpoint

/** A complete decoded log, contiguous from seq 0. */
export interface DecodedSessionLog {
  readonly header: SessionHeader
  readonly events: readonly SessionEvent[]
  readonly inheritedEventCount: SessionLogOffset
  readonly eventState: SessionSeedEventState
}

/**
 * Encode a Session's persisted projection states as stored rows.
 * @param ctx - context with the projection registry mounted.
 * @param subject - the Session whose states are read.
 * @returns the rows keyed by projection key.
 */
export function checkpointRowsOf(ctx: Context, subject: Session): CheckpointRows {
  return ctx.sessionProjections.checkpoint(subject)
}

/**
 * Replay a complete log through the projection registry, seeding each unit from its row in `rows` exactly as a cold
 * read seeds it from the projection cache.
 * @param ctx - context with the projection registry mounted.
 * @param rows - stored rows the replay resumes from.
 * @param log - the complete log, contiguous from seq 0.
 * @returns the refreshed checkpoint rows at the log end.
 */
export function restoreCheckpoint(ctx: Context, rows: CheckpointRows, log: DecodedSessionLog): { checkpoint: CheckpointRows } {
  return ctx.sessionProjections.restore(rows, log.events, SessionLogOffset(0), log.header, log.inheritedEventCount)
}
