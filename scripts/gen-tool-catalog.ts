/**
 * Generate `docs/tool-catalog.md` from schemas collected by booting each tool
 * plugin. Runtime registration is the source of truth for computed schemas;
 * the manifest is checked against every on-disk `tool-*` package. `--check`
 * verifies the committed artifact. The original decision is recorded in
 * `.agents/notes/archived/process/2026-07-02-tool-schema-catalog.md`.
 */

import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve, sep } from 'node:path'
import { Context } from '@qilin-agent/kylin'
import LlmRuntime from '@qilin-agent/llm'
import type { ToolSchema } from '@qilin-agent/llm'
import AgentRegistry from '@qilin-agent/agent'
import type { Agent } from '@qilin-agent/agent'
import { createScope } from '@qilin-agent/scope'
import SessionStore, { SessionId } from '@qilin-agent/session'
import ScheduleService from '@qilin-agent/schedule'
import SessionProjectionRegistry from '@qilin-agent/session-projection'
import SqliteSessionQueryEngine from '@qilin-agent/session-query-sqlite'
import GoalService from '@qilin-agent/goal'
import SystemPrompt from '@qilin-agent/system-prompt'
import ToolRuntime, { type Config as ToolsConfig } from '@qilin-agent/tools'
import LocalBashExecutor from '@qilin-agent/bash-local'
import * as BashEnvPlugin from '@qilin-agent/shell-env'
import { PwshLocalExecutor } from '@qilin-agent/pwsh-local'
import LocalSubprocessRuntime from '@qilin-agent/subprocess-local'
import LocalFileSystem from '@qilin-agent/fs-local'
import WorkingDirectory from '@qilin-agent/working-directory'
import { AttachmentStore } from '@qilin-agent/attachment'
import type { ImageAttachmentLimits, ImageAttachmentRef, SaveImageAttachment, StoredImageAttachment } from '@qilin-agent/attachment'
import UserQuestionService from '@qilin-agent/user-questions'
import PlanModeController from '@qilin-agent/plan-mode'
import WebRuntime from '@qilin-agent/web'
import type { WebSearchProvider } from '@qilin-agent/web'
import * as WebFetchLocal from '@qilin-agent/web-fetch-http'
import SubagentRuntime from '@qilin-agent/subagent'
import type { SubagentProvider } from '@qilin-agent/subagent'
import * as ToolSubagentControl from '@qilin-agent/tool-subagent-control'
import * as ToolSubagentListAgents from '@qilin-agent/tool-subagent-control/list-agents'
import SkillRegistry from '@qilin-agent/skill'
import * as SkillFileSystem from '@qilin-agent/skill-filesystem'
import LocalJobRegistry from '@qilin-agent/jobs-local'
import * as ToolAskUser from '@qilin-agent/tool-ask-user'
import * as ToolBash from '@qilin-agent/tool-bash'
import * as ToolPwsh from '@qilin-agent/tool-pwsh'
import * as ToolBashPersistent from '@qilin-agent/tool-bash-persistent'
import * as ToolPwshPersistent from '@qilin-agent/tool-pwsh-persistent'
import CordisHostRunner from '@qilin-agent/kylin-host-runner'
import * as ToolCordis from '@qilin-agent/tool-kylin'
import * as ToolPresent from '@qilin-agent/tool-present'
import * as SidebarOpens from '@qilin-agent/sidebar-opens'
import * as ToolFs from '@qilin-agent/tool-fs'
import * as ToolFsSearch from '@qilin-agent/tool-fs-search'
import * as ToolStrReplaceEditor from '@qilin-agent/tool-str-replace-editor'
import TerminalSessionService from '@qilin-agent/terminal'
import * as ToolPty from '@qilin-agent/experimental-tool-terminal'
import * as ToolGoal from '@qilin-agent/tool-goal'
import * as ToolSchedulePlugin from '@qilin-agent/tool-schedule'
import Lsp from '@qilin-agent/lsp'
import * as ToolLsp from '@qilin-agent/tool-lsp'
import * as ToolSkill from '@qilin-agent/tool-skill'
import * as ToolSessionQuery from '@qilin-agent/experimental-tool-session-query'
import * as ToolJobs from '@qilin-agent/tool-jobs'
import BrowserUseRegistry from '@qilin-agent/browser-use'
import * as StagehandBrowserTools from '@qilin-agent/experimental-browser-use-stagehand-native'
import { TeamId } from '@qilin-agent/agent-team'
import type TeamService from '@qilin-agent/agent-team'
import * as ToolTeam from '@qilin-agent/tool-agent-team'
import * as ToolTodo from '@qilin-agent/tool-todo'
import ComputerUseRegistry from '@qilin-agent/computer-use'
import * as Cua from '@qilin-agent/cua'
import * as ToolCua from '@qilin-agent/tool-cua'
import * as ToolOfficeRead from '@qilin-agent/tool-office-read'
import * as ToolDocument from '@qilin-agent/tool-document'
import * as ToolWorkingDirectory from '@qilin-agent/tool-working-directory'
import * as ToolWorktree from '@qilin-agent/experimental-tool-worktree'
import type PluginManager from '@qilin-agent/plugin-manager'
import * as PluginManagerTools from '@qilin-agent/plugin-manager/tools'
import type PluginMarket from '@qilin-agent/plugin-market'
import * as PluginMarketTools from '@qilin-agent/plugin-market/tools'
import SandboxPolicy from '@qilin-agent/sandbox-policy'
import McpResources from '@qilin-agent/mcp-resources'
import * as ToolSubagent from '@qilin-agent/tool-subagent'
import { registerListSubagentModels } from '../packages/subagent/tool-subagent/src/list-models.ts'
import * as ToolWeb from '@qilin-agent/tool-web'
import WorkflowEngine from '@qilin-agent/workflow'
import type { WorkflowRun, WorkflowStartRequest } from '@qilin-agent/workflow'
import * as ToolRalph from '@qilin-agent/experimental-tool-ralph'
import * as Timeline from '@qilin-agent/experimental-timeline'
import * as ToolWorkflow from '@qilin-agent/tool-workflow'
import * as ToolWorkspaceDependencies from '@qilin-agent/tool-workspace-dependencies'
import { githubSlug } from './verify-md-links.ts'

/** Attachment seam marker that makes the attachments-conditional `read_image` schema harvestable. */
class CatalogAttachmentStore extends AttachmentStore {
  readonly imageLimits: ImageAttachmentLimits = Object.freeze({
    maxImageBytes: 1,
    maxImagesPerMessage: 1,
    maxMessageImageBytes: 1,
    maxImagePixels: 1,
    maxImageDimension: 1,
    mediaTypes: Object.freeze(['image/png'] as const),
  })

  override validateImage(_input: SaveImageAttachment): Promise<void> {
    return Promise.reject(new Error('gen-tool-catalog: attachment validation is unreachable during schema harvest'))
  }

  override saveImage(_input: SaveImageAttachment): Promise<ImageAttachmentRef> {
    return Promise.reject(new Error('gen-tool-catalog: attachment writes are unreachable during schema harvest'))
  }

  override readImage(_ref: ImageAttachmentRef): Promise<StoredImageAttachment> {
    return Promise.reject(new Error('gen-tool-catalog: attachment reads are unreachable during schema harvest'))
  }
}

const root = resolve(import.meta.dirname, '..')
const OUT = 'docs/tool-catalog.md'

/** Workflow tools expose their schemas without executing a program. */
class CatalogWorkflowEngine extends WorkflowEngine {
  start(_request: WorkflowStartRequest): WorkflowRun {
    throw new Error('gen-tool-catalog: workflow execution is unavailable during schema harvest')
  }
}

/**
 * Register the descriptor needed to mount schema-producing consumers. Declares
 * the full capability set of the shipped in-process providers so consumers
 * mount under their shipped defaults (tool-subagent's default numeric maxDepth
 * requires `depthLimit`).
 */
function registerCatalogSubagentProvider(ctx: Context, name: string): void {
  const provider: SubagentProvider = {
    name,
    capabilities: { agentOptions: true, outputSchema: true, depthLimit: true, toolFilter: true, persona: true },
    inheritsParentContext: false,
    start: () => Promise.reject(new Error('tool-catalog provider cannot start a child')),
    // Declared so consumers configured for continuable background mode mount.
    continuable: true,
  }
  ctx.subagents.registerProvider(provider)
}

/** Minted child-scope keys for packages whose tools are never global. */
const catalogChildScopes = new WeakMap<Context, Agent>()

/**
 * Install one scope-local tool package into an agent-like child scope for
 * schema harvest, without starting a model, Agent loop, or persistence backend.
 * @param ctx - catalog context owning the scope.
 * @param mountScoped - package installer for the scoped context.
 * @param key - agent-like scope key exposed to the package's scope selector.
 * @param inject - services the package installer must await before mounting.
 */
async function mountCatalogChildScope(
  ctx: Context,
  mountScoped: (childCtx: Context) => void,
  key: Agent = { id: SessionId('tool-catalog-child') } as Agent,
  inject: string[] = ['tools', 'systemPrompt', 'subagents'],
): Promise<void> {
  await ctx.use(Object.assign((inner: Context) => {
    mountScoped(createScope(inner, key).ctx)
  }, { inject }))
  catalogChildScopes.set(ctx, key)
}

/**
 * Tool package plus its hand-maintained boot recipe. The caller mounts the
 * prompt, directory services, and registry; each recipe supplies only package-specific seams and
 * config, while `dir` participates in the completeness check.
 */
export interface ToolPackage {
  /** The npm package name, used as the catalog section heading. */
  pkg: string
  /** The `packages/<group>/<dir>` leaf name — matched by the completeness guard. */
  dir: string
  /**
   * Repo-relative implementation source linked per harvested tool. Packages
   * whose tools share one plugin may use a string; split plugins map each tool
   * name to its own source.
   */
  source: string | Readonly<Record<string, string>>
  /** Services or owning runtimes the package requires at execution time. */
  requires: string[]
  /** Session events or other visible state the tools write or affect. */
  writes: string[]
  /** Additional model-visible names shipped by example/app config. */
  shippedNames?: string[]
  /** Plug the injected seams + the tool plugin onto a context that already
   * carries `systemPrompt` + `tools`. */
  mount: (ctx: Context) => Promise<void>
  /** Agent-like scope key whose tool view is catalogued instead of the global view. */
  scope?: (ctx: Context) => Agent
  /**
   * Config for the caller's `ToolRuntime` mount. The registry itself ships a
   * model-facing tool (`run_code`, registered under a non-native `mode`), so
   * ITS catalog entry boots the registry in the mode that exposes it;
   * every other entry uses the default (native) registry.
   */
  toolsConfig?: ToolsConfig
  /**
   * A deployment note rendered after the package's tools, for a fact that
   * booting the package alone cannot show. The registered tool NAME can be a
   * load-time config (`tool-subagent`'s `toolName`), so one package may appear
   * under several names across deployments — the boot yields the package
   * DEFAULT, and this note records the shipped alternatives the model sees.
   */
  note?: string
}

/**
 * The boot manifest: every shipped tool package (a `tool-*` leaf under
 * `packages/`). Ordered by package name (the render order); the completeness
 * guard proves it is exhaustive against the on-disk glob.
 */
const TOOL_PACKAGES: ToolPackage[] = [
  {
    pkg: '@qilin-agent/plugin-manager',
    dir: 'plugin-manager',
    source: 'packages/boot/plugin-manager/src/tools.ts',
    requires: ['ctx.tools', 'ctx.pluginManager', 'ctx.sandboxPolicy'],
    writes: ['tool/call', 'tool/result', 'user/message'],
    async mount(ctx) {
      // Schema harvest never executes a management method or opens a profile.
      ctx.provide('pluginManager', {} as PluginManager)
      await ctx.use(SandboxPolicy)
      await ctx.use(PluginManagerTools)
    },
  },
  {
    pkg: '@qilin-agent/plugin-market',
    dir: 'plugin-market',
    source: 'packages/boot/plugin-market/src/tools.ts',
    requires: ['ctx.tools', 'ctx.pluginMarket'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // Schema harvest never fetches an index.
      ctx.provide('pluginMarket', {} as PluginMarket)
      await ctx.use(PluginMarketTools)
    },
  },
  {
    pkg: '@qilin-agent/mcp-resources',
    dir: 'mcp-resources',
    source: 'packages/mcp/mcp-resources/src/tools.ts',
    requires: ['ctx.tools', 'ctx.mcpResources'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      await ctx.use(McpResources)
      ctx.mcpResources.register('catalog', {
        request: () => Promise.reject(new Error('gen-tool-catalog: MCP requests are unreachable during schema harvest')),
      })
    },
  },
  {
    pkg: '@qilin-agent/experimental-browser-use-stagehand-native',
    dir: 'browser-use-stagehand-native',
    source: 'packages/experimental/browser-use-stagehand-native/src/index.ts',
    requires: ['ctx.browserUse', 'ctx.agents', 'ctx.tools', 'ctx.systemPrompt'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      await ctx.use(BrowserUseRegistry)
      await ctx.use(AgentRegistry)
      await ctx.use(StagehandBrowserTools, {
        mode: 'launch', model: { modelName: 'openai/gpt-5.4-mini', apiKey: 'catalog-placeholder' },
      })
    },
  },
  {
    pkg: '@qilin-agent/tool-ask-user',
    dir: 'tool-ask-user',
    source: 'packages/interaction/tool-ask-user/src/index.ts',
    requires: ['ctx.tools', 'ctx.userQuestions'],
    writes: ['tool/call', 'tool/result after a UI/provider answers the question'],
    async mount(ctx) {
      await ctx.use(UserQuestionService)
      await ctx.use(ToolAskUser)
    },
    note:
      'ask_user_question pauses the tool call until the active UI provider returns a human answer.',
  },
  {
    pkg: '@qilin-agent/tools',
    dir: 'tools',
    source: 'packages/core/tools/src/coding.ts',
    requires: ['ctx.workingDirectory (Agent executions)', 'ctx.tools', 'ctx.codingRuntime (execution time)', 'ctx.systemPrompt'],
    writes: ['tool/call', 'one tool/ptc-dispatch-start + tool/ptc-dispatch pair per bridged sub-call', 'tool/result'],
    // The registry's OWN tool: run_code exists only under a non-native mode
    // (the registry registers it in its constructor; the coding runtime is read
    // at assembly/execution time, so the schema harvest needs none mounted).
    toolsConfig: { mode: 'coding' },
    async mount() {},
    note:
      'Owned by the tool registry as a reserved transport outside filterable capability layers under `mode: coding` (see the coding mode Agent Note). Under `coding` it is the registry\'s only wire contribution; the other visible capabilities are declared in a generated SDK section in the loaded runtime\'s language, and a program calls them through bindings scheduled under the native concurrency contract (submission-ordered starts and policy; concurrency-safe bodies overlap up to `maxParallelSubCalls`) that re-enter the complete guarded tool pipeline and link each nested execution to this outer result.',
  },
  {
    pkg: '@qilin-agent/plan-mode',
    dir: 'plan-mode',
    source: 'packages/plan/plan-mode/src/index.ts',
    requires: ['ctx.tools', 'ctx.systemPrompt', 'ctx.userQuestions (execution time, opportunistic)'],
    writes: ['tool/call', 'plan/mode inactive on an approved review', 'tool/result'],
    async mount(ctx) {
      await ctx.use(PlanModeController, { section: 'Tool catalog schema harvest.' })
    },
    note:
      'exit_plan_mode stays in the model-facing schema while planning is inactive so transitions add no tool-catalog churn on top of the plan-policy change. Its execute path rejects calls outside plan mode; in plan mode it presents the plan over the user-questions seam (approve / keep planning with feedback), and approval logs plan mode inactive at the step boundary.',
  },
  {
    pkg: '@qilin-agent/tool-bash',
    dir: 'tool-bash',
    source: 'packages/shell/tool-bash/src/index.ts',
    requires: ['ctx.tools', 'ctx.shell', 'ctx.systemPrompt', 'ctx.shellEnv', 'ctx.jobs at call time for run_in_background'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      await ctx.use(LocalSubprocessRuntime)
      await ctx.use(BashEnvPlugin)
      await ctx.use(LocalBashExecutor)
      await ctx.use(ToolBash)
    },
    note:
      'The bash tool is the model-facing consumer of the bash executor seam. A `run_in_background` run registers with the generic `ctx.jobs` runtime and is collected/stopped through the `job_*` tools from `@qilin-agent/tool-jobs`; the `enableRunInBackground` config (default true) removes the parameter entirely when disabled.',
  },
  {
    pkg: '@qilin-agent/tool-present',
    dir: 'tool-present',
    source: 'packages/deliverables/tool-present/src/index.ts',
    requires: ['ctx.workingDirectory', 'ctx.tools', 'ctx.fs', 'ctx.sessionProjections'],
    writes: ['tool/call', 'deliverables/presented after a successful final result', 'tool/result'],
    async mount(ctx) {
      await ctx.use(ToolPresent)
    },
    note: 'Deliveries belong to the calling Session; Web ui-deliverables supplies source-file opening and cards.',
  },
  {
    pkg: '@qilin-agent/tool-pwsh',
    dir: 'tool-pwsh',
    source: 'packages/shell/tool-pwsh/src/index.ts',
    requires: ['ctx.tools', 'ctx.shell', 'ctx.systemPrompt', 'ctx.shellEnv', 'ctx.jobs at call time for run_in_background'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // The pwsh tool consumes the bash executor seam; the schema harvest
      // mounts the pwsh-local implementation so the inject resolves without
      // executing anything (registration never spawns a process).
      await ctx.use(LocalSubprocessRuntime)
      await ctx.use(BashEnvPlugin)
      await ctx.use(PwshLocalExecutor)
      await ctx.use(ToolPwsh)
    },
    note:
      'The pwsh tool is the PowerShell-dialect consumer of the bash executor seam for Windows compositions (a PowerShell executor such as `@qilin-agent/pwsh-local` backs `ctx.shell`); it mirrors the bash tool call-for-call minus sandbox controls — `run_in_background` runs register with the generic `ctx.jobs` runtime and are collected/stopped through the `job_*` tools, and the managed `QILIN_*` environment comes from `@qilin-agent/shell-env`. Each call runs in a fresh process (no persistent PTY session), with native `C:\\...` paths and `$env:NAME` variables.',
  },
  {
    pkg: '@qilin-agent/tool-kylin',
    dir: 'tool-kylin',
    source: 'packages/extensions/tool-kylin/src/index.ts',
    requires: ['ctx.tools', 'ctx.cordisInspect'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      await ctx.use(CordisHostRunner)
      await ctx.use(ToolCordis)
    },
    note:
      'Coding mode provides two read-only runtime inspection tools. The Kylin host runner supplies the inspection registry; Client queries require a connected page. Author persistent changes as bundles and install them with plugin_manager.',
  },
  {
    pkg: '@qilin-agent/tool-bash-persistent',
    dir: 'tool-bash-persistent',
    source: 'packages/shell/tool-bash-persistent/src/index.ts',
    requires: ['ctx.tools', 'ctx.terminals', 'an owning Agent at execution time'],
    writes: ['tool/call', 'PTY shell state', 'tool/result'],
    async mount(ctx) {
      await ctx.use(TerminalSessionService)
      await ctx.use(ToolBashPersistent)
    },
    note:
      'One owner-isolated persistent bash tool; deployment composition supplies the PTY backend and may override the model-facing environment description.',
  },
  {
    pkg: '@qilin-agent/tool-pwsh-persistent',
    dir: 'tool-pwsh-persistent',
    source: 'packages/shell/tool-pwsh-persistent/src/index.ts',
    requires: ['ctx.tools', 'ctx.terminals', 'an owning Agent at execution time'],
    writes: ['tool/call', 'PTY shell state', 'tool/result'],
    async mount(ctx) {
      await ctx.use(TerminalSessionService)
      await ctx.use(ToolPwshPersistent)
    },
    note:
      'One owner-isolated persistent pwsh tool, the Windows counterpart of the persistent bash tool; deployment composition supplies a pwsh-dialect PTY backend and may override the model-facing environment description.',
  },
  {
    pkg: '@qilin-agent/tool-str-replace-editor',
    dir: 'tool-str-replace-editor',
    source: 'packages/fs/tool-str-replace-editor/src/index.ts',
    requires: ['ctx.tools', 'ctx.fs'],
    writes: ['tool/call', 'fs/observed after view presence/absence, edit absence, or successful mutation', 'tool/result'],
    async mount(ctx) {
      await ctx.use(ToolStrReplaceEditor)
    },
    note:
      'Standalone view/create/unique literal replace/line insert tool over the filesystem seam; it composes with any shell or terminal API.',
  },
  {
    pkg: '@qilin-agent/tool-fs',
    dir: 'tool-fs',
    source: 'packages/fs/tool-fs/src/index.ts',
    requires: ['ctx.tools', 'ctx.fs', 'ctx.systemPrompt', 'ctx.attachments (image-tool registration)', 'ctx.llm + an image-capable route (image-tool execution)'],
    writes: ['tool/call', 'fs/write-intent or fs/edit-intent for mutations', 'fs/observed after read presence/absence or successful file operation', 'durable attachment (read_image)', 'tool/result'],
    async mount(ctx) {
      // The catalog seam marker opts into the
      // attachments-conditional image schema without attachment I/O.
      await ctx.use(CatalogAttachmentStore)
      await ctx.use(ToolFs)
    },
    note:
      'The read-before-write/edit policy is added by `@qilin-agent/fs-observation-policy` (an `fs/*` event-gate plugin, no schema change); a deployment that loads these tools is expected to also load it. The image tool is not registered without `ctx.attachments`; its schema is route-independent, and execution refuses unless the exact routed model declares image input.',
  },
  {
    pkg: '@qilin-agent/tool-fs-search',
    dir: 'tool-fs-search',
    source: 'packages/fs/tool-fs-search/src/index.ts',
    requires: ['ctx.tools', 'ctx.subprocess', 'ctx.systemPrompt'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // The tools inject `subprocess` (search spawns the packaged ripgrep
      // binary through the seam, not ctx.fs); registration itself never
      // spawns, so the real local service is inert here. `ctx.spillStore` is
      // optional (read via ctx.get) and does not affect the schemas, so no
      // spill backend is mounted.
      await ctx.use(LocalSubprocessRuntime)
      await ctx.use(ToolFsSearch, { sampleOverCapGlobResults: true })
    },
    note:
      'glob and grep are unconditional discovery tools that spawn the packaged ripgrep binary (`@vscode/ripgrep`) through ctx.subprocess as ordinary foreground calls (never background jobs) — no host `rg` install and no shell layer. The catalog uses `sampleOverCapGlobResults: true`; deployments must choose that behavior explicitly. Capped results save the complete formatted list through the optional ctx.spillStore backend; returned locators are follow-up-readable/searchable when the backend exposes local paths in co-located deployments.',
  },
  {
    pkg: '@qilin-agent/experimental-tool-terminal',
    dir: 'tool-terminal',
    source: 'packages/experimental/tool-terminal/src/index.ts',
    requires: ['ctx.tools', 'ctx.terminals', 'ctx.systemPrompt', 'ctx.jobs at call time for run_in_background'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      await ctx.use(TerminalSessionService)
      await ctx.use(ToolPty)
    },
    note:
      'The six terminal tools are opt-in and complement one-shot shell/filesystem tools. `terminal_send(run_in_background: true)` registers with `ctx.jobs`; TUI, named key sequences, BEL, resize, auto-start, and cross-agent sharing are absent from the schema.',
  },
  {
    pkg: '@qilin-agent/tool-goal',
    dir: 'tool-goal',
    source: 'packages/goal/tool-goal/src/index.ts',
    requires: ['ctx.tools', 'ctx.agents', 'ctx.goals', 'ctx.systemPrompt', 'a calling Agent in an authorized open turn'],
    writes: ['tool/call', 'goal/change for mutations', 'tool/result'],
    async mount(ctx) {
      await ctx.use(AgentRegistry)
      await ctx.use(GoalService)
      await ctx.use(ToolGoal)
    },
    note:
      'create, edit, pause, and resume require direct-human root authority; complete and blocked also accept the exact current goal round. The default blocked lower bound is three admitted rounds.',
  },
  {
    pkg: '@qilin-agent/tool-schedule',
    dir: 'tool-schedule',
    source: 'packages/schedule/tool-schedule/src/index.ts',
    requires: ['ctx.tools', 'ctx.schedule', 'ctx.systemPrompt'],
    writes: ['tool/call', 'Schedule storage domain create, update, or delete', 'tool/result'],
    async mount(ctx) {
      await ctx.use(SessionStore)
      // Schema harvest never dispatches a reminder operation; every method refuses.
      const refused = () => Promise.reject(new Error('gen-tool-catalog: Schedule operations are unreachable during schema harvest'))
      ctx.provide('schedule', {
        deliveryLimits: () => ({ newSessionIntervalSeconds: ScheduleService.Config({}).newSessionIntervalSeconds }),
        create: refused, list: refused, view: refused, edit: refused, catalog: refused,
      } as never)
      const session = ctx.sessions.create(SessionId('tool-catalog-schedule'))
      const agent = { id: session.id, session } as Agent
      await mountCatalogChildScope(ctx, (childCtx) => {
        void childCtx.use(ToolSchedulePlugin)
      }, agent, ['tools', 'systemPrompt'])
    },
    scope: ctx => catalogChildScopes.get(ctx) as Agent,
    note:
      'A preset or Agent scope mounts this package and decides which agents receive its tools. '
      + 'Management reads and writes Host tasks by id across Sessions. '
      + 'Tasks store an RFC 5545 recurrence and an existing, first-created-and-reused, or per-run-new Session target. '
      + 'Delegated subagents cannot call these tools.',
  },
  {
    pkg: '@qilin-agent/tool-lsp',
    dir: 'tool-lsp',
    source: 'packages/lsp/tool-lsp/src/index.ts',
    requires: ['ctx.tools', 'ctx.lsp', 'ctx.systemPrompt'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // The tool registers from the seam alone; the schema does not depend on any provider.
      await ctx.use(Lsp)
      await ctx.use(ToolLsp)
    },
    note:
      'The lsp tool keeps provider selection and language-server subprocesses behind ctx.lsp, so its model-visible schema stays stable across providers. Requires a registered provider (e.g. `@qilin-agent/lsp-stdio`) at runtime; without one, a query returns the structured `LSP_UNAVAILABLE` error rather than changing the schema.',
  },
  {
    pkg: '@qilin-agent/experimental-tool-ralph',
    dir: 'tool-ralph',
    source: 'packages/experimental/tool-ralph/src/index.ts',
    requires: ['ctx.tools', 'ctx.workflowEngine', 'ctx.subagents', 'ctx.systemPrompt', 'a calling Agent (exec.agent parents every fresh round)'],
    writes: ['tool/call', 'tool/result', 'workflow and child session events during execution'],
    async mount(ctx) {
      await ctx.use(SubagentRuntime)
      registerCatalogSubagentProvider(ctx, 'mock')
      await ctx.use(CatalogWorkflowEngine)
      await ctx.use(ToolRalph, { subagentProvider: 'mock' })
    },
    note:
      'A fixed foreground workflow starts one fresh structured child per round; the model selects only the immutable objective and an optional round cap.',
  },
  {
    pkg: '@qilin-agent/experimental-timeline',
    dir: 'timeline',
    source: 'packages/experimental/timeline/src/tools.ts',
    requires: ['ctx.agents', 'ctx.sessions', 'ctx.sessionProjections', 'ctx.tools', 'ctx.llm', 'ctx.systemPrompt'],
    writes: ['tool/call', 'plugin:timeline/* session records', 'tool/result'],
    async mount(ctx) {
      await ctx.use(AgentRegistry)
      await ctx.use(SessionStore)
      await ctx.use(LlmRuntime)
      await ctx.use({
        inject: Timeline.inject,
        apply: (inner: Context) => Timeline.apply(inner, Timeline.Config({})),
      })
    },
    note:
      'Timeline is an optional experimental bundle. Its five tools own a Session\u2019s task trees and discussions; a delegated worker reports progress to the agent that owns the plan instead of editing it.',
  },
  {
    pkg: '@qilin-agent/tool-skill',
    dir: 'tool-skill',
    source: 'packages/skill/tool-skill/src/index.ts',
    requires: ['ctx.workingDirectory', 'ctx.tools', 'ctx.agents', 'ctx.skills'],
    writes: ['tool/call', 'tool/result', 'user/message replacement catalogs via agent.inject()'],
    async mount(ctx) {
      await ctx.use(AgentRegistry)
      await ctx.use(SkillRegistry)
      await ctx.use(SkillFileSystem, {
        qilinHome: resolve(root, '.tmp/tool-catalog/.qilin'),
        agentsHome: resolve(root, '.tmp/tool-catalog/.agents'),
      })
      await ctx.use(ToolSkill)
    },
  },
  {
    pkg: '@qilin-agent/experimental-tool-session-query',
    dir: 'tool-session-query',
    source: 'packages/experimental/tool-session-query/src/index.ts',
    requires: ['ctx.tools', 'ctx.systemPrompt', 'ctx.sessionQuery', 'a calling Agent for workspace authority'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      await ctx.use(SessionStore)
      await ctx.use(SqliteSessionQueryEngine, { path: ':memory:' })
      await ctx.use(ToolSessionQuery)
    },
    note:
      'The five read-only tools hide provider cursors and authorize every result from the immutable calling agent session. The package is opt-in; compositions that need enforced deadlines or bounded inline output also mount the generic timeout or spill policies.',
  },
  {
    pkg: '@qilin-agent/tool-subagent',
    dir: 'tool-subagent',
    source: {
      list_subagent_models: 'packages/subagent/tool-subagent/src/list-models.ts',
      subagent: 'packages/subagent/tool-subagent/src/index.ts',
    },
    requires: ['ctx.tools', 'ctx.subagents', 'ctx.systemPrompt', 'ctx.llm for model discovery and selected-route validation'],
    writes: ['tool/call', 'tool/result', 'child session events through the chosen provider'],
    shippedNames: ['subagent', 'subagent_fork'],
    async mount(ctx) {
      await ctx.use(SubagentRuntime)
      await ctx.use(LlmRuntime)
      registerCatalogSubagentProvider(ctx, 'mock')
      await ctx.use(ToolSubagent, { provider: 'mock' })
      registerListSubagentModels(ctx)
    },
    note:
      'The registered delegation name is the load-time `toolName` config (default `subagent`); the default schema above has model selection off, while the discovery schema is shown as its companion when model selection is enabled. Each delegation and discovery call reads the live Plugins model-selection preference, so edits apply to running, restored, and child Sessions; `subagent_fork` remains fixed-route. Each instance independently controls whether it exposes model selection and its background behavior through `modelSelectionSettings`, `backgroundMode`, and `enableRunInBackground`.',
  },
  {
    pkg: '@qilin-agent/tool-subagent-control',
    dir: 'tool-subagent-control',
    source: {
      interrupt_agent: 'packages/subagent/tool-subagent-control/src/index.ts',
      list_agents: 'packages/subagent/tool-subagent-control/src/list-agents.ts',
      send_message: 'packages/subagent/tool-subagent-control/src/index.ts',
    },
    requires: ['ctx.tools', 'ctx.subagents', 'ctx.agents and ctx.sessionProjections (list_agents only)'],
    writes: ['tool/call', 'tool/result', 'child session events through ctx.subagents'],
    async mount(ctx) {
      await ctx.use(SubagentRuntime)
      await ctx.use(LocalJobRegistry)
      await ctx.use(AgentRegistry)
      await ctx.use(SessionStore)
      await ctx.use(ToolSubagentControl)
      await ctx.use(ToolSubagentListAgents)
    },
    note:
      'The globally named control tools over continuable background subagents: provider-bound `tool-subagent` instances register distinct delegation tools, while this package registers `send_message` and `interrupt_agent` once, plus `list_agents` from its separately loaded `/list-agents` plugin (whose catalog rows use the sessionProjections and live Agent registries).',
  },
  {
    pkg: '@qilin-agent/tool-jobs',
    dir: 'tool-jobs',
    source: 'packages/jobs/tool-jobs/src/index.ts',
    requires: ['ctx.tools', 'ctx.jobs', 'ctx.systemPrompt'],
    writes: ['tool/call', 'tool/result', 'user/message via agent.inject() for background completion notices'],
    async mount(ctx) {
      await ctx.use(LocalJobRegistry)
      await ctx.use(ToolJobs)
    },
    note:
      'The kind-agnostic background-job controller: background bash commands, PTY sends, and subagents are read, listed, and killed through the same three tools. Loading the plugin attaches the controller that arms producers\' `ctx.jobs.start()`.',
  },
  {
    pkg: '@qilin-agent/tool-agent-team',
    dir: 'tool-agent-team',
    source: 'packages/team/tool-agent-team/src/index.ts',
    requires: ['ctx.tools', 'ctx.systemPrompt', 'ctx.agentTeams', 'an exact live Team member Agent'],
    writes: ['tool/call', 'team/member', 'team/message/queued', 'team/message/delivered', 'team/task', 'tool/result'],
    async mount(ctx) {
      await ctx.use(AgentRegistry)
      await ctx.use(SessionStore)
      const session = ctx.sessions.create(SessionId('tool-catalog-team-lead'))
      let agent!: Agent
      const membership = {
        get root() { return agent },
        id: TeamId(session.id),
        role: 'lead' as const,
        name: 'lead',
      }
      /** Membership-only stand-in: the catalog exercise never calls wire methods. */
      const teamServiceStub = (partial: Partial<TeamService>): TeamService => partial as TeamService
      ctx.provide('agentTeams', teamServiceStub({
        tryMembership: (candidate: Agent) => candidate === agent ? membership : undefined,
        membership: () => membership,
        isEnabled: () => true,
      }))
      await ctx.use(Object.assign(async (inner: Context) => {
        agent = {
          id: session.id,
          session,
          options: {},
          status: 'idle',
        } as unknown as Agent
        Object.assign(agent, { ctx: createScope(inner, agent).ctx })
        await inner.agents.register(agent)
      }, { inject: ['tools', 'systemPrompt', 'agents', 'agentTeams'] }))
      await ctx.use(ToolTeam)
      catalogChildScopes.set(ctx, agent)
    },
    scope: ctx => catalogChildScopes.get(ctx) as Agent,
    note:
      'All nine tools are scoped to implicit Team Leads and durable teammates. The shipped qilin-base bundle keeps the package disabled; the documented Agent Teams profile patch enables it while disabling the legacy continuable-child control names.',
  },
  {
    pkg: '@qilin-agent/tool-todo',
    dir: 'tool-todo',
    source: 'packages/todo/tool-todo/src/index.ts',
    requires: ['ctx.tools', 'owning Agent session'],
    writes: ['tool/call', 'todo/write', 'tool/result'],
    async mount(ctx) {
      await ctx.use(ToolTodo, { allowParallelInProgress: true })
    },
    note:
      'todo_write is session-owned state; UIs render the latest todo/write event as a checklist. `allowParallelInProgress` is required with no default, so the catalog states its choice: `true`, whose description invites several `in_progress` items. A deployment choosing `false` receives the same tool with a description asking for exactly one active task.',
  },
  {
    pkg: '@qilin-agent/tool-working-directory',
    dir: 'tool-working-directory',
    source: 'packages/session/tool-working-directory/src/index.ts',
    requires: ['ctx.tools', 'ctx.workingDirectory'],
    writes: ['tool/call', 'working-directory/change', 'user context for directory changes', 'tool/result'],
    async mount(ctx) {
      await ctx.use(ToolWorkingDirectory)
    },
    note: 'Reads or changes the calling Session directory. Existing shells and processes retain their own directories; origin metadata and permission roots stay fixed.',
  },
  {
    pkg: '@qilin-agent/experimental-tool-worktree',
    dir: 'tool-worktree',
    source: 'packages/experimental/tool-worktree/src/index.ts',
    requires: ['ctx.tools', 'ctx.worktrees', 'a calling Agent (exec.agent selects the source repository)'],
    writes: ['tool/call', 'working-directory/change on success', 'tool/result'],
    async mount(ctx) {
      // Schema harvest never creates a checkout; the runtime seam refuses.
      ctx.provide('worktrees', {
        create: () => Promise.reject(new Error('gen-tool-catalog: worktree creation is unreachable during schema harvest')),
      } as never)
      await ctx.use(ToolWorktree)
    },
    note: 'Creates and enters a new Git branch and checkout under the calling Session file policy; the checkout and branch are retained after leaving.',
  },
  {
    pkg: '@qilin-agent/tool-workflow',
    dir: 'tool-workflow',
    source: 'packages/workflow/tool-workflow/src/index.ts',
    requires: ['ctx.tools', 'ctx.workflowEngine', 'ctx.systemPrompt', 'a calling Agent (exec.agent parents the script children)'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      await ctx.use(SubagentRuntime)
      registerCatalogSubagentProvider(ctx, 'mock')
      await ctx.use(CatalogWorkflowEngine)
      await ctx.use(ToolWorkflow)
    },
  },
  {
    pkg: '@qilin-agent/tool-workspace-dependencies',
    dir: 'tool-workspace-dependencies',
    source: 'packages/skill/tool-workspace-dependencies/src/index.ts',
    requires: ['ctx.tools'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // Schema harvest never prepares a payload; the directory need not exist.
      await ctx.use(ToolWorkspaceDependencies, { source: resolve(root, '.tmp/tool-catalog/primary-runtime') })
    },
  },
  {
    pkg: '@qilin-agent/tool-cua',
    dir: 'tool-cua',
    source: 'packages/computer-use/cua/src/tool-registration.ts',
    requires: ['ctx.tools', 'ctx.systemPrompt', 'ctx.cuaTools'],
    writes: ['tool/call', 'tool/ptc-dispatch-start', 'tool/ptc-dispatch', 'tool/result'],
    shippedNames: ['cua'],
    async mount(ctx) {
      await ctx.use(AgentRegistry)
      await ctx.use(LocalSubprocessRuntime)
      await ctx.use(ComputerUseRegistry)
      // The standalone schema is independent of the platform. No native process runs during collection.
      await ctx.use({
        inject: ['computerUse', 'subprocess', 'tools', 'systemPrompt', 'agents'],
        apply(owner: Context) {
          Cua.installCua(owner, Cua.CuaConfig({}), {
            helperPath: process.execPath,
            createChannel() { throw new Error('gen-tool-catalog: native calls are unreachable during schema harvest') },
            permissionParameters: () => ({}),
            getGuidance: () => '',
            capabilities: {
              platform: 'macos', methods: ['getCapabilities'], systemInput: true, appLevelAccessibility: true,
              keyboard: ['app'], browser: false, coordinateSpace: 'screenshot-pixels',
            },
          })
        },
      })
      await ctx.use(ToolCua)
    },
    note: 'The exposedTool setting defaults to cua_run_code. Select cua for direct calls or tools.cua inside run_code. Omit the plugin or set disabled: true on its row to turn off both forms.',
  },
  {
    pkg: '@qilin-agent/tool-office-read',
    dir: 'tool-office-read',
    source: 'packages/document/tool-office-read/src/index.ts',
    requires: ['ctx.tools', 'ctx.fs'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      await ctx.use(ToolOfficeRead)
    },
  },
  {
    pkg: '@qilin-agent/tool-document',
    dir: 'tool-document',
    source: 'packages/document/tool-document/src/index.ts',
    requires: ['ctx.tools', 'ctx.fs', 'ctx.officeToPdf (execution)', 'ctx.attachments (image execution)'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      await ctx.use(ToolDocument)
    },
  },
  {
    pkg: '@qilin-agent/tool-web',
    dir: 'tool-web',
    source: 'packages/web/tool-web/src/index.ts',
    requires: ['ctx.tools', 'ctx.web', 'ctx.systemPrompt'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // Mount search and fetch providers so both tools register. Their schemas
      // do not depend on provider identity or availability.
      await ctx.use(WebRuntime)
      ctx.web.registerSearchProvider({
        id: 'catalog-search', available: () => true, ready: () => Promise.resolve(true),
        search: () => Promise.resolve({ sources: [], truncated: false }),
      } satisfies WebSearchProvider)
      await ctx.use(WebFetchLocal)
      await ctx.use(ToolWeb)
    },
    note:
      'web_search and web_fetch keep provider selection behind ctx.web so model-visible schemas stay stable across backend swaps.',
  },
  {
    pkg: '@qilin-agent/sidebar-opens',
    dir: 'sidebar-opens',
    source: 'packages/host/sidebar-opens/src/index.ts',
    requires: ['ctx.tools', 'ctx.fs'],
    writes: ['tool/call', 'one Remote sidebarOpens.watch request per open', 'tool/result'],
    async mount(ctx) {
      await ctx.use(SidebarOpens)
    },
    note:
      'A Host package tool: the request leaves for the browser half (`@qilin-agent/client-ui-agent-opens`) as a Remote stream '
      + 'instead of a session event, so what the model asked for stays in the log while no page load replays an old open. '
      + 'The per-Session pending queue is bounded by the `maxQueued` Config (default 16); a request a view already consumed is never replayed.',
  },
]

/** One package's contribution to the catalog: its schemas plus attribution. */
interface CatalogPackage {
  pkg: string
  sources: Readonly<Record<string, string>>
  requires: string[]
  writes: string[]
  shippedNames?: string[]
  schemas: ToolSchema[]
  /** A deployment note (see {@link ToolPackage.note}), rendered after the tools. */
  note?: string
}

/** The whole catalog: one entry per booted tool package, in manifest order. */
export type ToolCatalog = CatalogPackage[]

/**
 * Assert the boot manifest covers every shipped tool package on disk (a
 * `tool-*` leaf under `packages/`).
 * Booting has no source declaration to enumerate, so this glob restores the
 * "a new tool cannot be silently undocumented" guarantee: an unlisted package
 * fails the generator (and the freshness gate) until it is added to
 * {@link TOOL_PACKAGES}. Exported for a direct negative test.
 *
 * `scanRoot` defaults to the repo root; a test may point it at a fixture tree.
 */
export function assertManifestComplete(packages: ToolPackage[] = TOOL_PACKAGES, scanRoot: string = root): void {
  // `tool-registry-native` is the inert native-registry compatibility row and
  // `tool-testkit` is test support; neither package is a Loader tool provider.
  const onDisk = globSync('packages/*/tool-*', { cwd: scanRoot })
    .map(p => p.split(sep).join('/'))
    .filter(p => p !== 'packages/core/tool-registry-native' && p !== 'packages/core/tool-registry-ptc' && p !== 'packages/test-support/tool-testkit')
    .map(p => basename(p)).sort()
  const listed = new Set(packages.map(p => p.dir))
  const missing = onDisk.filter(dir => !listed.has(dir))
  if (missing.length > 0) {
    throw new Error(
      `gen-tool-catalog: ${missing.length} tool package(s) not in the boot manifest: ${missing.join(', ')}. `
      + 'Add each to TOOL_PACKAGES in scripts/gen-tool-catalog.ts so its schema is catalogued.',
    )
  }
}

/**
 * Assert one manifest entry actually registered a tool.
 *
 * A tool package that boots without registering anything is a broken boot, not
 * an empty catalog section. The usual cause is an `inject` the entry's `mount`
 * does not satisfy: cordis leaves the plugin PENDING, every step here still
 * succeeds, and the generator writes a catalog missing that package's tools.
 * The freshness gate stays green because regeneration reproduces the omission.
 * {@link assertManifestComplete} cannot see this: the
 * package IS listed, it just contributed nothing.
 * @param entry - the manifest entry that was booted.
 * @param harvested - how many schemas its boot registered.
 * @throws when the boot registered no tool at all.
 */
export function assertToolsHarvested(entry: ToolPackage, harvested: number): void {
  if (harvested > 0) return
  throw new Error(
    `gen-tool-catalog: ${entry.pkg} booted without registering a single tool. `
    + 'Its plugin is most likely PENDING on a service this manifest entry does not mount — '
    + `compare the plugin's inject with mount() and requires: ${entry.requires.join(', ')}.`,
  )
}

/**
 * Boot each tool package on a fresh Context and harvest its model-facing
 * schemas. A fresh Context per package keeps attribution clean (each entry's
 * schemas come from exactly that package) and isolates a boot failure to its
 * own entry. Disposed after harvest so no executor/provider outlives the run.
 */
export async function collectToolCatalog(packages: ToolPackage[] = TOOL_PACKAGES): Promise<ToolCatalog> {
  assertManifestComplete(packages)
  const catalog: ToolCatalog = []
  for (const entry of packages) {
    const ctx = new Context()
    // Dispose in `finally` so a throw from `mount`/`schemas()` after earlier
    // plugins mounted still tears the context down (no leaked executor/provider
    // fiber) — the repo's "dispose must reach quiescence" rule.
    try {
      await ctx.use(SessionProjectionRegistry)
      await ctx.use(SystemPrompt)
      await ctx.use(LocalFileSystem)
      await ctx.use(WorkingDirectory)
      await ctx.use(ToolRuntime, entry.toolsConfig ?? {})
      await entry.mount(ctx)
      const schemas = ctx.tools.schemas(entry.scope?.(ctx)).sort((a, b) => a.name.localeCompare(b.name))
      assertToolsHarvested(entry, schemas.length)
      catalog.push({
        pkg: entry.pkg,
        sources: Object.fromEntries(schemas.map(schema => [
          schema.name,
          toolSource(entry, schema.name),
        ])),
        requires: entry.requires,
        writes: entry.writes,
        schemas,
        ...entry.shippedNames !== undefined ? { shippedNames: entry.shippedNames } : {},
        ...entry.note !== undefined ? { note: entry.note } : {},
      })
    } finally {
      await ctx.fiber.dispose()
    }
  }
  return catalog
}

/** Resolve one harvested tool to the plugin source that registered it. */
function toolSource(entry: ToolPackage, toolName: string): string {
  if (typeof entry.source === 'string') return entry.source
  const source = entry.source[toolName]
  if (source === undefined) {
    throw new Error(
      `gen-tool-catalog: ${entry.pkg} has no source mapping for harvested tool ${toolName}`,
    )
  }
  return source
}

/** Render one tool's entry: name, description, JSON-Schema parameters, source. */
function renderTool(schema: ToolSchema, source: string): string[] {
  const out = [`### \`${schema.name}\``, '']
  if (schema.description) out.push(schema.description, '')
  out.push('```json', JSON.stringify(schema.parameters, null, 2), '```', '')
  out.push(`Source: [\`${source}\`](../${source})`, '')
  return out
}

function codeList(values: string[] | undefined): string {
  return values?.length ? values.map(value => `\`${value}\``).join(', ') : '-'
}

function tableCell(value: string | undefined): string {
  return value ? value.replace(/\|/g, '\\|').replace(/\n/g, '<br>') : '-'
}

/** Render the full catalog (pure, deterministic given the manifest-ordered input). */
export function render(catalog: ToolCatalog): string {
  const lines: string[] = [
    '<!-- Generated by scripts/gen-tool-catalog.ts — do not edit by hand.',
    '     Run `pnpm run gen-tool-catalog` to regenerate. -->',
    '',
    '# Tool Schema Catalog',
    '',
    'Every model-facing tool a shipped plugin contributes to `ctx.tools`: the `name`, `description`, and JSON-Schema `parameters` the model receives via the system-prompt assembly. It complements the [subsystem pages](subsystems/core.md) (the types plus each page\'s generated Cordis API region) — this page is the *tools* the agent is offered.',
    '',
    'This file is GENERATED and verified fresh by `pnpm run verify-tool-catalog` (part of `doc-sync`) — do not edit it by hand. Unlike the cordis catalog (a pure source-AST pass), this generator BOOTS each tool plugin on a real context and reads `ctx.tools.schemas()`, because a tool schema is not statically knowable (runtime-spread enums, concatenated descriptions, config-driven names, raw-JSON-Schema MCP tools). A completeness guard globs `packages/*/tool-*` and fails if any package is missing from the generator\'s boot manifest, so a new tool cannot be silently undocumented.',
    '',
    'Scope: shipped product tools under `packages/*/tool-*`, each booted with its DEFAULT config, except where a Config field is REQUIRED with no default — there the generator must choose, and the per-package note records which branch this page shows. The registered tool NAME can be a load-time config (e.g. `tool-subagent`\'s `toolName`), so a deployment may expose a package under a different or additional name — a per-package note records those shipped aliases where they exist. The `examples/` demo tools (e.g. `echo`) are excluded, matching the cordis catalog\'s packages-only scope.',
    '',
    '## Tool Package Map',
    '',
    'This table connects model-visible tool names to the plugin package and service seams behind them. Exact JSON Schemas follow in the package sections below.',
    '',
    '| Tool package | Model-visible names | Requires | Writes / affects | Shipped aliases | Deployment note |',
    '| --- | --- | --- | --- | --- | --- |',
    ...catalog.map(entry => `| \`${entry.pkg}\` | ${codeList(entry.schemas.map(schema => schema.name))} | ${codeList(entry.requires)} | ${codeList(entry.writes)} | ${codeList(entry.shippedNames)} | ${tableCell(entry.note)} |`),
    '',
  ]
  for (const entry of catalog) {
    lines.push(`<a id="${githubSlug(entry.pkg)}"></a>`, '', `## \`${entry.pkg}\``, '')
    for (const schema of entry.schemas) {
      // Collection validated that every harvested schema has a source.
      const source = entry.sources[schema.name] as string
      lines.push(...renderTool(schema, source))
    }
    if (entry.note) lines.push(entry.note, '')
  }
  return lines.join('\n')
}

/** CLI entry: default writes the catalog, `--check` fails if the committed copy
 * is stale. Guarded behind an entry-point check so importing this module for
 * tests neither regenerates the committed file nor calls process.exit. */
async function main(): Promise<void> {
  const content = render(await collectToolCatalog())
  if (process.argv.includes('--check')) {
    let committed: string | null = null
    try {
      committed = readFileSync(resolve(root, OUT), 'utf8')
    } catch {
      // Only ENOENT (not yet generated) is expected; a present-but-unreadable
      // file is not a state this repo produces. Either way the remedy is the
      // same — regenerate — so treat a read failure as "stale".
      committed = null
    }
    if (committed === content) {
      console.log(`gen-tool-catalog: ${OUT} is up to date.`)
      process.exit(0)
    }
    console.error(`gen-tool-catalog: ${OUT} is stale. Run \`pnpm run gen-tool-catalog\` and commit ${OUT}.`)
    const committedLines = committed?.split('\n') ?? []
    const generatedLines = content.split('\n')
    const lineCount = Math.max(committedLines.length, generatedLines.length)
    for (let index = 0; index < lineCount; index += 1) {
      if (committedLines[index] === generatedLines[index]) continue
      console.error(`gen-tool-catalog: first difference at line ${index + 1}`)
      console.error(`  committed: ${JSON.stringify(committedLines[index])}`)
      console.error(`  generated: ${JSON.stringify(generatedLines[index])}`)
      break
    }
    process.exit(1)
  }

  writeFileSync(resolve(root, OUT), content)
  console.log(`gen-tool-catalog: wrote ${OUT}.`)
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  await main()
}
