/**
 * On-demand tool loading: the loader is the only registry entry of an
 * on-demand generation, the prompt catalog lists the server's tools, and
 * `load_tools` registers the selected tools in the calling agent's own scope
 * for the agent's lifetime.
 */
import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import type { Agent } from '@qilin-agent/agent'
import { ToolCallId } from '@qilin-agent/llm'
import SystemPrompt from '@qilin-agent/system-prompt'
import ToolRuntime from '@qilin-agent/tools'
import { McpToolLoader } from '../src/tool-loading.ts'
import { syncTools } from '../src/tools.ts'
import type { ToolBridgeOptions, ToolDisposers } from '../src/tools.ts'

const roots: Context[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(async ctx => ctx.fiber.dispose())) })

async function host(): Promise<Context> {
  const ctx = new Context()
  roots.push(ctx)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  return ctx
}

/** An agent keyed into the registry's scope routing, announced as disposed by the test. */
function createAgent(ctx: Context): { agent: Agent; dispose: () => void } {
  const agent = {} as Agent
  return { agent, dispose: () => { ctx.emit('agent/disposed', { agent }) } }
}

function createMockClient(tools: { name: string; description?: string; inputSchema: Record<string, unknown> }[]) {
  return {
    listTools: vi.fn(async () => ({ tools, nextCursor: undefined })),
    callTool: vi.fn(async (params: { name: string }) => ({ content: [{ type: 'text', text: `called ${params.name}` }] })),
    getServerCapabilities: (): object => ({ tools: {} }),
  }
}

const object = { type: 'object' }
const testToolSignal = new AbortController().signal

/** One on-demand server: a loader plus the generation each sync publishes to it. */
async function onDemand(ctx: Context, maxLength = 160) {
  let owner!: Context
  await ctx.plugin({ inject: ['tools'], apply(inner: Context) { owner = inner } })
  const loader = new McpToolLoader(owner, 'srv', maxLength, {
    register: (inner, definition) => inner.tools.register(definition),
  })
  const opts: ToolBridgeOptions = {
    registrationFailure: 'contain',
    signal: new AbortController().signal,
    serverName: 'srv',
    toolCallTimeoutMs: 60_000,
    loader,
  }
  let disposers: ToolDisposers = new Map()
  return {
    owner,
    loader,
    async sync(tools: { name: string; description?: string; inputSchema: Record<string, unknown> }[]): Promise<ToolDisposers> {
      disposers = await syncTools(createMockClient(tools) as never, owner, opts, disposers)
      return disposers
    },
    clear(): void {
      for (const dispose of disposers.values()) dispose()
      disposers = new Map()
    },
  }
}

function load(ctx: Context, agent: Agent | undefined, tools: string[]) {
  return ctx.tools.execute({
    name: 'mcp__srv__load_tools', arguments: { tools }, callId: ToolCallId('load'), signal: testToolSignal,
    ...agent === undefined ? {} : { agent },
  })
}

it('registers only the loader for an on-demand generation and lists its tools in the catalog', async () => {
  const ctx = await host()
  const server = await onDemand(ctx, 24)
  const disposers = await server.sync([
    { name: 'search', description: '  Search   the workspace.\nLonger details stay out of the catalog.', inputSchema: object },
    { name: 'fetch', description: 'Fetch one page by its identifier from the workspace.', inputSchema: object },
    { name: 'ping', inputSchema: object },
  ])

  expect([...disposers.keys()]).toEqual(['mcp__srv__load_tools'])
  expect(server.loader.size).toBe(3)
  expect(ctx.tools.get('mcp__srv__search')).toBeUndefined()
  expect(ctx.tools.get('mcp__srv__load_tools')?.description)
    .toBe('Add tools from MCP server srv to your tool list. The system prompt lists them under "On-demand tools from MCP server srv".')
  expect(server.loader.catalog()).toBe([
    '### On-demand tools from MCP server srv',
    'These tools are not in your tool list. Before calling one, load it with mcp__srv__load_tools.',
    '- fetch: Fetch one page by its...\n- ping\n- search: Search the workspace.',
  ].join('\n\n'))
})

it('omits the catalog while no generation is published', async () => {
  const ctx = await host()
  const server = await onDemand(ctx)
  expect(server.loader.catalog()).toBe('')
  await server.sync([{ name: 'search', inputSchema: object }])
  expect(server.loader.catalog()).not.toBe('')
})

it('loads the requested tools into the calling agent and reports repeats', async () => {
  const ctx = await host()
  const server = await onDemand(ctx)
  await server.sync([{ name: 'search', inputSchema: object }, { name: 'fetch', inputSchema: object }])
  const { agent } = createAgent(ctx)

  const first = await load(ctx, agent, ['search', 'fetch'])
  expect(first.isError).toBe(false)
  expect(first.value).toBe('Loaded: mcp__srv__search, mcp__srv__fetch.')

  const repeat = await load(ctx, agent, ['search', 'fetch'])
  expect(repeat.value).toBe('Already loaded: mcp__srv__search, mcp__srv__fetch.')

  const loaded = await ctx.tools.execute({
    name: 'mcp__srv__search', arguments: {}, callId: ToolCallId('loaded'), signal: testToolSignal, agent,
  })
  expect(loaded.isError).toBe(false)
  expect(loaded.value).toEqual({ content: [{ type: 'text', text: 'called search' }] })
})

it('rejects unknown names and empty requests without registering anything', async () => {
  const ctx = await host()
  const server = await onDemand(ctx)
  await server.sync([{ name: 'search', inputSchema: object }])
  const { agent } = createAgent(ctx)

  const unknown = await load(ctx, agent, ['missing'])
  expect(unknown.isError).toBe(true)
  expect(unknown.content[0]).toEqual({
    type: 'text',
    text: expect.stringContaining('does not offer "missing"'),
  })

  const empty = await load(ctx, agent, [])
  expect(empty.isError).toBe(true)
  expect(empty.content[0]).toEqual({
    type: 'text',
    text: expect.stringContaining('requires at least one tool name'),
  })

  const anonymous = await load(ctx, undefined, ['search'])
  expect(anonymous.isError).toBe(true)
  expect(anonymous.content[0]).toEqual({
    type: 'text',
    text: expect.stringContaining('requires an agent'),
  })
})

it('releases a loaded set when the agent is disposed', async () => {
  const ctx = await host()
  const server = await onDemand(ctx)
  await server.sync([{ name: 'search', inputSchema: object }])
  const agent = createAgent(ctx)
  expect((await load(ctx, agent.agent, ['search'])).isError).toBe(false)

  agent.dispose()

  const gone = await ctx.tools.execute({
    name: 'mcp__srv__search', arguments: {}, callId: ToolCallId('gone'), signal: testToolSignal, agent: agent.agent,
  })
  expect(gone.isError).toBe(true)
})

it('a new generation re-registers loaded tools it still offers and drops the removed ones', async () => {
  const ctx = await host()
  const server = await onDemand(ctx)
  await server.sync([{ name: 'search', inputSchema: object }, { name: 'fetch', inputSchema: object }])
  const { agent } = createAgent(ctx)
  expect((await load(ctx, agent, ['search', 'fetch'])).isError).toBe(false)

  await server.sync([{ name: 'search', inputSchema: object }])

  const kept = await ctx.tools.execute({
    name: 'mcp__srv__search', arguments: {}, callId: ToolCallId('kept'), signal: testToolSignal, agent,
  })
  expect(kept.isError).toBe(false)
  const dropped = await ctx.tools.execute({
    name: 'mcp__srv__fetch', arguments: {}, callId: ToolCallId('dropped'), signal: testToolSignal, agent,
  })
  expect(dropped.isError).toBe(true)

  // A removed name may not come back from a stale request to the old catalog.
  const stale = await load(ctx, agent, ['fetch'])
  expect(stale.isError).toBe(true)
  expect(server.loader.size).toBe(1)
})
