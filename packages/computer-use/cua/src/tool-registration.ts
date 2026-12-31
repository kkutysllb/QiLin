/** Agent-scoped raw CUA and persistent program tool registrations. */
import { extname } from 'node:path'
import type { Context, Fiber } from '@qilin-agent/kylin'
import type { Agent } from '@qilin-agent/agent'
import { scopeOf, scopeParentOf, type ScopeKey } from '@qilin-agent/scope'
import NodePtcRuntime from '@qilin-agent/coding-runtime-node'
import { defineTool, type ToolDefinition, type ToolRunContext } from '@qilin-agent/tools'
import { longEdgeDimensions, type ImageAttachmentRef, type ImageRequestTarget } from '@qilin-agent/attachment'
import type { PromptSection } from '@qilin-agent/system-prompt'
import type { ContentBlock } from '@qilin-agent/llm'
import type { JsonValue } from '@qilin-agent/util-values'
import type { SkillCandidate, SkillProvider } from '@qilin-agent/skill'
import type {} from '@qilin-agent/agent-presets'
import type {} from '@qilin-agent/working-directory'
import type { CuaConfig } from './index.ts'
import type { CuaScreenshotTargetConfig } from './config.ts'
import { CUA_PROMPT_SECTION_NAME } from './guidance.ts'
import {
  COMPUTER_USE_API_ONLY_DESCRIPTION,
  COMPUTER_USE_DISCLOSURE_DESCRIPTION,
  COMPUTER_USE_SKILL_DESCRIPTION,
  COMPUTER_USE_SKILL_NAME,
  COMPUTER_USE_SKILL_PROVIDER,
  readComputerUseRules,
  registerComputerUseSkill,
} from './skill.ts'

/** Model-facing description for the per-Agent persistent program tool. */
const programDescription = 'Run a TypeScript program to observe and operate desktop applications. '
  + 'The global cua object is ready to use; retain application and window objects across calls. '
  + 'Call other session tools directly outside cua_run_code. '
  + 'Use inspect(...values) to display selected text and images.'

/** Tool binding and initializer statement merged onto `globalThis.cua` inside `cua_run_code`. */
export interface CuaProgramExtension {
  /** Private tool binding registered inside the `cua_run_code` tool registry. */
  readonly tool: ToolDefinition
  /**
   * JavaScript statement evaluated after `globalThis.cua` is initialized inside `cua_run_code`.
   * May use top-level `await` and replace `globalThis.cua` using `tools.<tool.name>`.
   */
  readonly initializer: string
}

/** Host control over one Agent retained program environment; registered as `ctx.cuaPrograms`.
 *
 * QiLin adaptation: the program tool runs on a dedicated `NodePtcRuntime` mounted in persistent-in-memory
 * scoped-REPL mode with the calling Agent as state owner, instead of the upstream dedicated PTC runtime plus
 * private tool registry. Programs reach the raw `cua` tool through a host-provided `tools.cua` binding, and a
 * per-call bootstrap installs the global `cua` object from the bundled bridge on first use. Extensions add
 * private `tools` bindings and initializer statements to that bootstrap; an extension change releases every
 * retained environment so the next program starts with the current extension set, which stands in for the
 * upstream runtime-stack rebuild.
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
  /**
   * Register a tool binding and initializer statement merged onto `globalThis.cua` inside `cua_run_code`.
   * An extension change releases the Agents' retained environments so the next program picks up the new set.
   * @param extension - Tool binding and initializer statement active until disposed.
   * @returns A one-shot disposer for this registration. Registrations of the same object share one
   * binding and initializer until the last disposer runs. A tool name already registered by another
   * extension or the built-in `cua` binding is rejected.
   */
  registerExtension(extension: CuaProgramExtension): () => void
}

/** Native tool contributions for Agent presets. */
export interface CuaTools {
  /**
   * Install the tool, instructions and optional skill for the lifetime of the mounting scope.
   * @param scope - Preset scope that injected this service and owns the registrations.
   * @param exposedTool - Requested tool name. A provider configured with `agentPreset: false` always supplies `cua`.
   */
  mount(scope: Context, exposedTool: 'cua' | 'cua_run_code'): void
}

declare module '@qilin-agent/kylin' {
  interface Context {
    /** Present while a native provider accepts scoped tool registrations. */
    cuaTools: CuaTools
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

/** Standard precedence rank for the provider-owned `computer-use` skill catalog entry. */
const CUA_SKILL_RANK = 250

/**
 * Register the `computer-use` skill provider whose body carries the current CUA API guidance.
 * @param ctx - Context carrying the skill registry.
 * @param rules - Packaged operating rules, or undefined when `offerSkill` is off.
 * @param getApiGuidance - Current API guidance and platform notes for the owning scope.
 * @param isDisclosing - Whether the owning scope currently loads guidance through the skill.
 * @returns Exact registration disposer.
 */
function registerComputerUseProvider(
  ctx: Context,
  rules: string | undefined,
  getApiGuidance: () => string,
  isDisclosing: () => boolean,
): () => void {
  const includeRules = rules !== undefined
  const provider: SkillProvider = {
    name: COMPUTER_USE_SKILL_PROVIDER,
    list: () => {
      const disclosing = isDisclosing()
      if (!disclosing && !includeRules) return Promise.resolve([])
      const description = disclosing
        ? includeRules ? COMPUTER_USE_DISCLOSURE_DESCRIPTION : COMPUTER_USE_API_ONLY_DESCRIPTION
        : COMPUTER_USE_SKILL_DESCRIPTION
      return Promise.resolve([{
        name: COMPUTER_USE_SKILL_NAME,
        description,
        invocation: { modelInvocable: true, userInvocable: includeRules },
        provider: COMPUTER_USE_SKILL_PROVIDER,
        source: 'runtime',
        rank: CUA_SKILL_RANK,
        locator: COMPUTER_USE_SKILL_NAME,
      } satisfies SkillCandidate])
    },
    get: (candidate) => {
      const { rank: _rank, locator: _locator, ...summary } = candidate
      const api = getApiGuidance().trim()
      let content = api
      if (rules !== undefined) {
        content = isDisclosing() ? `# CUA API reference and platform rules\n\n${api}\n\n${rules}` : rules
      }
      return Promise.resolve({ ...summary, content })
    },
  }
  return ctx.skills.registerProvider(() => provider)
}

/**
 * Publish native CUA for preset plugins and supply the default form to Agents without a preset.
 * @param ctx Provider context owning native calls and registrations.
 * @param config Validated provider settings and dedicated runtime bounds.
 * @param tool Internal native tool shared by raw registrations and the program transport.
 * @param guidance Raw-tool operation instructions.
 * @param programGuidance Operation instructions available inside cua_run_code.
 * @param releaseInputs Release tracked input on cancellation or environment reset.
 * @returns Exact registration disposer, draining programs before native resources can close.
 */
export function installCuaTools(
  ctx: Context, config: CuaConfig, tool: ToolDefinition, guidance: string, programGuidance: string,
  releaseInputs: (agent: Agent) => Promise<void>,
): () => void | Promise<void> {
  // Programs import the bundled JS entry; in source tests the same relative URL points at the .ts bridge.
  const programBridgeUrl = JSON.stringify(new URL(`./bridge${extname(new URL(import.meta.url).pathname)}`, import.meta.url).href)
  const programEnabled = config.agentPreset !== false
  if (programEnabled && config.agentPreset !== 'coding' && config.agentPreset !== 'ptc') {
    ctx.logger.warn('CUA agentPreset no longer selects a preset. Add @qilin-agent/tool-cua to the target preset instead.')
  }
  const prompt = { retirement: 'The CUA instructions no longer apply.', name: CUA_PROMPT_SECTION_NAME, order: ctx.systemPrompt.getSectionOrder('TOOL_COMPUTER_USE') }
  const rawText = (): string => {
    const runtime = ctx.get('codingRuntime')
    if (runtime === undefined) return guidance
    const mode = runtime.retainsState
      ? 'In persistent PTC, use the host-provided bridge initialization once and retain the returned objects; cua comes from that bridge and is not a preinstalled global.'
      : 'If using per-call PTC, include the bridge initialization at the start of every program before using cua; variables and objects do not persist between calls.'
    const label = runtime.retainsState ? 'Persistent' : 'Per-call'
    return [guidance, mode, label + ' PTC initialization:', '', '```ts', 'var { connectCua } = await import(' + programBridgeUrl + ');', 'var cua = connectCua(() => tools.cua);', '```', ''].join('\n')
  }
  const canDisclose = (scope: Context, target?: ScopeKey): boolean =>
    config.progressiveDisclosure && scope.get('skills') !== undefined && scope.tools.get('skill', target ?? scopeOf(scope)) !== undefined
  const skillCallHint = (scope: Context, target?: ScopeKey): string =>
    scope.tools.get('skill', target ?? scopeOf(scope)) !== undefined ? 'skill({ name: "computer-use" })' : 'inspect(await tools.skill({ name: "computer-use" }))'
  const rawInstructions = (scope: Context): PromptSection => ({
    ...prompt,
    interpolate: false,
    text: (context) => {
      const target = context.scope ?? scopeOf(scope)
      if (!canDisclose(scope, target)) return rawText()
      return scope.tools.get('skill', target) !== undefined
        ? 'Use cua to observe and operate native applications. The cua API reference and platform rules are NOT in this prompt; before using cua, you MUST call skill({ name: "computer-use" }) to load them.'
        : 'Use cua inside run_code to observe and operate native applications. The cua API reference, bridge initialization, and platform rules are NOT in this prompt; before using cua, you MUST call inspect(await tools.skill({ name: "computer-use" })) to load them.'
    },
  })
  const programInstructions = (scope: Context): PromptSection => ({
    ...prompt,
    interpolate: false,
    text: (context) => {
      const target = context.scope ?? scopeOf(scope)
      return canDisclose(scope, target)
        ? `Use cua_run_code (with preinstalled global cua) to observe and operate native applications. The cua API reference and platform rules are NOT in this prompt; before calling cua_run_code, you MUST call ${skillCallHint(scope, target)} to load them.`
        : programGuidance
    },
  })
  const mountCuaSkill = (scope: Context, getContent: () => string): Fiber => {
    return scope.inject(['skills'], (skillCtx) => {
      const computerUseRules = config.offerSkill ? readComputerUseRules() : undefined
      skillCtx.effect(() => registerComputerUseProvider(
        skillCtx,
        computerUseRules,
        getContent,
        () => canDisclose(scope, scopeOf(scope)),
      ), 'cua.skill')
      // A scope without a loadable provider-registered skill falls back to the full inline guidance.
      skillCtx.on('system-prompt/assemble', async (_assembly, context, next) => {
        const nextAssembly = await next()
        const targetScope = context.scope ?? scopeOf(scope)
        if (!canDisclose(scope, targetScope)) return nextAssembly
        const listed = await skillCtx.skills.list(targetScope === undefined ? {} : { scope: targetScope })
        const resolved = listed.find(summary => summary.name === COMPUTER_USE_SKILL_NAME)
        if (resolved?.provider === COMPUTER_USE_SKILL_PROVIDER && resolved.invocation.modelInvocable) return nextAssembly
        return {
          ...nextAssembly,
          sections: nextAssembly.sections.map(section =>
            section.name === CUA_PROMPT_SECTION_NAME ? { ...section, text: getContent().trim() } : section),
        }
      })
    })
  }
  const instructions = (scope: Context, standalone: boolean) =>
    scope.effect(function* () {
      if (config.progressiveDisclosure) {
        const fiber = mountCuaSkill(scope, standalone ? () => programGuidance : rawText)
        yield async () => { await fiber.dispose() }
      } else if (config.offerSkill) {
        const fiber = scope.inject(['skills'], registerComputerUseSkill)
        yield async () => { await fiber.dispose() }
      }
      yield scope.systemPrompt.section(standalone ? programInstructions(scope) : rawInstructions(scope))
    }, 'cua.instructions')
  const register = (scope: Context, source: ToolDefinition, standalone: boolean): (() => unknown) =>
    scope.effect(function* () {
      yield instructions(scope, standalone)
      yield scope.tools.register(source)
    }, 'cua.tool')
  return ctx.inject(['tools', 'agents', 'systemPrompt'], (base) => {
    const uncomposed = new Map<Agent, { refresh: () => void; dispose: () => Promise<void> }>()
    const registrations = new Map<CuaProgramExtension, { count: number }>()
    const reloadRef: { current: (() => void) | undefined } = { current: undefined }
    let transition: Promise<void> = Promise.resolve()
    let closing = false
    // The dedicated program runtime mounts once in an isolated service slot; Agents keep one retained environment each.
    const runtimeCtx = base.isolate('codingRuntime')
    const runtimeFiber = runtimeCtx.use(NodePtcRuntime, {
      ...config.standaloneRunCode.runtime, executionMode: 'persistent-in-memory', scriptPersistence: false, replScoped: true,
    })
    base.effect(() => () => runtimeFiber.dispose(), 'cua.program-runtime-owner')
    const runtimeOf = (): NodePtcRuntime => {
      const runtime = runtimeCtx.get('codingRuntime') as NodePtcRuntime | undefined
      if (runtime === undefined) throw new Error('CUA program runtime is unavailable')
      return runtime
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
    // An extension change drops each retained environment so the next program evaluates the current
    // initializer set on a fresh `cua` global; this is the QiLin counterpart of the upstream runtime reload.
    const rebuild = async (): Promise<void> => {
      if (closing) return
      const runtime = runtimeCtx.get('codingRuntime') as NodePtcRuntime | undefined
      if (runtime !== undefined) {
        await Promise.all(base.agents.list().map(agent => runtime.release(agent).catch((error: unknown) => {
          base.logger.warn(`CUA extension environment release failed: ${String(error)}`)
        })))
      }
    }
    const programs: CuaPrograms = {
      release: agent => release(agent, runtimeOf()), releaseInputs,
      screenshotRequestTarget: image => config.screenshotTarget === undefined
        ? undefined : fixedScreenshotTarget(config.screenshotTarget, image),
      registerExtension: (extension: CuaProgramExtension) => {
        for (const registered of registrations.keys()) {
          if (registered !== extension && registered.tool.name === extension.tool.name) {
            throw new Error(`CUA program extension tool name is already registered: ${extension.tool.name}`)
          }
        }
        let registered = true
        const registration = registrations.get(extension) ?? { count: 0 }
        registration.count++
        if (registration.count === 1) {
          registrations.set(extension, registration)
          reloadRef.current?.()
        }
        return () => {
          if (!registered) return
          registered = false
          registration.count--
          if (registration.count > 0) return
          registrations.delete(extension)
          reloadRef.current?.()
        }
      },
    }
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
        const extensions = [...registrations.keys()]
        // Extension initializers run once per environment, guarded by the same fresh-`cua` check as the bridge install.
        const bootstrap = [
          'if (globalThis.cua === undefined) {',
          `  globalThis.cua = (await import(${programBridgeUrl})).connectCua(() => tools.cua)`,
          ...extensions.map(extension => `  ${extension.initializer}`),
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
              ...Object.fromEntries(extensions.map(extension => [extension.tool.name,
                async (operation: unknown, signal?: AbortSignal) => {
                  return await extension.tool.execute(operation, { ...exec, signal: signal ?? exec.signal }) as never
                }])),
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
    const defaultTool = programEnabled ? programTool : tool
    const attachUncomposed = (agent: Agent): void => {
      // A retired preset still owns its scope. Losing the registry must never enable an omitted tool.
      if (scopeParentOf(agent) !== undefined || uncomposed.has(agent)) return
      const dispose = agent.ctx.effect(function* () {
        yield register(agent.ctx, defaultTool, programEnabled)
        yield () => { uncomposed.delete(agent) }
      }, 'cua.uncomposed')
      uncomposed.set(agent, {
        refresh: () => {
          if (scopeParentOf(agent) !== undefined) {
            uncomposed.delete(agent)
            void dispose()
          }
        },
        dispose: async () => { await dispose() },
      })
    }
    reloadRef.current = () => {
      transition = transition.then(rebuild, rebuild)
      void transition.catch((error: unknown) => {
        base.logger.error('CUA program extension reload failed. Change the extensions or reload the provider to retry.', error)
      })
    }
    base.effect(function* () {
      yield async () => {
        await Promise.all([...uncomposed.values()].map(binding => binding.dispose()))
        uncomposed.clear()
      }
      yield base.on('tools/change', () => {
        for (const binding of uncomposed.values()) binding.refresh()
      }, { prepend: true })
      yield base.provide('cuaTools', {
        mount(scope, exposedTool) {
          if (programEnabled && exposedTool === 'cua_run_code') register(scope, programTool, true)
          else register(scope, tool, false)
        },
      } satisfies CuaTools)
      if (programEnabled) yield base.provide('cuaPrograms', programs)
      yield base.on('agent/created', ({ agent }) => {
        if (closing) return
        attachUncomposed(agent)
      })
      yield base.on('agent-preset/selected', (id) => {
        const agent = base.agents.get(id)
        if (agent !== undefined) uncomposed.get(agent)?.refresh()
      })
      yield () => {
        closing = true
      }
      for (const agent of base.agents.list()) attachUncomposed(agent)
    }, 'cua.program-runtime')
  }).dispose
}

/** Program-visible failure carrying the coding runtime failure classification and message. */
class ProgramRunError extends Error {
  constructor(readonly kind: string, message: string) { super(message) }
}
