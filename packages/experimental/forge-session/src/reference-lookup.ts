/** Resolve unqualified CLI references in the shell execution world and persist only confirmed URLs. */

import type { Context } from '@qilin-agent/kylin'
import type { Session } from '@qilin-agent/session'
import type { ToolExecution, ToolExecutionResult, ToolExecutionToken } from '@qilin-agent/tools'
import type {} from '@qilin-agent/shell'
import type {} from '@qilin-agent/shell-env'
import type {} from '@qilin-agent/sandbox-policy'
import { isAbsolute, sep } from 'node:path'
import { z } from 'zod'
import type { CommandRules } from './commands.ts'
import { extractTextContent } from './text-content.ts'
import type { QilinEnvironment } from '@qilin-agent/shell'

const completedShell = z.object({
  kind: z.literal('foreground'),
  exitCode: z.literal(0),
  signal: z.null(),
  timedOut: z.literal(false),
  aborted: z.literal(false),
})
const shellArguments = z.object({ command: z.string(), workdir: z.string().optional() })

/**
 * Directory of one lookup: the Bash call's own `workdir`, resolved against the
 * Session workspace exactly as the Bash tool resolves it.
 * @param modelWorkdir - `workdir` the model supplied with the call, if any.
 * @param sessionCwd - the Session workspace root, when known.
 * @returns the absolute directory, or undefined when neither is known.
 */
function lookupWorkdir(modelWorkdir: string | undefined, sessionCwd: string | undefined): string | undefined {
  if (modelWorkdir === undefined) return sessionCwd
  if (sessionCwd === undefined || isAbsolute(modelWorkdir)) return modelWorkdir
  return `${sessionCwd}${sep}${modelWorkdir}`
}

/** One read-only lookup for a completed call that named a reference. */
interface Lookup {
  readonly qilinEnv: QilinEnvironment
  /** Session the lookup binds into. */
  readonly session: Session
  readonly command: string
  readonly workdir: string | undefined
  /** Rule set the call was read with, which also reads the lookup's output. */
  readonly rules: CommandRules
  /** Id of the rule whose lookup runs. */
  readonly rule: string
}

/**
 * Observe completed foreground Bash calls while tools and shell services exist.
 * Queries use the same shell service, managed environment, and standing
 * policy as the call, in the call's own directory. A call inside a program,
 * which carries a `parent` token, queues its query until the root call that
 * encloses it settles, so the query runs under that root call's cancellation
 * after the program's dispatch events are logged. Failed lookups
 * leave bindings unchanged and log a warning. Cancellation leaves bindings
 * unchanged; disposal aborts and awaits all queries. Replay performs no lookup.
 * @param ctx - owning plugin context.
 * @param timeoutMs - shell deadline for one read-only lookup.
 * @param rules - the current compiled command rules.
 * @param record - persists a confirmed URL without restoring dismissed bindings.
 */
export function observeReferences(
  ctx: Context,
  timeoutMs: number,
  rules: () => CommandRules,
  record: (session: Session, url: string) => void,
): void {
  ctx.inject(['tools', 'shell', 'shellEnv'], (scope) => {
    const lifetime = new AbortController()
    const tasks = new Set<Promise<void>>()
    scope.effect(() => async () => {
      lifetime.abort()
      await Promise.allSettled(tasks)
    }, 'forge-session: stop reference lookups')
    /**
     * Lookups of settled program calls, keyed by the token of the call that
     * encloses them. The tools pipeline publishes `tools/result` for every
     * execution it completes, error and cancellation included, so an enclosing
     * call takes its entries when it settles; scope disposal drops the rest.
     */
    const queued = new Map<ToolExecutionToken, Lookup[]>()
    scope.on('tools/result', (exec, result) => {
      const lookups = [...queued.get(exec.token) ?? [], ...prepare(exec, result)]
      queued.delete(exec.token)
      for (const lookup of lookups) {
        if (exec.parent !== undefined) {
          queued.set(exec.parent, [...queued.get(exec.parent) ?? [], lookup])
          continue
        }
        const task = resolve(lookup, AbortSignal.any([lifetime.signal, exec.signal])).catch((error: unknown) => {
          if (lifetime.signal.aborted || exec.signal.aborted) return
          scope.logger.warn(`forge-session: change request reference lookup failed; use a full change request URL to bind it: ${error instanceof Error ? error.message : String(error)}`)
        })
        tasks.add(task)
        void task.then(() => tasks.delete(task))
      }
    })

    /**
     * List the lookups one settled call needs, in command order: none unless
     * it is a completed foreground Bash call of an Agent whose output prints
     * no URL of its own change request.
     */
    function prepare(exec: Readonly<ToolExecution>, result: Readonly<ToolExecutionResult>): Lookup[] {
      const agent = exec.agent
      if (exec.name !== 'bash' || agent === undefined || result.isError) return []
      const argumentsResult = shellArguments.safeParse(exec.arguments)
      const shell = completedShell.safeParse(result.value)
      if (!argumentsResult.success || !shell.success) return []
      const printed = extractTextContent(result.content, { separator: '\n' })
      const current = rules()
      const { command } = argumentsResult.data
      const evidence = current.evidence(command)
      if (evidence === undefined || current.printed(printed, evidence).length > 0) return []
      const workdir = lookupWorkdir(
        argumentsResult.data.workdir,
        scope.get('sandboxPolicy')?.resolve({ session: agent.session }).workspaceRoot ?? agent.session.header.cwd,
      )
      return current.named(command).flatMap(entry => entry.lookup === null
        ? []
        : [{
          qilinEnv: scope.shellEnv.collect(exec), session: agent.session, command: entry.lookup,
          workdir, rules: current, rule: entry.rule,
        }])
    }

    /** Run one lookup; a failed lookup rejects and its caller logs without binding. */
    async function resolve(lookup: Lookup, signal: AbortSignal): Promise<void> {
      signal.throwIfAborted()
      const sandboxPolicy = scope.get('sandboxPolicy')?.resolve({ session: lookup.session })
      const spec = scope.shell.resolve({
        command: lookup.command,
        ...lookup.workdir === undefined ? {} : { workdir: lookup.workdir },
        timeoutMs,
        signal,
        qilinEnv: lookup.qilinEnv,
        sandboxPolicy,
      })
      const output = await scope.shell.run(spec)
      signal.throwIfAborted()
      if (output.exitCode !== 0 || output.signal !== null || output.timedOut || output.aborted || output.stdout.truncated) {
        throw new Error(`the ${lookup.rule} lookup did not complete successfully`)
      }
      const url = lookup.rules.lookupUrl(output.stdout.text, lookup.rule)
      if (url === undefined) throw new Error(`the ${lookup.rule} lookup printed no change request URL`)
      record(lookup.session, url)
    }
  })
}
