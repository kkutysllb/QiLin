/** Per-Session target-neutral Conversation assembly. */
import { Service, type Context } from '@qilin-agent/kylin'
import type { ImageAttachmentRef } from '@qilin-agent/attachment'
import type {
  ISessions, SessionBinding, SessionEventSource, SessionEventWindow,
} from '@qilin-agent/api-session-controller/client'
import type { SessionEvent, SessionId } from '@qilin-agent/session/types'
import { WeakMapWithValues } from '@qilin-agent/util-values'
import {
  createSnapshotStore, type ObservableSnapshot, type SnapshotStore,
} from '@qilin-agent/client-store'
import type {
  ConversationPublication, ConversationViewSnapshotMap,
  ConversationViewSnapshotStore,
} from '../contract/conversation.ts'
import type { ConversationSnapshot } from '../contract/snapshot.ts'
import type {
  ConversationPromptSnapshot, RequestPromptInspection, SystemPromptNode,
} from '../contract/request-inspection.ts'
import { inspectRequestPrompt } from '../contract/request-inspection.ts'
import { inspectSystemPrompt, type SystemPromptState } from '../contract/system-prompt.ts'
import { ConversationNodeAssembler } from './assembler.ts'
import type { SessionInputResolver } from '../contract/input.ts'
import { ConversationEventRegistry } from './event-registry.ts'
import { DEFAULT_MAX_CACHED_IMAGE_BYTES, HistoricalImageCache } from './historical-images.ts'
import { ConversationGroupRegistry } from './group-registry.ts'
import { ConversationInteractionRegistry } from './interaction-registry.ts'
import { ConversationViewRegistry } from './view-registry.ts'

/** Observable faces published for one Session's Conversation assembly. */
export interface ConversationBinding {
  readonly snapshot: ObservableSnapshot<ConversationSnapshot>
  /**
   * Identity-stable source of the latest turn number, undefined unless its start is loaded and it remains open.
   * Turn changes publish synchronously, including without an active View.
   */
  readonly openTurn: ObservableSnapshot<number | undefined>
  /**
   * Add one selected target to the Session's monotonic active set.
   * @param target - registered or subsequently registered Conversation target.
   */
  activate(target: string): void
  /**
   * Resolve one target-owned snapshot source.
   * The first subscriber activates the target unless shell selection already
   * activated it; activation lasts for the remaining Session lifetime.
   * @param target - registered Conversation target.
   * @returns identity-stable source following the target.
   */
  target<Target extends Extract<keyof ConversationViewSnapshotMap, string>>(
    target: Target,
  ): ObservableSnapshot<ConversationViewSnapshotMap[Target] | undefined>
}

class BoundConversation implements ConversationBinding {
  readonly snapshot: SnapshotStore<ConversationSnapshot>
  readonly openTurn: SnapshotStore<number | undefined>
  private readonly viewStore: ConversationViewSnapshotStore
  private readonly targetSources = new Map<string, ObservableSnapshot<unknown>>()
  private revision = -1
  private frame: number | undefined
  private disposeFeed: () => void = () => {}

  constructor(
    feed: SessionEventSource,
    private readonly assembler: ConversationNodeAssembler,
  ) {
    this.viewStore = assembler
    this.snapshot = createSnapshotStore(this.currentSnapshot())
    this.openTurn = createSnapshotStore(assembler.openTurn())
    this.replace(feed.getSnapshot())
    this.disposeFeed = feed.subscribe(() => {
      this.accept(feed.getSnapshot())
    })
  }

  target<Target extends Extract<keyof ConversationViewSnapshotMap, string>>(
    target: Target,
  ): ObservableSnapshot<ConversationViewSnapshotMap[Target] | undefined> {
    let source = this.targetSources.get(target)
    if (source === undefined) {
      const views = this.viewStore as unknown as { get(key: string): unknown }
      source = {
        getSnapshot: () => views.get(target),
        subscribe: (listener) => {
          const unsubscribe = this.snapshot.subscribe(listener)
          this.activate(target)
          return unsubscribe
        },
      }
      this.targetSources.set(target, source)
    }
    return source as ObservableSnapshot<ConversationViewSnapshotMap[Target] | undefined>
  }

  activate(target: string): void {
    if (this.assembler.activateTarget(target)) this.snapshot.set(this.currentSnapshot())
    this.openTurn.set(this.assembler.openTurn())
  }

  rebuild(): void { this.publish(this.assembler.rebuildRegistry()) }

  dispose(): void {
    this.cancelFrame()
    this.disposeFeed()
  }

  private replace(window: SessionEventWindow): void {
    this.revision = window.revision
    this.publish(this.assembler.replaceWindow(window.entries, window.hasMore))
  }

  private accept(window: SessionEventWindow): void {
    if (window.revision === this.revision) return
    if (window.revision !== this.revision + 1 || window.change.kind === 'replace') {
      this.replace(window)
      return
    }
    this.revision = window.revision
    switch (window.change.kind) {
      case 'prepend':
        this.publish(this.assembler.prepend(window.change.entries, window.hasMore))
        return
      case 'append': {
        let publication: ConversationPublication = 'none'
        for (const event of window.change.entries) {
          const next = this.assembler.append(event)
          if (next === 'immediate' || publication === 'none') publication = next
        }
        this.publish(publication)
        return
      }
      case 'settle-assistant':
        this.publish(this.assembler.settleAssistant(
          window.change.attemptId,
          window.change.entry,
        ))
        return
    }
  }

  private publish(publication: ConversationPublication): void {
    if (publication === 'none') return
    if (publication === 'animation-frame' && typeof requestAnimationFrame === 'function') {
      if (this.frame !== undefined) return
      // Cross three paint opportunities before publishing high-frequency stream updates.
      this.frame = requestAnimationFrame(() => {
        this.frame = requestAnimationFrame(() => {
          this.frame = requestAnimationFrame(() => {
            this.frame = undefined
            this.flush()
          })
        })
      })
      return
    }
    this.cancelFrame()
    this.flush()
  }

  private cancelFrame(): void {
    if (this.frame !== undefined && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.frame)
    }
    this.frame = undefined
  }

  private flush(): void {
    if (this.assembler.flush()) this.snapshot.set(this.currentSnapshot())
    this.openTurn.set(this.assembler.openTurn())
  }

  private currentSnapshot(): ConversationSnapshot {
    return {
      views: this.viewStore,
      activeTargets: this.assembler.activityTargets(),
    }
  }
}

interface BindingRecord {
  readonly source: SessionBinding
  readonly binding: BoundConversation
  disposeScope: () => void
}

/**
 * The shell's View-selection delegate: the selection store is framework-bound
 * per mounted occurrence, so the shell's own registration installs this
 * delegate on the service, and cross-package callers reach View switching
 * through {@link UiConversation.openView}.
 */
export interface ConversationViewSelection {
  /** The Session whose shell selection store this delegate writes. */
  readonly sessionId: SessionId
  /**
   * Resolve one View against the roster and write the shell's selection.
   * @param view - the preferred View id; the roster resolves the fallback.
   * @param focus - optional one-shot target-owned focus identity for the resolved View.
   */
  select(view: string, focus?: string): void
}
/** Root service owning Conversation registries and per-Session bindings. */
export class UiConversation extends Service {
  /** Registry of event matchers and target snapshot builders. */
  readonly events: ConversationEventRegistry
  /** Registry of target View definitions. */
  readonly views: ConversationViewRegistry
  /** Business grouping rules over already materialized target Nodes. */
  readonly groups: ConversationGroupRegistry
  /** Registry of plugin-owned text gesture handlers. */
  readonly interactions: ConversationInteractionRegistry
  private readonly bindings = new WeakMapWithValues<SessionBinding, BindingRecord>()
  private readonly images: HistoricalImageCache
  private viewSelection: ConversationViewSelection | undefined
  private pendingView: { sessionId: SessionId; view: string; focus?: string } | undefined

  /**
   * @param ctx - owning Client context.
   * @param sessions - Session Controller object layer.
   * @param maxConcurrentImageReads - attachment reads kept in flight for rendered images.
   * @param maxCachedImageBytes - byte ceiling for cached durable image URLs; the oldest
   *   rendered image evicts first and re-reads when its mounted `<img>` fails.
   */
  constructor(
    ctx: Context,
    private readonly sessions: ISessions,
    maxConcurrentImageReads: number,
    maxCachedImageBytes: number = DEFAULT_MAX_CACHED_IMAGE_BYTES,
  ) {
    super(ctx, 'uiConversation')
    this.events = new ConversationEventRegistry(ctx)
    this.views = new ConversationViewRegistry(ctx)
    this.groups = new ConversationGroupRegistry(ctx, this.views)
    this.interactions = new ConversationInteractionRegistry(ctx)
    this.images = new HistoricalImageCache(ctx, sessions, maxConcurrentImageReads, maxCachedImageBytes)
    const rebuild = (): void => {
      for (const record of this.bindings.values) record.binding.rebuild()
    }
    let rebuildQueued = false
    const scheduleRebuild = (): void => {
      if (rebuildQueued) return
      rebuildQueued = true
      queueMicrotask(() => {
        rebuildQueued = false
        rebuild()
      })
    }
    ctx.effect(() => {
      const disposeEvents = this.events.subscribe(scheduleRebuild)
      const disposeViews = this.views.subscribe(scheduleRebuild)
      const disposeGroups = this.groups.subscribe(scheduleRebuild)
      return () => {
        disposeGroups()
        disposeViews()
        disposeEvents()
        for (const record of [...this.bindings.values]) this.drop(record, true)
      }
    }, 'ui-conversation assembly')
  }

  /**
   * Install the shell's View-selection delegate. The Conversation shell calls
   * this once while mounting; the delegate carries the registered roster and
   * the selection store, both apply-closure state.
   * @param selection - the delegate to install, replacing any earlier one.
   */
  attachViewSelection(selection: ConversationViewSelection): void {
    this.viewSelection = selection
  }

  /**
   * Select one registered View for one Session — the cross-package View
   * switcher, SessionId-explicit like {@link fillDraft}. The mounted shell
   * applies its own Session's request at once; a request for another Session
   * stays queued until that Session's shell mounts, and the newest request
   * for one Session wins. A Session without a binding ignores the request.
   * @param sessionId - the Session whose View switches.
   * @param view - the preferred View id; the roster resolves the fallback.
   * @param focus - optional one-shot target-owned focus identity for the resolved View.
   */
  openView(sessionId: SessionId, view: string, focus?: string): void {
    if (this.sessions.binding(sessionId) === undefined) return
    if (this.viewSelection?.sessionId === sessionId) {
      this.pendingView = undefined
      this.viewSelection.select(view, focus)
      return
    }
    this.pendingView = { sessionId, view, ...focus === undefined ? {} : { focus } }
  }

  /**
   * Consume the View request queued for one Session; the Session's shell
   * store apply runs the returned preference at mount, ahead of the persisted
   * one. A Session with no queued request reads null.
   * @param sessionId - the Session whose shell is mounting.
   * @returns the queued View preference and optional focus, or null.
   */
  takeViewSelection(sessionId: SessionId): { view: string; focus?: string } | null {
    if (this.pendingView === undefined || this.pendingView.sessionId !== sessionId) return null
    const selection = this.pendingView
    this.pendingView = undefined
    return { view: selection.view, ...selection.focus === undefined ? {} : { focus: selection.focus } }
  }

  /**
   * Resolve the Conversation binding for one Controller binding or Session id.
   * @param source - Session binding or identity.
   * @returns stable Conversation binding.
   */
  binding(source: SessionBinding | SessionId): ConversationBinding {
    const sessionId = typeof source === 'string' ? source : source.sessionId
    const owner = typeof source === 'string' ? this.sessions.binding(source) : source
    if (owner === undefined) throw new Error(`uiConversation.binding: unknown session "${sessionId}"`)
    if (this.sessions.binding(sessionId) !== owner) {
      throw new Error(`uiConversation.binding: inactive session "${sessionId}"`)
    }
    const current = this.bindings.get(owner)
    if (current !== undefined) return current.binding
    const binding = new BoundConversation(
      owner.eventSource,
      new ConversationNodeAssembler(this.events, this.views, this.groups),
    )
    const record: BindingRecord = { source: owner, binding, disposeScope: () => {} }
    this.bindings.set(owner, record)
    const disposeScope = owner.ctx.effect(
      () => () => { this.drop(record, false) },
      'ui-conversation binding',
    )
    record.disposeScope = () => { void disposeScope() }
    return binding
  }

  /**
   * Resolve one session-authorized durable image URL, cached per Session so
   * every Conversation target shares one read and one browser URL.
   * @param sessionId - Session authorization and lifetime scope.
   * @param attachment - Durable image reference from a session event.
   * @returns browser URL valid until the Session binding is released.
   */
  imageUrl(sessionId: SessionId, attachment: ImageAttachmentRef): Promise<string> {
    return this.images.resolve(sessionId, attachment)
  }

  /**
   * Read a cached durable image URL synchronously when one is available.
   * @param sessionId - Session authorization and lifetime scope.
   * @param attachment - Durable image reference from a session event.
   * @returns current preview or canonical URL, if cached.
   */
  peekImageUrl(sessionId: SessionId, attachment: ImageAttachmentRef): string | undefined {
    return this.images.peek(sessionId, attachment)
  }

  /**
   * Replace one Session's composer draft with `text` — the transcript
   * "edit this message and resend" entry. Resolves the Session's resident
   * input shell through the conversation service's input registry; no-op
   * when the session has no shell. SessionId-explicit, like {@link imageUrl},
   * so a call from any package needs no scope-addressed service inject.
   * @param sessionId - target Session.
   * @param text - full draft text.
   */
  fillDraft(sessionId: SessionId, text: string): void {
    const owner = this.sessions.binding(sessionId)
    if (owner === undefined) return
    const conversation = this.ctx.get('conversation') as
      | { readonly input: SessionInputResolver }
      | undefined
    conversation?.input.for(owner.ctx).setDraft(text)
  }

  /**
   * Re-run one Session's last ended turn over its existing surface with no new
   * human input. The Host records the `turn/retry` marker instead of admitting
   * another `user/message`. SessionId-explicit, like {@link fillDraft}; a
   * Session without a binding is ignored.
   * @param sessionId - target Session.
   * @param turn - exact last ended turn to re-run.
   * @returns completion; a rejected retry rejects with the Host failure.
   */
  async retryTurn(sessionId: SessionId, turn: number): Promise<void> {
    const binding = this.sessions.binding(sessionId)
    if (binding === undefined) return
    const result = await binding.session.retry(turn)
    if (!result.ok) throw new Error(`conversation.retryTurn failed: ${result.error.code}: ${result.error.message}`)
  }

  /**
   * Send one prompt into a Session without touching the composer draft — the
   * transcript "continue generating" entry. SessionId-explicit, like
   * {@link fillDraft}; a Session without a binding is ignored.
   * @param sessionId - target Session.
   * @param text - prompt text sent verbatim as one text block.
   * @returns completion; a rejected prompt rejects with the Host failure.
   */
  async sendText(sessionId: SessionId, text: string): Promise<void> {
    const binding = this.sessions.binding(sessionId)
    if (binding === undefined) return
    const result = await binding.session.prompt([{ type: 'text', text }], 'queue')
    if (!result.ok) throw new Error(`conversation.sendText failed: ${result.error.code}: ${result.error.message}`)
  }

  /**
   * Append `text` after one Session's composer draft, leaving the draft's
   * existing text and reference chips in place. Dispatched as the scoped
   * insert event against the revision the draft is read at, so a concurrent
   * edit makes the shell refuse the insert instead of splicing into moved
   * text; a non-empty draft that does not already end in whitespace gains one
   * separating newline. SessionId-explicit, like {@link fillDraft}, so a call
   * from any package needs no scope-addressed service inject.
   * @param sessionId - target Session.
   * @param text - text to append.
   * @returns whether the resident input shell applied the insert.
   */
  insertDraft(sessionId: SessionId, text: string): boolean {
    const owner = this.sessions.binding(sessionId)
    if (owner === undefined) return false
    const conversation = this.ctx.get('conversation') as
      | { readonly input: SessionInputResolver }
      | undefined
    if (conversation === undefined) return false
    const input = conversation.input.for(owner.ctx)
    const { draft, draftRev } = input.state.getSnapshot()
    const separator = draft === '' || /\s$/u.test(draft) ? '' : '\n'
    return owner.ctx.bail(owner.ctx, 'slash/input-insert-text', {
      text: `${separator}${text}`,
      span: { start: draft.length, end: draft.length, draftRev },
    }) === true
  }

  /**
   * Adopt an already-displayable URL for one durable reference (see
   * HistoricalImageCache.seed): the transcript node then renders it without a
   * byte round-trip.
   * @param sessionId - Session authorization and lifetime scope.
   * @param attachment - Durable image reference the URL displays.
   * @param url - browser URL to adopt.
   * @returns whether the cache took URL ownership.
   */
  seedImageUrl(sessionId: SessionId, attachment: ImageAttachmentRef, url: string): boolean {
    return this.images.seed(sessionId, attachment, url)
  }

  /**
   * Interpret a system message or surface replacement for target-owned prompt Definitions.
   * @param previous - System facts at the preceding relevant loaded event.
   * @param event - Durable system message or positional replacement.
   * @returns Immutable prompt interpretation at this event.
   */
  inspectSystemPrompt(previous: SystemPromptState | undefined, event: SessionEvent): SystemPromptState {
    return inspectSystemPrompt(previous, event)
  }

  /**
   * Canonicalize one `request/header` event against the previous prompt state
   * and the `system/message` node in force.
   *
   * A pure interpretation shared by the Chat and Trajectory Definitions, exposed
   * as a service method because cross-plugin value imports are forbidden in
   * client bundles.
   * @param previous - prompt recorded by the preceding loaded header, if any.
   * @param event - the `request/header` session event to interpret.
   * @param system - effective prompt after loaded surface replacements, if any.
   * @returns the canonical prompt snapshot and any model-visible change.
   */
  inspectRequestPrompt(
    previous: ConversationPromptSnapshot | undefined,
    event: SessionEvent<'request/header'>,
    system: SystemPromptNode | undefined,
  ): RequestPromptInspection {
    return inspectRequestPrompt(previous, event, system)
  }

  private drop(record: BindingRecord, releaseScope: boolean): void {
    if (this.bindings.get(record.source) !== record) return
    this.bindings.delete(record.source)
    record.binding.dispose()
    if (releaseScope) record.disposeScope()
  }
}
