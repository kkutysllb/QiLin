/**
 * Session-expiry recovery: the supervisor keeps an expired Streamable HTTP
 * generation open for the reconnect delay, a refused call replays on the
 * replacement connection, and without a replacement the call reports that it
 * was not run.
 *
 * Isolated file so vi.mock of the MCP SDK doesn't pollute other test suites.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { SdkHttpError } from '@modelcontextprotocol/client'
import { Context } from '@qilin-agent/kylin'
import SystemPrompt from '@qilin-agent/system-prompt'
import ToolRuntime from '@qilin-agent/tools'
import { ToolCallId } from '@qilin-agent/llm'
import type { Config } from '@qilin-agent/mcp-client'

const { mockConnect, mockClose, mockListTools, mockCallTool, MockClient, instances } = vi.hoisted(() => {
  const mockConnect = vi.fn<() => Promise<void>>()
  const mockClose = vi.fn<() => Promise<void>>()
  const mockListTools = vi.fn<(_params?: Record<string, unknown>) => Promise<unknown>>()
  const mockCallTool = vi.fn<(
    _params?: Record<string, unknown>, _options?: unknown,
  ) => Promise<unknown>>()
  class MockClient {
    transport: { sessionId?: string } | undefined = { sessionId: 'session-1' }
    onclose: (() => void) | undefined
    onerror: ((error: unknown) => void) | undefined
    connect = mockConnect
    close = mockClose
    getServerCapabilities = () => ({ tools: {} })
    getInstructions(): string | undefined { return undefined }
    listTools = mockListTools
    callTool = mockCallTool
    constructor(_info: unknown, _options: unknown) {
      instances.push(this)
    }
  }
  const instances: MockClient[] = []
  return { mockConnect, mockClose, mockListTools, mockCallTool, MockClient, instances }
})

vi.mock('@modelcontextprotocol/client', async importOriginal => ({
  ...await importOriginal<typeof import('@modelcontextprotocol/client')>(),
  Client: MockClient,
  StreamableHTTPClientTransport: vi.fn(function () { return { close: () => Promise.resolve() } }),
}))

import { apply } from '@qilin-agent/mcp-client/src/index.ts'
import { McpSessionRefused } from '@qilin-agent/mcp-client/src/tools.ts'
import { SdkErrorCode as RealSdkErrorCode } from '@modelcontextprotocol/client'

// ---- Helpers ----

const testToolSignal = new AbortController().signal

async function mountRegistry(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  return ctx
}

function httpConfig(reconnect?: Config['reconnect'], toolCallTimeoutMs = 60_000): Config {
  return {
    transport: 'streamable-http',
    serverName: 'srv',
    url: 'http://127.0.0.1:1/mcp',
    headers: {},
    toolCallTimeoutMs,
    failOnStartupError: false,
    ...reconnect === undefined ? {} : { reconnect },
  }
}

function listing(...names: string[]): { tools: { name: string; inputSchema: { type: string } }[]; nextCursor: undefined } {
  return {
    tools: names.map(name => ({ name, inputSchema: { type: string0() } })),
    nextCursor: undefined,
  }
}
function string0(): string { return 'object' }

let callSeq = 0
function nextCallId(): ToolCallId {
  return ToolCallId(`session-expiry-${++callSeq}`)
}

/** The session-rejection the transport reports for a request the server refused. */
function sessionError(): SdkHttpError {
  return new SdkHttpError(RealSdkErrorCode.ClientHttpNotImplemented, 'Error POSTing to endpoint: Session not found', { status: 404, text: 'Session not found' })
}

// The mock's SdkHttpError is the real class (vi.mock keeps the original
// module's classes), so classification and the McpSessionRefused report agree.

describe('session expiry recovery', () => {
  let ctx: Context

  beforeEach(async () => {
    vi.clearAllMocks()
    instances.length = 0
    mockConnect.mockResolvedValue(undefined)
    mockClose.mockResolvedValue(undefined)
    mockListTools.mockResolvedValue(listing('ping'))
    ctx = await mountRegistry()
  })

  function expire(instance: { onerror?: ((error: unknown) => void) | undefined }): void {
    instance.onerror?.(sessionError())
  }

  it('keeps the expired generation open and replays a refused call on the replacement connection', async () => {
    await apply(ctx, httpConfig({ initialDelayMs: 5, maxDelayMs: 40, maxAttempts: 5 }))
    await vi.waitFor(() => { expect(ctx.tools.get('mcp__srv__ping')).toBeDefined() })
    expect(instances).toHaveLength(1)

    // The server refuses the first call's own request for the session; the
    // transport reports the same rejection through onerror.
    mockCallTool.mockImplementationOnce(async () => {
      const error = sessionError()
      instances[0]!.onerror?.(error)
      throw error
    })
    mockCallTool.mockResolvedValueOnce({ content: [{ type: 'text', text: 'pong' }] })

    const result = await ctx.tools.execute({
      signal: testToolSignal,
      callId: nextCallId(), name: 'mcp__srv__ping', arguments: {},
    })
    expect(result.isError).toBe(false)
    expect(result.value).toEqual({ content: [{ type: 'text', text: 'pong' }] })

    // The call ran once on the wire: first send refused, replay resolved.
    expect(mockCallTool).toHaveBeenCalledTimes(2)
    // The replacement generation synced and the expired one closed after the delay.
    await vi.waitFor(() => { expect(instances).toHaveLength(2) })
    expect(mockConnect).toHaveBeenCalledTimes(2)
  })

  it('a request the expired server still accepts returns without a replay', async () => {
    await apply(ctx, httpConfig({ initialDelayMs: 5, maxDelayMs: 40, maxAttempts: 5 }))
    await vi.waitFor(() => { expect(ctx.tools.get('mcp__srv__ping')).toBeDefined() })
    expire(instances[0]!)
    mockCallTool.mockResolvedValue({ content: [{ type: 'text', text: 'pong' }] })

    const result = await ctx.tools.execute({
      signal: testToolSignal,
      callId: nextCallId(), name: 'mcp__srv__ping', arguments: {},
    })
    expect(result.isError).toBe(false)
    expect(mockCallTool).toHaveBeenCalledTimes(1)
    // The generation closes only when the armed reconnect timer fires.
    await vi.waitFor(() => { expect(instances).toHaveLength(2) })
  })

  it('a call the server refuses with no replacement reports that it was not run', async () => {
    await apply(ctx, httpConfig({ enabled: false }, 30))
    await vi.waitFor(() => { expect(ctx.tools.get('mcp__srv__ping')).toBeDefined() })
    expire(instances[0]!)
    mockCallTool.mockImplementation(async () => {
      throw sessionError()
    })

    const result = await ctx.tools.execute({
      signal: testToolSignal,
      callId: nextCallId(), name: 'mcp__srv__ping', arguments: {},
    })
    // Reconnect is disabled: no replacement connects, so the refusal reports
    // MCP_SERVER_UNAVAILABLE with the not-run wording after the call timeout.
    expect(result.isError).toBe(true)
    expect(result.error).toMatchObject({ info: { code: 'MCP_SERVER_UNAVAILABLE' } })
    expect(result.error instanceof McpSessionRefused || (result.content[0] as { text?: string } | undefined)?.text?.includes('was not run'))
      .toBe(true)
  })

  it('a call already in flight when the expired generation closes fails as a closed connection', async () => {
    await apply(ctx, httpConfig({ initialDelayMs: 5, maxDelayMs: 40, maxAttempts: 5 }))
    await vi.waitFor(() => { expect(ctx.tools.get('mcp__srv__ping')).toBeDefined() })
    expire(instances[0]!)
    // A request that never answers observes the generation lifetime's closure
    // through its composed signal, the way the SDK transport rejects it.
    mockCallTool.mockImplementation((_params: unknown, options: unknown) => new Promise((_resolve, reject) => {
      const signal = (options as { signal?: AbortSignal }).signal
      signal?.addEventListener('abort', () => { reject(signal.reason) }, { once: true })
    }))

    const pending = ctx.tools.execute({
      signal: testToolSignal,
      callId: nextCallId(), name: 'mcp__srv__ping', arguments: {},
    })
    const result = await pending
    expect(result.isError).toBe(true)
    expect(result.error).toMatchObject({ info: { code: 'MCP_CONNECTION_CLOSED' } })
  })
})
