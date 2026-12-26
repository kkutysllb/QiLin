/**
 * Records the saved environment a Session follows and lists its other directories in the model context.
 * The Session event `environment/change` names the environment; the workspace registry stores its
 * directories. When a turn starts, the plugin records the environment of a Session whose log names none
 * and lists the environment's other directories from the registry in the model context. Neither the
 * listing nor the context is stored; the [README](../README.md) states which environment a Session
 * follows and when the directories are listed and inspected.
 * @module @qilin-agent/session-environment
 */

import type { Context } from '@qilin-agent/kylin'
import { z as zod } from 'zod'
import type { Agent } from '@qilin-agent/agent'
import type {} from '@qilin-agent/fs'
import type { Session } from '@qilin-agent/session'
import type {} from '@qilin-agent/session-projection'
import type {} from '@qilin-agent/system-prompt'
import type {} from '@qilin-agent/workspace'
import { physicalDirectory, usableDirectories } from './directories.ts'
import { otherDirectories } from './follow.ts'
import type { EnvironmentSource } from './follow.ts'

declare module '@qilin-agent/session/types' {
  interface SessionEventMap {
    /**
     * The saved environment the Session follows from this event on. The last event alone answers which
     * one; a Session without the event follows none, and no writer removes a recorded environment. The
     * event names the environment only: its resources stay in the workspace registry, so the event
     * grants nothing, and it never enters the model transcript.
     * @param data - the environment identity.
     */
    'environment/change': {
      /** Identity of the saved environment. */
      id: string
    }
  }
}

/** Cordis plugin name. */
export const name = 'session-environment'
/** Services that find live Agents, read the directories, fold the record, and carry the model context. */
export const inject = ['agents', 'fs', 'sessionProjections', 'systemPrompt']

/** What a Session's log records about the environment it follows. */
interface Followed {
  /** Identity of the saved environment. */
  readonly id: string
}

/** What one live Session has registered. */
interface Registered {
  /** The Agent whose lifetime bounds the registrations. */
  readonly agent: Agent
  /**
   * The other directories of the followed environment, in the environment's order, as the registry listed
   * them when the Agent was first read or when the current turn started, whichever came last. A running
   * turn keeps them. Undefined until the Agent's first read.
   */
  listed: readonly string[] | undefined
  /** The listed directories the model context names. */
  directories: readonly string[]
  /** Clear the list. */
  dispose: () => void
}

/** Whether two lists hold the same directories in the same order. */
function sameOrder(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((directory, index) => directory === right[index])
}

/**
 * Record which saved environment each Session follows, and keep the other directories of each live Session
 * in step with it.
 * @param ctx - plugin context that owns every registration.
 */
export async function apply(ctx: Context): Promise<void> {
  const followed = await ctx.sessionProjections.register<'environment', Followed | null>({
    key: 'environment',
    stateVersion: 1,
    stateSchema: zod.object({ id: zod.string().min(1) }).nullable(),
    init: () => null,
    apply: (state, event) => event.type === 'environment/change' ? { id: event.data.id } : state,
  })

  const registered = new WeakMap<Session, Registered>()
  const disposed = new WeakSet<Agent>()
  const pending = new WeakMap<Session, Promise<void>>()
  const reads = new Set<Promise<void>>()
  const lifetime = new AbortController()
  ctx.effect(() => async () => {
    lifetime.abort(new Error('session-environment disposed'))
    await Promise.allSettled(reads)
  })

  /**
   * What a live Agent's Session has registered. An Agent this plugin first meets, at its creation or at a step
   * after the plugin was mounted, starts with nothing and takes over from an earlier Agent of the Session.
   */
  const stateOf = (agent: Agent): Registered | undefined => {
    if (disposed.has(agent)) return undefined
    const known = registered.get(agent.session)
    if (known?.agent === agent) return known
    known?.dispose()
    const state: Registered = { agent, listed: undefined, directories: [], dispose: () => {} }
    registered.set(agent.session, state)
    return state
  }

  /** Replace what a Session has registered with `directories`. */
  const register = (state: Registered, directories: readonly string[]): void => {
    state.dispose()
    state.directories = directories
  }

  /** Report once per Session and directory that a directory could not be inspected. */
  const unreadable = new WeakMap<Session, Set<string>>()
  const reportUnreadable = (session: Session, path: string, error: unknown): void => {
    const reported = unreadable.get(session) ?? new Set()
    unreadable.set(session, reported)
    if (reported.has(path)) return
    reported.add(path)
    ctx.logger.warn(`session-environment: could not inspect ${JSON.stringify(path)} for Session ${JSON.stringify(session.id)}; it is treated as missing: ${String(error)}`)
  }

  /**
   * Resolve a path to the existing physical directory it names; never rejects. A directory that cannot be
   * inspected counts as missing.
   */
  const inspect = async (session: Session, path: string, signal: AbortSignal): Promise<string | undefined> => {
    try {
      return await physicalDirectory(ctx.fs, path, signal)
    } catch (error) {
      if (!signal.aborted) reportUnreadable(session, path, error)
      return undefined
    }
  }

  /** The physical directory a Session started in, or its recorded spelling while that directory is missing. */
  const mainFolder = async (session: Session, signal: AbortSignal): Promise<string | undefined> => {
    const { cwd } = session.header
    if (cwd === undefined) return undefined
    return await inspect(session, cwd, signal) ?? cwd
  }

  /**
   * The saved environment a Session follows as a turn starts. A Session whose log names none first records
   * the one it starts to follow: the default environment of the workspace that accounts it, or, for the
   * Session of a subagent, the environment the log of its live creator names. A Session that neither rule
   * covers follows none, and its next turn asks again.
   */
  const followedAtTurnStart = (session: Session): string | undefined => {
    const recorded = followed.stateOf(session)
    if (recorded !== null) return recorded.id
    const registry: EnvironmentSource | undefined = ctx.get('workspaceRegistry')
    const { origin, parentSession } = session.header
    const creator = origin === 'subagent' && parentSession !== undefined ? ctx.agents.get(parentSession) : undefined
    const id = registry?.resolveBySession(session.id)?.defaultEnvironmentId
      ?? (creator === undefined ? undefined : followed.stateOf(creator.session)?.id)
    if (id !== undefined) session.append('environment/change', { id })
    return id
  }

  /**
   * Choose the other directories of the environment a Session follows and list them. The directories are
   * listed from the registry at the Agent's first read and at the start of a turn; later steps inspect the
   * same list. A Session that follows none, whose environment the registry no longer stores, or that runs
   * without a workspace registry has none, and no directory is inspected for it.
   */
  const read = async (agent: Agent, caller: AbortSignal | undefined, turnStart: boolean): Promise<void> => {
    const session = agent.session
    const state = stateOf(agent)
    const signal = caller === undefined ? lifetime.signal : AbortSignal.any([lifetime.signal, caller])
    const cancelled = (): boolean => signal.aborted
    if (state === undefined || cancelled()) return
    if (turnStart || state.listed === undefined) {
      const id = turnStart ? followedAtTurnStart(session) : followed.stateOf(session)?.id
      state.listed = id === undefined ? [] : otherDirectories(ctx.get('workspaceRegistry'), id, session.header.cwd)
    }
    const { listed } = state
    let directories: readonly string[] = []
    if (listed.length > 0) {
      const main = await mainFolder(session, signal)
      directories = await usableDirectories(path => inspect(session, path, signal), main, listed)
    }
    if (cancelled() || registered.get(session) !== state) return
    if (!sameOrder(state.directories, directories)) register(state, directories)
  }

  /**
   * Queue one read behind the Session's earlier ones; never rejects, and the plugin's unload waits for it.
   * A read that fails leaves the record and the listing as they are, and the next step reads again.
   */
  const refresh = (agent: Agent, caller: AbortSignal | undefined, turnStart = false): Promise<void> => {
    const queued = (pending.get(agent.session) ?? Promise.resolve()).then(() => read(agent, caller, turnStart)).catch((error: unknown) => {
      ctx.logger.warn(`session-environment: could not apply the environment of Session ${JSON.stringify(agent.session.id)}; its listing stays as it is: ${String(error)}`)
    })
    const tracked = queued.finally(() => reads.delete(tracked))
    reads.add(tracked)
    pending.set(agent.session, tracked)
    return tracked
  }

  // Rendered at each request from what the Session has registered by then; empty text contributes nothing,
  // so a Session without other directories receives the context it had before.
  ctx.systemPrompt.context({
    name: 'session-environment:other-directories',
    order: ctx.systemPrompt.getContextOrder('OTHER_DIRECTORIES'),
    required: true,
    interpolate: false,
    text: ({ agent }) => {
      const directories = agent === undefined ? undefined : registered.get(agent.session)?.directories
      if (directories === undefined || directories.length === 0) return ''
      return `Other directories of this session: ${JSON.stringify(directories)}.`
    },
  })

  ctx.on('agent/created', async ({ agent, signal }) => {
    await refresh(agent, signal)
    return undefined
  })
  // The first step of a turn records an environment that is not recorded yet and lists the environment's
  // directories; every step then inspects the listed ones once, so one that disappeared stops being listed
  // and one that returned is listed before the request.
  ctx.on('agent/pre-step', async ({ agent, step, signal }, next) => {
    await refresh(agent, signal, step === 1)
    return await next()
  })
  ctx.on('agent/disposed', ({ agent }) => {
    disposed.add(agent)
    const state = registered.get(agent.session)
    if (state?.agent !== agent) return
    state.dispose()
    registered.delete(agent.session)
  })
}
