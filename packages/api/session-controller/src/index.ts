/** Session Remote owner: cold reads, explicit Agent commands, and live control state. */

import { hostname } from 'node:os'
import { resolve } from 'node:path'
import type { Agent } from '@qilin-agent/agent'
import type {} from '@qilin-agent/fs'
import { Context } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import { errorChain, type MessageSource } from '@qilin-agent/llm'
import type {} from '@qilin-agent/client-file-upload'
import { canOpenNativePath, nativeFileManager, nativeFileApplications, openNativeFileApplication, openNativeAssociatedPath, revealNativePath } from '@qilin-agent/native-command'
import type { Session, SessionId } from '@qilin-agent/session'
import type { SessionPersistenceSnapshot } from '@qilin-agent/session-persistence'
import type { SessionInspection } from '@qilin-agent/session-persistence'
import { SessionQueryError, type SessionObservation } from '@qilin-agent/session-query'
import { Remote, RemoteError, TypertRemoteService, principalOf } from '@qilin-agent/typert-protocol'
import { canonicalClientTimeZone } from '@qilin-agent/util-time'
import {
  ApiSessionAgentController,
  inspectApiSession,
  type ApiSessionAgentResult,
} from './agent.ts'
import { SessionCommandController, hasPromptContent } from './commands.ts'
import { SessionControlController } from './control.ts'
import { SessionHistoryController } from './history.ts'
import { SessionFileReferences } from './file-references.ts'
import { ApiSessionList } from './list.ts'
import { buildModelCatalog } from './catalog.ts'
import { installModelSelectionProjection } from './model-selection-projection.ts'
import { SessionSidechatController } from './sidechat.ts'
import { SessionSkillCatalog } from './skill-catalog.ts'
import { SessionMediaReferences } from './media-references.ts'
import { ArchivedSessionGate } from './archived-session-gate.ts'
import type {
  ModelCatalog,
  SessionWorkspacePathApplication,
  SessionAttachmentRequest,
  SessionAttachmentValue,
  SessionCancelRequest,
  SessionCancelValue,
  SessionControlFrame,
  SessionCreateRequest,
  SessionCreateValue,
  SessionFollowFrame,
  SessionFollowRequest,
  SessionForkRequest,
  SessionForkValue,
  SessionListRequest,
  SessionListValue,
  SessionOpenWorkspacePathRequest,
  SessionOpenWorkspacePathValue,
  SessionPage,
  SessionPageRequest,
  SessionPromptRequest,
  SessionPromptValue,
  SessionRetryRequest,
  SessionRetryValue,
  SessionRenameRequest,
  SessionRenameValue,
  SessionSearchFrame,
  SessionSearchStreamRequest,
  SessionSelectModelRequest,
  SessionSelectModelValue,
  SessionProjectionsRequest,
  SessionProjectionsValue,
  SessionProjectionValues,
  SessionSidechatCancelRequest,
  SessionSidechatCancelValue,
  SessionSidechatPromptRequest,
  SessionSidechatPromptValue,
  SessionSidechatReleaseRequest,
  SessionSidechatReleaseValue,
  SessionSidechatSnapshotRequest,
  SessionSidechatSnapshotValue,
  SessionSidechatDeleteUnusedRequest,
  SessionSidechatDeleteUnusedValue,
  SessionSidechatStartRequest,
  SessionSidechatStartValue,
  SessionSidechatThreadsRequest,
  SessionSidechatThreadsValue,
  SessionResumeQueueRequest,
  SessionResumeQueueValue,
  SessionUpdateQueueRequest,
  SessionUpdateQueueValue,
} from './types.ts'

export type * from './types.ts'
export { ApiSessionNotFound } from './agent.ts'
export { SessionFileReferences } from './file-references.ts'
export { SessionSkillCatalog } from './skill-catalog.ts'

declare module '@qilin-agent/kylin' {
  interface Context {
    /** Host Session business API and Remote namespace owner. */
    sessionController: SessionController
  }
}

/** Session Controller deployment policy. */
export interface Config {
  /** Override platform desktop-opener detection. */
  readonly nativeOpen?: boolean
  /** Maximum own-event records one sidechat snapshot returns. */
  readonly sidechatMaxSnapshotEvents?: number
  /** Maximum UTF-16 code units one sidechat prompt text accepts. */
  readonly sidechatMaxPromptChars?: number
  /** Positive integral milliseconds of list work before yielding between complete rows. */
  readonly listWorkSliceMs?: number
  /** Maximum hits requested per expanded continuation window in `session/searchStream`. Defaults to 100. */
  readonly searchExpandedLimit?: number
}

/** Host integrations replaceable by direct unit tests. */
export interface SessionControllerInternals {
  /** Native default-application handoff. */
  readonly openPath?: (path: string, signal: AbortSignal) => Promise<void>
  /** Native file-association query. */
  readonly fileApplications?: typeof nativeFileApplications
  /** Explicit registered-application handoff. */
  readonly openFileApplication?: typeof openNativeFileApplication
  /** Native file-manager handoff. */
  readonly revealPath?: (path: string, signal: AbortSignal) => Promise<void>
  /** Native handoff availability probe. */
  readonly canOpenPath?: () => boolean
}

/** Host service backing the generated `ctx.remote.session` namespace. */
export class SessionController extends TypertRemoteService {
  static inject = [
    'agentDefaultModel',
    'agents',
    'attachments',
    'fileUploads',
    'fs',
    'llm',
    'sessions',
    'sessionProjections',
    'sessionQuery',
    'typert',
    'workspaceRegistry',
  ]

  static Config: z<Config> = z.object({
    nativeOpen: z.boolean(),
    sidechatMaxSnapshotEvents: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER),
    sidechatMaxPromptChars: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER),
    listWorkSliceMs: z.natural().min(1),
    searchExpandedLimit: z.natural().min(1).max(1_000).default(100),
  })

  private readonly agents: ApiSessionAgentController
  private readonly commands: SessionCommandController
  private readonly controlState: SessionControlController
  private readonly history: SessionHistoryController
  private readonly listState: ApiSessionList
  private readonly sidechat: SessionSidechatController
  private readonly openPath: (path: string, signal: AbortSignal) => Promise<void>
  private readonly fileApplications: typeof nativeFileApplications
  private readonly openFileApplication: typeof openNativeFileApplication
  private readonly revealPath: (path: string, signal: AbortSignal) => Promise<void>
  private readonly canOpenPath: () => boolean
  private readonly promotions = new Set<Promise<void>>()
  private readonly releases = new Set<Promise<void>>()
  /** The latest release of each Session whose stored record is being read; a deletion removes the entry. */
  private readonly pendingReleases = new Map<SessionId, symbol>()

  /**
   * @param ctx - Host context containing the Session capability assembly.
   * @param config - native-opener deployment policy.
   * @param internals - host integrations replaceable by direct unit tests.
   */
  constructor(ctx: Context, config: Config, internals: SessionControllerInternals = {}) {
    super(ctx, 'sessionController', { namespace: 'session' })
    installModelSelectionProjection(ctx)
    this.agents = new ApiSessionAgentController(ctx)
    this.commands = new SessionCommandController(ctx, this.agents, process.cwd())
    ctx.effect(() => ctx.fileUploads.registerAgentResolver(async (sessionId) => {
      const result = await this.agents.resolveAgent(sessionId)
      if ('error' in result) throw result.error
      return result.agent
    }), 'session-controller: file-upload Agent resolver')
    this.controlState = new SessionControlController(ctx)
    this.sidechat = new SessionSidechatController(ctx, this.agents, {
      maxSnapshotEvents: config.sidechatMaxSnapshotEvents,
      maxPromptChars: config.sidechatMaxPromptChars,
    })
    // Registered before history so reverse-order teardown closes every
    // follower before waiting for already-admitted promotions.
    ctx.effect(() => async () => {
      await Promise.allSettled([...this.promotions])
    }, 'session-controller.promotions')
    ctx.effect(() => async () => {
      await Promise.allSettled([...this.releases])
    }, 'session-controller.releases')
    this.history = new SessionHistoryController(ctx, (observation) => { this.promote(observation) })
    this.listState = new ApiSessionList(ctx, config.listWorkSliceMs ?? 16, config.searchExpandedLimit ?? 100)
    this.fileApplications = internals.fileApplications ?? nativeFileApplications
    this.openFileApplication = internals.openFileApplication ?? openNativeFileApplication
    this.openPath = internals.openPath ?? openNativeAssociatedPath
    this.revealPath = internals.revealPath ?? revealNativePath
    this.canOpenPath = internals.canOpenPath
      ?? (() => config.nativeOpen ?? (internals.openPath !== undefined || canOpenNativePath()))
    ctx.use(SessionFileReferences)
    ctx.use(SessionMediaReferences)
    ctx.use(SessionSkillCatalog)
    // An archived Session, or a subagent descendant of one, runs no model step
    // until it is restored; what it still runs is stopped by the owners that
    // answer the Workspace registry's archive-admission events.
    ctx.use(ArchivedSessionGate)

    ctx.on('session/created', (session) => {
      ctx.emit('api-session/added', this.listState.summaryFor(session))
    })
    // A Session leaving the Host registry stays listed, as a cold row, while
    // storage holds a listable record of it; otherwise clients drop it.
    ctx.on('session/disposed', (session) => {
      const task = this.publishRelease(session)
      this.releases.add(task)
      void task.finally(() => { this.releases.delete(task) })
    })
    // A stop, for archive or deletion, releases the Agents this controller
    // holds; a later open resumes them. Deleted members, including Sessions
    // that were never live, leave client lists.
    ctx.on('workspace/session-stop', ({ sessionIds }) => this.agents.release(sessionIds))
    ctx.on('workspace/session-deleted', ({ sessionIds }) => {
      for (const sessionId of sessionIds) {
        this.pendingReleases.delete(sessionId)
        ctx.emit('api-session/removed', sessionId)
      }
    })
    const publishAgentAvailability = ({ agent }: { agent: Agent }): undefined => {
      if (ctx.sessions.get(agent.id) === agent.session) {
        ctx.emit('api-session/added', this.listState.summaryFor(agent.session))
      }
    }
    ctx.on('agent/created', publishAgentAvailability)
    ctx.on('agent/disposed', publishAgentAvailability)
    ctx.on('agent/status', ({ agent, status }) => {
      ctx.emit('api-session/status', agent.id, status === 'running')
    })
    ctx.on('agent/error', ({ agent, error }) => {
      ctx.emit('api-session/error', agent.id, errorChain(error))
    })
    ctx.on('session/event', (session, event) => {
      if (event.type === 'request/header') {
        const agent = ctx.agents.get(session.id)
        if (agent?.session === session) this.agents.consumeSelection(
          agent,
          event.data.header.config.provider,
          event.data.header.config.model,
          event.data.header.config.reasoningEffort,
        )
      }
      if (event.type !== 'user/message' || event.data.source.kind !== 'user') return
      ctx.emit('api-session/activity', session.id, event.time)
    })
  }

  /**
   * Publish the list change for a Session that left the Host registry.
   * A stored record with a working directory is re-listed cold; a Session
   * storage does not hold is deleted for clients. A failed storage read
   * publishes nothing, so the unavailable row that `agent/disposed` published
   * stays. Nothing is published either when, during the read, a deletion
   * announced the Session, which already published `api-session/removed`, or
   * the Session was released again, which publishes from its own read.
   * @param session - Session that left the registry.
   */
  private async publishRelease(session: Session): Promise<void> {
    const release = Symbol(session.id)
    this.pendingReleases.set(session.id, release)
    let current = false
    let record: Pick<SessionPersistenceSnapshot, 'header'> | undefined
    try {
      record = await this.ctx.get('sessionPersistence')?.stat(session.id)
    } catch (error) {
      this.ctx.logger.warn(`session-controller: reading stored Session "${session.id}" after release failed: ${errorChain(error)}`)
      return
    } finally {
      current = this.pendingReleases.get(session.id) === release
      if (current) this.pendingReleases.delete(session.id)
    }
    // Teardown disposes every Session; no client listens once this scope stops.
    if (!current || !this.ctx.fiber.isReady || this.ctx.sessions.get(session.id) !== undefined) return
    if (record?.header.cwd === undefined) this.ctx.emit('api-session/removed', session.id)
    else this.ctx.emit('api-session/added', this.listState.summarizeCold(record.header))
  }

  private promote(observation: SessionObservation): void {
    const sessionId = observation.header.id
    const task = (async () => {
      using ownedObservation = observation
      const result = await this.agents.resolveObservedAgent(ownedObservation)
      if ('error' in result) this.ctx.emit('api-session/error', sessionId, result.error.message)
    })().catch((error: unknown) => {
      this.ctx.logger.error(`session-controller: background activation for "${sessionId}" failed: ${errorChain(error)}`)
    })
    this.promotions.add(task)
    void task.finally(() => { this.promotions.delete(task) })
  }

  /**
   * Resolve or resume one ordinary Session for another Host API domain.
   * @param sessionId - Session identity whose Agent owns the operation.
   * @returns the live Agent or the stable Session-domain failure.
   */
  resolveAgent(sessionId: SessionId): Promise<ApiSessionAgentResult> {
    return this.agents.resolveAgent(sessionId)
  }

  /**
   * Inspect one attached or persisted Session without activating its Agent.
   * @param sessionId - durable Session identity.
   * @param signal - optional caller cancellation for persistence reads.
   * @returns the current attached state or persisted header and event prefix.
   */
  inspect(
    sessionId: SessionId,
    signal?: AbortSignal,
  ): Promise<SessionInspection> {
    const attached = this.ctx.sessions.get(sessionId)
    if (attached !== undefined) {
      return Promise.resolve({
        meta: attached.header,
        inheritedEventCount: attached.inheritedEventCount,
        // oxlint-disable-next-line typescript/no-deprecated -- Existing Session history read; migration deferred.
        events: attached.snapshotEvents(),
      })
    }
    return inspectApiSession(this.ctx, sessionId, signal)
  }

  /**
   * Read all visible Session rows without resuming an Agent.
   * @param _request - reserved empty list request.
   * @param signal - cancellation for persistence reads.
   * @returns visible Session summaries ordered by activity.
   */
  @Remote('list')
  async list(_request: SessionListRequest, signal: AbortSignal): Promise<SessionListValue> {
    return { items: await this.listState.list(signal) }
  }

  /**
   * Search visible Session content without resuming an Agent.
   * @param request - literal message-content query.
   * @param signal - cancellation for list and search reads.
   * @returns authorized bounded Session search results.
   */
  /**
   * Stream ranked Session search hits as the index finds them, without resuming an Agent.
   * Remote access is decided per call by the gateway's access policy, as for `session/list`.
   * @param request - search text, archived-Session choice, and follow-up `expanded`, `seen`, and `continuation` options.
   * @param signal - cancellation owned by the Remote stream carrier.
   * @returns authorized `matches` batches followed by one `done` frame.
   */
  @Remote({ mode: 'stream' })
  async *searchStream(request: SessionSearchStreamRequest, signal: AbortSignal): AsyncIterable<SessionSearchFrame> {
    yield* this.listState.searchStream(request, signal)
  }

  /**
   * Create or idempotently adopt one ordinary Session.
   * @param request - requested identity, location, and Agent preset.
   * @returns the Session identity and resolved preset when configured.
   */
  @Remote('create')
  create(request: SessionCreateRequest): Promise<SessionCreateValue> {
    return this.commands.create(request)
  }

  /**
   * Select one Session-local model after explicitly resuming the Session.
   * @param request - Session identity and requested model selection.
   * @returns the normalized selection installed for the Session.
   */
  @Remote('selectModel')
  selectModel(request: SessionSelectModelRequest): Promise<SessionSelectModelValue> {
    return this.commands.selectModel(request)
  }

  /**
   * Describe every currently routable model for Host-generation selectors.
   * @returns provider-grouped models, the deployment default, and isolated provider failures.
   */
  @Remote('modelCatalog')
  modelCatalog(): Promise<ModelCatalog> {
    return buildModelCatalog(this.ctx)
  }

  /**
   * Report whether this deployment can hand a Session workspace path to a native desktop.
   * @returns true when the matching open operation is available.
   */
  @Remote
  canOpenWorkspacePath(): boolean {
    return this.canOpenPath()
  }

  /**
   * Describe the serving desktop for authenticated file-action routes.
   * @returns Host name, configured availability, and platform-specific file-manager behavior.
   */
  workspaceDesktop(): { name: string; available: boolean; fileManager: 'finder' | 'explorer' | 'directory' | null } {
    const fileManager = nativeFileManager()
    return { name: hostname(), available: fileManager !== null && this.canOpenPath(), fileManager }
  }

  /**
   * Verify one path through the composed filesystem and open it on the Host desktop.
   * @param request - path after best-effort Session workspace resolution.
   * @param signal - caller lifetime; abort terminates the native command.
   * @returns confirmation after the native opener accepts the path.
   * @throws RemoteError when the request is invalid, has no verified Host mapping, is cancelled, or the opener fails.
   */
  @Remote('openWorkspacePath')
  async openWorkspacePath(
    request: SessionOpenWorkspacePathRequest,
    signal: AbortSignal,
  ): Promise<SessionOpenWorkspacePathValue> {
    try {
      const path = await this.verifyDesktopPath(request.path, signal)
      if (request.action === 'reveal') await this.revealPath(path, signal)
      else if (request.application !== undefined) await this.openFileApplication(path, request.application, signal)
      else await this.openPath(path, signal)
      return { opened: true }
    } catch (error: unknown) {
      if (signal.aborted) throw new RemoteError('gateway/cancelled', 'path open was aborted', {})
      if (error instanceof RemoteError) throw error
      throw new RemoteError(
        'gateway/internal',
        'path open failed',
        {},
        { cause: error },
      )
    }
  }

  /**
   * Query current file handlers on the serving desktop without activating an Agent.
   * @param request - file path in Host filesystem syntax.
   * @param signal - caller lifetime, propagated to filesystem and desktop queries.
   * @returns OS application names, icons, and default selection; empty when desktop opening is unavailable.
   * @throws RemoteError when the path is invalid, the query is cancelled, or native discovery fails.
   */
  @Remote('workspacePathApplications')
  async workspacePathApplications(
    request: { readonly path: string }, signal: AbortSignal,
  ): Promise<readonly SessionWorkspacePathApplication[]> {
    if (!this.canOpenPath()) return []
    try {
      const path = await this.verifyDesktopPath(request.path, signal)
      return await this.fileApplications(path, signal)
    } catch (error: unknown) {
      if (signal.aborted) throw new RemoteError('gateway/cancelled', 'application query was aborted', {})
      if (error instanceof RemoteError) throw error
      throw new RemoteError('gateway/internal', 'file application query failed', {}, { cause: error })
    }
  }

  private async verifyDesktopPath(path: string, signal: AbortSignal): Promise<string> {
    if (path.length === 0) throw new RemoteError('gateway/bad-request', 'A non-empty file path is required', {})
    signal.throwIfAborted()
    const hostPath = resolve(path)
    const { fs } = this.ctx
    const mapped = fs.processPathFromHostPath(hostPath)
    if (mapped === undefined || fs.processPath(await fs.resolve(mapped, { signal })) !== hostPath) {
      throw new RemoteError('gateway/bad-request', 'Path has no verified Host path', {})
    }
    signal.throwIfAborted()
    return hostPath
  }

  /**
   * Rename one Session after explicitly resuming it.
   * @param request - Session identity and proposed title.
   * @returns the accepted title and durable event sequence.
   */
  @Remote('rename')
  rename(request: SessionRenameRequest): Promise<SessionRenameValue> {
    return this.commands.rename(request)
  }

  /**
   * Fork one cold-readable exact event prefix into a new Session. An omitted
   * boundary selects the latest completed-turn prefix; an open cut receives
   * synthetic fork closers.
   * @param request - source Session and optional exact inclusive event boundary.
   * @returns the new Session identity.
   */
  @Remote('fork')
  fork(request: SessionForkRequest): Promise<SessionForkValue> {
    return this.commands.fork(request)
  }

  /**
   * Admit one prompt after explicitly resuming its Session.
   * @param request - Session identity, prompt content, source metadata, and delivery mode.
   * @param signal - caller cancellation before prompt admission begins.
   * @returns acknowledgement that the Agent accepted the prompt.
   */
  @Remote('prompt')
  async prompt(request: SessionPromptRequest, signal: AbortSignal): Promise<SessionPromptValue> {
    signal.throwIfAborted()
    if (!hasPromptContent(request.content)) {
      throw new RemoteError('gateway/bad-request', 'prompt content must include non-whitespace text or an attachment', {})
    }
    const clientTimeZone = request.clientTimeZone === undefined
      ? undefined
      : canonicalClientTimeZone(request.clientTimeZone)
    if (request.clientTimeZone !== undefined && clientTimeZone === undefined) {
      throw new RemoteError(
        'session/invalid-time-zone',
        'clientTimeZone must be UTC or a valid IANA Area/Location name',
        { value: request.clientTimeZone },
      )
    }
    // The caller is recorded only when it is not the owner, so owner messages keep their exact source.
    const principal = principalOf(this.ctx.invocation)
    const source: MessageSource = {
      kind: 'user',
      rpcId: request.requestId,
      ...(clientTimeZone === undefined ? {} : { clientTimeZone }),
      ...(principal === undefined ? {} : { principal }),
    }
    return this.commands.prompt(request, source)
  }

  /**
   * Re-run the last ended turn over its existing surface with no new human input.
   * The turn records a `turn/retry` marker instead of admitting another
   * `user/message`, so replay never counts the retry as fresh input.
   * @param request - Session identity and the exact last ended turn to re-run.
   * @param signal - caller cancellation before the directive is admitted.
   * @returns acknowledgement that the Agent accepted the retry.
   */
  @Remote('retry')
  async retry(request: SessionRetryRequest, signal: AbortSignal): Promise<SessionRetryValue> {
    signal.throwIfAborted()
    return this.commands.retry(request)
  }

  /**
   * Read one image proven reachable from the addressed Session log.
   * @param request - Session and attachment identities used for authorization.
   * @returns the durable attachment reference and base64-encoded bytes.
   */
  @Remote('attachment')
  attachment(request: SessionAttachmentRequest): Promise<SessionAttachmentValue> {
    return this.commands.attachment(request)
  }

  /**
   * Mutate one still-pending queue occurrence, resuming a cold Agent first.
   * @param request - Session, queue item, and requested mutation.
   * @returns acknowledgement that the queue mutation was applied.
   */
  @Remote('updateQueue')
  updateQueue(request: SessionUpdateQueueRequest): Promise<SessionUpdateQueueValue> {
    return this.commands.updateQueue(request)
  }

  /**
   * Wake an idle Agent to consume its already-pending queue in original order,
   * restoring a cold Agent first. Inserting no new message, idempotent while
   * running or when the queue is empty.
   * @param request - Session whose pending queue should resume.
   * @returns acknowledgement that the resume was admitted.
   */
  @Remote('resumeQueue')
  resumeQueue(request: SessionResumeQueueRequest): Promise<SessionResumeQueueValue> {
    return this.commands.resumeQueue(request)
  }

  /**
   * Cancel one active Agent turn without dropping its pending inbox.
   * @param request - Session whose active Agent turn is cancelled.
   * @returns acknowledgement that cancellation was requested.
   */
  @Remote('cancel')
  cancel(request: SessionCancelRequest): SessionCancelValue {
    return this.commands.cancel(request)
  }

  /**
   * Start one sidechat thread: fork the parent's log up to the cut into a
   * `subagent`-origin child whose inherited prefix is reference context, and
   * deliver the boundary plus an optional first question.
   * @param request - parent Session, optional exact inclusive cut, optional first question.
   * @param signal - caller cancellation for source reads and delivery.
   * @returns the new thread identity.
   */
  @Remote('sidechatStart')
  sidechatStart(request: SessionSidechatStartRequest, signal: AbortSignal): Promise<SessionSidechatStartValue> {
    return this.sidechat.start(request, signal)
  }

  /**
   * Deliver one follow-up message to a sidechat thread, resuming a cold
   * thread first; the first prompt injects the inheritance boundary and earns
   * the thread's durable label.
   * @param request - thread identity, message text, and correlation id.
   * @param signal - caller cancellation for resume and source reads.
   * @returns the acceptance, earned label, and model-follow outcome.
   */
  @Remote('sidechatPrompt')
  sidechatPrompt(request: SessionSidechatPromptRequest, signal: AbortSignal): Promise<SessionSidechatPromptValue> {
    return this.sidechat.prompt(request, signal)
  }

  /**
   * Cancel one sidechat thread's running turn, keeping its queued inbox.
   * @param request - thread whose active turn is cancelled.
   * @returns acknowledgement that cancellation was requested.
   */
  @Remote('sidechatCancel')
  sidechatCancel(request: SessionSidechatCancelRequest): SessionSidechatCancelValue {
    return this.sidechat.cancel(request)
  }

  /**
   * Read one sidechat thread's own durable events (tail-bounded) and its
   * live facts; the inherited prefix stays excluded.
   * @param request - thread identity.
   * @param signal - caller cancellation for persistence reads.
   * @returns the thread info and its own event tail.
   */
  @Remote('sidechatSnapshot')
  sidechatSnapshot(request: SessionSidechatSnapshotRequest, signal: AbortSignal): Promise<SessionSidechatSnapshotValue> {
    return this.sidechat.snapshot(request, signal)
  }

  /**
   * Release one sidechat thread's live Agent; its persisted history stays
   * and a later prompt resumes it.
   * @param request - thread whose live Agent is released.
   * @returns acknowledgement that the release was applied.
   */
  @Remote('sidechatRelease')
  sidechatRelease(request: SessionSidechatReleaseRequest): Promise<SessionSidechatReleaseValue> {
    return this.sidechat.release(request)
  }

  /**
   * Permanently delete one side conversation when its post-fork Host log contains no usage event;
   * an archived side conversation, a backend without Session deletion, and one that is not
   * released in time or that another process holds are left as they are.
   * @param request - side conversation Session identity.
   * @returns whether the Host deleted the side conversation.
   */
  @Remote('sidechatDeleteUnused')
  sidechatDeleteUnused(request: SessionSidechatDeleteUnusedRequest): Promise<SessionSidechatDeleteUnusedValue> {
    return this.sidechat.deleteUnused(request)
  }

  /**
   * List a parent Session's sidechat threads in creation order.
   * @param request - parent Session identity.
   * @param signal - caller cancellation for persistence reads.
   * @returns one row per sidechat thread, oldest first.
   */
  @Remote('sidechatThreads')
  sidechatThreads(request: SessionSidechatThreadsRequest, signal: AbortSignal): Promise<SessionSidechatThreadsValue> {
    return this.sidechat.threads(request, signal)
  }

  /**
   * Read one cold-safe, message-aligned Session history page.
   * @param request - durable address, backward cursor, and page budget.
   * @param signal - cancellation for persistence reads.
   * @returns one chronological page.
   */
  @Remote('page')
  page(request: SessionPageRequest, signal: AbortSignal): Promise<SessionPage> {
    return this.history.page(request, signal)
  }

  /**
   * Follow one Session log from its opening or resume cursor.
   * @param request - durable address and last committed sequence already held by the caller.
   * @param signal - cancellation owned by the Remote stream carrier.
   * @returns a complete opening snapshot followed by gap-free durable event
   *   frames and optional cursorless assistant-stream frames.
   */
  @Remote({ mode: 'stream' })
  follow(request: SessionFollowRequest, signal: AbortSignal): AsyncIterable<SessionFollowFrame> {
    return this.history.follow(request, signal)
  }

  /**
   * Read all registered projections without activating an Agent.
   * @param request - Session whose current values are required.
   * @param signal - cancellation for the Session observation.
   * @returns complete baseline, or null when the Session does not exist.
   */
  @Remote('projections')
  async projections(request: SessionProjectionsRequest, signal: AbortSignal): Promise<SessionProjectionsValue> {
    const { sessionId } = request
    if (sessionId.length === 0) {
      throw new RemoteError('gateway/bad-request', 'sessionId must not be empty', {})
    }
    try {
      using observation = await this.ctx.sessionQuery.observeSession(sessionId, { signal })
      const projections = observation.projections
      if (projections === undefined) {
        throw new RemoteError('session/projections-unavailable', 'Session projections are unavailable', {})
      }
      return { asOfSeq: projections.asOfSeq, values: projections.values as SessionProjectionValues }
    } catch (error: unknown) {
      if (error instanceof SessionQueryError && error.code === 'SESSION_QUERY_SESSION_NOT_FOUND') return null
      if (signal.aborted
        || (error instanceof SessionQueryError && error.code === 'SESSION_QUERY_ABORTED')) {
        throw new RemoteError('gateway/cancelled', 'Session projection read was cancelled', {}, { cause: error })
      }
      if (error instanceof RemoteError) throw error
      throw new RemoteError('gateway/internal', 'Session projection read failed', {}, { cause: error })
    }
  }

  /**
   * Stream a complete live-control baseline followed by replacement frames.
   * @param signal - cancellation owned by the Remote stream carrier.
   * @returns one complete baseline followed by live replacement frames.
   */
  @Remote({ mode: 'stream' })
  control(signal: AbortSignal): AsyncIterable<SessionControlFrame> {
    return this.controlState.control(signal)
  }


}

export { buildModelCatalog }
export default SessionController
