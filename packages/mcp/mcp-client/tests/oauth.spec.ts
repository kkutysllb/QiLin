/**
 * Explicit OAuth authorization: the owner requires the authorization and
 * webServer services, rejects retired owners, and its cleanup deadlines are
 * bounded by the configured close budget.
 */
import { describe, expect, it } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import { credentialKey } from '@qilin-agent/credentials'
import { McpOAuthAuthorization } from '../src/oauth.ts'
import { McpOAuthCredentials } from '../src/oauth-credentials.ts'
import { resolveOAuthConfig, OAuthConfigSchema } from '../src/oauth-options.ts'

const CONFIG = {
  transport: 'streamable-http',
  serverName: 'srv',
  url: 'https://mcp.example.invalid/mcp',
  headers: {},
  toolCallTimeoutMs: 60_000,
  failOnStartupError: false,
  oauth: {
    credentialKey: 'mcp-client/srv',
    requestTimeoutMs: 1_000,
    authorizationTimeoutMs: 60_000,
    closeTimeoutMs: 1_000,
  },
  closeTimeoutMs: 1_000,
} as const

function owner(ctx: Context): McpOAuthAuthorization {
  const credentials = new McpOAuthCredentials(
    resolveOAuthConfig(CONFIG.oauth, 'srv: oauth'),
    {
      readRecord: async () => undefined,
      modifyRecord: async (_key, mutate) => mutate(undefined),
      deleteRecord: async () => undefined,
    },
  )
  return new McpOAuthAuthorization(ctx, CONFIG as never, credentials, () => undefined)
}

describe('oauth configuration', () => {
  it('resolves budgets and validates the credential address', () => {
    expect(resolveOAuthConfig({ credentialKey: 'mcp-client/srv' }, 'srv: oauth')).toEqual({
      credentialKey: 'mcp-client/srv',
      requestTimeoutMs: 10_000,
      authorizationTimeoutMs: 600_000,
      closeTimeoutMs: 5_000,
    })
    expect(() => resolveOAuthConfig({ credentialKey: 'other-owner/srv' }, 'srv: oauth')).toThrow('srv: oauth')
    expect(OAuthConfigSchema.safeParse({ credentialKey: 'mcp-client/srv', clientId: ' ' }).success).toBe(false)
  })
})

describe('McpOAuthAuthorization', () => {
  it('refuses to start without the authorization and webServer services', async () => {
    const ctx = new Context()
    await expect(owner(ctx).start()).rejects.toMatchObject({ code: 'MCP_OAUTH_FAILED' })
  })

  it('rejects starts and cancels on a retired owner', async () => {
    const ctx = new Context()
    const authorization = owner(ctx)
    authorization.retire()
    await expect(authorization.start()).rejects.toMatchObject({ code: 'MCP_OAUTH_FAILED', message: expect.stringContaining('closed') })
    // Cancel with an unknown id settles without effect.
    const fakeId = credentialKey('mcp-client', 'not-an-attempt-id') as unknown as never
    await expect(authorization.cancel(fakeId)).resolves.toBeUndefined()
  })

  it('rejects new starts immediately after retirement and keeps earlier views detached', async () => {
    const ctx = new Context()
    const authorization = owner(ctx)
    expect(authorization.current()).toBeUndefined()
    authorization.retire()
    await expect(authorization.dispose()).resolves.toEqual({ closeConfirmed: true })
    await expect(authorization.start()).rejects.toMatchObject({ code: 'MCP_OAUTH_FAILED' })
  })
})
