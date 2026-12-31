/**
 * Supplies Bash arguments and terminal settings for one-shot commands.
 * @module @qilin-agent/bash-local
 */

import type { Context } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import { LocalShellConfigFields, LocalShellExecutor } from '@qilin-agent/shell-local'
import type { LocalShellConfig } from '@qilin-agent/shell-local'
import type { ShellExecSpec } from '@qilin-agent/shell'
import type {} from '@qilin-agent/settings'

/**
 * Disable colors and pagers by default. Per-command values override these
 * entries after the subprocess service scrubs the parent environment.
 */
export const ENV_OVERRIDES = {
  NO_COLOR: '1',
  TERM: 'dumb',
  PAGER: 'cat',
  GIT_PAGER: 'cat',
} as const

/** Validated plugin configuration with live command budgets. */
export interface Config extends LocalShellConfig {}

/**
 * Local bash executor over `ctx.subprocess`. Bounded output, spill files,
 * managed-range SIGTERM→SIGKILL escalation, and quiescence are the subprocess
 * service's mechanics; this executor supplies their configured budgets per spawn, so a
 * still-running background process stays managed (killed and joined at
 * composition teardown) even across an executor reload.
 */
export class LocalBashExecutor extends LocalShellExecutor<Config> {
  static override inject = ['subprocess']

  static Config = z.object({
    cwd: LocalShellConfigFields.cwd,
    timeoutMs: LocalShellConfigFields.timeoutMs,
    maxTimeoutMs: LocalShellConfigFields.maxTimeoutMs,
    maxOutputBytes: LocalShellConfigFields.maxOutputBytes,
    maxSpillBytes: LocalShellConfigFields.maxSpillBytes,
    graceMs: LocalShellConfigFields.graceMs,
  })

  constructor(ctx: Context, config: Config) {
    super(ctx, config, 'bash-local', ENV_OVERRIDES)
  }

  /**
   * Build the bash invocation for one resolved spec.
   * @param spec - resolved execution settings.
   * @returns the executable followed by its arguments.
   */
  protected override argv(spec: ShellExecSpec): string[] {
    return ['bash', '-c', spec.command]
  }
}

export default LocalBashExecutor
