/** Package-private manager state used to place deterministic lifecycle races. */

import type { Agent } from '@qilin-agent/agent'
import type { Context } from '@qilin-agent/kylin'
import type { SessionId } from '@qilin-agent/session'
import type SubagentManager from '../src/manager.ts'

/** Fixtures deliberately omit fields the subject never reads; cast once at this named point. */
function asFixture<T extends object>(value: object): T { return value as T }

/** Return the service's bound subagent manager. */
export function subagentManager(ctx: Context): SubagentManager {
  const manager = ctx.subagents['manager']
  if (manager === undefined) throw new Error('expected a bound subagent manager')
  return manager
}

/** Read private lifecycle state for deterministic race placement. */
export function managerState(ctx: Context) {
  const manager = subagentManager(ctx)
  return {
    resident: manager['resident'],
    locks: manager['locks'],
    ownerCtx: manager['ownerCtx'],
  }
}

/** Remove only the map entry, leaving its Agent live for collision coverage. */
export function dropActivation(ctx: Context, childId: SessionId): void {
  managerState(ctx).resident.delete(childId)
}

/**
 * Register an idle fixture Activation for a child Agent without starting a model turn.
 * @param ctx - context owning the subagent manager.
 * @param child - child Agent to register.
 * @param root - root of the child's subagent tree.
 */
export function bindSubagentActivation(ctx: Context, child: Agent, root: Agent, _ancestors?: readonly SessionId[]): void {
  const resident = asFixture<Map<SessionId, { parent: Agent }>>(managerState(ctx).resident)
  const activation = { kind: 'local', childId: child.id, parent: root, handle: { agent: child, dispose: async () => {} } }
  resident.set(child.id, activation as never)
  child.ctx.effect(() => () => {
    if (resident.get(child.id) === activation as never) resident.delete(child.id)
  }, 'fixture: managed Activation')
}
