/** Cold-safe Session list and search projection. */

import { performance } from 'node:perf_hooks'
import { scheduler } from 'node:timers/promises'
import type { Context } from '@qilin-agent/kylin'
import type {} from '@qilin-agent/agent-presets'
import type { ImageAttachmentLimits } from '@qilin-agent/attachment'
import type { Session, SessionEvent, SessionHeader, SessionId, SessionOrigin } from '@qilin-agent/session'
import type { ProjectionSnapshot } from '@qilin-agent/session-projection'
import type {} from '@qilin-agent/session-projection-cache'
import { SessionSearchError } from '@qilin-agent/session-search'
import { RemoteError } from '@qilin-agent/typert-protocol'
import { z } from 'zod'
import {
  SESSION_SEARCH_RESULT_LIMIT,
} from './types.ts'
import type {
  SessionSearchArchived, SessionSearchFrame, SessionSearchStreamRequest,
} from './types.ts'
import type {
  SessionListMetadata, SessionProjectionHints, SessionProjectionValues,
  SessionSummary,
} from './types.ts'

const SESSION_SEARCH_QUERY_MAX_CHARS = 500
const SESSION_SEARCH_ARCHIVED: ReadonlySet<unknown> = new Set<SessionSearchArchived>(['exclude', 'include', 'only'])

const sessionListMetadataSchema: z.ZodType<SessionListMetadata> = z.object({
  blank: z.boolean(),
  lastPromptAt: z.number().nullable(),
})

const imageLimitsSchema = z.object({
  maxImageBytes: z.number().int().positive(),
  maxImagesPerMessage: z.number().int().positive(),
  maxMessageImageBytes: z.number().int().positive(),
  maxImagePixels: z.number().int().positive(),
  maxImageDimension: z.number().int().positive(),
  mediaTypes: z.array(z.string()),
}) as unknown as z.ZodType<ImageAttachmentLimits>

/**
 * Advance the Session-list metadata projection by one committed event.
 * @param state - metadata before the event.
 * @param event - next committed Session event.
 * @returns the original or advanced metadata value.
 */
export function applySessionListMetadata(
  state: SessionListMetadata,
  event: SessionEvent,
): SessionListMetadata {
  const blank = state.blank && event.type !== 'turn/start'
  const lastPromptAt = event.type === 'user/message' && event.data.source.kind === 'user'
    ? event.time
    : state.lastPromptAt
  return blank === state.blank && lastPromptAt === state.lastPromptAt
    ? state
    : { blank, lastPromptAt }
}

/** Owns list projection registration, bounded cold summaries, and authorized search. */
export class ApiSessionList {
  /**
   * @param ctx - Host context carrying Session, query, persistence, and projection services.
   * @param workSliceMs - Resolved positive integral list-work budget in milliseconds.
   * @param searchExpandedLimit - Resolved positive integral expanded-search result bound.
   */
  constructor(
    private readonly ctx: Context,
    private readonly workSliceMs: number,
    private readonly searchExpandedLimit: number,
  ) {
    ctx.sessionProjections.register<'sessionListMetadata', SessionListMetadata>({
      key: 'sessionListMetadata',
      stateSchema: sessionListMetadataSchema,
      init: () => ({ blank: true, lastPromptAt: null }),
      apply: applySessionListMetadata,
      wire: { viewSchema: sessionListMetadataSchema, view: state => state },
      stateVersion: 1,
    })
    ctx.inject(['attachments'], (attachmentCtx) => {
      ctx.sessionProjections.register<'imageLimits', null>({
        key: 'imageLimits',
        stateSchema: z.null(),
        init: () => null,
        apply: state => state,
        wire: {
          viewSchema: imageLimitsSchema,
          view: () => attachmentCtx.attachments.imageLimits,
        },
        stateVersion: 1,
      })
    })
  }

  /**
   * Build one current attached-Session summary. Blankness and recency come from
   * the `sessionListMetadata` unit computed by the same summary read that
   * serves the projection hints; the first call for a Session computes these
   * over its whole in-memory log and later calls advance them incrementally.
   * @param session - attached Session to summarize.
   * @returns current list metadata and available projections.
   */
  summaryFor(session: Session): SessionSummary {
    const projections = this.projectionsFor(session.header, session)
    const metadata = projections?.values.sessionListMetadata
    return {
      sessionId: session.id,
      updatedAt: updatedAt(session.header, metadata),
      agentAvailable: this.ctx.agents.get(session.id)?.session === session,
      running: this.ctx.agents.get(session.id)?.status === 'running',
      blank: metadata?.blank ?? session.seq === 0,
      ...listFields(session.header),
      ...(projections === undefined ? {} : { projections }),
    }
  }

  /**
   * Read every visible attached and persisted Session without activating an Agent.
   * @param signal - optional cancellation for persistence reads.
   * @returns visible Session summaries ordered by activity.
   */
  async list(signal?: AbortSignal): Promise<SessionSummary[]> {
    signal?.throwIfAborted()
    const records = await this.ctx.sessionQuery.listSessions(signal)
    signal?.throwIfAborted()
    const items: SessionSummary[] = []
    const cold: SessionHeader[] = []
    let yieldDeadline = performance.now() + this.workSliceMs
    for (const record of records) {
      signal?.throwIfAborted()
      const live = this.ctx.sessions.get(record.header.id)
      if (live !== undefined) {
        items.push(this.summaryFor(live))
      } else if (record.header.cwd !== undefined) {
        cold.push(record.header)
      }
      if (performance.now() >= yieldDeadline) {
        await scheduler.yield()
        signal?.throwIfAborted()
        yieldDeadline = performance.now() + this.workSliceMs
      }
    }
    for (const header of cold) {
      signal?.throwIfAborted()
      items.push(this.summarizeCold(header))
      if (performance.now() >= yieldDeadline) {
        await scheduler.yield()
        signal?.throwIfAborted()
        yieldDeadline = performance.now() + this.workSliceMs
      }
    }
    signal?.throwIfAborted()
    items.sort((left, right) => right.updatedAt - left.updatedAt)
    return items
  }

  /**
   * Build the list row of a stored Session that is not live.
   * @param header - stored header.
   * @returns cold summary with cached projections when available.
   */
  summarizeCold(header: SessionHeader): SessionSummary {
    const projections = this.projectionsFor(header, undefined)
    const metadata = projections?.values.sessionListMetadata
    return {
      sessionId: header.id,
      updatedAt: updatedAt(header, metadata),
      agentAvailable: false,
      running: false,
      // A large, metadata-less, or inaccessible cache miss remains unknown and visible.
      blank: metadata?.blank ?? false,
      ...listFields(header),
      ...(projections === undefined ? {} : { projections }),
    }
  }

  /**
   * Search Session titles, user prompts, assistant responses, thinking, and tool calls through `ctx.sessionSearch`
   * and stream ranked hits in the order the index ranks them, without activating any matching
   * Session. Subagent children, side conversations, and Sessions without a recorded working directory are not sidebar
   * rows, so the query excludes them before ranking; rewind children remain. The initial result and
   * expanded window are both capped by the provider's `maxLimit`.
   * @param request - search text, archived-Session choice, and follow-up `expanded`, `seen`, and `continuation` options.
   * @param signal - cancellation for the search; aborting stops reading further batches.
   * @returns `matches` batches followed by one `done` frame.
   */
  async *searchStream(request: SessionSearchStreamRequest, signal: AbortSignal): AsyncIterable<SessionSearchFrame> {
    const query = normalizeSearchQuery(request.query)
    const choice = request.archived ?? 'exclude'
    if (!SESSION_SEARCH_ARCHIVED.has(choice)) {
      throw new RemoteError('gateway/bad-request', 'session search archived must be exclude, include, or only', {})
    }
    signal.throwIfAborted()
    const service = this.ctx.get('sessionSearch')
    if (service === undefined || !service.capabilities().enabled) {
      yield { type: 'done', hasMore: false, available: false, complete: true }
      return
    }
    const archived = this.ctx.workspaceRegistry.archivedSessionIds
    const bound = request.expanded === true ? this.searchExpandedLimit : SESSION_SEARCH_RESULT_LIMIT
    let excluded = choice === 'exclude' ? archived : undefined
    if (request.seen?.length) excluded = [...(excluded ?? []), ...request.seen]
    const frames = service.stream({
      query,
      origins: [null],
      requireCwd: true,
      limit: Math.min(bound, service.capabilities().maxLimit),
      ...excluded === undefined ? {} : { excludeSessionIds: excluded },
      ...choice === 'only' ? { includeSessionIds: archived } : {},
    }, { signal, preferContentExcerpt: true, continuation: request.continuation === true })
    try {
      for await (const frame of frames) {
        signal.throwIfAborted()
        if (frame.type === 'done') {
          // Only the coverage state leaves the Host; store-wide counts stay with the provider.
          yield { type: 'done', hasMore: frame.hasMore, available: true, complete: frame.complete,
            ...frame.progress === undefined ? {} : { progress: { state: frame.progress.state } } }
          return
        }
        yield {
          type: 'matches',
          items: frame.items.map(hit => ({
            sessionId: hit.sessionId,
            ...hit.title === undefined ? {} : { title: hit.title },
            field: hit.match.field,
            snippet: hit.match.snippet,
            highlights: hit.match.highlights,
          })),
        }
      }
    } catch (error: unknown) {
      signal.throwIfAborted()
      if (error instanceof SessionSearchError && error.code === 'SESSION_SEARCH_ABORTED') {
        throw new RemoteError('gateway/cancelled', 'session search was aborted', {})
      }
      throw new RemoteError('gateway/internal', `session search failed: ${String(error)}`, {})
    }
    /* v8 ignore next -- a provider stream always ends with a done frame */
    throw new RemoteError('gateway/internal', 'session search ended without a result', {})
  }

  private projectionsFor(
    header: SessionHeader,
    session: Session | undefined,
  ): SessionProjectionHints | undefined {
    try {
      const keys = this.ctx.sessionProjections.summaryKeys()
      if (session !== undefined) {
        // The live registry computes the summary block for this Session: its
        // watermark shares the sequence space of the Session's baselines and
        // frames.
        return hintsOf('sequenced', this.ctx.sessionProjections.snapshot(session, keys))
      }
      // A cold row reads the persisted cache by header alone; the cache serves
      // seeded and unseeded lifecycles alike because a listing never seeds a
      // fold. The watermark is the stored record's own, and the cache serves
      // only the rows it holds, so the block stays partial.
      const cache = this.ctx.get('sessionProjectionCache')
      return hintsOf(
        'cached',
        cache?.cachedSnapshot(header, [...keys]) ?? cache?.cachedPredecessorTitle(header),
      )
    } catch (error) {
      this.ctx.logger.warn(
        `api-session.list: projection column for "${header.id}" failed; serving the row without it: ${String(error)}`,
      )
      return undefined
    }
  }
}

/**
 * Wrap one projection block as Session-list hints of the named sequence space.
 * @param kind - which sequence space the block's watermark belongs to.
 * @param block - the block, or `undefined` when no source served one.
 * @returns the hints, or `undefined` when the block is absent or carries no value.
 */
function hintsOf(
  kind: SessionProjectionHints['kind'],
  block: ProjectionSnapshot | undefined,
): SessionProjectionHints | undefined {
  if (block === undefined || Object.keys(block.values).length === 0) return undefined
  // Listing hints contain every summary wire value the source holds; cached
  // hints remain partial because missing cache rows are never folded here.
  return { kind, asOfSeq: block.asOfSeq, values: block.values as SessionProjectionValues }
}

function normalizeSearchQuery(query: string): string {
  const normalized = query.trim()
  if (normalized.length === 0) {
    throw new RemoteError('gateway/bad-request', 'session search query must not be empty', {})
  }
  if (normalized.length > SESSION_SEARCH_QUERY_MAX_CHARS) {
    throw new RemoteError(
      'gateway/bad-request',
      `session search query must contain at most ${SESSION_SEARCH_QUERY_MAX_CHARS} UTF-16 code units`,
      {},
    )
  }
  if (normalized.includes('\0')) {
    throw new RemoteError('gateway/bad-request', 'session search query must not contain NUL', {})
  }
  return normalized
}

function updatedAt(header: SessionHeader, metadata: SessionListMetadata | undefined): number {
  return Math.max(header.createdAt, metadata?.lastPromptAt ?? 0)
}

function listFields(header: SessionHeader): {
  readonly parentSessionId?: SessionId
  readonly origin?: SessionOrigin
  readonly cwd?: string
} {
  return {
    ...(header.parentSession === undefined ? {} : { parentSessionId: header.parentSession }),
    ...(header.origin === undefined ? {} : { origin: header.origin }),
    ...(header.cwd === undefined ? {} : { cwd: header.cwd }),
  }
}
