/** Node coding-mode execution with configurable per-call processes or retained in-memory REPL state. */
import { AsyncLocalStorage } from 'node:async_hooks'
import { stripTypeScriptTypes } from 'node:module'
import { isAbsolute } from 'node:path'
import { Context } from '@qilin-agent/kylin'
import { CodingRuntime } from '@qilin-agent/coding-runtime'
import type { CodingBindingNamespace, CodingJsonValue, CodingProgramFormat, CodingRunFailure, CodingRunRequest, CodingRunResult, CodingRunSandbox, CodingRunSpec } from '@qilin-agent/coding-runtime'
import { clampTimeout } from '@qilin-agent/timeout'
import { SandboxUnavailableError, classifyRunnerFailure, isRunnerSpawnFailure } from '@qilin-agent/sandbox'
import type { ConfinedArgv, SandboxExecutionPolicy, SandboxMode } from '@qilin-agent/sandbox'
import type { SubprocessHandle, SubprocessOutcome } from '@qilin-agent/subprocess'
import type {} from '@qilin-agent/sandbox-policy'
import type {} from '@qilin-agent/fs'
import { replyToBinding, validateBindings } from './bindings.ts'
import { JsonChannel } from './channel.ts'
import { bootstrapArgs, resolveLaunch } from './launch.ts'
import { NodeConfig, resolveReplScoped, validateConfig } from './config.ts'
import { PolicyProcesses } from './policy-processes.ts'
import { InMemoryExecution } from './persistent.ts'
import type { Config, ResolvedConfig } from './config.ts'
export type { Config } from './config.ts'
export type { LaunchConfig } from './launch.ts'
import { OutputLedger } from './output-ledger.ts'
import { terminateProcess } from './output-stream.ts'
import { STARTUP_ENVIRONMENT_NAMES } from './environment.ts'
import { decodePtcJsonWire } from './json-wire.ts'
import type { ProgramBootData } from './protocol.ts'

interface LiveRun { controller: AbortController; finished: Promise<void> }
const STRIP_PREFIX = 'async function __qilin_program__() {\n'
const STRIP_SUFFIX = '\n}'

const RETAINED_STATE_INSTRUCTIONS = 'Timeout and cancellation results say whether retained variables were preserved or cleared. Restart, sandbox changes, or process failure clears them. Recreate missing variables and resources; conversation history does not restore state. Earlier mutations and tool effects are not rolled back. Approved sandbox escalations use a fresh environment and discard its variables afterward. Do not redeclare existing let, const, or class names; reuse mutable bindings or choose new names. Await tools and cleanup before the program ends; unfinished tools reject. After completion, timeout, or cancellation, new tool calls are rejected and captured output is discarded; background work may still change state. Await child-process completion before the program ends; raw output belongs to the active evaluation.'

function instructionsFor(config: ResolvedConfig): string {
  const outputInstructions = 'Use inspect(...values) to display output. Do not use console.'
    + ' Use the raw form of a template literal only for short text whose backslashes must stay exactly as written, such as a regular expression;'
    + ' write other text, in particular file contents and commands, as ordinary strings.'
    + ' Write file contents as an array of quoted strings, one line each, joined with newlines; never as one template literal.'
  const disable = config.disableNodeApi
  switch (config.executionMode) {
    case 'per-call': return 'The program is the body of an async TypeScript function; only erasable syntax is accepted, with no enum or namespaces. Type annotations are advisory. Top-level await and return are supported. ' + outputInstructions + ' Each call runs in a fresh Node process. Node APIs are available through await import(...). Relative paths use the supplied working directory; process.env starts empty. Direct filesystem access follows this execution\'s sandbox policy.'
    case 'persistent-in-memory': {
      if (config.replScoped) {
        const environmentGuidance = disable
          ? 'Module loading (import, require, and module), WebAssembly, Web/network APIs (including fetch), and Node APIs (including process and Buffer) are unavailable.'
          : 'Use await import(...) for modules; require and module are unavailable. Relative import specifiers resolve from the working directory of this environment\'s first program, while process.cwd() and relative file paths follow each program\'s working directory. Direct filesystem access follows the environment\'s launch-time sandbox policy; process.env starts empty.'
        return 'The program contains TypeScript REPL statements; only erasable syntax is accepted, with no enum or namespaces. Type annotations are advisory. Top-level declarations and await are supported; top-level return is not supported. ' + outputInstructions + ' The program runs in strict mode: assigning an undeclared name throws, so use globalThis for intentional globals; eval and new Function are unavailable. Variables, functions, and imported modules remain in memory for this Agent across calls. Each call runs one program in its own top-level scope. Its top-level let, const, var, class, and function declarations, and the names it received from earlier programs, are copied into the top-level scope of later programs: later programs receive copies of these variables, not references to them, so an object they hold is still shared. In one program, either use a copied name or declare it again; do not declare a name and also use its copied value. Assigning to a copied name, even one declared with const, changes only this program\'s copy, which later programs receive. Do not declare var inside blocks; a block-level var changes which value later programs copy. Functions and still-running code from earlier programs keep the values they captured, and assignments they make later are not copied; keep shared mutable state in objects. If a program fails before a declaration of an existing name finishes, later programs keep that name\'s earlier value. ' + environmentGuidance + ' ' + RETAINED_STATE_INSTRUCTIONS
      }
      const environmentGuidance = disable
        ? 'Module loading (import, require, and module), Web/network APIs (including fetch), and Node APIs (including process and Buffer) are unavailable. '
        : 'Use await import(...) for modules. Direct filesystem access follows the environment\'s launch-time sandbox policy; process.env starts empty. '
      return 'The program contains TypeScript REPL statements; only erasable syntax is accepted, with no enum or namespaces. Type annotations are advisory. Top-level declarations and await are supported; top-level return is not supported. ' + outputInstructions + ' Variables, functions, and imported modules remain in memory for this Agent across calls. ' + environmentGuidance + RETAINED_STATE_INSTRUCTIONS
    }
    case 'vm-script': {
      let lifetime = 'Each call runs in a fresh Node process.'
      if (config.scriptPersistence) lifetime = 'Variables, functions, and imported modules remain in memory for this Agent across calls.'
      else if (disable) lifetime = 'Each call runs in a fresh JavaScript environment.'
      let environmentGuidance: string
      if (disable) {
        environmentGuidance = 'Module loading (import, require, and module), eval, new Function, WebAssembly, Web/network APIs (including fetch), and Node APIs (including process and Buffer) are unavailable.'
      } else {
        const sandboxScope = config.scriptPersistence
          ? 'Direct filesystem access follows the environment\'s launch-time sandbox policy; process.env starts empty.'
          : 'Direct filesystem access follows this execution\'s sandbox policy; process.env starts empty.'
        environmentGuidance = 'Use await import(...) for modules. Relative paths use the supplied working directory. ' + sandboxScope
      }
      const recovery = config.scriptPersistence
        ? ' ' + RETAINED_STATE_INSTRUCTIONS + ' If a native top-level let, const, or class initializer throws, its name may remain permanently uninitialized; use a new name or restart the environment.'
        : ''
      return 'The program contains TypeScript script statements; only erasable syntax is accepted, with no enum or namespaces. Type annotations are advisory. Top-level declarations and await are supported; top-level return is not supported. ' + outputInstructions + ' The final expression is awaited if it is a Promise. ' + lifetime + ' ' + environmentGuidance + ' Await asynchronous work: uncaught async errors fail the call. Values from bindings and imports can belong to another realm; use Array.isArray for arrays and the supplied binding error classes for failures, because instanceof Array or Error may be false.' + recovery
    }
  }
}

function messageOf(error: unknown): string { return error instanceof Error ? error.message : String(error) }
/** A worker that never reached its bootstrap did not exit after running; say so. */
function launchFailureMessage(error: unknown): string { return `Node worker did not start: ${messageOf(error)}` }
function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) }

/** Node execution under file policy, with optional owner-scoped retained memory. */
export class NodePtcRuntime extends CodingRuntime {
  static inject = ['fs', 'subprocess', 'sandbox', 'sandboxPolicy']
  static Config = NodeConfig
  readonly language = 'typescript'
  readonly isolation = 'process'
  private readonly inMemory?: InMemoryExecution
  private readonly processes: PolicyProcesses
  private readonly format: CodingProgramFormat
  private readonly instructions: string

  override get programFormat(): CodingProgramFormat { return this.format }
  override get executionInstructions(): string { return this.instructions }
  override get retainsState(): boolean { return this.config.executionMode !== 'per-call' }
  private readonly config: ResolvedConfig
  private readonly live = new Set<LiveRun>()
  private disposed = false

  constructor(ctx: Context, config: Config) {
    super(ctx)
    const resolved = { ...config, launch: resolveLaunch(config.launch), replScoped: resolveReplScoped(config) }
    this.config = resolved as ResolvedConfig
    validateConfig(this.config)
    this.format = this.config.executionMode === 'vm-script' ? 'script'
      : this.config.executionMode === 'persistent-in-memory' ? (this.config.replScoped ? 'scoped-repl' : 'repl')
        : 'function-body'
    this.instructions = instructionsFor(this.config)
    this.processes = new PolicyProcesses(ctx)
    if (this.config.executionMode !== 'per-call') {
      this.inMemory = new InMemoryExecution(ctx, this.config, this.processes)
    }
    ctx.effect(() => async () => {
      this.disposed = true
      const active = [...this.live]
      for (const run of active) run.controller.abort('runtime disposed')
      await Promise.all(active.map(run => run.finished))
    }, 'Node coding-runtime cleanup')
  }

  override get sandboxMode(): SandboxMode | undefined { return this.ctx.sandboxPolicy.defaultMode }

  override release(owner: object): Promise<void> {
    return this.inMemory ? this.inMemory.release(owner) : super.release(owner)
  }

  override get timeout(): { defaultMs: number; maxMs: number } {
    return { defaultMs: Math.min(this.config.timeoutMs, this.config.maxTimeoutMs), maxMs: this.config.maxTimeoutMs }
  }

  /**
   * Resolve directory, deadline and file policy for the selected execution mode.
   * @param request - Program, bindings, optional cwd/deadline, and resolved authority.
   * @returns Complete execution inputs with a capped numeric budget or an explicit null deadline.
   */
  resolve(request: CodingRunRequest): CodingRunSpec {
    if (this.inMemory) return this.inMemory.resolve(request)
    if (this.disposed) throw new Error('coding-runtime-node: resolve after disposal')
    const sandboxPolicy = request.sandboxPolicy ?? this.ctx.sandboxPolicy.resolve()
    const cwd = request.cwd ?? sandboxPolicy.workspaceRoot
    if (!isAbsolute(cwd)) throw new Error('coding-runtime-node: cwd must be absolute')
    return {
      ...request,
      cwd,
      timeoutMs: request.timeoutMs === null ? null : clampTimeout(request.timeoutMs, this.config.timeoutMs, this.config.maxTimeoutMs, 'coding-runtime-node: timeoutMs'),
      sandboxPolicy,
    }
  }

  /**
   * Run a resolved program under the configured execution mode.
   * Session mode changes cancel admitted calls before process launch as well as active programs.
   * @param spec - Inputs returned by resolve for the configured mode.
   * @returns Logs, JSON completion or failure; retained processes remain until release or invalidation.
   */
  async run(spec: CodingRunSpec): Promise<CodingRunResult> {
    if (this.disposed) throw new Error('coding-runtime-node: run after disposal')
    const controller = new AbortController()
    const completion = Promise.withResolvers<void>()
    const unregister = spec.sandboxPolicy === undefined ? undefined : this.processes.register(spec.sandboxPolicy, async () => {
      controller.abort(new Error('sandbox mode changed'))
      await completion.promise
    })
    const live = { controller, finished: completion.promise }
    this.live.add(live)
    try {
      await this.processes.wait(spec.sandboxPolicy?.sessionId)
      if (this.inMemory) {
        const signal = spec.signal === undefined ? controller.signal : AbortSignal.any([spec.signal, controller.signal])
        return await this.inMemory.run({ ...spec, signal })
      }
      if (spec.sandboxPolicy === undefined) throw new Error('coding-runtime-node: run requires a resolved sandbox policy')
      if (!isAbsolute(spec.cwd) || (spec.timeoutMs !== null && (!Number.isFinite(spec.timeoutMs) || spec.timeoutMs <= 0 || spec.timeoutMs > this.config.maxTimeoutMs))) throw new Error('coding-runtime-node: run requires resolved cwd and timeout')
      const bindings = validateBindings(spec, 'function-body')
      return await this.execute(spec, spec.sandboxPolicy, bindings, controller)
    } finally {
      unregister?.()
      this.live.delete(live)
      completion.resolve()
    }
  }

  private async execute(
    spec: CodingRunSpec,
    policy: SandboxExecutionPolicy,
    bindings: Map<string, CodingBindingNamespace>,
    controller: AbortController,
  ): Promise<CodingRunResult> {
    const replyBinding = AsyncLocalStorage.bind(replyToBinding)
    const bindingController = new AbortController()
    const output = new OutputLedger(this.config.maxOutputBytes)
    const logs: string[] = []
    const sandbox: CodingRunSandbox = { mode: policy.mode, denied: false }
    const result = Promise.withResolvers<CodingRunResult>()
    const signal = spec.signal === undefined ? controller.signal : AbortSignal.any([spec.signal, controller.signal])
    let handle: SubprocessHandle | undefined
    let channel: JsonChannel | undefined
    let confined: ConfinedArgv | undefined
    let settled = false
    let timedOut = false
    let outputOverflow = false
    let overflowResult: CodingRunResult | undefined
    let stderr = ''
    let parsing = true
    const wallTimer = spec.timeoutMs === null ? undefined
      : setTimeout(() => { timedOut = true; controller.abort('execution deadline reached') }, spec.timeoutMs)
    let stopping: Promise<boolean> | undefined
    const stop = (): Promise<boolean> => {
      if (stopping !== undefined) return stopping
      const cleanup = handle === undefined ? Promise.resolve(true) : terminateProcess(handle, this.config.graceMs)
      stopping = cleanup.then((drained) => { unregister(); return drained }, (error: unknown) => {
        stopping = undefined
        throw error
      })
      return stopping
    }
    const finish = (failure?: CodingRunFailure, value?: CodingJsonValue): void => {
      if (settled) return
      settled = true
      bindingController.abort(new Error(failure?.message ?? 'evaluation settled'))
      clearTimeout(wallTimer)
      signal.removeEventListener('abort', onAbort)
      channel?.close()
      void (async () => {
        try {
          const drained = await stop()
          if (!drained && failure === undefined) {
            failure = { kind: 'worker-exit', message: 'Node process output did not close cleanly' }
          }
        } catch (error: unknown) {
          failure = { kind: 'worker-exit', message: `managed process cleanup failed: ${messageOf(error)}` }
        }
        const outcome = outputOverflow ? overflowResult ?? output.limit(logs)
          : failure === undefined ? output.success(logs, value) : output.failure(logs, failure)
        result.resolve({ ...outcome, sandbox: { ...sandbox } })
      })()
    }
    const onAbort = (): void => {
      finish(timedOut
        ? { kind: 'timeout', message: `execution deadline reached (${spec.timeoutMs}ms)` }
        : { kind: 'abort', message: messageOf(signal.reason) })
    }
    const unregister = this.processes.register(policy, async () => {
      controller.abort(new Error('sandbox mode changed'))
      await stop()
    })
    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) onAbort()
    try {
      // Abort callbacks can settle execution before or during an awaited operation.
      // oxlint-disable-next-line typescript/no-unnecessary-condition
      if (settled) return await result.promise
      const stripped = stripTypeScriptTypes(STRIP_PREFIX + spec.program + STRIP_SUFFIX)
      parsing = false
      const data: ProgramBootData = {
        code: stripped.slice(STRIP_PREFIX.length, stripped.length - STRIP_SUFFIX.length),
        namespaces: [...bindings.values()].map(binding => ({
          global: binding.global,
          names: Object.keys(binding.functions),
          ...binding.errorClass ? { errorClass: binding.errorClass } : {},
        })),
        maxOutputBytes: this.config.maxOutputBytes,
        ...spec.discardCompletion === true ? { discardCompletion: true } : {},
      }
      const executable = await this.ctx.subprocess.resolveExecutable(this.config.launch.executable, undefined, signal)
      // Abort callbacks can settle execution before or during an awaited operation.
      // oxlint-disable-next-line typescript/no-unnecessary-condition
      if (settled) return await result.promise
      const packaged = this.config.launch.kind === 'embedded'
      const heapFlag = `--max-old-space-size=${this.config.maxOldGenerationSizeMb}`
      const argv = [executable, ...packaged ? [] : [heapFlag],
        ...bootstrapArgs(this.ctx.fs, this.config.launch, this.config.maxMessageBytes)]
      confined = policy.mode === 'danger-full-access' ? undefined : await this.ctx.sandbox.confine(argv, { ...policy, mode: policy.mode }, signal)
      // oxlint-disable-next-line typescript/no-unnecessary-condition -- Cancellation can settle during awaited confinement.
      if (settled) return await result.promise
      if (confined !== undefined) sandbox.enforcement = confined.enforcement
      // Electron needs its Node-mode selector until bootstrap; the child then removes it with other ambient values.
      const env: NodeJS.ProcessEnv = Object.fromEntries(Object.keys(process.env)
        .filter(key => !STARTUP_ENVIRONMENT_NAMES.has(key.toUpperCase()) && key.toUpperCase() !== 'ELECTRON_RUN_AS_NODE')
        .map(key => [key, undefined]))
      if (packaged) {
        env.QILIN_coding_RUNTIME_NODE = '1'
        env.NODE_OPTIONS = heapFlag
      }
      handle = this.ctx.subprocess.spawn({ argv: confined?.argv ?? argv, cwd: spec.cwd, env, stdio: { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', control: 'pipe' }, graceMs: this.config.graceMs, signal })
      const launched = handle
      if (launched.control === undefined || launched.stdout === undefined || launched.stderr === undefined) {
        throw new Error('subprocess provider did not supply the requested control and output pipes')
      }
      const admit = (text: string): void => {
        if (outputOverflow) return
        if (!output.admit(text, logs)) {
          outputOverflow = true
          overflowResult = output.limit([...logs, text])
          finish({ kind: 'output-limit', message: `outer output exceeded ${this.config.maxOutputBytes} bytes` })
        }
      }
      const stdoutDecoder = new TextDecoder('utf-8', { ignoreBOM: true })
      const stderrDecoder = new TextDecoder('utf-8', { ignoreBOM: true })
      handle.stdout?.on('data', (chunk: Buffer) => {
        const text = stdoutDecoder.decode(chunk, { stream: true })
        if (text.length > 0) admit(text)
      })
      handle.stdout?.on('end', () => {
        const text = stdoutDecoder.decode()
        if (text.length > 0) admit(text)
      })
      handle.stdout?.on('error', (error: Error) => { finish({ kind: 'worker-exit', message: messageOf(error) }) })
      handle.stderr?.on('data', (chunk: Buffer) => {
        const text = stderrDecoder.decode(chunk, { stream: true })
        stderr = (stderr + text).slice(-this.config.maxOutputBytes)
        if (text.length > 0) admit(text)
      })
      handle.stderr?.on('end', () => {
        const text = stderrDecoder.decode()
        if (text.length > 0) admit(text)
      })
      handle.stderr?.on('error', (error: Error) => { finish({ kind: 'worker-exit', message: messageOf(error) }) })
      let ready = false
      let nextId = 1
      let pending = 0
      let pendingBytes = 0
      const protocolFailure = (message: string): void => { finish({ kind: 'protocol', message }) }
      const processFinished = (outcome: SubprocessOutcome): void => {
        if (settled) return
        finish((confined !== undefined && classifyRunnerFailure(outcome.exitCode, stderr, confined.runnerFailureRules) !== undefined)
          ? { kind: 'sandbox-unavailable', message: stderr }
          : { kind: 'worker-exit', message: `Node process exited before completing (${String(outcome.exitCode)})${stderr ? `: ${stderr}` : ''}` })
      }
      const transport: JsonChannel = new JsonChannel(launched.control, this.config.maxMessageBytes, (raw, bytes) => {
        if (!record(raw)) { protocolFailure('invalid control frame'); return }
        if (!ready) {
          if (raw.type !== 'ready') { protocolFailure('program frame arrived before bootstrap readiness'); return }
          ready = true
          void transport.send({ type: 'boot', data }).catch((error: unknown) => { protocolFailure(messageOf(error)) })
          return
        }
        switch (raw.type) {
          case 'log':
            if (typeof raw.text !== 'string') { protocolFailure('invalid log frame'); return }
            admit(raw.text)
            return
          case 'output-limit': outputOverflow = true; finish(); return
          case 'done': {
            if (raw.error !== undefined) {
              if (!record(raw.error) || typeof raw.error.message !== 'string' || (raw.error.kind !== 'exception' && raw.error.kind !== 'invalid-output' && raw.error.kind !== 'output-limit')) { protocolFailure('invalid terminal error'); return }
              const failure = { kind: raw.error.kind, message: raw.error.message } as CodingRunFailure
              if (confined !== undefined) {
                sandbox.denied = confined.denialSignatures.some(signature =>
                  failure.message.toLowerCase().includes(signature.toLowerCase()))
              }
              if (failure.kind === 'output-limit') outputOverflow = true
              finish(failure)
              return
            }
            const value = raw.value === undefined || spec.discardCompletion === true
              ? undefined : decodePtcJsonWire(raw.value)
            if (spec.discardCompletion !== true && raw.value !== undefined && value === undefined) {
              finish({ kind: 'invalid-output', message: 'program completion must be lossless JSON' })
            } else finish(undefined, value)
            return
          }
          case 'call': {
            if (!Number.isSafeInteger(raw.id) || raw.id !== nextId || typeof raw.global !== 'string' || typeof raw.name !== 'string') { protocolFailure('invalid binding call identity'); return }
            nextId += 1
            const functions = bindings.get(raw.global)?.functions
            const fn = functions !== undefined && Object.hasOwn(functions, raw.name) ? functions[raw.name] : undefined
            if (typeof fn !== 'function') { protocolFailure('program requested an undeclared binding'); return }
            const args = decodePtcJsonWire(raw.args)
            if (args === undefined) { protocolFailure('binding arguments must be lossless JSON'); return }
            if (++pending > this.config.maxPendingCalls || (pendingBytes += bytes) > this.config.maxMessageBytes) { protocolFailure('pending binding calls exceed configured limits'); return }
            const id = raw.id
            void (async () => {
              const reply = await replyBinding(id, fn, args, bindingController.signal).finally(() => {
                pending -= 1
                pendingBytes -= bytes
              })
              if (!settled) await transport.send(reply)
            })().catch((error: unknown) => { protocolFailure(messageOf(error)) })
            return
          }
          default: protocolFailure('unknown control message')
        }
      }, (error, kind) => {
        if (kind === 'protocol') protocolFailure(messageOf(error))
        else if (ready) finish({ kind: 'worker-exit', message: messageOf(error) })
        else void launched.done.then(processFinished, (failure: unknown) => { finish({ kind: 'worker-exit', message: messageOf(failure) }) })
      })
      channel = transport
      void launched.done.then((outcome) => {
        // Allow queued control-frame callbacks to run before classifying a command exit.
        setImmediate(() => { processFinished(outcome) })
      }, (error: unknown) => {
        const sandboxFailure = confined !== undefined && isRunnerSpawnFailure(error, confined.argv[0], spec.cwd)
        finish({ kind: sandboxFailure ? 'sandbox-unavailable' : 'worker-exit', message: messageOf(error) })
      })
    } catch (error: unknown) {
      const kind = error instanceof SandboxUnavailableError ? 'sandbox-unavailable' : parsing ? 'exception' : 'worker-exit'
      finish({ kind, message: kind === 'worker-exit' ? launchFailureMessage(error) : messageOf(error) })
    }
    return await result.promise
  }
}

export default NodePtcRuntime
