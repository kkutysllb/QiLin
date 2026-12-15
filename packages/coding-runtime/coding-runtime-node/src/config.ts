/** Execution mode and resource limits for the Node coding provider. */
import z from '@qilin-agent/schemastery'
import { MAX_TIMER_DELAY_MS } from '@qilin-agent/timeout'
import type { LaunchConfig } from './launch.ts'

/** Deployment-varying runtime bounds and launch choices. */
export interface Config {
  /** Worker invocation in the subprocess world; omitted selects the local carrier. */
  launch?: LaunchConfig
  /** per-call starts fresh async function bodies; persistent-in-memory retains a REPL per owner; vm-script runs VM Script evaluations. */
  executionMode?: 'per-call' | 'persistent-in-memory' | 'vm-script'
  /** Retain a Script process and context per stateOwner; only supported with executionMode: vm-script. */
  scriptPersistence?: boolean
  /** Run persistent-in-memory programs as scoped REPL statements; omitted keeps the legacy retained REPL. */
  replScoped?: boolean
  /** Restrict VM-backed modes to ECMAScript built-ins, timers, console, inspect and host bindings; unsupported with per-call. */
  disableNodeApi?: boolean
  /** Default elapsed deadline, including nested tool and approval waits. */
  timeoutMs?: number
  /** Maximum numeric elapsed budget accepted by resolve. */
  maxTimeoutMs?: number
  /** Combined serialized logs, completion and diagnostic byte cap. */
  maxOutputBytes?: number
  /** V8 old-generation heap limit in MiB; native allocations are excluded. */
  maxOldGenerationSizeMb?: number
  /** Maximum control frame, outstanding argument and queued control-output bytes. */
  maxMessageBytes?: number
  /** Maximum simultaneous host binding calls accepted from a program. */
  maxPendingCalls?: number
  /** Managed process termination and output-drain grace in milliseconds. */
  graceMs?: number
}

/** Configuration after Loader defaults and executable selection. */
export type ResolvedConfig = Required<Config>
/** Loader defaults for the Node coding provider. */
export const NodeConfig: z<Config> = z.object({
  executionMode: z.union([z.const('per-call'), z.const('persistent-in-memory'), z.const('vm-script')]).default('per-call'),
  scriptPersistence: z.boolean().default(false),
  replScoped: z.boolean(),
  disableNodeApi: z.boolean().default(false),
  timeoutMs: z.number().default(120_000),
  maxTimeoutMs: z.number().default(600_000),
  maxOutputBytes: z.number().default(67_108_864),
  maxOldGenerationSizeMb: z.number().default(512),
  maxMessageBytes: z.number().default(134_217_728),
  maxPendingCalls: z.number().default(128),
  graceMs: z.number().default(3_000),
  launch: z.union([
    z.object({ kind: z.const('node-script').required(), executable: z.string().required(), bootstrapPath: z.string() }),
    z.object({ kind: z.const('embedded').required(), executable: z.string().required() }),
  ]),
})

/**
 * Select the scoped REPL setting for the configured execution mode.
 * @param config - Loader-defaulted fields whose `replScoped` may be omitted.
 * @returns The explicit setting; omitted selects the legacy retained REPL until a default-switch review.
 */
export function resolveReplScoped(config: Pick<Config, 'executionMode' | 'replScoped'>): boolean {
  return config.replScoped ?? false
}

/**
 * Validate resolved Node limits and paths.
 * @param config - Loader-defaulted fields with the selected executable.
 */
export function validateConfig(config: ResolvedConfig): void {
  if (config.scriptPersistence && config.executionMode !== 'vm-script') throw new Error('coding-runtime-node: scriptPersistence requires executionMode: vm-script')
  if (config.replScoped && config.executionMode !== 'persistent-in-memory') throw new Error('coding-runtime-node: replScoped requires executionMode: persistent-in-memory')
  if (config.disableNodeApi && config.executionMode === 'per-call') throw new Error('coding-runtime-node: disableNodeApi is not supported with executionMode: per-call')
  for (const [key, value] of Object.entries(config)) {
    if (typeof value === 'number' && (!Number.isFinite(value) || value <= 0)) throw new Error(`coding-runtime-node: ${key} must be positive and finite`)
  }
  for (const key of ['timeoutMs', 'maxTimeoutMs', 'graceMs'] as const) {
    if (config[key] > MAX_TIMER_DELAY_MS) throw new Error(`coding-runtime-node: ${key} exceeds the supported timer range`)
  }
  if (!Number.isSafeInteger(config.maxOutputBytes) || config.maxOutputBytes < 4) throw new Error('coding-runtime-node: maxOutputBytes must be an integer of at least 4')
  if (!Number.isSafeInteger(config.maxMessageBytes) || config.maxMessageBytes > 0xffff_ffff) throw new Error('coding-runtime-node: maxMessageBytes must fit an unsigned 32-bit frame length')
  if (!Number.isSafeInteger(config.maxPendingCalls)) throw new Error('coding-runtime-node: maxPendingCalls must be an integer')
  if (!Number.isSafeInteger(config.maxOldGenerationSizeMb)) throw new Error('coding-runtime-node: maxOldGenerationSizeMb must be an integer')
}
