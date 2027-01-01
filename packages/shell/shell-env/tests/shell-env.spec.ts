/**
 * Registry tests for `@qilin-agent/shell-env`: built-in facts, contributor
 * ownership and validation, collection ordering, effect-scoped disposal, and
 * the explicit disposer contract.
 */

import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { ToolCallId } from '@qilin-agent/llm'
import type { Agent } from '@qilin-agent/agent'
import { SESSION_FORMAT_VERSION } from '@qilin-agent/session'
import type { ToolExecution } from '@qilin-agent/tools'
import { ShellEnvRegistry } from '@qilin-agent/shell-env'
import * as BashEnvPlugin from '@qilin-agent/shell-env'

const testToolSignal = new AbortController().signal

afterEach(() => vi.unstubAllEnvs())

function execution(sessionId?: string): ToolExecution {
  return {
    signal: testToolSignal,
    token: Symbol('bash-env-test') as ToolExecution['token'],
    callId: ToolCallId('bash-env-call'),
    rootCallId: ToolCallId('bash-env-call'),
    name: 'bash',
    arguments: { command: 'true' },
    ...(sessionId === undefined
      ? {}
      : {
        agent: {
          session: {
            header: { version: SESSION_FORMAT_VERSION, id: sessionId, createdAt: 0, isSeeded: false },
          },
        } as unknown as Agent,
      }),
  }
}

describe('ShellEnvRegistry', () => {
  it('collects unconditional shell facts and the current agent session id', () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { qilinHome: './test-qilin-home' })

    expect(registry.collect(execution())).toEqual({
      QILIN_HOME: resolve('./test-qilin-home'),
      QILIN_SHELL: '1',
    })
    expect(registry.collect(execution('session-a'))).toEqual({
      QILIN_HOME: resolve('./test-qilin-home'),
      QILIN_SESSION_ID: 'session-a',
      QILIN_SHELL: '1',
    })
  })

  it('resolves QILIN_HOME from the ambient override or the user-home default', () => {
    vi.stubEnv('QILIN_HOME', './ambient-qilin-home')
    const fromEnvironment = new ShellEnvRegistry(new Context())
    expect(fromEnvironment.collect(execution()).QILIN_HOME).toBe(resolve('./ambient-qilin-home'))

    vi.stubEnv('QILIN_HOME', undefined)
    const fromDefault = new ShellEnvRegistry(new Context())
    expect(fromDefault.collect(execution()).QILIN_HOME).toBe(join(homedir(), '.qilin'))
  })

  it('collects declared contributor variables and omits unavailable values', () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { qilinHome: './test-qilin-home' })
    registry.register({
      name: 'optional-session-fact',
      variables: {
        QILIN_SESSION_OPTIONAL: { description: 'Optional session-scoped test fact.' },
      },
      resolve: exec => exec.agent === undefined ? {} : { QILIN_SESSION_OPTIONAL: exec.agent.session.header.id },
    })
    registry.register({
      name: 'always-available-fact',
      variables: {
        QILIN_ALWAYS_AVAILABLE: { description: 'Always-available test fact.' },
      },
      resolve: () => ({ QILIN_ALWAYS_AVAILABLE: 'yes' }),
    })

    expect(registry.collect(execution())).not.toHaveProperty('QILIN_SESSION_OPTIONAL')
    expect(registry.collect(execution()).QILIN_ALWAYS_AVAILABLE).toBe('yes')
    expect(registry.collect(execution('session-b')).QILIN_SESSION_OPTIONAL).toBe('session-b')
    expect(registry.list()).toEqual([
      {
        contributor: 'always-available-fact',
        description: 'Always-available test fact.',
        key: 'QILIN_ALWAYS_AVAILABLE',
      },
      {
        contributor: 'optional-session-fact',
        description: 'Optional session-scoped test fact.',
        key: 'QILIN_SESSION_OPTIONAL',
      },
    ])
  })

  it('rejects duplicate variable ownership at registration time', () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { qilinHome: './test-qilin-home' })
    registry.register({
      name: 'first',
      variables: { QILIN_SHARED: { description: 'First owner.' } },
      resolve: () => ({ QILIN_SHARED: 'first' }),
    })

    expect(() => registry.register({
      name: 'second',
      variables: { QILIN_SHARED: { description: 'Second owner.' } },
      resolve: () => ({ QILIN_SHARED: 'second' }),
    })).toThrow(/QILIN_SHARED.*first.*second|QILIN_SHARED.*second.*first/)
  })

  it('rejects duplicate contributor names and malformed declarations', () => {
    const registry = new ShellEnvRegistry(new Context(), { qilinHome: './test-qilin-home' })
    registry.register({
      name: 'declared',
      variables: { QILIN_DECLARED: { description: 'Declared fact.' } },
      resolve: () => ({}),
    })

    expect(() => registry.register({
      name: 'declared',
      variables: { QILIN_ANOTHER: { description: 'Another fact.' } },
      resolve: () => ({}),
    })).toThrow(/already registered/)
    expect(() => registry.register({
      name: ' ',
      variables: { QILIN_BLANK_NAME: { description: 'Blank owner.' } },
      resolve: () => ({}),
    })).toThrow(/name must be non-empty/)
    expect(() => registry.register({
      name: 'invalid-key',
      variables: { qilin_invalid: { description: 'Invalid key.' } } as unknown as Record<'QILIN_INVALID', { description: string }>,
      resolve: () => ({}),
    })).toThrow(/invalid key/)
    expect(() => registry.register({
      name: 'reserved-key',
      variables: { QILIN_HOME: { description: 'Reserved key.' } },
      resolve: () => ({}),
    })).toThrow(/reserved key/)
    expect(() => registry.register({
      name: 'blank-description',
      variables: { QILIN_BLANK_DESCRIPTION: { description: ' ' } },
      resolve: () => ({}),
    })).toThrow(/must describe/)
  })

  it('rejects undeclared variables returned by a contributor', () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { qilinHome: './test-qilin-home' })
    registry.register({
      name: 'drifted-provider',
      variables: { QILIN_DECLARED: { description: 'Declared fact.' } },
      resolve: () => ({ QILIN_UNDECLARED: 'bad' }),
    })

    expect(() => registry.collect(execution())).toThrow(/drifted-provider.*QILIN_UNDECLARED/)
  })

  it('rejects non-string values returned by a contributor', () => {
    const registry = new ShellEnvRegistry(new Context(), { qilinHome: './test-qilin-home' })
    registry.register({
      name: 'wrong-value-type',
      variables: { QILIN_STRING: { description: 'String fact.' } },
      resolve: () => ({ QILIN_STRING: 42 }) as unknown as Record<'QILIN_STRING', string>,
    })

    expect(() => registry.collect(execution())).toThrow(/wrong-value-type.*non-string.*QILIN_STRING/)
  })

  it('removes an effect-scoped contributor when its plugin is disposed', async () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { qilinHome: './test-qilin-home' })
    const fiber = ctx.use({
      inject: ['shellEnv'],
      apply(inner: Context) {
        inner.shellEnv.register({
          name: 'temporary',
          variables: { QILIN_TEMPORARY: { description: 'Temporary fact.' } },
          resolve: () => ({ QILIN_TEMPORARY: 'present' }),
        })
      },
    })
    await fiber

    expect(registry.collect(execution()).QILIN_TEMPORARY).toBe('present')
    await fiber.dispose()
    expect(registry.collect(execution())).not.toHaveProperty('QILIN_TEMPORARY')
  })

  it('returns an explicit contributor disposer', () => {
    const registry = new ShellEnvRegistry(new Context(), { qilinHome: './test-qilin-home' })
    const dispose = registry.register({
      name: 'explicit-disposal',
      variables: { QILIN_EXPLICIT_DISPOSAL: { description: 'Explicitly disposed fact.' } },
      resolve: () => ({ QILIN_EXPLICIT_DISPOSAL: 'present' }),
    })

    expect(registry.collect(execution()).QILIN_EXPLICIT_DISPOSAL).toBe('present')
    dispose()
    expect(registry.collect(execution())).not.toHaveProperty('QILIN_EXPLICIT_DISPOSAL')
  })

  it('the plugin registers the service with no contributors on load', async () => {
    const ctx = new Context()
    await ctx.use(BashEnvPlugin)
    expect(ctx.shellEnv).toBeInstanceOf(ShellEnvRegistry)
    expect(ctx.shellEnv.list()).toEqual([])
  })
})
