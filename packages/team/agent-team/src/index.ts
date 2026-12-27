/** Agent Teams service façade over roster, messaging, task, and runtime lifecycle owners. */

import { randomUUID } from 'node:crypto'
import { Context, type Volatile } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import type { Agent } from '@qilin-agent/agent'
import { createUserMessage } from '@qilin-agent/llm'
import type { ContentBlock } from '@qilin-agent/llm'
import { steerHostSubagentPrompt } from '@qilin-agent/subagent/internal'
import { Remote, TypertRemoteService } from '@qilin-agent/typert-protocol'
import type {} from '@qilin-agent/session-persistence'
import { TeamActivity } from './activity.ts'
import { errorMessage, TeamError } from './error.ts'
import { TeamJournal } from './journal.ts'
import { TeamRuntimeLifecycle } from './lifecycle.ts'
import { agentMessagesProjectionDefinition } from './messages-projection.ts'
import { teamProjectionDefinition } from './projection.ts'
import { teamWireError } from './remote.ts'
import { resolveActiveMember, TeamRoster } from './roster.ts'
import type { TeamMembership } from './roster.ts'
import { TeamTaskBoard } from './task-board.ts'
import { TeamId, TeamMessageId, TeamTaskId } from './types.ts'
import type {
  Config,
  CreateTeamTaskRequest,
  SendTeamMessageRequest,
  SendTeamMessageResult,
  SpawnTeammateRequest,
  SpawnTeammateResult,
  TeamMemberView,
  TeamTaskView,
  TeamWaitResult,
  UpdateTeamTaskRequest,
} from './types.ts'

export type * from './types.ts'
export type { TeamMembership } from './roster.ts'
export { TeamId, TeamMessageId, TeamTaskId } from './types.ts'
export { TeamError } from './error.ts'

/** Plain options for direct construction or live settings supplied by Cordis. */
export type TeamServiceConfig = Config | ReturnType<typeof TeamService.Config>

declare module '@qilin-agent/kylin' {
  interface Context {
    agentTeams: TeamService
  }
}

const DEFAULT_MAX_MEMBERS = 16
const DEFAULT_MAX_TASKS = 256
const DEFAULT_MAX_MESSAGE_BYTES = 65_536
const DEFAULT_DISPOSAL_TIMEOUT_MS = 5_000

/** Validate one positive safe-integer deployment limit. */
function positiveLimit(name: string, value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new TeamError(`${name} must be a positive safe integer`, 'TEAM_INVALID_CONFIG')
  }
  return value
}

/**
 * Agent Teams service backed by the exact live Lead Session log. `createTask`
 * and `updateTask` also carry the browser write bridge through the `agentTeams`
 * Typert Remote namespace; the wire faces map domain failures onto the shared
 * Remote failure vocabulary without changing the domain methods' contracts.
 */
export class TeamService extends TypertRemoteService {
  static inject = ['agents', 'sessions', 'sessionPersistence', 'sessionProjections', 'subagents']

  static Config = z.object({
    maxMembers: z.number().step(1).min(1).default(DEFAULT_MAX_MEMBERS),
    maxTasks: z.number().step(1).min(1).default(DEFAULT_MAX_TASKS),
    maxMessageBytes: z.number().step(1).min(1).default(DEFAULT_MAX_MESSAGE_BYTES),
    disposalTimeoutMs: z.number().step(1).min(1).default(DEFAULT_DISPOSAL_TIMEOUT_MS),
    defaultEnabled: z.boolean().default(false).volatile(),
  })

  /** Validated deployment limits used by every Team operation. */
  private readonly config: Required<Omit<Config, 'defaultEnabled'>>

  /** Live default applied to startup roots without a saved selection; Settings writes update it in place. */
  private readonly defaultEnabled: Volatile<boolean>

  private readonly activity: TeamActivity
  private readonly lifecycle: TeamRuntimeLifecycle
  private readonly journal: TeamJournal
  private readonly roster: TeamRoster
  private readonly tasks: TeamTaskBoard

  constructor(ctx: Context, config: TeamServiceConfig = {}) {
    super(ctx, 'agentTeams')
    this.config = {
      maxMembers: positiveLimit('maxMembers', config.maxMembers ?? DEFAULT_MAX_MEMBERS),
      maxTasks: positiveLimit('maxTasks', config.maxTasks ?? DEFAULT_MAX_TASKS),
      maxMessageBytes: positiveLimit('maxMessageBytes', config.maxMessageBytes ?? DEFAULT_MAX_MESSAGE_BYTES),
      disposalTimeoutMs: positiveLimit(
        'disposalTimeoutMs',
        config.disposalTimeoutMs ?? DEFAULT_DISPOSAL_TIMEOUT_MS,
      ),
    }

    const { defaultEnabled = false } = config
    this.defaultEnabled = typeof defaultEnabled === 'boolean' ? TeamService.Config({ defaultEnabled }).defaultEnabled : defaultEnabled

    this.activity = new TeamActivity()
    this.lifecycle = new TeamRuntimeLifecycle(this.config.disposalTimeoutMs)
    this.journal = new TeamJournal(ctx, (root) => { this.activity.notify(TeamId(root.id)) })
    this.roster = new TeamRoster(ctx, this.journal, this.lifecycle, this.config.maxMembers)
    this.tasks = new TeamTaskBoard(this.journal, this.config.maxTasks)

    ctx.on('agent/created', ({ agent }) => { this.scheduleRecovery(agent) })
    ctx.on('agent/created', async ({ agent, source, signal }) => {
      if (source !== 'startup' || agent.session.header.origin === 'subagent') return
      if (!this.defaultEnabled.get()) return
      await this.journal.enableByDefault(agent, signal)
    })
    ctx.on('agent/status', ({ agent }) => {
      const membership = this.roster.tryMembership(agent)
      if (membership !== undefined) this.activity.notify(membership.id)
    })
    ctx.effect(() => {
      const disposeProjection = ctx[Context.root].sessionProjections.register(teamProjectionDefinition)
      const disposeMessages = ctx[Context.root].sessionProjections.register(agentMessagesProjectionDefinition)
      return async () => {
        try {
          await this.disposeRuntime()
        } finally {
          disposeMessages()
          disposeProjection()
        }
      }
    }, 'agentTeams.runtimeLifecycle()')
    for (const agent of ctx.agents.list()) this.scheduleRecovery(agent)
  }

  /**
   * Resolve one exact live Agent's Team role.
   * @param agent - exact live Agent used as the authority credential.
   * @returns its root, Team identity, role, and model-facing name.
   */
  membership(agent: Agent): TeamMembership {
    return this.roster.membership(agent)
  }

  /**
   * List the runtime-enriched roster visible to one Team member.
   * @param agent - exact live Team member.
   * @returns Lead and teammate rows in creation order.
   */
  listMembers(agent: Agent): TeamMemberView[] {
    return this.roster.list(this.roster.membership(agent))
  }

  /**
   * Create one named, continuable direct child of the Team Lead.
   * @param caller - exact live Lead Agent.
   * @param request - immutable name, description, prompt, context mode, provider, and cancellation.
   * @returns the active roster row.
   */
  async spawnTeammate(caller: Agent, request: SpawnTeammateRequest): Promise<SpawnTeammateResult> {
    return await this.roster.spawn(caller, request)
  }

  /**
   * Steer one peer message into the target inbox or reject the attempt.
   * @param caller - exact live sending Team member.
   * @param request - target name, content, and cancellation before acceptance.
   * @returns accepted inbox identity; acceptance follows normal Agent persistence and does not await model processing.
   */
  async sendMessage(caller: Agent, request: SendTeamMessageRequest): Promise<SendTeamMessageResult> {
    if (this.lifecycle.disposed) throw new TeamError('Agent Teams service is disposing', 'TEAM_DISPOSED')
    return await this.lifecycle.track(this.sendAdmitted(caller, {
      ...request,
      signal: AbortSignal.any([request.signal, this.lifecycle.signal]),
    }))
  }

  /**
   * Admit one peer message and steer it into the target's inbox.
   * @param caller - exact live sending Team member.
   * @param request - target name, content, and signal already joined with runtime cancellation.
   * @returns the durable message identity carried by the delivered source.
   */
  private async sendAdmitted(caller: Agent, request: SendTeamMessageRequest): Promise<SendTeamMessageResult> {
    const membership = this.roster.membership(caller)
    request.signal.throwIfAborted()
    const { root } = membership
    const target = resolveActiveMember(root, this.journal.state(root), request.target)
    if (target.id === caller.id) throw new TeamError('a Team member cannot message itself', 'TEAM_SELF_MESSAGE')
    const messageId = TeamMessageId(`team-message-${randomUUID()}`)
    const source = {
      kind: 'team-message' as const,
      teamId: TeamId(root.id),
      messageId,
      senderId: caller.id,
      senderName: membership.name,
    }
    const content: ContentBlock[] = [
      { type: 'text', text: `Team message ${messageId} from ${membership.name}:` },
      ...structuredClone(request.content),
    ]
    if (Buffer.byteLength(JSON.stringify(content), 'utf8') > this.config.maxMessageBytes) {
      throw new TeamError(`team message exceeds ${this.config.maxMessageBytes} bytes`, 'TEAM_MESSAGE_TOO_LARGE')
    }
    if (target.id === root.id) root.steer(createUserMessage({ content, source }))
    else await steerHostSubagentPrompt(this.ctx.subagents, root, target.id, content, source, request.signal)
    this.activity.notify(membership.id)
    return { messageId }
  }

  /**
   * Create one unowned pending task in the Team Lead log.
   * @param caller - exact live Team member creating the task.
   * @param request - task text, blockers, and advisory write scopes.
   * @returns the revision-one task view.
   */
  async createTask(caller: Agent, request: CreateTeamTaskRequest): Promise<TeamTaskView> {
    return await this.tasks.create(this.roster.membership(caller), request)
  }

  /**
   * Return one task, including a deleted tombstone.
   * @param caller - exact live Team member reading the task.
   * @param id - Team-local task identity.
   * @returns the latest task value and derived readiness diagnostics.
   */
  getTask(caller: Agent, id: TeamTaskId): TeamTaskView {
    return this.tasks.get(this.roster.membership(caller), id)
  }

  /**
   * List current non-deleted tasks in numeric creation order.
   * @param caller - exact live Team member reading the board.
   * @returns detached current task views.
   */
  listTasks(caller: Agent): TeamTaskView[] {
    return this.tasks.list(this.roster.membership(caller))
  }

  /**
   * Compare-and-set one authorized task transition.
   * @param caller - exact live Team member authorizing the mutation.
   * @param request - task identity, expected revision, action, and action fields.
   * @returns the committed next task revision.
   */
  async updateTask(caller: Agent, request: UpdateTeamTaskRequest): Promise<TeamTaskView> {
    return await this.tasks.update(caller, this.roster.membership(caller), request)
  }

  /**
   * Wire face of {@link TeamService.createTask}: create one shared task on a
   * person's behalf through the browser write bridge.
   * @param agent - exact live Team member resolved from the wire identity.
   * @param request - subject, description, optional blockers, and optional write scopes.
   * @returns the revision-one task view.
   * @throws {RemoteError} `agent-team/not-a-member` when the identity is not a Team member, and
   *   `agent-team/rejected` when the domain refuses the request.
   */
  @Remote('createTask')
  async remoteCreateTask(agent: Agent, request: CreateTeamTaskRequest): Promise<TeamTaskView> {
    try {
      return await this.createTask(agent, request)
    } catch (error: unknown) {
      throw teamWireError(error)
    }
  }

  /**
   * Wire face of {@link TeamService.updateTask}: commit one compare-and-set
   * task transition on a person's behalf. A committed mutation is durable and
   * never undone by a later wire cancellation.
   * @param agent - exact live Team member resolved from the wire identity.
   * @param request - task identity, expected revision, action, and action fields.
   * @returns the committed next task view.
   * @throws {RemoteError} `agent-team/not-a-member` when the identity is not a Team member,
   *   `agent-team/stale-revision` when the expected revision no longer matches, and
   *   `agent-team/rejected` when the domain refuses the transition.
   */
  @Remote('updateTask')
  async remoteUpdateTask(agent: Agent, request: UpdateTeamTaskRequest): Promise<TeamTaskView> {
    try {
      return await this.updateTask(agent, request)
    } catch (error: unknown) {
      throw teamWireError(error)
    }
  }

  /**
   * Wire face of {@link TeamService.setEnabled}: commit the
   * conversation-level Team collaboration switch on a person's behalf. A
   * committed transition is durable and never undone by a later wire
   * cancellation.
   * @param agent - exact live Lead resolved from the wire identity.
   * @param enabled - whether Team collaboration is enabled for the Session.
   * @throws {RemoteError} `agent-team/not-a-member` when the identity is not a Team member,
   *   and `agent-team/rejected` with code `TEAM_LEAD_REQUIRED` when the identity is a teammate.
   */
  @Remote('setEnabled')
  async remoteSetEnabled(agent: Agent, enabled: boolean): Promise<void> {
    try {
      await this.setEnabled(agent, enabled)
    } catch (error: unknown) {
      throw teamWireError(error)
    }
  }

  /**
   * Wait for the next Team-domain or member-status change.
   * @param caller - exact live Team member waiting for activity.
   * @param timeoutMs - bounded wait duration from ten seconds through one hour.
   * @param signal - caller cancellation for the wait only.
   * @returns one observed change or a timeout result.
   */
  async waitForChange(caller: Agent, timeoutMs: number, signal: AbortSignal): Promise<TeamWaitResult> {
    const membership = this.roster.membership(caller)
    return await this.activity.wait(membership.id, timeoutMs, signal)
  }

  /**
   * Interrupt one live teammate turn without clearing its pending inbox.
   * @param caller - exact live Lead Agent.
   * @param targetName - durable teammate name.
   * @returns the target status sampled before cancellation.
   */
  interrupt(caller: Agent, targetName: string): { previousStatus: 'running' | 'inactive' } {
    return this.roster.interrupt(caller, targetName)
  }

  /**
   * Resolve a caller without throwing, used by scoped-tool installation and observers.
   * @param agent - candidate exact live Agent.
   * @returns Team membership, or undefined for non-Team subagents and stale identities.
   */
  tryMembership(agent: Agent): TeamMembership | undefined {
    return this.roster.tryMembership(agent)
  }

  /**
   * Read the conversation-level Team collaboration switch for one exact live
   * Agent's Team Session.
   * @param agent - exact live Agent whose Team Session is read.
   * @returns whether the Team mode is on; non-members read false.
   */
  isEnabled(agent: Agent): boolean {
    const membership = this.roster.tryMembership(agent)
    if (membership === undefined) return false
    return this.journal.state(membership.root).mode === 'on'
  }

  /**
   * Commit the conversation-level Team collaboration switch in the Lead
   * Session log. Only the Lead authorizes the switch; teammates and
   * non-members are refused.
   * @param caller - exact live Lead Agent authorizing the switch.
   * @param enabled - whether Team collaboration is enabled for the Session.
   */
  async setEnabled(caller: Agent, enabled: boolean): Promise<void> {
    const membership = this.roster.tryMembership(caller)
    if (membership === undefined || membership.role !== 'lead') {
      throw new TeamError('only the Team Lead can switch Agent Teams collaboration', 'TEAM_LEAD_REQUIRED')
    }
    await this.journal.setEnabled(membership.root, enabled)
  }

  /** Queue one contained provisioning reconciliation after publication has unwound. */
  private scheduleRecovery(agent: Agent): void {
    queueMicrotask(() => {
      if (this.lifecycle.disposed) return
      void this.roster.recoverFor(agent, this.lifecycle.signal).catch((error: unknown) => {
        if (this.lifecycle.disposed) return
        this.ctx.logger.warn(`Agent Teams recovery for "${agent.id}" failed: ${errorMessage(error)}`)
      })
    })
  }

  /** Stop Team-owned live branches and release every waiter before service disposal completes. */
  private async disposeRuntime(): Promise<void> {
    this.lifecycle.close()
    this.activity.close()

    const failures: unknown[] = []
    await this.lifecycle.settle(this.lifecycle.pending(), failures)
    for (const [root, childIds] of this.roster.liveChildrenByRoot()) {
      try {
        await this.roster.stopTeammates(root, childIds)
      } catch (error: unknown) {
        failures.push(error)
      }
    }
    if (failures.length > 0) throw new AggregateError(failures, 'Agent Teams runtime disposal failed')
  }
}

export default TeamService
