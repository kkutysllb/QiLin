/**
 * Model-facing PowerShell Consumer of the `ctx.shell` capability seam. Intended for
 * Windows compositions where a PowerShell executor (e.g.
 * `@qilin-agent/pwsh-local`) backs `ctx.shell`; the tool contract is
 * PowerShell-dialect: native `C:\...` paths and `$env:NAME` variables.
 *
 * Behavior mirrors `qilin-tool-bash` call-for-call: foreground and
 * `run_in_background` execution (background handles register with the
 * generic `ctx.jobs` runtime), the managed `QILIN_*` environment through the
 * shared `shell-env` registry, the per-call sandbox policy resolution (the
 * calling session's mode and cwd travel to the confining executor), the
 * sandbox-denial rendering with the same-turn escalation surface
 * (`sandbox_permissions` + `justification` resolved through
 * `ctx.approval`), and the bash marker/truncation rendering story. UI
 * presentation mirrors the bash tool's too: a completed foreground call is
 * a terminal card with the parsed exit-status pill, using the shared
 * exit-status parse from `@qilin-agent/shell`.
 *
 * @module @qilin-agent/tool-pwsh
 */

import { isAbsolute, resolve as resolvePath } from 'node:path'
import type { Context } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import { defineTool, TOOL_ABORTED } from '@qilin-agent/tools'
import type { GenericCallView, TerminalCallView, ToolExecution, ToolResult, ToolResultView } from '@qilin-agent/tools'
import { HarnessError } from '@qilin-agent/llm'
import type { Agent } from '@qilin-agent/agent'
import type { JobId, JobRegistry, JobView } from '@qilin-agent/jobs'
import type {} from '@qilin-agent/shell-env'
import type {} from '@qilin-agent/user-approval'
import type { SandboxExecutionPolicy, SandboxMode } from '@qilin-agent/sandbox'
import { ESCALATION_TARGETS, approveEscalation, validateEscalationArgs } from '@qilin-agent/sandbox'
import type { SandboxPolicyService } from '@qilin-agent/sandbox-policy'
import type { CollectedOutput, ShellProcess, ShellRunResult, ShellSandboxInfo } from '@qilin-agent/shell'
import { parseExitStatus } from '@qilin-agent/shell'
import { drainProcessOutput, processJob, processOutcome, processSources, ringDelta } from './background.ts'
import { renderPwshJobRead, renderPwshPromoted, renderPwshResult } from './render.ts'
import type { RenderablePwshResult } from './render.ts'

declare module '@qilin-agent/jobs' {
  interface JobKindMap {
    pwsh: 'pwsh'
  }
}

export const name = 'tool-pwsh'
export const inject = ['tools', 'shell', 'systemPrompt', 'shellEnv']

/** Configuration for the pwsh tool. */
export interface Config {
  /** Expose `run_in_background` (default true); disabled calls are also rejected. */
  enableRunInBackground?: boolean
  /**
   * Keep a foreground command that reaches its timeout running as a background
   * job instead of killing it (default true). Applies only while background
   * execution is available: with `enableRunInBackground: false` or no job
   * registry, the executor's deadline kills the command.
   */
  promoteOnTimeout?: boolean
}

/** Runtime configuration schema for the pwsh tool plugin. */
export const Config: z<Config> = z.object({
  enableRunInBackground: z.boolean().default(true),
  promoteOnTimeout: z.boolean().default(true),
})

/** Parsed tool args; execute validates value constraints absent from ParameterSchemaSpec. */
interface PwshToolArgs {
  command: string
  /** The model schema requires this label, but execution accepts its omission. */
  description?: string
  timeoutMs?: number
  workdir?: string
  run_in_background?: boolean
  sandbox_permissions?: string
  justification?: string
}

/** The canonical foreground result of one pwsh call (the `output.schema` value shape). */
interface PwshForegroundResult {
  kind: 'foreground'
  cwd: string
  exitCode: number | null
  signal: NodeJS.Signals | null
  timedOut: boolean
  aborted: boolean
  timeoutMs: number
  stdout: { text: string; truncated: boolean; spillPath?: string }
  stderr: { text: string; truncated: boolean; spillPath?: string }
  sandbox?: { mode: string; denied: boolean; enforcement?: string; runnerFailed?: boolean }
}

/* jscpd:ignore-start -- minimal mirror of qilin-tool-bash's validation and execute plumbing (Agent Note). */
function validatePwshArgs(args: PwshToolArgs): void {
  if (args.command.trim().length === 0) {
    throw new Error('invalid command: expected a non-empty string')
  }
  if (args.description?.trim().length === 0) {
    throw new Error('invalid description: expected a non-empty string')
  }
  if (args.timeoutMs !== undefined && (!Number.isFinite(args.timeoutMs) || args.timeoutMs <= 0)) {
    throw new Error(`invalid timeoutMs: expected a positive number, got ${JSON.stringify(args.timeoutMs)}`)
  }
  // The escalation pairing (sandbox_permissions ⇔ justification, non-empty) is
  // the shared rule both enforcing families validate identically.
  validateEscalationArgs(args.sandbox_permissions, args.justification)
}

function pwshDescription(backgroundEnabled: boolean, escalationModes: readonly SandboxMode[]): string {
  const background = backgroundEnabled
    ? 'Set `run_in_background: true` for long-running commands: the call returns a job id immediately; read its output with `job_output` and stop it with `job_kill`.'
    : 'Background execution is not available; long-running commands must finish within the timeout.'
  const base = 'Execute a PowerShell command (`pwsh -Command`) and return its stdout/stderr. '
    + 'Each call runs in a fresh pwsh process: no state (cwd, variables, functions) persists between calls — '
    + 'pass `workdir` instead of using `cd`. Paths use native Windows form (`C:\\...`); read environment '
    + 'variables with `$env:NAME`. Non-zero exits are reported as `[exit code: N]`. '
    + 'Current harness environment facts are exposed through managed `$env:QILIN_*` variables; inspect them when needed. '
    + 'Commands may run under a file sandbox; a blocked file operation is reported as `[sandbox: file access denied under <mode> mode]` — a policy denial, not a bug in the command; do not retry another way. '
    + 'Long output is truncated to its tail; the full output is saved to a file whose path is reported when available. '
    + 'Before any delete or move, verify that the resolved absolute target path is the intended one; never run it against a computed path you have not checked. '
    + 'Do not assign to automatic variables such as `$HOME`; variable names are case-insensitive, so `$home` is the same read-only variable. '
    + 'On Windows a force-killed command settles as `[exit code: 1]` without a signal marker — treat it as an interruption, not a command failure. '
    + background
  if (escalationModes.length === 0) return base
  // The language-mode and named-pipe contracts below are Windows-restricted-token
  // behavior, but the gate is 'any confining executor is mounted'
  // (escalationModes non-empty). Every shipped composition pairing tool-pwsh
  // with a confining executor is win32-only, so the gate is equivalent. A POSIX
  // pwsh-sandbox composition must gate both sentences on the platform instead
  // (tracked in the pwsh-tool-and-executor Agent Note).
  return base + ' Under the Windows sandbox, read-only pwsh runs in PowerShell ConstrainedLanguage mode, while '
    + 'workspace-write stays in FullLanguage unless host policy says otherwise. In read-only, prefer cmdlets and core types (`[string]`, `[datetime]`, `[regex]`, `[guid]`); '
    + '.NET static calls (`[System.IO.*]::`, `[math]::`), `Add-Type`, COM objects, and reflection fail '
    + 'with "only core types" errors. `-f` formatting, property access, and core cmdlets work. '
    + 'In both confined modes, programs cannot open named pipes, so a command that captures another '
    + 'program\'s output through piped stdio (Node.js `child_process.spawn`/`exec` with the default '
    + '`stdio: \'pipe\'`) fails with EPERM, while `stdio: \'inherit\'` and `stdio: \'ignore\'` spawns '
    + 'work and PowerShell\'s own pipelines are unaffected. That EPERM is the documented boundary: '
    + 'do not retry the command another way — escalate the exact command once or restructure it to '
    + 'avoid capturing output. '
    + 'Attempting a command the sandbox may deny is safe and expected: run it and read the '
    + 'marker rather than assuming the denial. When a command is denied and a wider mode would let it '
    + 'succeed, escalate immediately in the same turn — the one sanctioned exception to a denial: retry '
    + 'the exact same command once with `sandbox_permissions` (the narrowest wider mode that suffices) '
    + 'plus a one-sentence `justification`. Do not detour through chat to ask permission first — the '
    + 'approval prompt raised by that retry is how the user consents. If the session states approval '
    + 'prompts are disabled, there is no exception: a denial is final — do not set `sandbox_permissions`. '
    + 'Never escalate speculatively: ground the request in a real denial — normally the one this command '
    + 'just hit; escalating up front is fine only when this session already denied the same access. '
    + 'A rejected escalation is final for that command — stop and explain, never work around '
    + 'it — but it does not forbid attempting or escalating other commands later.'
}

/**
 * Resolve an explicit workdir first, making a relative one session-workspace-relative;
 * otherwise use the session header cwd and leave executor defaulting as the fallback.
 */
function resolveWorkdir(modelWorkdir: string | undefined, exec: { agent?: Agent }): string | undefined {
  const headerCwd = exec.agent?.session.header.cwd
  if (modelWorkdir === undefined) return headerCwd
  if (headerCwd !== undefined && !isAbsolute(modelWorkdir)) {
    return resolvePath(headerCwd, modelWorkdir)
  }
  return modelWorkdir
}

/** Detach the executor DTO from readonly Service Definition types into plain JSON data. */
function canonicalPwshResult(result: ShellRunResult, cwd: string): PwshForegroundResult {
  const output = (stream: ShellRunResult['stdout']) => ({
    text: stream.text,
    truncated: stream.truncated,
    ...stream.spillPath !== undefined ? { spillPath: stream.spillPath } : {},
  })
  return {
    kind: 'foreground',
    cwd,
    exitCode: result.exitCode,
    signal: result.signal,
    timedOut: result.timedOut,
    aborted: result.aborted,
    timeoutMs: result.timeoutMs,
    /* jscpd:ignore-start -- the canonical projection and background-handle shape mirror qilin-tool-bash's by design (Agent Note). */
    stdout: output(result.stdout),
    stderr: output(result.stderr),
    ...result.sandbox !== undefined ? {
      sandbox: {
        mode: result.sandbox.mode,
        denied: result.sandbox.denied,
        ...result.sandbox.enforcement !== undefined ? { enforcement: result.sandbox.enforcement } : {},
        ...result.sandbox.runnerFailed !== undefined ? { runnerFailed: result.sandbox.runnerFailed } : {},
      },
    } : {},
  }
}

/** Canonical background-handle properties shared by the pwsh output union. */
const BACKGROUND_OUTPUT_PROPERTIES = {
  kind: { type: 'string', required: true, const: 'background' },
  jobId: { type: 'string', required: true },
} as const

/* jscpd:ignore-start -- deliberate mirror of qilin-tool-bash's apply() preamble (pwsh-tool-and-executor Agent Note). */
/** The result variants the attached foreground path returns to `execute`. */
type AttachedForegroundResult =
  | { kind: 'promoted'; cwd: string; jobId: JobId; timeoutMs: number; output: string }
  | {
    kind: 'foreground'
    cwd: string
    exitCode: number | null
    signal: NodeJS.Signals | null
    timedOut: false
    aborted: false
    timeoutMs: number
    stdout: CollectedOutput
    stderr: CollectedOutput
    sandbox?: ShellSandboxInfo
  }

/** The structured abort error the model's own cancellation produces. */
function toolAbortedError(): HarnessError {
  const error = new HarnessError('tool call aborted', TOOL_ABORTED)
  error.name = 'AbortError'
  return error
}
/* jscpd:ignore-end */
export function apply(ctx: Context, config: Config = {}): void {
  const backgroundEnabled = config.enableRunInBackground ?? true
  const promoteOnTimeout = config.promoteOnTimeout ?? true
  const defaultMode = ctx.shell.sandboxMode
  const escalationModes: readonly SandboxMode[] = defaultMode === undefined ? [] : ESCALATION_TARGETS
  const sandboxPolicy: SandboxPolicyService | undefined = defaultMode === undefined ? undefined : ctx.get('sandboxPolicy')
  if (defaultMode !== undefined && sandboxPolicy === undefined) {
    throw new Error('tool-pwsh: the mounted bash executor confines but ctx.sandboxPolicy is missing')
  }
  /* jscpd:ignore-end */
  /**
   * Resolve the complete standing policy for this call when a confining
   * executor is mounted. An enclosing `run_code` execution token may carry an
   * approved escalation; the nested call inherits it rather than asking again.
   */
  const resolveSandboxPolicy = (exec: ToolExecution): SandboxExecutionPolicy | undefined =>
    sandboxPolicy?.resolve(exec.agent === undefined
      ? {}
      : { session: exec.agent.session, ...(exec.parent !== undefined ? { parent: exec.parent } : {}) })

  /* jscpd:ignore-start -- deliberate mirror of qilin-tool-bash's escalation resolver (pwsh-tool-and-executor Agent Note). */
  /**
   * Resolve a sandbox-escalation request through `ctx.approval` BEFORE
   * anything executes, delegating the shared fail-closed sequence (strict
   * widening, channel resolution, outcome mapping) to
   * {@link approveEscalation}. This tool contributes only the composition
   * guard (the fields are unadvertised without a sandboxing executor, yet
   * schema validation checks advertised keys only, so an unadvertised
   * `sandbox_permissions` still reaches execute) and the approval
   * ingredients. The shared policy resolver is required whenever the
   * executor advertises confinement, so a split composition fails at
   * tool-plugin load.
   */
  const approvePwshEscalation = (
    mode: string,
    justification: string,
    exec: ToolExecution,
    standingPolicy: SandboxExecutionPolicy | undefined,
  ): Promise<SandboxMode> => {
    if (escalationModes.length === 0) {
      throw new Error('sandbox_permissions is not available in this composition (no sandboxing executor to escalate)')
    }
    const effectiveMode = (standingPolicy as SandboxExecutionPolicy).mode
    return approveEscalation(
      { requestedMode: mode, justification, effectiveMode, subject: 'command' },
      {
        approver: ctx.get('approval'),
        agent: exec.agent,
        callId: exec.callId,
        toolName: 'pwsh',
        signal: exec.signal,
      },
    )
  }
  /* jscpd:ignore-end */

  ctx.systemPrompt.section({
    name: 'tool:pwsh',
    order: ctx.systemPrompt.getSectionOrder('TOOL_PWSH'),
    text: 'Non-zero exits are reported as `[exit code: N]` markers; investigate failures before moving on. '
      + 'On Windows a killed process settles as `[exit code: 1]` without a signal marker; treat a bare exit 1 after an interruption as a termination, not a command failure.',
  })

  /* jscpd:ignore-start -- deliberate twin
  /**
   * Run one foreground command through an attached background job when
   * promotion is available: the job registers `attached: true`, the call
   * waits the resolved timeout, a settled job returns the ordinary
   * foreground result and leaves with the record, and a timeout promotes
   * the job into the background roster with one consuming read embedded in
   * the promoted result. Admission refusal falls back to the executor's
   * deadline kill by returning `undefined`.
   */
  const attachForegroundRun = async (
    jobs: JobRegistry, args: PwshToolArgs, exec: ToolExecution, request: Parameters<typeof ctx.shell.resolve>[0],
  ): Promise<AttachedForegroundResult | undefined> => {
    const spec = ctx.shell.resolve(request)
    const owner = exec.agent?.id
    let proc: ShellProcess | undefined
    // The registry pump consumes the process reader, so the foreground hand-over
    // tees every pumped delta; the post-settlement drain grabs the remainder.
    // A single mutable holder keeps the accumulator honest across the pump closure.
    const captured: { text: string; lossy: boolean; spill: string | undefined } = { text: '', lossy: false, spill: undefined }
    const tee = (live: ShellProcess): ShellProcess => ({
      ...live,
      readOutput: () => {
        const read = live.readOutput()
        captured.text += read.delta
        captured.lossy ||= read.lossy
        captured.spill ??= read.stdoutSpillPath
        return read
      },
    })
    let id: JobId
    try {
      id = jobs.start({
        kind: 'pwsh',
        label: args.command,
        attached: true,
        toolCall: { callId: exec.callId, rootCallId: exec.rootCallId },
        ...owner !== undefined ? { owner } : {},
        output: processSources(() => proc === undefined ? undefined : tee(proc), escalationModes),
        run: () => processJob(
          async (signal) => {
            const started = await ctx.shell.start({ ...spec, signal })
            proc = started
            return started
          },
          started => processOutcome(started, escalationModes),
        ),
      })
    } catch {
      // Admission refused (per-owner limit, no serving controller): the executor's deadline kill remains.
      return undefined
    }
    /** Stop on this call's own account; remove a settled record, promote a live one. */
    const stopForAbort = async (): Promise<void> => {
      jobs.kill(id, owner, 'tool call aborted')
      const settled = await jobs.wait(id, spec.timeoutMs, owner)
      if (settled.status !== 'running' && settled.status !== 'stopping') jobs.remove(id, owner)
      else jobs.detach(id, owner)
    }
    let view: JobView
    try {
      view = await jobs.wait(id, spec.timeoutMs, owner, exec.signal)
    } catch {
      // A live wait rejects only for this call's own abort: the command goes
      // with the call, exactly as the deadline kill would.
      await stopForAbort()
      throw toolAbortedError()
    }
    if (view.status === 'running' || view.status === 'stopping') {
      // The wait expired while the command still runs: promote it into the
      // background roster. One consuming read seeds the result with the
      // output so far, so job_output continues where this result stops.
      jobs.detach(id, owner)
      const read = jobs.read(id, owner)
      return {
        kind: 'promoted' as const,
        cwd: spec.workdir,
        jobId: id,
        timeoutMs: spec.timeoutMs,
        output: renderPwshJobRead(ringDelta(read.chunks), read.lossy, read.job.output.spillPaths ?? [], proc?.sandbox, escalationModes),
      }
    }
    // Settled while the call waited: the model never saw the id, so the
    // record leaves the registry with this result.
    jobs.remove(id, owner)
    const rest = proc === undefined ? undefined : drainProcessOutput(proc)
    const stdout: CollectedOutput = {
      text: captured.text + (rest?.text ?? ''),
      truncated: captured.lossy || (rest?.truncated ?? false),
      ...(captured.spill ?? rest?.spillPath) !== undefined ? { spillPath: (captured.spill ?? rest?.spillPath) as string } : {},
    }
    // Facts the executor stamped win; the resolved standing policy explains an unconfined settle.
    const sandbox = proc?.sandbox ?? (spec.sandboxPolicy !== undefined ? { mode: spec.sandboxPolicy.mode, denied: false } : undefined)
    return {
      kind: 'foreground' as const,
      cwd: spec.workdir,
      exitCode: proc?.exitCode ?? null,
      signal: proc?.signal ?? null,
      timedOut: false,
      aborted: false,
      timeoutMs: spec.timeoutMs,
      stdout,
      stderr: { text: '', truncated: false },
      ...sandbox !== undefined
        ? {
          sandbox: {
            mode: sandbox.mode,
            denied: sandbox.denied,
            ...sandbox.enforcement !== undefined ? { enforcement: sandbox.enforcement } : {},
            ...sandbox.runnerFailed === true ? { runnerFailed: true as const } : {},
          },
        }
        : {},
    }
  }


  /* jscpd:ignore-end */
  const tool = defineTool({
    name: 'pwsh',
    description: pwshDescription(backgroundEnabled, escalationModes),
    /* jscpd:ignore-start -- deliberate mirror of qilin-tool-bash's parameter surface (pwsh-tool-and-executor Agent Note). */
    parameters: {
      command: { type: 'string', required: true, description: 'The PowerShell command to execute.' },
      description: {
        type: 'string',
        description: 'Clear, concise description of what this command does in active voice, '
          + '5-10 words (shown in the UI). Examples: "ls" → "List files in current directory"; '
          + '"git status" → "Show working tree status"; "Get-Process" → "List running processes".',
      },
      timeoutMs: { type: 'number', description: backgroundEnabled && promoteOnTimeout
        ? 'Timeout in milliseconds. The executor applies its configured default and cap; a command still running at the expiry moves to a background job and its id is returned (collect with job_output, stop with job_kill).'
        : 'Timeout in milliseconds. The executor applies its configured default and cap, and kills the command on expiry.' },
      workdir: { type: 'string', description: 'Working directory for this command. Defaults to the session workspace; a relative path is resolved against it.' },
      ...backgroundEnabled ? {
        run_in_background: { type: 'boolean' as const, description: 'Run in the background and return a job id immediately (collect with job_output, stop with job_kill). No timeout applies.' },
      } : {},
      ...escalationModes.length > 0 ? {
        sandbox_permissions: {
          type: 'string' as const,
          enum: [...escalationModes],
          description: 'The wider sandbox mode this command needs. Only valid as a one-shot retry of a command the sandbox just denied; requires justification and user approval.',
        },
        justification: {
          type: 'string' as const,
          description: 'Required with sandbox_permissions: one sentence for the user explaining why this exact command needs the wider access. '
              + 'Use the language of the user’s current request.',
        },
      } : {},
    },
    /* jscpd:ignore-end */
    output: {
      // The foreground result wire shape mirrors qilin-tool-bash's by contract —
      // consumers of one must accept the other (see the pwsh-tool-and-executor
      // Agent Note).
      /* jscpd:ignore-start -- deliberate result-schema symmetry with qilin-tool-bash. */
      schema: {
        oneOf: [
          {
            type: 'object',
            additionalProperties: false,
            properties: BACKGROUND_OUTPUT_PROPERTIES,
          },
          {
            type: 'object',
            additionalProperties: false,
            properties: {
              kind: { type: 'string', required: true, const: 'promoted' },
              cwd: { type: 'string', required: true },
              jobId: { type: 'string', required: true },
              timeoutMs: { type: 'number', required: true },
              output: { type: 'string', required: true },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            properties: {
              kind: { type: 'string', required: true, const: 'foreground' },
              cwd: { type: 'string', required: true },
              exitCode: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
              signal: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
              timedOut: { type: 'boolean', required: true },
              aborted: { type: 'boolean', required: true },
              timeoutMs: { type: 'number', required: true },
              stdout: {
                type: 'object',
                additionalProperties: false,
                required: true,
                properties: {
                  text: { type: 'string', required: true },
                  truncated: { type: 'boolean', required: true },
                  spillPath: { type: 'string' },
                },
              },
              stderr: {
                type: 'object',
                additionalProperties: false,
                required: true,
                properties: {
                  text: { type: 'string', required: true },
                  truncated: { type: 'boolean', required: true },
                  spillPath: { type: 'string' },
                },
              },
              sandbox: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  mode: { type: 'string', required: true },
                  denied: { type: 'boolean', required: true },
                  enforcement: { type: 'string' },
                  runnerFailed: { type: 'boolean' },
                },
              },
            },
          },
        ],
      },
      /* jscpd:ignore-end */
      render: (_args, value) => [{
        type: 'text',
        text: value.kind === 'background'
          ? `started background job ${value.jobId}`
          : value.kind === 'promoted'
            ? renderPwshPromoted(value as { jobId: string; timeoutMs: number; output: string })
            : renderPwshResult(value as RenderablePwshResult, escalationModes),
      }],
      // Foreground cwd travels to the Web terminal card so a one-shot result
      // without a description still identifies itself (see presentCall).
      presentationMeta: (args, value) => args.description === undefined && value.kind === 'foreground'
        ? { cwd: (value as { cwd: string }).cwd }
        : undefined,
    },
    /* jscpd:ignore-start -- the execute path mirrors qilin-tool-bash's by design (see the pwsh-tool-and-executor Agent Note). */
    async execute(args: PwshToolArgs, exec) {
      validatePwshArgs(args)
      // Description is display metadata; workdir defaults to the caller's session.
      const standingPolicy = resolveSandboxPolicy(exec)
      const approvedMode = args.sandbox_permissions !== undefined && args.justification !== undefined
        ? await approvePwshEscalation(args.sandbox_permissions, args.justification, exec, standingPolicy)
        : undefined
      const policy = approvedMode === undefined
        ? standingPolicy
        : { ...(standingPolicy as SandboxExecutionPolicy), mode: approvedMode }
      const workdir = resolveWorkdir(args.workdir, exec)
      const request = {
        command: args.command,
        ...workdir !== undefined ? { workdir } : {},
        ...args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {},
        qilinEnv: ctx.shellEnv.collect(exec),
        ...policy !== undefined ? { sandboxPolicy: policy } : {},
      }
      if (args.run_in_background === true) {
        // Undeclared keys are allowed, so schema omission also needs enforcement.
        if (!backgroundEnabled) {
          throw new Error('run_in_background is disabled for this deployment (enableRunInBackground: false)')
        }
        const jobs = ctx.get('jobs')
        if (jobs === undefined) {
          throw new Error('background jobs unavailable: load @qilin-agent/jobs and @qilin-agent/tool-jobs')
        }
        // The caller owns cancellation until ctx.jobs commits detached ownership.
        if (exec.signal.aborted) {
          const error = new HarnessError('tool call aborted', TOOL_ABORTED)
          error.name = 'AbortError'
          throw error
        }
        // Task preflight finishes before the starter can spawn a process.
        let proc: ShellProcess | undefined
        const id = jobs.start({
          kind: 'pwsh',
          label: args.command,
          ...exec.agent ? { owner: exec.agent.id } : {},
          output: processSources(() => proc, escalationModes),
          run: () => processJob(
            async (signal) => {
              proc = await ctx.shell.start(ctx.shell.resolve({ ...request, signal }))
              return proc
            },
            started => processOutcome(started, escalationModes),
          ),
        })
        return { kind: 'background' as const, jobId: id }
      }
      if (backgroundEnabled && promoteOnTimeout) {
        const jobs = ctx.get('jobs')
        if (jobs !== undefined && !exec.signal.aborted) {
          const attached = await attachForegroundRun(jobs, args, exec, request)
          // Admission refusal falls through to the deadline-killed foreground run.
          if (attached !== undefined) return attached
        }
      }

      const spec = ctx.shell.resolve({
        ...request,
        signal: exec.signal,
      })
      const result = await ctx.shell.run(spec)
      if (result.aborted) {
        const error = new HarnessError('tool call aborted', TOOL_ABORTED)
        error.name = 'AbortError'
        throw error
      }
      return canonicalPwshResult(result, spec.workdir)
    },
    /* jscpd:ignore-end */
    /* jscpd:ignore-start -- the background call card mirrors presentBashCall's by design (Agent Note). */
    presentCall: (args: PwshToolArgs): TerminalCallView | GenericCallView => {
      // Background acknowledgements carry no terminal exit status; the generic
      // card mirrors the bash tool's background presentation.
      if (args.run_in_background === true) {
        return {
          card: 'generic',
          title: args.command,
          kind: 'execute',
          rawInput: args.command,
          ...args.description !== undefined ? { content: [{ type: 'text' as const, text: args.description }] } : {},
        }
      }
      return {
        card: 'terminal',
        title: args.command,
        ...args.description !== undefined ? { description: args.description } : {},
        ...args.workdir !== undefined ? { cwd: args.workdir } : {},
      }
    },
    /* jscpd:ignore-end */
    /* jscpd:ignore-start -- the completed-result presentation mirrors presentBashResult's by design (Agent Note). */
    presentResult: (args: unknown, result: ToolResult): ToolResultView | undefined => {
      const block = result.content.length === 1 ? result.content[0] : undefined
      if (block === undefined || block.type !== 'text') return undefined
      const raw = block.text
      const isBackground = typeof args === 'object' && args !== null && (args as { run_in_background?: unknown }).run_in_background === true
      const isPromoted = (result as { value?: { kind?: unknown } }).value?.kind === 'promoted'
      // Background acknowledgements, promotions, and errors have no terminal exit status.
      if (isBackground || isPromoted || result.isError) {
        return { card: 'generic', content: [{ type: 'text', text: `\`\`\`console\n${raw.replace(/\n+$/, '')}\n\`\`\`` }] }
      }
      // The exit marker becomes the card's exit pill, so it leaves the output body.
      const { body, ...exit } = parseExitStatus(raw)
      return { card: 'terminal', output: body, ...exit }
    },
    /* jscpd:ignore-end */
  })
  // Keep the model's required fields separate from the schema defineTool uses for execution and replay.
  ctx.tools.register({ ...tool, parameters: { ...tool.parameters, required: ['command', 'description'] } })
}
