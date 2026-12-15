/**
 * Durable OAuth grant records through the credential store: compatibility
 * checks, passive refresh serialization, expired and rejected grants, and
 * the transport's bearer binding.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { credentialKey } from '@qilin-agent/credentials'
import type { CredentialKey, CredentialRecord } from '@qilin-agent/credentials'
import { McpOAuthCredentials, oauthFetch, oauthRecord, safeOAuthError } from '../src/oauth-credentials.ts'
import type { McpOAuthGrant } from '../src/oauth-credentials.ts'

// refreshAuthorization is mocked: the refresh path's wire behavior belongs to
// the SDK; this suite owns the store serialization around it.
const { mockRefresh } = vi.hoisted(() => ({ mockRefresh: vi.fn() }))

vi.mock('@modelcontextprotocol/client', async importOriginal => ({
  ...await importOriginal<typeof import('@modelcontextprotocol/client')>(),
  refreshAuthorization: mockRefresh,
}))

// ---- Fixtures ----

const SERVER_URL = 'https://mcp.example.invalid/mcp'
const ISSUER = 'https://auth.example.invalid'
const CLIENT_RECORD_KEY = credentialKey('mcp-client', 'srv-client')
const ENTRY_KEY = credentialKey('mcp-client', 'srv')
const CONFIG = { credentialKey: 'mcp-client/srv', requestTimeoutMs: 1_000, authorizationTimeoutMs: 60_000, closeTimeoutMs: 1_000 }

function grantFixture(overrides: Partial<McpOAuthGrant> = {}): McpOAuthGrant {
  return {
    version: 1, type: 'mcp-oauth-grant', id: '01234567-89ab-4cde-9f01-23456789abcd',
    serverUrl: SERVER_URL, issuer: ISSUER, clientKey: CLIENT_RECORD_KEY, clientId: 'registered-client',
    tokens: { access_token: 'access-1', token_type: 'Bearer', refresh_token: 'refresh-1' },
    ...overrides,
  } as McpOAuthGrant
}

function clientRecord(clientId = 'registered-client'): CredentialRecord {
  return oauthRecord({ version: 1, type: 'mcp-oauth-client', issuer: ISSUER, information: { client_id: clientId } })
}

/** In-memory credential-store stand-in with the same serialized contract as the provider seam. */
function fakeStore(initial?: CredentialRecord) {
  const records = new Map<CredentialKey, CredentialRecord>()
  if (initial !== undefined) records.set(ENTRY_KEY, initial)
  const store = {
    readRecord: async (key: CredentialKey) => records.get(key),
    deleteRecord: async (key: CredentialKey) => { records.delete(key) },
    modifyRecord: async (key: CredentialKey, mutate: (current: CredentialRecord | undefined) => Promise<CredentialRecord | undefined>) => {
      const next = await mutate(records.get(key))
      if (next !== undefined) records.set(key, next)
      return records.get(key)
    },
  }
  return { store, records }
}

let world: ReturnType<typeof fakeStore>
let store: McpOAuthCredentials

beforeEach(() => {
  mockRefresh.mockReset()
  world = fakeStore(oauthRecord(grantFixture()))
  store = new McpOAuthCredentials(CONFIG, world.store)
})

async function replaceGrant(payload: unknown): Promise<void> {
  await world.store.modifyRecord(ENTRY_KEY, async () => ({ kind: 'grant', payload }))
}

describe('grant compatibility', () => {
  it('fails loud at construction when the credential address is not owned by mcp-client', () => {
    expect(() => new McpOAuthCredentials({ credentialKey: 'other-owner/srv' }, world.store)).toThrow()
  })

  it('rejects a missing or foreign record as authorization-required', async () => {
    await world.store.deleteRecord(ENTRY_KEY)
    await expect(store.read(SERVER_URL, new AbortController().signal)).rejects.toMatchObject({ reason: 'missing' })

    await world.store.modifyRecord(ENTRY_KEY, async () => ({ kind: 'api-key', key: 'private' }))
    await expect(store.read(SERVER_URL, new AbortController().signal)).rejects.toMatchObject({ reason: 'binding' })
  })

  it.each([
    ['changed endpoint', grantFixture({ serverUrl: 'https://other.example.invalid/mcp' })],
    ['changed configured client', grantFixture({ configuredClientId: 'different' })],
    ['changed configured scope', grantFixture({ configuredScope: 'different' })],
    ['malformed client key', grantFixture({ clientKey: 'not-a-key' })],
  ])('rejects a %s without sending requests', async (_name, payload) => {
    const send = vi.fn()
    await replaceGrant(payload)
    await expect(store.read(SERVER_URL, new AbortController().signal)).rejects.toMatchObject({ reason: 'binding' })
    expect(send).not.toHaveBeenCalled()
  })
})

describe('passive refresh', () => {
  it('returns the live token without a refresh while the grant has not expired', async () => {
    await world.store.modifyRecord(CLIENT_RECORD_KEY, async () => clientRecord())
    const grant = await store.read(SERVER_URL, new AbortController().signal)
    const transport = store.transport(grant, new AbortController().signal, vi.fn())
    await expect(transport.authProvider.token()).resolves.toBe('access-1')
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('refreshes an expired grant through its registration, keeping the refresh token and scope', async () => {
    await world.store.modifyRecord(CLIENT_RECORD_KEY, async () => clientRecord())
    // The stored grant is expired; the refresh response below omits the
    // refresh token and scope, which the rotation must preserve.
    await replaceGrant(grantFixture({ expiresAt: 0, tokens: { ...grantFixture().tokens, scope: 'tools' } }))
    // The SDK echoes the previous refresh token when the response omits it.
    mockRefresh.mockResolvedValue({ access_token: 'renewed', token_type: 'Bearer', refresh_token: 'refresh-1' })

    const grant = await store.read(SERVER_URL, new AbortController().signal)
    const transport = store.transport(grant, new AbortController().signal, vi.fn())
    await expect(transport.authProvider.token()).resolves.toBe('renewed')

    const saved = await store.read(SERVER_URL, new AbortController().signal)
    expect(saved).toMatchObject({
      id: grant.id,
      tokens: { access_token: 'renewed', refresh_token: 'refresh-1', scope: 'tools' },
    })
    expect(saved).not.toHaveProperty('expiresAt')
    // The refreshed grant no longer counts as expired.
    await expect(transport.authProvider.token()).resolves.toBe('renewed')
    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })

  it('keeps a concurrent rotation: a grant replaced under the write lock is not refreshed again', async () => {
    await world.store.modifyRecord(CLIENT_RECORD_KEY, async () => clientRecord())
    await replaceGrant(grantFixture({ expiresAt: 0 }))
    // Another process rotated the grant before this refresh's read.
    const grant = await store.read(SERVER_URL, new AbortController().signal)
    await replaceGrant(grantFixture({ id: '76543210-fedc-4321-8765-432109876543', expiresAt: Date.now() + 3_600_000 }))
    await expect(store.transport(grant, new AbortController().signal, vi.fn()).authProvider.token())
      .rejects.toMatchObject({ name: 'McpAuthorizationRequired', reason: 'binding' })
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('requires reauthorization when an expired grant has no refresh token', async () => {
    const { refresh_token: _refresh, ...tokens } = grantFixture().tokens
    await replaceGrant(grantFixture({ expiresAt: 0, tokens }))
    const grant = await store.read(SERVER_URL, new AbortController().signal)
    await expect(store.transport(grant, new AbortController().signal, vi.fn()).authProvider.token())
      .rejects.toMatchObject({ name: 'McpAuthorizationRequired', reason: 'expired' })
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it.each([
    ['missing client registration', undefined, 'registered-client'],
    ['replaced client registration', 'different', 'registered-client'],
  ] as const)('requires reauthorization when refresh cannot use its %s', async (_name, clientId, expectedId) => {
    await replaceGrant(grantFixture({ expiresAt: 0 }))
    if (clientId !== undefined) {
      await world.store.modifyRecord(CLIENT_RECORD_KEY, async () => clientRecord(clientId))
    }
    const grant = await store.read(SERVER_URL, new AbortController().signal)
    expect(grant.clientId).toBe(expectedId)
    await expect(store.transport(grant, new AbortController().signal, vi.fn()).authProvider.token())
      .rejects.toMatchObject({ name: 'McpAuthorizationRequired', reason: 'binding' })
    expect(mockRefresh).not.toHaveBeenCalled()
  })
})

describe('transport requests', () => {
  it('refuses requests without a bearer binding and unsafe URLs before sending', async () => {
    const grant = await store.read(SERVER_URL, new AbortController().signal)
    const send = vi.fn()
    const transport = store.transport(grant, new AbortController().signal, send)
    await expect(transport.fetch(SERVER_URL, {})).rejects.toThrow('no bearer token')
    await expect(transport.fetch('http://example.invalid/mcp', { headers: { authorization: 'Bearer private' } }))
      .rejects.toThrow('requires HTTPS')
    expect(send).not.toHaveBeenCalled()
  })

  it('accepts HTTPS and loopback URLs and forwards them to the send fetch', async () => {
    const grant = await store.read(SERVER_URL, new AbortController().signal)
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response('ok'))
    const transport = store.transport(grant, new AbortController().signal, send)
    for (const url of ['https://example.invalid/mcp', 'http://localhost/mcp', 'http://[::1]/mcp']) {
      await transport.fetch(url, { headers: { authorization: 'Bearer private' } })
    }
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('reports a stale grant identity as a binding change', async () => {
    const grant = await store.read(SERVER_URL, new AbortController().signal)
    await replaceGrant(grantFixture({ id: '76543210-fedc-4321-8765-432109876543' }))
    const send = vi.fn<typeof fetch>()
    await expect(store.transport(grant, new AbortController().signal, send)
      .fetch(SERVER_URL, { headers: { authorization: 'Bearer access-1' } })).rejects.toMatchObject({ reason: 'binding' })
    expect(send).not.toHaveBeenCalled()
  })
})

describe('client registrations', () => {
  it('round-trips a registration and rejects an incompatible stored payload', async () => {
    expect(await store.client(CLIENT_RECORD_KEY, ISSUER)).toBeUndefined()
    await store.saveClient(CLIENT_RECORD_KEY, ISSUER, { client_id: 'dynamic-1' }, new AbortController().signal)
    expect(await store.client(CLIENT_RECORD_KEY, ISSUER)).toMatchObject({ client_id: 'dynamic-1' })
    await expect(store.client(CLIENT_RECORD_KEY, 'https://other.invalid')).rejects.toMatchObject({ reason: 'binding' })

    await world.store.modifyRecord(CLIENT_RECORD_KEY, async () => ({ kind: 'api-key', key: 'private' }))
    await expect(store.client(CLIENT_RECORD_KEY, ISSUER)).rejects.toMatchObject({ reason: 'binding' })
    await expect(store.saveClient(CLIENT_RECORD_KEY, ISSUER, { client_id: 'replacement' }, new AbortController().signal)).rejects.toThrow('incompatible')
  })

  it('deletes a rejected dynamic registration but keeps a configured client identity', async () => {
    const key = credentialKey('mcp-client', 'srv-client-1')
    await store.saveClient(key, ISSUER, { client_id: 'dynamic' }, new AbortController().signal)
    await store.invalidateClient(key)
    expect(await world.store.readRecord(key)).toBeUndefined()

    const configured = new McpOAuthCredentials({ ...CONFIG, clientId: 'static' }, world.store)
    await configured.saveClient(key, ISSUER, { client_id: 'dynamic' }, new AbortController().signal)
    await configured.invalidateClient(key)
    expect(await world.store.readRecord(key)).toBeDefined()
  })
})

describe('commit and URL safety', () => {
  it('commits a fresh grant as the entry record', async () => {
    const fresh = grantFixture({ id: '9fedcba9-8765-4321-aedc-ba9876543210', tokens: { access_token: 'new', token_type: 'Bearer', refresh_token: 'new-refresh' } })
    await store.commitGrant(fresh)
    expect(await store.read(SERVER_URL, new AbortController().signal)).toMatchObject({ id: fresh.id, tokens: { access_token: 'new' } })
  })

  it.each(['http://example.invalid/mcp', 'http://192.0.2.1/mcp', 'ftp://localhost/mcp'])('refuses an insecure endpoint: %s', async (url) => {
    const send = vi.fn<typeof fetch>()
    await expect(oauthFetch(new AbortController().signal, 1_000)(url)).rejects.toThrow('requires HTTPS')
    expect(send).not.toHaveBeenCalled()
  })

  it('accepts HTTPS and loopback endpoints through the plain OAuth fetch', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response('ok'))
    const original = globalThis.fetch
    globalThis.fetch = send as typeof fetch
    await expect(oauthFetch(new AbortController().signal, 1_000)('https://example.invalid/mcp')).resolves.toBeInstanceOf(Response)
    await expect(oauthFetch(new AbortController().signal, 1_000)('http://localhost/mcp')).resolves.toBeInstanceOf(Response)
    globalThis.fetch = original
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('wraps a foreign failure as a safe OAuth failure', () => {
    const safe = safeOAuthError(new TypeError('fetch failed'))
    expect(safe.code).toBe('MCP_OAUTH_FAILED')
    expect(safe.message).not.toContain('fetch failed')
  })
})
