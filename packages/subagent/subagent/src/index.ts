/**
 * Service Definition for the subagent capability seam (`ctx.subagents`): a named-provider registry plus a
 * capability-validating asynchronous start API. Providers establish a
 * child before returning its run, so fulfillment is the single publication and
 * ownership-transfer boundary.
 *
 * Multiple providers coexist: each registers under a unique name and callers
 * select one by name.
 *
 * This package owns the Service Definition role of the capability seam. Service Providers
 * (`@qilin-agent/subagent-spawn-in-process`, `-fork`, `-acp`) and the model-facing
 * consumer (`@qilin-agent/tool-subagent`) are separate packages.
 *
 * `startActivation` establishes every child under the activation manager, which
 * owns execution, result delivery, and resource release. Local providers seed
 * resumable Agents; external providers return a single execution handle.
 * `sendMessage` steers between adjacent local Agents without exposing
 * whether a child is resident. Discovery combines real child Sessions with
 * parent-owned records for external executions.
 * Direct discovery reads parent catalogs; descendants recursively read reachable
 * child catalogs. External entries are leaves without local Sessions.
 *
 * Same-process providers are trusted typed collaborators. Requests, provider
 * descriptors, results, and lifecycle payloads are borrowed immutable values;
 * serialization and hostile-input validation belong at real process, worker,
 * persistence, and model boundaries.
 *
 * @module @qilin-agent/subagent
 */
import type { Volatile } from '@qilin-agent/kylin'

import { Context } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import type {} from '@qilin-agent/working-directory'
import type {} from '@qilin-agent/attachment'
import { scopeTarget } from '@qilin-agent/scope'
import type { Scoped } from '@qilin-agent/scope'
import { assertObjectJsonSchema } from '@qilin-agent/tools'
import type { ContentBlock, MessageId, MessageSource, ReasoningEffortId } from '@qilin-agent/llm'
import type { Agent, ModelSelection } from '@qilin-agent/agent'
import type { SessionId } from '@qilin-agent/session'
import { canonicalClientTimeZone } from '@qilin-agent/util-time'
import { Remote, RemoteError, TypertRemoteService, principalOf, type Principal } from '@qilin-agent/typert-protocol'
import {
  rejectModelSelection, rejectPermissionSwitch, rejectPrompt, validateControlRequest,
} from './control.ts'
import type {
  SubagentDelivery,
  SubagentInterruptReceipt,
  SubagentPromptReceipt,
  SubagentPromptRequest,
  SubagentPromptRequestId,
  SubagentSelectModelReceipt,
  SubagentSelectModelRequest,
  SubagentSetPermissionReceipt,
  SubagentSetPermissionRequest,
} from './control-types.ts'
import type {
  ChildRouteDefaults,
  SubagentCapabilities,
  SubagentCapacity,
  SubagentActivation,
  SubagentActivationSpec,
  SubagentInterruptAuthority,
  SubagentModelSelectAuthority,
  SubagentPermissionSetAuthority,
  SubagentProvider,
  SubagentRunEndInfo,
  SubagentRunInfo,
  SubagentSendMessageOptions,
  SubagentStartRequest,
  SettlementFlushOptions,
  SettlementFlushReport,
} from './types.ts'
import { brandString } from '@qilin-agent/brand'
import { SubagentError } from './error.ts'
import { assertChildRouteAuthorized, resolveChildRoute } from './child-route.ts'
import type { ChildRoutePolicyProvider, ChildRoutePreference } from './child-route.ts'
import { assertSubagentMaxDepth } from './depth.ts'
import { createActivationObserver, createLifecycleEmitter } from './lifecycle.ts'
import type { ActivationObserver, LifecycleEmitter } from './lifecycle.ts'
import SubagentManager, { requireSettlementFlushDeadline } from './manager.ts'
import { listChildren as listSubagentChildren, listDescendants as listSubagentDescendants } from './list-children.ts'
import type { SubagentDescendantListEntry } from './list-children.ts'
import { installSubagentArchiveAdmission } from './archive-admission.ts'
import type { SubagentCatalogEntry } from './projection-types.ts'
import { subagentIdentityProjectionDefinition, subagentTimingProjectionDefinition } from './projection.ts'
import { subagentCatalogProjectionDefinition } from './catalog.ts'
import { deliverSubagentPrompt } from './internal.ts'

export type {} from './catalog.ts'
export * from './out-of-process.ts'
export { AssistantOutputFold, finalAssistantOutput } from './assistant-output.ts'
export { SubagentRunId } from './types.ts'
export {
  assertAllowedModelRoutes, assertChildRouteAuthorized, modelRouteKey,
  resolveChildRoute, routeAllowedByPolicy,
} from './child-route.ts'
export type { AllowedModelRoute, ChildRouteDefaults } from './types.ts'
export type { ChildRoutePolicyProvider, ChildRoutePreference } from './child-route.ts'
export type {
  SubagentCapabilities,
  SubagentCapacity,
  SubagentActivation,
  SubagentActivationSpec,
  SubagentInterruptAuthority,
  SubagentModelSelectAuthority,
  SubagentPermissionSetAuthority,
  SubagentProvider,
  SubagentResult,
  SubagentRun,
  SubagentSendMessageOptions,
  SubagentStartRequest,
  ResolvedSubagentStartRequest,
  SettlementFlushOptions,
  SettlementFlushReport,
  SettlementFlushStop,
  SubagentStopReason,
  SubagentStopReasonMap,
} from './types.ts'
export {
  foldSubagentDescriptor,
  snapshotSubagentDescriptor,
  SUBAGENT_DESCRIPTOR_VERSION,
} from './descriptor.ts'
export type {
  ContinuableSubagentDescriptorData,
  ContinuableSubagentDescriptorInput,
  OneShotSubagentDescriptorData,
  SubagentDescriptorData,
} from './descriptor.ts'
export { STRUCTURED_OUTPUT_TOOL } from './structured.ts'
export { SubagentError } from './error.ts'
export { assertSubagentMaxDepth, delegationDepthOf } from './depth.ts'
export {
  appendDelegatedPolicyOverrides,
  applyChildComposition,
  captureDelegatedPolicyOverrides,
  childSessionMeta,
  parentAgentOptionsForDelegation,
  resolveChildAgentOptions,
  resolveChildDepth,
  SubagentDepthError,
} from './child-agent.ts'
export type { ChildComposition, DelegatedPolicyOverrides } from './child-agent.ts'
export type { AgentMessageSource, SubagentSettledMessageSource } from './continuation-messages.ts'
export type * from './control-types.ts'
export type { SubagentDescendantListEntry } from './list-children.ts'
export type { SubagentRunEndInfo, SubagentRunInfo } from './types.ts'
export type { SubagentCatalogEntry, SubagentIdentityProjection, SubagentTimingProjection } from './projection-types.ts'

declare module '@qilin-agent/kylin' {
  interface Context {
    subagents: SubagentRuntime
  }

  interface Events {
    /**
     * A provider became resolvable in the registry.
     * @param provider - the registered provider.
     * @mode emit
     */
    'subagent/provider-added'(provider: SubagentProvider): void
    /**
     * A provider left the registry. Accepted runs remain holder-owned.
     * @param name - the provider name that no longer resolves.
     * @mode emit
     */
    'subagent/provider-removed'(name: string): void
    /**
     * A provider established a published child. For in-process providers,
     * `ctx.agents.get(info.id)` resolves during this notification.
     * Scope-filtered dispatch keys the carrier by the delegating parent, so a
     * parent-scoped listener observes only its own delegations. Paired with
     * `subagent/end`.
     * @param info - the provider and published child identity.
     * @mode emit
     * @qilinScopeScan unsupported
     */
    'subagent/start'(this: Scoped<SubagentRuntime>, info: SubagentRunInfo): void
    /**
     * A published child settled. Scope-filtered dispatch uses the same delegating
     * parent carrier as `subagent/start`, so the lifecycle pair reaches the
     * same scoped audience.
     * @param info - the run identity and terminal outcome.
     * @mode emit
     * @qilinScopeScan unsupported
     */
    'subagent/end'(this: Scoped<SubagentRuntime>, info: SubagentRunEndInfo): void
  }
}

/**
 * Durable attribution of one browser-authored follow-up. The Session
 * Controller declares this `user-rpc` message source and depends on this
 * package, so the fields are spelled here: `MessageSource`'s `user` member
 * accepts the record and the correlation id rides the durable message the
 * Client reconciles its optimistic prompt against.
 */
interface BrowserPromptSource {
  readonly kind: 'user'
  readonly rpcId: SubagentPromptRequestId
  readonly clientTimeZone?: string
  /** Caller that submitted this follow-up, written only when it is not the owner; absent means the owner. */
  readonly principal?: Principal
}

/** Host configuration for continuable subagent capacity and delegation routes. */
export interface Config {
  /** Maximum live children sharing uninterrupted continuable parent links; defaults to 8. */
  maxActiveSubagents: Volatile<number>
  /** Default delegation depth for tools without an explicit limit; defaults to 1. */
  maxDepth: Volatile<number>
  /**
   * Child LLM route every delegation starts on unless it names one. A provider
   * that advertises its own default route wins over this value, and a provider
   * that inherits the parent context ignores both so its child keeps the
   * inherited conversation prefix.
   */
  childRouteDefaults?: ChildRouteDefaults
}

/** Named provider registry with managed activations, durable discovery, and local child messaging. */
export class SubagentRuntime extends TypertRemoteService {
  static Config = z.object({
    maxDepth: z.number().step(1).min(0).max(Number.MAX_SAFE_INTEGER).default(1).volatile(),
    maxActiveSubagents: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(8).volatile(),
    // Both halves of a route are required together: a half-named default would
    // pair one deployment's provider with another's model at every start.
    childRouteDefaults: z.object({
      provider: z.string().required(),
      model: z.string().required(),
      reasoningEffort: z.string().min(1),
    }).default(undefined as unknown as ChildRouteDefaults),
  })
  static inject = ['workingDirectory']
  private providers = new Map<string, SubagentProvider>()
  /**
   * User preference registered by the delegation-tool settings row, read on
   * every start so a settings save applies without a restart.
   */
  private childRoutePreference: ChildRoutePreference | undefined
  /** Live model-selection setting authorizing explicit child routes; absent leaves the seam unbounded. */
  private childRoutePolicyProvider: ChildRoutePolicyProvider | undefined
  private manager: SubagentManager | undefined
  /**
   * The contained lifecycle-edge publisher. Built here because scoped dispatch
   * keys its carrier by this exact service instance, whose own context filter
   * composes into the carrier.
   */
  private readonly emitLifecycle: LifecycleEmitter

  constructor(ctx: Context, private config: Config) {
    super(ctx, 'subagents')
    this.emitLifecycle = createLifecycleEmitter(this.ctx, parent => scopeTarget(this, parent))
    ctx.inject(['agents'], (childCtx: Context) => {
      const manager = new SubagentManager(childCtx, {
        observeActivation: (provider, childId, parent) => this.observeActivation(provider, childId, parent),
      }, () => this.config.maxActiveSubagents.get())
      this.manager = manager
      childCtx.effect(() => () => {
        /* v8 ignore else -- one injected binding owns the slot until its fiber disposes. */
        if (this.manager === manager) this.manager = undefined
      }, 'subagents.managerBinding()')
    })
    ctx.inject(['sessionProjections'], (projectionCtx) => {
      projectionCtx.sessionProjections.register(subagentCatalogProjectionDefinition)
      projectionCtx.sessionProjections.register(subagentTimingProjectionDefinition)
      projectionCtx.sessionProjections.register(subagentIdentityProjectionDefinition)
    })
    // Archive admission: this runtime is the owner that knows which live
    // children descend from a Session and how a parent stops them.
    ctx.inject(['agents'], (agentsCtx: Context) => { installSubagentArchiveAdmission(agentsCtx) })
  }

  /**
   * Resolve a delegation tool's depth policy against the current user setting.
   * @param configured - Explicit tool limit, or provider-managed for external delegation.
   * @returns The numeric limit, or undefined when the provider owns depth enforcement.
   */
  resolveMaxDepth(configured?: number | 'provider-managed'): number | undefined {
    if (configured === 'provider-managed') return undefined
    if (configured !== undefined) return configured
    const depth = this.config.maxDepth.get()
    assertSubagentMaxDepth(depth)
    return depth
  }

  /**
   * Register the user-selected default child route the seam applies when a
   * start names none. The delegation-tool settings row owns it, so a saved
   * preference applies to the next start without a restart.
   * The most recently registered preference wins, so a recomposed settings row
   * replaces its predecessor; its disposer clears the seam.
   * @param preference - reads the current preference; an absent value falls back to the deployment base.
   * @returns disposer that clears the registered preference.
   */
  setChildRoutePreference(preference: ChildRoutePreference): () => void {
    this.childRoutePreference = preference
    return () => { this.childRoutePreference = undefined }
  }

  /**
   * Register the live child-route authorization provider read when a start
   * names an explicit route. The most recently registered provider wins; its
   * disposer clears the registration.
   * @param provider - reads the current allowed routes, or undefined while selection is disabled.
   * @returns disposer that clears the registered provider.
   */
  setChildRoutePolicyProvider(provider: ChildRoutePolicyProvider): () => void {
    this.childRoutePolicyProvider = provider
    return () => { this.childRoutePolicyProvider = undefined }
  }

  /**
   * Start a local child under its reserved identity.
   * @param spec - local task, reserved child id, and result recipient.
   * @returns activation with its accepted initial message id.
   */
  startActivation(spec: SubagentActivationSpec & { readonly childId: SessionId }):
  Promise<SubagentActivation & { readonly messageId: MessageId }>
  /**
   * Start a local or external child.
   * @param spec - task, backend, and result recipient.
   * @returns activation with a message id only for local children.
   */
  startActivation(spec: SubagentActivationSpec): Promise<SubagentActivation>
  /**
   * Establish a managed child with backend-specific execution capabilities.
   * @param spec - task, backend, and result recipient.
   * @returns identities, execution result, and exact-activation disposal. A reserved
   * childId requires a local backend and guarantees an accepted messageId.
   */
  async startActivation(spec: SubagentActivationSpec): Promise<SubagentActivation> {
    const provider = this.expectProvider(spec.provider)
    if (spec.childId !== undefined && provider.continuable !== true) {
      throw new SubagentError('reserved child ids require a local backend', 'UNSUPPORTED_CAPABILITY')
    }
    assertSubagentMaxDepth(spec.request.maxDepth)
    const explicitRoute = spec.request.agentOptions?.provider !== undefined
      && spec.request.agentOptions.model !== undefined
    // Resolve the default route before capability checks: the resolved route is
    // what the provider must actually support. The user preference overrides
    // the deployment base because it is the more specific choice.
    const preference = this.childRoutePreference?.()
    const request = resolveChildRoute(preference ?? this.config.childRouteDefaults, provider, spec.request)
    if (explicitRoute && this.childRoutePolicyProvider !== undefined) {
      assertChildRouteAuthorized(request.parent, request.agentOptions, this.childRoutePolicyProvider())
    }
    this.assertCapabilities(provider, { ...request, signal: spec.signal })
    const manager = this.requireManager()
    if (this.ctx.get('agents')?.get(request.parent.id) !== request.parent) {
      throw new SubagentError('subagent creation requires the exact live parent agent', 'UNAUTHORIZED')
    }
    if (request.outputSchema !== undefined) assertObjectJsonSchema(request.outputSchema)
    const resolved: typeof spec = { ...spec, request }
    if (provider.continuable === true) {
      return manager.startLocal(resolved, () => {
        this.assertProviderCurrent(provider)
        return provider
      })
    }
    // oxlint-disable-next-line typescript/no-non-null-assertion -- registration requires start unless continuable.
    const start = provider.start!.bind(provider)
    return manager.startExternal(resolved, (externalRequest) => {
      this.assertProviderCurrent(provider)
      return start(externalRequest)
    })
  }

  /**
   * Observe the shared concurrency capacity of the caller's subagent tree.
   * @param caller - exact live root or resident tree member.
   * @returns occupied slots and the current limit; this observation reserves no capacity.
   */
  capacityOf(caller: Agent): SubagentCapacity {
    return this.requireManager().capacityOf(caller)
  }

  /**
   * Join progressing descendants without cancelling them. Idle descendants whose
   * inboxes require a later wake stay resident and do not delay host completion.
   * @param parent - the exact parent whose descendant work is observed.
   * @returns whether work was joined; hosts recheck parent idle after true.
   */
  async waitForChildren(parent: Agent): Promise<boolean> {
    return this.manager?.waitForChildren(parent) ?? false
  }

  /**
   * Resolve the live subagent tree root from runtime ownership, independent of creator residency.
   * @param caller - exact live Agent selecting the subagent tree.
   * @returns the live subagent tree root.
   * @throws when the caller has no active runtime owner.
   */
  rootOf(caller: Agent): Agent {
    if (this.ctx.get('agents')?.get(caller.id) !== caller) {
      throw new SubagentError('subagent tree access requires the exact live caller', 'UNAUTHORIZED')
    }
    if (this.manager === undefined) {
      if (caller.session.header.origin === 'subagent') {
        throw new SubagentError('agent has no active runtime owner', 'UNAUTHORIZED')
      }
      return caller
    }
    return this.manager.rootOf(caller)
  }

  /**
   * Flush the settlement notices a closing host still owes one exact live parent.
   *
   * One bounded pass joins resident descendant settlement and, when notices are
   * queued for the parent, opens exactly one closure turn that claims the whole
   * batch as one step, so batch size adds no turns. The call declares closure for
   * that parent: a notice arriving from then on waits for a flush batch instead of
   * joining the parent's own turn, so the recorded order follows delivery order
   * rather than which turn happened to be running. A pass that cannot read its
   * batch publishes the notices into the parent's inbox before it returns, so a
   * later process still reads them. The deadline and optional cancellation bound
   * the wait, not the notice count: an expired pass reports the notices it left
   * unread, and callers report that number rather than dropping it.
   *
   * Idempotent per parent — concurrent hosts share one pass — and immediate when
   * the parent has no resident descendant and no queued notice.
   * @param parent - exact live parent whose host is closing.
   * @param options - wall-clock budget and optional caller cancellation.
   * @returns what the pass read, and any notice it left unread.
   * @throws {TypeError} when the deadline is not a positive safe integer.
   */
  async flushSettlementNotices(parent: Agent, options: SettlementFlushOptions): Promise<SettlementFlushReport> {
    const manager = this.manager
    // A manager-less composition owns no settlement notice, so there is nothing to flush.
    if (manager === undefined) {
      requireSettlementFlushDeadline(options.deadlineMs)
      return { woke: false, queued: 0, unread: 0 }
    }
    return manager.flushSettlementNotices(parent, options)
  }

  /**
   * Await one child's teardown and final Session flush by durable id. Resolves immediately when the
   * child is no longer resident (already stopped), shares one settlement across repeated awaits, and
   * is safe after disposal; the caller owns any timeout.
   * @param childId - durable child Session id.
   * @returns settlement after the child's teardown and final flush.
   */
  async awaitStopped(childId: SessionId): Promise<void> {
    await this.manager?.awaitStopped(childId)
  }

  /**
   * Steer one model-authored message to the sender's direct parent or direct
   * continuable child. A running target admits it at the nearest step boundary;
   * an idle target starts a turn, and an absent direct child cold-resumes from
   * persistence. The service derives durable sender attribution from the exact
   * live sender. Caller cancellation stops only pre-acceptance work.
   * @param sender - exact live Agent authorizing and originating the message.
   * @param targetId - durable direct-parent or direct-child session id.
   * @param content - model-authored content to deliver.
   * @param options - caller cancellation before inbox acceptance.
   * @returns the accepted message's inbox id.
   * @throws when continuation services are unavailable, adjacency is rejected,
   *   or the message was not admitted.
   */
  async sendMessage(
    sender: Agent,
    targetId: SessionId,
    content: ContentBlock[],
    options: SubagentSendMessageOptions,
  ): Promise<MessageId> {
    return this.requireManager().sendMessage(sender, targetId, content, options)
  }

  /**
   * Deliver one host-protocol message to a direct continuable child.
   * Symbol-keyed so host adapters can preserve their own source descriptors without
   * widening the public Service Definition or impersonating an Agent sender.
   * @param parent - exact live direct parent authorizing delivery.
   * @param childId - durable direct-child session id.
   * @param content - host-authored content to deliver.
   * @param source - durable host-protocol source descriptor.
   * @param signal - caller cancellation before inbox acceptance.
   * @param delivery - Queue as a distinct turn or Steer at the nearest step.
   * @returns the accepted message's inbox id.
   */
  private [deliverSubagentPrompt](
    parent: Agent,
    childId: SessionId,
    content: ContentBlock[],
    source: MessageSource,
    signal: AbortSignal,
    delivery: SubagentDelivery,
  ): Promise<MessageId> {
    return delivery === 'steer'
      ? this.requireManager().steerPrompt(parent, childId, content, source, signal)
      : this.requireManager().queuePrompt(parent, childId, content, source, signal)
  }

  /**
   * Interrupt one live child's current execution under a human parent
   * address or an exact live ancestor Agent. Fire-and-return: the cancel
   * signal is issued before this returns, but the target may keep running
   * until it observes the signal. Unclaimed pending inbox work, the Activation,
   * and published descendants are preserved; claimed work is not requeued.
   * Once the interrupted Agent is idle, a waking send resumes the parked FIFO
   * queue. External backends stop their single execution. An absent target
   * is an accepted no-op, as is a manager-less composition, which cannot own a
   * live Activation.
   * @param targetSessionId - the durable child session id to interrupt.
   * @param authority - the human parent address or exact live ancestor Agent.
   * @throws {SubagentError} `UNAUTHORIZED` when the authority does not own the
   *   live target.
   */
  interrupt(targetSessionId: SessionId, authority: SubagentInterruptAuthority): void {
    this.manager?.interrupt(targetSessionId, authority)
  }

  /**
   * Record one local child's next model choice without changing user defaults.
   * A live child records the event through its own Session; a cold continuable
   * child records it durably without loading an Agent.
   * @param childId - durable child Session id.
   * @param selection - complete route and optional explicit effort.
   * @param authority - trusted user operation or exact live ancestor Agent.
   * @param signal - cancellation before selection is recorded.
   * @returns the recorded choice after its durability barrier.
   */
  async selectModel(
    childId: SessionId,
    selection: Readonly<ModelSelection>,
    authority: SubagentModelSelectAuthority,
    signal: AbortSignal,
  ): Promise<ModelSelection> {
    return this.requireManager().selectModel(childId, selection, authority, signal)
  }

  /**
   * Switch one local child's permission preset without changing parent or
   * deployment defaults. A cold continuable child is briefly restored under
   * its live direct parent and closed after the switch persists.
   * @param childId - durable child Session id.
   * @param preset - configured preset name or live Auto.
   * @param authority - trusted user operation or exact live ancestor Agent.
   * @param signal - cancellation before the switch.
   * @returns the effective permission value after the switch.
   */
  async setPermission(
    childId: SessionId,
    preset: string,
    authority: SubagentPermissionSetAuthority,
    signal: AbortSignal,
  ): Promise<string> {
    return this.requireManager().setPermission(childId, preset, authority, signal)
  }

  /**
   * Close subagent admission below exact live parent Agents, stop only their
   * visible descendant Activations synchronously, then await admitted scoped
   * materializations and release those forests child-first. The scoped cutoff
   * lasts until each exact parent leaves the registry; unrelated parent trees
   * remain live.
   * @param parents - exact host-owned parent Agents entering teardown.
   * @returns once every retained descendant activation released its execution handle.
   * @throws an aggregate error after all branches settle when any failed.
   */
  async drainDescendants(parents: readonly Agent[]): Promise<void> {
    const manager = this.manager
    // An absent activation manager cannot own materialized children.
    if (manager === undefined) return
    await manager.drainDescendants(parents)
  }

  /**
   * Release selected resident direct children of one exact live
   * parent. Other children of the same parent remain admitted and resident.
   * Absent targets and a manager-less composition are accepted no-ops.
   * @param parent - exact live direct parent authorizing the selected release.
   * @param childIds - durable direct-child ids to release when resident.
   * @returns once every selected activation released its execution handle.
   * @throws {SubagentError} `UNAUTHORIZED` when a resident target belongs to a
   *   different parent or the supplied parent identity is stale.
   */
  async drainChildren(parent: Agent, childIds: readonly SessionId[]): Promise<void> {
    const manager = this.manager
    if (manager === undefined) return
    await manager.drainChildren(parent, childIds)
  }

  /**
   * Read the parent's durable direct-child catalog without loading or resuming an Agent.
   * The service owns and releases the live-preferred Session observation.
   * @param parentSessionId - parent whose direct children are requested.
   * @param signal - cancellation forwarded to the Session query.
   * @returns catalog children in parent event order.
   * @throws {@link SubagentError} when query or catalog projection is unavailable.
   * @throws SessionQueryError when the parent cannot be read or the query is cancelled.
   */
  listChildren(parentSessionId: SessionId, signal?: AbortSignal): Promise<SubagentCatalogEntry[]> {
    return listSubagentChildren(this.ctx, parentSessionId, signal)
  }

  /**
   * Resolve a model-supplied agent reference against the caller's direct-child
   * catalog. A matching catalog name selects that child; any other single token
   * passes through as a Session id, because the caller may already hold one.
   * A slash-separated path names no direct child, so an unmatched path fails
   * instead of reaching a member lookup as an unknown id. Resolution grants no
   * authority: messaging and interruption authorize the resolved Session id.
   * @param parent - exact live Agent whose catalog supplies the names.
   * @param reference - a direct-child name or a Session id.
   * @param signal - cancellation forwarded to the catalog read.
   * @returns the referenced Session id.
   * @throws {@link SubagentError} `AGENT_NAME_NOT_FOUND` when a path names no member,
   *   or when the catalog cannot be read.
   */
  async resolveName(parent: Agent, reference: string, signal?: AbortSignal): Promise<SessionId> {
    const children = await this.listChildren(parent.id, signal)
    const match = children.find(entry => 'name' in entry && entry.name === reference)
    if (match !== undefined) return match.id
    if (reference.includes('/')) {
      throw new SubagentError(
        `agent name ${JSON.stringify(reference)} names no direct child of this agent; use list_agents to see child names`,
        'AGENT_NAME_NOT_FOUND',
      )
    }
    return brandString<SessionId>(reference)
  }

  /**
   * Recursively list reachable parent catalogs in stable pre-order, preserving
   * each catalog's event order. Each row carries its catalog parent and depth;
   * external children are leaves; one-shot and unknown-mode children remain
   * traversal nodes. Unknown modes
   * produce unsupported diagnostics. Unreadable child catalogs produce corrupt
   * or unavailable diagnostics and stop only that branch. Root read failures,
   * missing services or projections, and cancellation reject the whole listing.
   * Each catalog is observed once and released before the next read. No Agent
   * is loaded or resumed; Sessions absent from reachable catalogs are omitted.
   * @param rootSessionId - session whose catalog starts descendant discovery.
   * @param signal - cancellation forwarded to and checked around each catalog read.
   * @returns children and branch diagnostics in parent-catalog pre-order.
   * @throws {@link SubagentError} when listing dependencies are unavailable or the caller cancels.
   * @throws SessionQueryError when the root catalog cannot be read.
   */
  listDescendants(rootSessionId: SessionId, signal?: AbortSignal): Promise<SubagentDescendantListEntry[]> {
    return listSubagentDescendants(this.ctx, rootSessionId, signal)
  }

  /**
   * Deliver one browser-authored message to a continuable child through the
   * exact live direct parent, retaining the caller-minted request identity and
   * validated browser zone on the accepted message. Success identifies the
   * message the child's inbox accepted; later execution is independent of this
   * call. Queue delivery targets a later turn; steer delivery targets the
   * nearest step and retains the Agent loop's best-effort fallback semantics.
   * Image parts are admitted and persisted through the attachment store
   * before delivery, and the child's model must accept image input.
   * Cold resume at capacity rejects with `subagent/delivery-unavailable`.
   * @param request - durable address, delivery, minted identity, content, and optional browser zone.
   * @param signal - carrier cancellation, owning the call until inbox acceptance.
   * @returns the accepted message's inbox identity.
   * @throws {RemoteError} `gateway/bad-request`, `subagent/attachment-invalid`,
   *   `subagent/invalid-time-zone`, `subagent/parent-unavailable`,
   *   `subagent/not-resumable`, `subagent/unauthorized`,
   *   `subagent/delivery-unavailable`, `gateway/cancelled`, or `gateway/internal`.
   */
  @Remote('prompt')
  async prompt(request: SubagentPromptRequest, signal: AbortSignal): Promise<SubagentPromptReceipt> {
    const { parentSessionId, childSessionId, clientTimeZone, delivery } = request
    validateControlRequest('subagent.prompt', request)
    const canonicalTimeZone = clientTimeZone === undefined
      ? undefined
      : canonicalClientTimeZone(clientTimeZone)
    if (clientTimeZone !== undefined && canonicalTimeZone === undefined) {
      throw new RemoteError(
        'subagent/invalid-time-zone',
        'clientTimeZone must be UTC or a valid IANA Area/Location name',
        { value: clientTimeZone },
      )
    }
    const parent = this.ctx.get('agents')?.get(parentSessionId)
    if (parent === undefined) {
      throw new RemoteError(
        'subagent/parent-unavailable',
        `parent session "${parentSessionId}" is not live`,
        { parentSessionId },
      )
    }
    const principal = principalOf(this.ctx.invocation)
    const source: BrowserPromptSource = {
      kind: 'user',
      rpcId: request.requestId,
      ...(canonicalTimeZone === undefined ? {} : { clientTimeZone: canonicalTimeZone }),
      ...(principal === undefined ? {} : { principal }),
    }
    try {
      // Admission precedes delivery: image parts become durable references
      // here, so the child inbox only ever accepts Host-persisted attachments.
      let content: ContentBlock[]
      if (request.content.every((part): part is { readonly type: 'text'; readonly text: string } => part.type === 'text')) {
        content = request.content.map(part => ({ type: 'text', text: part.text }))
      } else {
        const attachments = this.ctx.get('attachments')
        if (attachments === undefined) throw new Error('subagent image prompt requires an attachment store')
        content = await attachments.admitPromptContent(request.content)
      }
      return {
        messageId: await this[deliverSubagentPrompt](
          parent,
          childSessionId,
          content,
          source,
          signal,
          delivery,
        ),
      }
    } catch (error: unknown) {
      return rejectPrompt(error, childSessionId, signal)
    }
  }

  /**
   * Remote face of {@link interrupt} under one durable parent address. No
   * catalog, history, persistence, or parent Agent lookup runs: the core
   * primitive alone authorizes the address against the live Activation, which
   * is what keeps a live child interruptible while its parent Agent is offline.
   * Absent, idle, and already-completed targets are accepted no-ops there.
   * @param childSessionId - durable child session id to interrupt.
   * @param parentSessionId - durable direct parent whose authority is claimed.
   * @param mode - required continuable-address discriminator.
   * @returns acknowledgement that the cancel signal was admitted, not that the target is quiescent.
   * @throws {RemoteError} `gateway/bad-request` for an empty id,
   *   `subagent/unauthorized` when the address does not own the live target,
   *   otherwise `gateway/internal`.
   */
  @Remote('interruptByParent')
  interruptByParent(
    childSessionId: SessionId,
    parentSessionId: SessionId,
    mode: 'continuable',
  ): SubagentInterruptReceipt {
    validateControlRequest('subagent.interrupt', { childSessionId, parentSessionId, mode })
    try {
      this.interrupt(childSessionId, { kind: 'user', parentSessionId })
    } catch (error: unknown) {
      if (error instanceof SubagentError && error.code === 'UNAUTHORIZED') {
        throw new RemoteError(
          'subagent/unauthorized',
          'subagent does not belong to this parent',
          { childSessionId },
          { cause: error },
        )
      }
      throw new RemoteError('gateway/internal', 'subagent interrupt failed', {}, { cause: error })
    }
    return { accepted: true }
  }

  /**
   * Select a local child's next model under the caller's target-Session permission.
   * @param request - target and complete model choice; omitted effort uses adapter defaults.
   * @param signal - caller cancellation before selection is recorded.
   * @returns the recorded choice after confirmed persistence.
   */
  @Remote({ name: 'selectModelByUser', resources: { session: request => request.childSessionId } })
  async selectModelByUser(request: SubagentSelectModelRequest, signal: AbortSignal): Promise<SubagentSelectModelReceipt> {
    validateControlRequest('subagent.selectModel', request)
    const selection: ModelSelection = {
      provider: request.provider,
      model: request.model,
      ...request.reasoningEffort === undefined
        ? {}
        : { reasoningEffort: brandString<ReasoningEffortId>(request.reasoningEffort) },
    }
    try {
      const selected = await this.selectModel(request.childSessionId, selection, { kind: 'user' }, signal)
      return { selected }
    } catch (error: unknown) {
      return rejectModelSelection(error, request.childSessionId, signal)
    }
  }

  /**
   * Switch one child's permission preset under the caller's target-Session access.
   * @param request - target child and selected preset name.
   * @param signal - caller cancellation before the switch.
   * @returns the child's effective permission value.
   */
  @Remote({ name: 'setPermissionByUser', resources: { session: request => request.childSessionId } })
  async setPermissionByUser(request: SubagentSetPermissionRequest, signal: AbortSignal): Promise<SubagentSetPermissionReceipt> {
    validateControlRequest('subagent.permission', request)
    try {
      const currentValue = await this.setPermission(request.childSessionId, request.preset, { kind: 'user' }, signal)
      return { currentValue }
    } catch (error: unknown) {
      return rejectPermissionSwitch(error, request.childSessionId, signal)
    }
  }

  /**
   * Register a provider under its name. Registration is effect-scoped and HMR
   * safe; removing a provider blocks new starts but does not revoke runs that
   * were already returned to their holders. Providers without either execution
   * method are rejected with UNSUPPORTED_CAPABILITY before registration.
   * @param provider - the trusted provider implementation.
   * @returns the exact Cordis effect disposer.
   */
  registerProvider(provider: SubagentProvider): () => void {
    const name = provider.name
    if (provider.start === undefined && provider.continuable !== true) {
      throw new SubagentError(`subagent provider "${name}" must declare continuable or implement start`, 'UNSUPPORTED_CAPABILITY')
    }
    // oxlint-disable-next-line typescript/no-misused-promises -- synchronous disposer
    return this.ctx.effect(function* (this: SubagentRuntime) {
      if (this.providers.has(name)) {
        throw new SubagentError(`a subagent provider named "${name}" is already registered`, 'DUPLICATE_PROVIDER')
      }
      this.providers.set(name, provider)
      yield () => {
        this.providers.delete(name)
        this.emitLifecycle('subagent/provider-removed', name)
      }
      // A throwing added-listener unwinds the yielded rollback, matching the
      // repository's fail-loud registration semantics.
      this.ctx.emit('subagent/provider-added', provider)
    }.bind(this), 'subagents.registerProvider()')
  }

  /**
   * Look up a provider by name.
   * @param name - the provider name.
   * @returns the provider, or undefined when absent.
   */
  getProvider(name: string): SubagentProvider | undefined {
    return this.providers.get(name)
  }

  /**
   * List registered provider names in insertion order.
   * @returns the registered names.
   */
  list(): string[] {
    return [...this.providers.keys()]
  }

  /** Reject a provider removed or replaced after start admission. */
  private assertProviderCurrent(provider: SubagentProvider): void {
    if (this.providers.get(provider.name) !== provider) {
      throw new SubagentError(
        `subagent provider "${provider.name}" changed during startup; retry the delegation`,
        'PROVIDER_CHANGED',
      )
    }
  }

  /** Look up a provider for dispatch or fail loud. */
  private expectProvider(name: string): SubagentProvider {
    const provider = this.providers.get(name)
    if (provider === undefined) {
      throw new SubagentError(`no subagent provider registered for "${name}"`, 'NO_PROVIDER')
    }
    return provider
  }

  /** Resolve the subagent manager or fail loud. */
  private requireManager(): SubagentManager {
    if (this.manager === undefined) {
      throw new SubagentError(
        'continuable subagents require the agents service',
        'CONTINUATION_UNAVAILABLE',
      )
    }
    return this.manager
  }

  /**
   * Build the lifecycle observer for one continuable Activation's residency
   * epoch, so the manager publishes its edges without owning event dispatch.
   */
  private observeActivation(
    provider: string,
    childId: SessionId,
    parent: Agent,
  ): ActivationObserver {
    return createActivationObserver(this.emitLifecycle, provider, childId, parent)
  }

  /** Reject the first requested capability that the provider lacks. */
  private assertCapabilities(provider: SubagentProvider, request: SubagentStartRequest): void {
    const needs: { when: boolean; cap: keyof SubagentCapabilities }[] = [
      { when: request.agentOptions !== undefined, cap: 'agentOptions' },
      { when: request.outputSchema !== undefined, cap: 'outputSchema' },
      { when: request.maxDepth !== undefined, cap: 'depthLimit' },
      { when: request.toolFilter !== undefined, cap: 'toolFilter' },
      { when: request.persona !== undefined, cap: 'persona' },
    ]
    for (const { when, cap } of needs) {
      if (when && !provider.capabilities[cap]) {
        throw new SubagentError(
          `subagent provider "${provider.name}" does not support the "${cap}" capability`,
          'UNSUPPORTED_CAPABILITY',
        )
      }
    }
  }
}

export default SubagentRuntime
