/** Agent-scoped raw CUA and persistent program tool registrations. */
import { extname } from 'node:path'
import type { Context } from '@qilin-agent/kylin'
import type { Agent } from '@qilin-agent/agent'
import { createScope, type Scope } from '@qilin-agent/scope'
import NodePtcRuntime from '@qilin-agent/coding-runtime-node'
import { defineTool, type ToolDefinition, type ToolRunContext } from '@qilin-agent/tools'
import { longEdgeDimensions, type ImageAttachmentRef, type ImageRequestTarget } from '@qilin-agent/attachment'
import type { PromptSection } from '@qilin-agent/system-prompt'
import type { ContentBlock } from '@qilin-agent/llm'
import type { JsonValue } from '@qilin-agent/util-values'
import type {} from '@qilin-agent/agent-presets'
import type {} from '@qilin-agent/working-directory'
import type { CuaConfig } from './index.ts'
import type { CuaScreenshotTargetConfig } from './config.ts'
import { CUA_PROMPT_SECTION_NAME } from './guidance.ts'

/** Model-facing description for the per-Agent persistent program tool. */
const programDescription = 'Run a TypeScript program to observe and operate desktop applications. '
  + 'The global cua object is ready to use; retain application and window objects across calls. '
  + 'Call other session tools directly outside cua_run_code. '
  + 'Use inspect(...values) to display selected text and images.'

/** Host control over one Agent retained program environment; registered as `ctx.cuaPrograms`.
 *
 * QiLin adaptation: the program tool runs on a dedicated `NodePtcRuntime` mounted in persistent-in-memory
 * scoped-REPL mode with the calling Agent as state owner, instead of the upstream dedicated PTC runtime plus
 * private tool registry. Programs reach the raw `cua` tool through a host-provided `tools.cua` binding, and a
 * per-call bootstrap installs the global `cua` object from the bundled bridge on first use.
 */
export interface CuaPrograms {
  /**
   * Release one Agent's retained program environment: the retained variables and the program process exit, and
   * the next `cua_run_code` call starts a fresh environment that re-creates the `cua` global. The Agent, its
   * application grants and native connection, and the desktop applications themselves are unaffected. Held input
   * is released.
   * @param agent - Agent whose `cua_run_code` state owner is released.
   * @returns Completion after the environment release and held-input cleanup have settled.
   * @throws When environment or input cleanup fails, reporting both causes if both fail.
   */
  release(agent: Agent): Promise<void>
  /**
   * Release the Agent's tracked input while retaining its program variables and application grants.
   * Providers without held-input state support retain their existing cancellation behavior.
   * @param agent - Owner of the input to release.
   * @returns Completion after native acknowledgement, or rejection when cleanup is unconfirmed.
   */
  releaseInputs(agent: Agent): Promise<void>
  /**
   * Request-image target the provider delivered for a stored screenshot when `screenshotTarget` is configured.
   * A host that forwards screenshots outside a model request reads the same request version with it, so the
   * image a caller sees matches the coordinate space the provider mapped.
   * @param image - Durable screenshot attachment from a `cua` result.
   * @returns The fixed target, or undefined when the Agent's model route selects the delivered version.
   */
  screenshotRequestTarget(image: ImageAttachmentRef): ImageRequestTarget | undefined
}

declare module '@qilin-agent/kylin' {
  interface Context {
    /** Present while the CUA provider owns the dedicated program runtime. */
    cuaPrograms: CuaPrograms
  }
}

/**
 * Project a configured screenshot target onto one stored image.
 * @param configured - Validated `screenshotTarget`.
 * @param image - Durable normalized screenshot.
 * @returns Maximum screenshot dimensions, with the configured byte value as both the hard limit and the soft target.
 */
export function fixedScreenshotTarget(configured: CuaScreenshotTargetConfig, image: ImageAttachmentRef): ImageRequestTarget {
  return {
    ...longEdgeDimensions(image.width, image.height, configured.longEdge), maxBytes: configured.maxBytes,
  }
}

/** Program-visible failure carrying the coding runtime failure classification and message. */
class ProgramRunError extends Error {
  constructor(readonly kind: string, message: string) { super(message) }
}

/**
 * Register raw CUA for Agents on the configured preset and a persistent program tool for every other Agent,
 * including Agents without a preset and compositions without a preset registry.
 * @param ctx Provider context owning native calls and registrations.
 * @param config Validated preset selection and dedicated runtime bounds.
 * @param tool Internal native tool; Agents off the configured preset can reach it only through the program.
 * @param guidance Raw-tool operation instructions for the configured preset.
 * @param programGuidance Operation instructions available inside cua_run_code.
 * @param releaseInputs Release tracked input on cancellation or environment reset.
 * @returns Exact registration disposer, disposing scopes before native resources can close.
 */
export function installCuaTools(
  ctx: Context, config: CuaConfig, tool: ToolDefinition, guidance: string, programGuidance: string,
  releaseInputs: (agent: Agent) => Promise<void>,
): () => void | Promise<void> {
  // Programs import the bundled JS entry; in source tests the same relative URL points at the .ts bridge.
  const programBridgeUrl = JSON.stringify(new URL(`./bridge${extname(new URL(import.meta.url).pathname)}`, import.meta.url).href)
  const prompt = { retirement: 'The CUA instructions no longer apply.', name: CUA_PROMPT_SECTION_NAME, order: ctx.systemPrompt.getSectionOrder('TOOL_COMPUTER_USE') }
  const rawPrompt: PromptSection = { ...prompt, text: () => {
    const runtime = ctx.get('codingRuntime')
    if (runtime === undefined) return guidance
    const mode = runtime.retainsState
      ? 'In persistent PTC, use the host-provided bridge initialization once and retain the returned objects; cua comes from that bridge and is not a preinstalled global.'
      : 'If using per-call PTC, include the bridge initialization at the start of every program before using cua; variables and objects do not persist between calls.'
    const label = runtime.retainsState ? 'Persistent' : 'Per-call'
    return [guidance, mode, label + ' PTC initialization:', '', '```ts', 'var { connectCua } = await import(' + programBridgeUrl + ');', 'var cua = connectCua(() => tools.cua);', '```', ''].join('\n')
  } }
  const register = (scope: Context, source: ToolDefinition, instructions: PromptSection): (() => void) => {
    const removeTool = scope.tools.register(source)
    let removePrompt: () => void
    try { removePrompt = scope.systemPrompt.section(instructions) }
    catch (error) { removeTool(); throw error }
    return () => { try { removePrompt() } finally { removeTool() } }
  }
  const release = async (agent: Agent, programRuntime?: NodePtcRuntime): Promise<void> => {
    try {
      if (programRuntime !== undefined) await programRuntime.release(agent)
    } catch (error) {
      try { await releaseInputs(agent) }
      catch (cleanup) {
        throw new AggregateError([error, cleanup], `Environment release failed: ${String(error)}. Held-input cleanup failed: ${String(cleanup)}`)
      }
      throw error
    }
    await releaseInputs(agent)
  }
  if (config.agentPreset === false) {
    ctx.provide('cuaPrograms', {
      release: agent => release(agent), releaseInputs,
      screenshotRequestTarget: image => config.screenshotTarget === undefined
        ? undefined : fixedScreenshotTarget(config.screenshotTarget, image),
    } satisfies CuaPrograms)
    return register(ctx, tool, rawPrompt)
  }
  return ctx.inject(['tools', 'agents', 'systemPrompt'], (base) => {
    const scopes = new Map<Agent, { scope: Scope; current?: { source: ToolDefinition; guidanceMode: 'raw' | 'program'; remove: () => void } }>()
    let closing = false
    // The preset registry is optional; while none is mounted no Agent runs the configured preset.
    const modeOf = (agent: Agent): 'raw' | 'program' =>
      base.get('agentPresets')?.composedPreset(agent.ctx) === config.agentPreset ? 'raw' : 'program'
    // The dedicated program runtime mounts once in an isolated service slot; Agents keep one retained environment each.
    const runtimeCtx = base.isolate('codingRuntime')
    const runtimeFiber = runtimeCtx.plugin(NodePtcRuntime, {
      ...config.standaloneRunCode.runtime, executionMode: 'persistent-in-memory', scriptPersistence: false, replScoped: true,
    })
    base.effect(() => () => runtimeFiber.dispose(), 'cua.program-runtime-owner')
    const runtimeOf = (): NodePtcRuntime => {
      const runtime = runtimeCtx.get('codingRuntime') as NodePtcRuntime | undefined
      if (runtime === undefined) throw new Error('CUA program runtime is unavailable')
      return runtime
    }
    const programs: CuaPrograms = {
      release: agent => release(agent, runtimeOf()), releaseInputs,
      screenshotRequestTarget: image => config.screenshotTarget === undefined
        ? undefined : fixedScreenshotTarget(config.screenshotTarget, image),
    }
    ctx.provide('cuaPrograms', programs)
    const programTool: ToolDefinition = defineTool({
      name: 'cua_run_code',
      description: programDescription,
      parameters: {
        code: { type: 'string', required: true, description: 'The TypeScript program to run.' },
        description: { type: 'string', required: true, description: 'Short summary of what the program does.' },
      },
      output: { schema: { type: 'json' }, render: (_args, value) => {
        const { logs, result } = value as { logs: string[]; result?: unknown }
        const blocks: ContentBlock[] = logs.map(log => ({ type: 'text', text: log }))
        if (result !== undefined) blocks.push({ type: 'text', text: JSON.stringify(result) })
        return blocks
      } },
      async execute(args, exec: ToolRunContext) {
        const agent = exec.agent
        if (agent === undefined) throw new Error('cua_run_code requires a calling Agent')
        const { code } = args as { code: string }
        const bootstrap = [
          'if (globalThis.cua === undefined) {',
          '  globalThis.cua = (await import(' + programBridgeUrl + ')).connectCua(() => tools.cua)',
          '}',
        ].join('\n')
        const runtime = runtimeOf()
        const completion = await runtime.run(runtime.resolve({
          program: bootstrap + '\n' + code,
          stateOwner: agent,
          bindings: [{
            global: 'tools',
            functions: {
              cua: async (operation, signal) => {
                return await tool.execute(operation, { ...exec, signal: signal ?? exec.signal }) as never
              },
            },
          }],
        }))
        if (completion.error !== undefined) throw new ProgramRunError(completion.error.kind, completion.error.message)
        const value: JsonValue = completion.value === undefined
          ? { logs: completion.logs }
          : { logs: completion.logs, result: completion.value }
        return value
      },
    })
    const sync = (agent: Agent): void => {
      const mode = modeOf(agent)
      const source = mode === 'raw' ? tool : programTool
      let entry = scopes.get(agent)
      if (entry?.current !== undefined) {
        if (entry.current.source === source) return
        entry.current.remove()
        delete entry.current
      }
      if (entry === undefined) {
        const scope = createScope(base, agent)
        entry = { scope }
        scopes.set(agent, entry)
        scope.ctx.effect(() => () => { scopes.delete(agent) }, 'cua.agent-tools')
      }
      const instructions = mode === 'raw' ? rawPrompt : { ...prompt, text: programGuidance }
      const remove = register(entry.scope.ctx, source, instructions)
      entry.current = { source, guidanceMode: mode, remove }
    }
    const syncAll = (): void => { for (const agent of base.agents.list()) sync(agent) }
    // A preset or registry change updates each Agent separately, so one failed registration leaves the others current.
    const resync = (agent: Agent): void => {
      try { sync(agent) } catch (error) { base.logger.warn(`CUA tool scope update failed: ${String(error)}`) }
    }
    const resyncAll = (): void => { for (const agent of base.agents.list()) resync(agent) }
    base.effect(function* () {
      yield async () => {
        await Promise.all([...scopes.values()].map(({ scope }) => scope.dispose()))
      }
      yield base.on('agent/created', async ({ agent }) => {
        if (closing) return
        sync(agent)
      })
      yield base.on('agent-preset/selected', (id) => {
        const agent = base.agents.get(id)
        if (agent !== undefined) resync(agent)
      })
      yield base.inject(['agentPresets'], (registry) => {
        registry.effect(() => () => { if (!closing) resyncAll() }, 'cua.preset-registry')
        resyncAll()
      }).dispose
      yield () => {
        closing = true
        for (const entry of scopes.values()) {
          entry.current?.remove()
          delete entry.current
        }
      }
      syncAll()
    }, 'cua.program-runtime')
  }).dispose
}
