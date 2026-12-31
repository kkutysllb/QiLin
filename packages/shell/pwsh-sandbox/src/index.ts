/**
 * Sandbox-consuming PowerShell executor — the pwsh twin of
 * `@qilin-agent/bash-sandbox`. It wraps the exact local pwsh argv through
 * `ctx.sandbox` (which on Windows resolves to the ACL restricted-token runner
 * chain), inherits local process mechanics, and reports the selected mode,
 * enforcement, and denial facts. Positive runner-executable evidence
 * identifies a broken confinement runner: foreground calls throw
 * `SANDBOX_UNAVAILABLE`, while background processes carry `runnerFailed`;
 * other provider rejections retain stage-neutral local-executor semantics. The
 * tool layer owns the escalation approval flow through `ctx.approval`; this
 * executor reports the sandbox facts the tool renders.
 * @module @qilin-agent/pwsh-sandbox
 */

import { Context } from '@qilin-agent/kylin'
import type { ShellExecRequest, ShellExecSpec, ShellExecution, ShellProcess, ShellRunResult } from '@qilin-agent/shell'
import { SandboxUnavailableError } from '@qilin-agent/sandbox'
import type {
  ConfinedArgv,
  ConfinedSandboxMode,
  RunnerFailureRule,
  SandboxEnforcement,
  SandboxExecutionPolicy,
  SandboxMode,
  SandboxPolicy,
} from '@qilin-agent/sandbox'
import type {} from '@qilin-agent/sandbox-policy'
import { PwshLocalExecutor } from '@qilin-agent/pwsh-local'
import type { Config as LocalConfig } from '@qilin-agent/pwsh-local'
import { classifyDenial, classifyRunnerFailure, isRunnerSpawnFailure, matchesSignature } from './helpers.ts'

/**
 * Plugin config: the local executor's knobs, verbatim. The sandbox policy —
 * the default mode and fallback `workspace-write` root — is NOT here: it lives
 * on `ctx.sandboxPolicy` (`@qilin-agent/sandbox-policy`), which resolves
 * each calling session's mode and cwd for every enforcing capability. The
 * runner choice is likewise the `ctx.sandbox` provider's config, not this
 * executor's.
 */
export type Config = LocalConfig

/**
 * Registers as `ctx.shell` in place of the local pwsh executor and requires a
 * `ctx.sandbox` provider plus `ctx.sandboxPolicy`; the tool layer carries the
 * sandbox denial rendering and escalation surface (see the
 * pwsh-tool-and-executor Agent Note). Tool calls pass the calling session's
 * resolved policy; direct calls fall back to deployment policy.
 * `result.sandbox` reports the mode, enforcement, and denial facts the tool
 * renders.
 */
// Deliberate call-for-call mirror of bash-sandbox's executor (pwsh-tool-and-executor Agent Note).
/* jscpd:ignore-start */
export class SandboxPwshExecutor extends PwshLocalExecutor {
  static override inject = ['subprocess', 'sandbox', 'sandboxPolicy']

  // No own Config: the sandbox default (mode + workspaceRoot) moved to
  // ctx.sandboxPolicy, so this executor inherits PwshLocalExecutor's Config
  // verbatim (the config catalog walks the inherited static).

  private readonly mode: SandboxMode
  /**
   * Per-process confinement facts retained until settlement. Providers may
   * vary enforcement and diagnostic dialect between overlapping calls, so a
   * shared latest-wrap value would classify a process against the wrong facts.
   * Unconfined processes have no entry.
   */
  private readonly processFacts = new Map<ShellProcess, {
    mode: ConfinedSandboxMode
    enforcement: SandboxEnforcement
    denialSignatures: readonly string[]
    runnerFailureRules: readonly RunnerFailureRule[]
    runnerProgram: string | undefined
    workdir: string
  }>()

  constructor(ctx: Context, config: Config) {
    super(ctx, config)
    // The default mode is the capability fact used for schema advertisement;
    // actual tool executions carry their resolved per-call policy.
    this.mode = ctx.sandboxPolicy.defaultMode
  }

  /** The configured default mode — the capability fact the tool layer reads. */
  override get sandboxMode(): SandboxMode {
    return this.mode
  }

  /**
   * Stamp a complete per-call policy onto the spec. Tool calls supply the
   * calling session's resolved mode and root; lower-level callers fall back to
   * the deployment policy.
   */
  override resolve(request: ShellExecRequest): ShellExecSpec {
    return { ...super.resolve(request), sandboxPolicy: request.sandboxPolicy ?? this.ctx.sandboxPolicy.resolve() }
  }

  /**
   * Prepare the confined argv for one command and bind the confinement facts to
   * the process that spawns from it.
   * @param spec - resolved execution settings.
   * @param policy - the command's sandbox policy.
   * @param mode - the policy's confined sandbox mode.
   * @returns the preparation and spawn hooks for the shared one-shot lifecycle, and the confinement once prepared.
   */
  private confinement(spec: ShellExecSpec, policy: SandboxExecutionPolicy, mode: ConfinedSandboxMode) {
    let confined: ConfinedArgv | undefined
    return {
      prepare: async (signal: AbortSignal): Promise<readonly string[]> => {
        const prepared = await this.confine(spec, { ...policy, mode }, signal)
        signal.throwIfAborted()
        confined = prepared
        return prepared.argv
      },
      started: (process: ShellExecution): void => {
        const facts = confined as ConfinedArgv
        this.processFacts.set(process, {
          mode,
          enforcement: facts.enforcement,
          denialSignatures: facts.denialSignatures,
          runnerFailureRules: facts.runnerFailureRules,
          runnerProgram: facts.argv[0],
          workdir: spec.workdir,
        })
      },
      current: (): ConfinedArgv | undefined => confined,
    }
  }

  /**
   * Confine and execute one foreground command, decorating the result with
   * the mode, enforcement, and denial facts of this execution.
   * @param spec - resolved execution settings.
   * @returns the execution handle whose result rejects with the caller's
   *   cancellation or `SandboxUnavailableError` when runner evidence is positive.
   */
  override async execute(spec: ShellExecSpec): Promise<ShellExecution> {
    const policy = spec.sandboxPolicy as SandboxExecutionPolicy
    const { mode } = policy
    if (mode === 'danger-full-access') {
      return SandboxPwshExecutor.decorateResult(
        await super.execute(spec),
        result => ({ ...result, sandbox: { mode, denied: false } }),
      )
    }
    const confinement = this.confinement(spec, policy, mode)
    const ex = await this.executeArgv(spec, confinement.prepare, confinement.started)
    return SandboxPwshExecutor.decorateResult(ex, (result) => {
      const confined = confinement.current()
      if (confined === undefined) return { ...result, sandbox: { mode, denied: false } }
      const { enforcement, denialSignatures, runnerFailureRules } = confined
      // Runner failure outranks denial because the command did not run. Carry
      // the matched fatal line, not an informational line that preceded it.
      const runnerFailure = classifyRunnerFailure(result.exitCode, result.stderr.text, runnerFailureRules)
      if (runnerFailure !== undefined) {
        throw new SandboxUnavailableError(mode, runnerFailure.detail)
      }
      return { ...result, sandbox: { mode, denied: classifyDenial(result, denialSignatures), enforcement } }
    }, error => this.rethrowSpawnFailure(error, spec, mode, confinement.current()))
  }

  /**
   * Rethrow a preparation or spawn failure as `SandboxUnavailableError` on
   * positive runner evidence; an upstream abort remains cancellation even when
   * it prevents spawn.
   * @param error - the preparation or spawn failure.
   * @param spec - resolved execution settings.
   * @param mode - the policy's confined sandbox mode.
   * @param confined - the confinement prepared before the failure, if any.
   * @throws the caller's cancellation reason, `SandboxUnavailableError`, or the original error.
   */
  private rethrowSpawnFailure(error: unknown, spec: ShellExecSpec, mode: ConfinedSandboxMode, confined: ConfinedArgv | undefined): never {
    if (spec.signal?.aborted === true) spec.signal.throwIfAborted()
    if (confined !== undefined && isRunnerSpawnFailure(error, confined.argv[0], spec.workdir)) {
      throw new SandboxUnavailableError(mode, String(error))
    }
    throw error
  }

  /**
   * Confine and start one background command; its facts are attached before
   * settlement and its handle carries no executor deadline.
   * @param spec - resolved execution settings.
   * @returns the live background handle.
   */
  override async start(spec: ShellExecSpec): Promise<ShellProcess> {
    const policy = spec.sandboxPolicy as SandboxExecutionPolicy
    const { mode } = policy
    if (mode === 'danger-full-access') return super.start(spec)
    const confinement = this.confinement(spec, policy, mode)
    try {
      return await this.startArgv(spec, confinement.prepare, confinement.started)
    } catch (error) {
      this.rethrowSpawnFailure(error, spec, mode, confinement.current())
    }
  }

  /**
   * Decorate the handle's foreground projection in place, memoized once. The
   * handle keeps its identity (never wrapped in a second object) because the
   * per-process facts and `onProcessDone` key on the exact instance.
   * @param ex - execution handle returned by the local lifecycle.
   * @param map - projects sandbox facts onto the settled result.
   * @param mapError - maps a projection rejection (cancellation or runner failure).
   * @returns the same handle with a decorated `result()`.
   */
  private static decorateResult(
    ex: ShellExecution,
    map: (result: ShellRunResult) => ShellRunResult,
    mapError?: (error: unknown) => never,
  ): ShellExecution {
    const base = ex.result.bind(ex)
    let decorated: Promise<ShellRunResult> | undefined
    ex.result = () => {
      decorated ??= base().then(map, mapError)
      return decorated
    }
    return ex
  }

  /**
   * Stamp per-process sandbox facts before `done` settles. Full-access processes
   * have no facts; signal deaths are not denials.
   */
  protected override onProcessDone(proc: ShellProcess, stderr: string, providerRejected: boolean, providerError?: unknown): void {
    const facts = this.processFacts.get(proc)
    if (facts !== undefined) {
      this.processFacts.delete(proc)
      // A provider rejection exposes no public failure stage. Attribute it to
      // the confinement runner only when the error independently names argv[0].
      // Otherwise settled runner failure outranks denial-like diagnostics.
      const runnerFailed = providerRejected
        ? isRunnerSpawnFailure(providerError, facts.runnerProgram, facts.workdir)
        : classifyRunnerFailure(proc.exitCode, stderr, facts.runnerFailureRules) !== undefined
      proc.sandbox = {
        mode: facts.mode,
        denied: !runnerFailed && matchesSignature(proc.exitCode, stderr, facts.denialSignatures),
        enforcement: facts.enforcement,
        ...(runnerFailed ? { runnerFailed } : {}),
      }
    }
    super.onProcessDone(proc, stderr, providerRejected, providerError)
  }

  /**
   * Wrap one pwsh invocation via the `ctx.sandbox` provider. Provider errors
   * propagate unchanged; the returned argv is handed directly to the local
   * executor's subprocess path.
   * @param spec - resolved execution spec whose pwsh argv is confined.
   * @param policy - resolved confined execution policy.
   * @param signal - cancellation of confinement preparation.
   * @returns the provider's exact argv and settlement-classification facts.
   */
  private confine(spec: ShellExecSpec, policy: SandboxPolicy, signal?: AbortSignal): Promise<ConfinedArgv> {
    return this.ctx.sandbox.confine(this.argv(spec), policy, signal)
  }
}
/* jscpd:ignore-end */

export default SandboxPwshExecutor
