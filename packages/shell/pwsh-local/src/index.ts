/**
 * Local PowerShell Service Provider for the bash capability seam. Each command runs
 * as `pwsh -NoLogo -NoProfile -NonInteractive -Command <command>` in a managed
 * process spawned through `ctx.subprocess`; the executor owns command
 * defaulting, deadlines and cause classification, the model-friendly terminal
 * environment, and the model-facing stdout/stderr merge for background reads.
 *
 * The command string is passed as ONE argv element to `-Command`: PowerShell
 * itself parses the text, and no intermediate shell exists, so there is no
 * shell-quoting layer to escape (the `bash -c` string domain has no
 * equivalent here). Native Win32 paths (`C:\...`) pass through unchanged.
 *
 * @module @qilin-agent/pwsh-local
 */

import type { Context, Volatile } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import { LocalShellConfigFields, LocalShellExecutor } from '@qilin-agent/shell-local'
import type { LocalShellConfig } from '@qilin-agent/shell-local'
import type { ShellExecSpec } from '@qilin-agent/shell'
import type {} from '@qilin-agent/settings'
import { resolvePwshPath } from './resolve.ts'

/**
 * Model-friendly environment overrides for PowerShell: disable colors and
 * pagers that would garble tool output. `TERM=dumb` is a POSIX concept and is
 * deliberately absent; `NO_COLOR` is honored by modern pwsh renderers.
 */
export const ENV_OVERRIDES = {
  NO_COLOR: '1',
  PAGER: 'cat',
  GIT_PAGER: 'cat',
} as const

/**
 * UTF-8 output pinning prepended to every command. The subprocess collector
 * decodes output bytes as UTF-8, but Windows PowerShell 5.1 (the last-resort
 * executable fallback) writes the console/OEM code page by default, which
 * garbles non-ASCII output; pwsh 7 defaults to UTF-8 and is unaffected. The
 * statements ride on line 1 after `; ` separators so PowerShell error line
 * numbers stay accurate.
 */
export const ENCODING_PREAMBLE =
  '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [System.Text.UTF8Encoding]::new($false); '

/** Validated plugin configuration with live command budgets. */
export interface Config extends LocalShellConfig {
  /**
   * Explicit pwsh executable. When omitted, well-known Windows install
   * locations and PATH entries are probed in order (PowerShell 7 install,
   * PATH entries such as the Microsoft Store install, then Windows
   * PowerShell 5.1), falling back to a bare `pwsh` resolved through PATH.
   */
  pwshPath: Volatile<string | undefined>
}

// Resolution lives in its own dependency-free module so the repository's
// coverage-gate probe shares the exact definition the suites use.
export { candidatePwshPaths, resolvePwshPath } from './resolve.ts'

/**
 * Local PowerShell executor over `ctx.subprocess`. Bounded output, spill
 * files, and managed-range termination are the subprocess service's mechanics;
 * this executor supplies their configured budgets per spawn.
 */
export class PwshLocalExecutor extends LocalShellExecutor<Config> {
  static override inject = ['subprocess']

  static Config = z.object({
    cwd: LocalShellConfigFields.cwd,
    timeoutMs: LocalShellConfigFields.timeoutMs,
    maxTimeoutMs: LocalShellConfigFields.maxTimeoutMs,
    maxOutputBytes: LocalShellConfigFields.maxOutputBytes,
    maxSpillBytes: LocalShellConfigFields.maxSpillBytes,
    graceMs: LocalShellConfigFields.graceMs,
    pwshPath: z.string().volatile(),
  })

  /** The declared executable the current {@link pwshPath} was resolved from. */
  private declaredPwshPath: string | undefined

  /** The pwsh executable resolved from the current config. */
  private resolvedPwshPath: string

  /** The pwsh executable every command runs through; a changed declared path is probed again on the next read. */
  get pwshPath(): string {
    const declared = this.config.pwshPath.get()
    if (declared !== this.declaredPwshPath) {
      this.resolvedPwshPath = resolvePwshPath(declared)
      this.declaredPwshPath = declared
    }
    return this.resolvedPwshPath
  }

  constructor(ctx: Context, config: Config) {
    super(ctx, config, 'pwsh-local', ENV_OVERRIDES)
    this.declaredPwshPath = config.pwshPath.get()
    this.resolvedPwshPath = resolvePwshPath(this.declaredPwshPath)
  }

  /**
   * Build the pwsh invocation for one resolved spec; confinement wraps this argv.
   * @param spec - resolved execution settings.
   * @returns the executable followed by its arguments.
   */
  protected override argv(spec: ShellExecSpec): string[] {
    return [this.pwshPath, '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', `${ENCODING_PREAMBLE}${spec.command}`]
  }
}

export default PwshLocalExecutor
