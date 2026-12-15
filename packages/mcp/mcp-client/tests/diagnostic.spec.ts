/**
 * Connection diagnostics: stable error classes for MCP failures, session
 * rejection apart from ordinary request failures, and cause chains that
 * survive hostile shapes.
 */
import { describe, expect, it } from 'vitest'
import { InsufficientScopeError, OAuthError, OAuthErrorCode, ProtocolError, ProtocolErrorCode, SdkError, SdkErrorCode, SdkHttpError, UnauthorizedError } from '@modelcontextprotocol/client'
import {
  describeError, eventStreamRefused, McpAuthorizationRequired, McpLocalError, mcpRequestError, McpToolError, oauthFailure, sessionRejected,
} from '../src/diagnostic.ts'
import { withDeadline } from '../src/deadline.ts'

describe('describeError', () => {
  it('keeps a plain error as its own string', () => {
    expect(describeError(new Error('boom'))).toBe('Error: boom')
    expect(describeError(new TypeError('fetch failed'))).toBe('TypeError: fetch failed')
  })

  it('appends the cause chain the way fetch failures carry it', () => {
    const cause = new Error('connect ECONNREFUSED 127.0.0.1:8932')
    const outer = new TypeError('fetch failed', { cause })
    expect(describeError(outer)).toBe('TypeError: fetch failed, cause: connect ECONNREFUSED 127.0.0.1:8932')
  })

  it('walks nested causes and keeps a non-generic name on an inner segment', () => {
    const inner = new RangeError('depth')
    const middle = new Error('middle', { cause: inner })
    const outer = new Error('outer', { cause: middle })
    expect(describeError(outer)).toBe('Error: outer, cause: middle, cause: RangeError: depth')
  })

  it('falls back to the syscall code when an aggregate cause has no message', () => {
    const aggregate = new Error('')
    ;(aggregate as { code?: string }).code = 'ECONNREFUSED'
    const outer = new TypeError('fetch failed', { cause: aggregate })
    expect(describeError(outer)).toBe('TypeError: fetch failed, cause: ECONNREFUSED')
  })

  it('stringifies non-error values and nullish throws', () => {
    expect(describeError('wire literal')).toBe('wire literal')
    const outer = new Error('outer', { cause: 'raw detail' })
    expect(describeError(outer)).toBe('Error: outer, cause: raw detail')
    expect(describeError(undefined)).toBe('undefined')
    expect(describeError(null)).toBe('null')
  })

  it('stops on a circular cause chain', () => {
    const a = new Error('a')
    const b = new Error('b', { cause: a })
    a.cause = b
    expect(describeError(a)).toBe('Error: a, cause: b')
  })
})

describe('request failure classification', () => {
  it('keeps a local failure unchanged', () => {
    const closed = new McpLocalError('MCP connection closed', 'MCP_CONNECTION_CLOSED')
    expect(mcpRequestError(closed, 'resources/read')).toBe(closed)
  })

  it('maps JSON-RPC protocol errors to their wire code', () => {
    const failure = new ProtocolError(ProtocolErrorCode.MethodNotFound, 'no such method')
    const classified = mcpRequestError(failure, 'tool "echo"')
    expect(classified).toMatchObject({
      name: 'McpToolError', code: 'MCP_REQUEST_FAILED',
      message: 'MCP tool "echo" failed: JSON-RPC error -32601: no such method',
    })
  })

  it.each([
    [SdkErrorCode.ConnectionClosed, 'MCP_CONNECTION_CLOSED'],
    [SdkErrorCode.RequestTimeout, 'MCP_TIMEOUT'],
    [SdkErrorCode.NotConnected, 'MCP_SERVER_UNAVAILABLE'],
    [SdkErrorCode.InvalidResult, 'MCP_INVALID_RESULT'],
  ] as const)('maps SDK code %s to %s', (sdkCode, expected) => {
    const failure = new SdkError(sdkCode, 'SDK failure')
    expect(mcpRequestError(failure, 'tool "echo"')).toMatchObject({ code: expected })
  })

  it('keeps unclassified SDK and foreign failures as MCP_REQUEST_FAILED with the cause', () => {
    const sdk = new SdkError('unclassified' as SdkErrorCode, 'odd answer')
    const classified = mcpRequestError(sdk, 'tool "echo"')
    expect(classified).toMatchObject({ code: 'MCP_REQUEST_FAILED', message: expect.stringContaining('odd answer') })
    expect(classified.cause).toBe(sdk)
  })
})

describe('deadline', () => {
  it('rejects an elapsed deadline as MCP_TIMEOUT', async () => {
    await expect(withDeadline(new Promise(() => {}), 1, 'MCP operation timed out')).rejects.toMatchObject({
      name: 'McpLocalError', code: 'MCP_TIMEOUT', message: 'MCP operation timed out',
    })
  })

  it('settles with the wrapped value and wraps non-Error rejections', async () => {
    await expect(withDeadline(Promise.resolve('value'), 5_000, 'timed out')).resolves.toBe('value')
    await expect(withDeadline(Promise.reject('plain string'), 5_000, 'timed out')).rejects.toBeInstanceOf(Error)
  })
})

describe('authorization failure classification', () => {
  it('keeps an authorization-required failure unchanged', () => {
    const required = new McpAuthorizationRequired('expired')
    expect(oauthFailure(required)).toBe(required)
  })

  it('reads insufficient scope as a scope reauthorization', () => {
    expect(oauthFailure(new InsufficientScopeError({ requiredScope: 'tools' })))
      .toMatchObject({ reason: 'scope' })
  })

  it('reads a rejected token or an authentication HTTP answer as rejected', () => {
    expect(oauthFailure(new UnauthorizedError('401'))).toMatchObject({ reason: 'rejected' })
    expect(oauthFailure(new SdkHttpError(SdkErrorCode.ClientHttpAuthentication, '401', { status: 401 })))
      .toMatchObject({ reason: 'rejected' })
  })

  it('reads reauthorization OAuth error codes as rejected and leaves others unclassified', () => {
    expect(oauthFailure(new OAuthError(OAuthErrorCode.InvalidGrant, 'grant expired')))
      .toMatchObject({ reason: 'rejected' })
    expect(oauthFailure(new OAuthError(OAuthErrorCode.InvalidClient, 'client rejected')))
      .toMatchObject({ reason: 'rejected' })
    expect(oauthFailure(new OAuthError(OAuthErrorCode.ServerError, 'server broke')))
      .toBeUndefined()
  })

  it('classifies tool failures as tool errors', () => {
    const failure = new McpToolError('server broke', 'MCP_SERVER_UNAVAILABLE')
    expect(failure.code).toBe('MCP_SERVER_UNAVAILABLE')
  })
})

describe('session rejection', () => {
  const post = (status: number, text: string | null): SdkHttpError =>
    new SdkHttpError(SdkErrorCode.ClientHttpNotImplemented, `Error POSTing to endpoint: ${text}`, { status, text })
  const stream = new SdkHttpError(SdkErrorCode.ClientHttpFailedToOpenStream, 'Failed to open SSE stream: Not Found', { status: 404 })

  it.each([
    [404, 'Session not found'],
    [404, null],
    [400, 'Bad Request: No valid session ID provided'],
    [400, '{"jsonrpc":"2.0","error":{"code":-32000,"message":"Bad Request: Server not initialized"},"id":null}'],
  ])('reads a POST answered with %i %s as a session the server no longer knows', (status, text) => {
    expect(sessionRejected(post(status, text))).toBe(true)
  })

  it.each([
    [400, 'Bad Request: invalid JSON'],
    [400, null],
    [500, 'session store unavailable'],
  ])('reads a POST answered with %i %s as an ordinary request failure', (status, text) => {
    expect(sessionRejected(post(status, text))).toBe(false)
  })

  it('keeps a refused event stream apart from a rejected session', () => {
    expect(sessionRejected(stream)).toBe(false)
    expect(eventStreamRefused(stream)).toBe(true)
    expect(eventStreamRefused(post(404, 'Session not found'))).toBe(false)
    expect(sessionRejected(new TypeError('fetch failed'))).toBe(false)
    expect(eventStreamRefused(new TypeError('fetch failed'))).toBe(false)
  })
})
