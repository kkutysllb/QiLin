/** Parent-attributed initial tasks and model-facing sender names. */

import { describe, expect, it, vi } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import AgentLoop from '@qilin-agent/agent-loop'
import { mountAgentLoopTestDependencies } from '@qilin-agent/agent-loop-testkit'
import { SESSION_FORMAT_VERSION, Session, SessionId } from '@qilin-agent/session'
import type { Agent } from '@qilin-agent/agent'
import SubagentRuntime from '../src/index.ts'
import { subagentManager } from './manager-internals.ts'
import { mountWorkingDirectoryFixture } from './working-directory-fixture.ts'

/** Fixtures deliberately omit fields the subject never reads; cast once at this named point. */
function asFixture<T extends object>(value: object): T { return value as T }

async function setup(): Promise<Context> {
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(AgentLoop, { agents: [] })
  await mountWorkingDirectoryFixture(ctx)
  await ctx.plugin(SubagentRuntime)
  return ctx
}

function addressOf(ctx: Context) {
  const manager = asFixture<{ agentAddressOf(agent: Agent): string }>(subagentManager(ctx))
  return (agent: Agent) => manager.agentAddressOf(agent)
}

function sessionAgent(id: string, parentSession?: SessionId): Agent {
  const sessionId = SessionId(id)
  const session = Session.create(sessionId, undefined, {
    version: SESSION_FORMAT_VERSION,
    id: sessionId,
    createdAt: 1,
    isSeeded: false,
    origin: 'subagent',
    ...parentSession === undefined ? {} : { parentSession },
  })
  return { id: sessionId, session, options: {} } as Partial<Agent> as Agent
}

describe('model-facing sender names', () => {
  it('addresses the root as lead and nested children by their catalog paths', async () => {
    const ctx = await setup()
    try {
      const root = (await ctx.agents.create({ sessionId: SessionId('root') })).agent
      const child = (await ctx.agents.create({
        sessionId: SessionId('child'),
        meta: { parentSession: root.id, origin: 'subagent' },
      })).agent
      const grandchild = (await ctx.agents.create({
        sessionId: SessionId('grandchild'),
        meta: { parentSession: child.id, origin: 'subagent' },
      })).agent
      const address = addressOf(ctx)
      expect(address(root)).toBe('lead')

      // Unrelated events and another child's catalog row are skipped while finding the name.
      root.session.append('permission/preset', { preset: 'auto' })
      root.session.append('subagent/catalog', {
        version: 3, childId: SessionId('other-child'), childCreatedAt: 1,
        mode: 'continuable', label: 'other', name: 'other',
      })
      root.session.append('subagent/catalog', {
        version: 3, childId: child.id, childCreatedAt: 2,
        mode: 'continuable', label: 'child', name: 'worker',
      })
      child.session.append('subagent/catalog', {
        version: 3, childId: grandchild.id, childCreatedAt: 3,
        mode: 'continuable', label: 'helper', name: 'helper',
      })
      expect(address(child)).toBe('worker')
      expect(address(grandchild)).toBe('worker/helper')
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('falls back to the Session id when a name or parent link is absent', async () => {
    const ctx = await setup()
    try {
      const root = (await ctx.agents.create({ sessionId: SessionId('root') })).agent
      const unnamed = (await ctx.agents.create({
        sessionId: SessionId('unnamed'),
        meta: { parentSession: root.id, origin: 'subagent' },
      })).agent
      root.session.append('subagent/catalog', {
        version: 0, childId: unnamed.id, childCreatedAt: 1,
        mode: 'continuable', label: 'unnamed',
      })
      const address = addressOf(ctx)
      expect(address(unnamed)).toBe('unnamed')

      const orphan = sessionAgent('orphan')
      expect(address(orphan)).toBe('orphan')
      const missingParent = sessionAgent('missing-parent', SessionId('missing'))
      expect(address(missingParent)).toBe('missing-parent')

      const cycle = sessionAgent('cycle', SessionId('cycle'))
      const get = ctx.agents.get.bind(ctx.agents)
      const getSpy = vi.spyOn(ctx.agents, 'get').mockImplementation(id => (
        id === cycle.id ? cycle : get(id)
      ))
      try {
        expect(address(cycle)).toBe('cycle')
      } finally {
        getSpy.mockRestore()
      }
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
