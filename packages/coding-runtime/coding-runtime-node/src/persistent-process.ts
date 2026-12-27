/** In-memory Node execution with per-evaluation bindings and output attribution. */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Duplex } from 'node:stream'
import type { CodingProgramFormat } from '@qilin-agent/coding-runtime'
import { JsonChannel } from './channel.ts'
import { captureStreamWrites, LogBuffer, makeConsoleShim, makeBindingErrorClass, makeInspect, makeNamespaces, prepareCompletion, prepareException, wireReplies } from './bootstrap.ts'
import type { BindingErrorConstructor, BindingInspection, PendingCall, PatchableStream } from './bootstrap.ts'
import type { DoneMessage, ProgramBootData, ProgramToHost, ReplyMessage } from './protocol.ts'
import { truncateJsonStringBytes } from './output-json.ts'
import { clearProgramEnvironment, filterRuntimeWarnings } from './environment.ts'
import { createProgramEvaluator } from './evaluators/index.ts'
import type { ProgramEvaluator } from './evaluators/types.ts'

/** Process state owned by the REPL child; tests supply instance-local streams and environment. */
export interface PersistentProcess {
  env: NodeJS.ProcessEnv
  stdout: PatchableStream
  stderr: PatchableStream
  chdir(directory: string): void
  /** Native warning emitter; the child drops warnings from its own experimental features. */
  emitWarning?: typeof process.emitWarning
  /** Process-level asynchronous error events observed by the child loop. */
  on?(event: 'unhandledRejection' | 'uncaughtException', listener: (error: unknown) => void): void
  off?(event: 'unhandledRejection' | 'uncaughtException', listener: (error: unknown) => void): void
}

interface Evaluation {
  id: number
  logs: LogBuffer
  maxOutputBytes: number
  active: boolean
  controller: AbortController
  finish(result: Omit<DoneMessage, 'type'>): void
}

/**
 * Serve sequential evaluations until the owning host closes the control channel.
 * @param stream - Inherited private control endpoint.
 * @param maxMessageBytes - Maximum control frame and queued output bytes.
 * @param processState - Child environment, output and directory control.
 * @returns After the channel closes and the evaluator releases its resources.
 */
export async function runPersistentMain(stream: Duplex, maxMessageBytes: number, processState: PersistentProcess): Promise<void> {
  if (!Number.isSafeInteger(maxMessageBytes) || maxMessageBytes <= 0 || maxMessageBytes > 0xffff_ffff) throw new Error('invalid control message limit')
  clearProgramEnvironment(processState)
  filterRuntimeWarnings(processState)
  const context = new AsyncLocalStorage<Evaluation>()
  const closed = Promise.withResolvers<void>()
  const pending = new Map<number, PendingCall>()
  const inspections = new WeakMap<object, BindingInspection>()
  const nextId = { value: 1 }
  const errors = new Map<string, { name: string; memberNameProperty: string; constructor: BindingErrorConstructor }>()
  const errorLookup = { get: (name: string) => errors.get(name)?.constructor }
  const replies: Array<(message: ReplyMessage) => void> = []
  let evaluator: ProgramEvaluator | undefined
  let evaluatorFormat: CodingProgramFormat | undefined
  let globalsInitialized = false
  let current: Evaluation | undefined
  const pendingAsyncErrors: string[] = []
  let pendingAsyncBytes = 0
  const maxPendingAsyncBytes = Math.min(maxMessageBytes, 4096)
  const formatAsyncError = (error: unknown): string => {
    try {
      const detail = error instanceof Error ? error.stack ?? error.message : error
      return typeof detail === 'string' ? detail : String(detail)
    } catch (_failure: unknown) {
      return 'program threw an unrenderable value'
    }
  }
  const recordIdleAsyncError = (error: unknown): void => {
    const budget = maxPendingAsyncBytes - pendingAsyncBytes - 256
    if (budget <= 0) return
    const message = truncateJsonStringBytes(formatAsyncError(error), budget)
    const line = `[background async error] ${message}\n`
    pendingAsyncErrors.push(line)
    pendingAsyncBytes += Buffer.byteLength(JSON.stringify(line))
  }
  const reportError = (error: unknown): void => {
    const active = context.getStore()
    if (active !== undefined) {
      if (active.active) active.finish(prepareException(error, active.logs.remainingOutputBytes(), active.maxOutputBytes))
      else recordIdleAsyncError(error)
      return
    }
    if (current?.active) current.finish(prepareException(error, current.logs.remainingOutputBytes(), current.maxOutputBytes))
    else recordIdleAsyncError(error)
  }
  processState.on?.('unhandledRejection', reportError)
  processState.on?.('uncaughtException', reportError)
  const send = (id: number, payload: ProgramToHost): void => {
    void channel.send({ id, payload }).catch(() => { channel.close(); closed.resolve() })
  }
  const port = {
    postMessage(payload: ProgramToHost): void {
      const evaluation = context.getStore()
      if (!evaluation?.active) throw new Error('coding evaluation has ended; call this function from a new run_code evaluation')
      send(evaluation.id, payload)
    },
    on(_event: 'message', listener: (message: ReplyMessage) => void): void { replies.push(listener) },
  }
  wireReplies(port, pending, inspections)
  const logSink = {
    /* v8 ignore next -- detached host calls have no evaluation context; program callbacks keep theirs. */
    get overflowed(): boolean { return context.getStore()?.logs.overflowed ?? true },
    push(text: string): void {
      const evaluation = context.getStore()
      if (evaluation?.active) evaluation.logs.push(text)
    },
  }
  const channel = new JsonChannel(stream, maxMessageBytes, (raw) => {
    // The host owns these frames. Model-written traffic is validated on the host.
    const message = raw as { type: 'run'; id: number; cwd: string; data: ProgramBootData } | ReplyMessage
    if (message.type === 'reply') {
      for (const listener of replies) listener(message)
      return
    }
    if (current?.active) { channel.close(); closed.resolve(); return }
    const { id, data } = message
    const logs = new LogBuffer(data.maxOutputBytes, (text) => { send(id, { type: 'log', text }) }, () => { send(id, { type: 'output-limit' }) })
    const evaluation: Evaluation = {
      id, logs, maxOutputBytes: data.maxOutputBytes, active: true, controller: new AbortController(),
      finish(result) {
        /* v8 ignore next -- callers check activity before finishing; this guards duplicate host error callbacks. */
        if (!evaluation.active) return
        evaluation.active = false
        evaluation.controller.abort(new Error('coding evaluation ended'))
        for (const call of pending.values()) call.reject(new Error('coding evaluation ended before the binding completed'))
        pending.clear()
        send(id, { type: 'done', ...result })
      },
    }
    current = evaluation
    context.run(evaluation, () => {
      try {
        processState.chdir(message.cwd)
        const format = data.programFormat ?? 'repl'
        if (evaluator === undefined) {
          evaluator = createProgramEvaluator(format, reportError, undefined, data.disableNodeApi === true)
          evaluatorFormat = format
        } else if (evaluatorFormat !== format) {
          throw new Error(`coding process evaluator cannot switch from ${String(evaluatorFormat)} to ${format}`)
        }
        if (!globalsInitialized) {
          if (data.disableNodeApi !== true) {
            Object.defineProperty(evaluator.globals, 'process', { configurable: true, enumerable: true, writable: true, value: processState })
          }
          Object.defineProperty(evaluator.globals, 'inspect', { configurable: true, enumerable: true, value: makeInspect(logSink, inspections) })
          Object.defineProperty(evaluator.globals, 'console', { configurable: true, enumerable: true, writable: true, value: makeConsoleShim(logSink) })
          globalsInitialized = true
        }
        for (const line of pendingAsyncErrors.splice(0)) logs.push(line)
        pendingAsyncBytes = 0
        for (const namespace of data.namespaces) {
          const descriptor = namespace.errorClass
          if (!descriptor) { errors.delete(namespace.global); continue }
          const previous = errors.get(namespace.global)
          if (previous?.name === descriptor.name && previous.memberNameProperty === descriptor.memberNameProperty) continue
          const constructor = makeBindingErrorClass(descriptor)
          errors.set(namespace.global, { name: descriptor.name, memberNameProperty: descriptor.memberNameProperty, constructor })
        }
        const namespaces = makeNamespaces(data, port, pending, nextId, errorLookup)
        for (const [index, namespace] of data.namespaces.entries()) {
          Object.defineProperty(evaluator.globals, namespace.global, { configurable: true, enumerable: true, value: namespaces[index] })
          if (namespace.errorClass) {
            Object.defineProperty(evaluator.globals, namespace.errorClass.name, {
              configurable: true, enumerable: true, value: errorLookup.get(namespace.global),
            })
          }
        }
        evaluator.evaluate(data.code, (result) => {
          if (!evaluation.active) return
          evaluation.finish(result.ok
            ? data.discardCompletion === true ? {} : prepareCompletion(result.value, logs.remainingOutputBytes(), data.maxOutputBytes)
            : prepareException(result.error, logs.remainingOutputBytes(), data.maxOutputBytes))
        })
      } catch (error: unknown) {
        evaluation.finish(prepareException(error, logs.remainingOutputBytes(), data.maxOutputBytes))
      }
    })
  }, () => { channel.close(); closed.resolve() })
  stream.once('close', () => { closed.resolve() })
  captureStreamWrites(logSink, processState.stdout)
  captureStreamWrites(logSink, processState.stderr)
  try {
    await channel.send({ type: 'ready' })
    await closed.promise
  } finally {
    processState.off?.('unhandledRejection', reportError)
    processState.off?.('uncaughtException', reportError)
    if (current) current.active = false
    evaluator?.close()
    channel.close()
    context.disable()
  }
}
