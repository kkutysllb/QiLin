/** Validate and capture the binding names available to one program. */
import { CodingInspectableValue, DUNDER_MEMBER, PORTABLE_RESERVED_WORDS, RESERVED_BINDING_GLOBALS, RESERVED_ERROR_MEMBERS } from '@qilin-agent/coding-runtime'
import type { CodingBindingFunction, CodingBindingNamespace, CodingJsonValue, CodingProgramFormat, CodingRunRequest } from '@qilin-agent/coding-runtime'
import { snapshotJsonValue } from '@qilin-agent/util-values'
import { encodePtcJsonWire } from './json-wire.ts'
import type { ReplyMessage } from './protocol.ts'
import { RESERVED_PREFIX } from './evaluators/scoped-repl.ts'
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/
/**
 * Reject unusable namespaces before starting a process.
 * @param request - Host-owned binding declarations.
 * @param programFormat - Evaluator syntax whose internal identifiers must remain reserved.
 * @returns Namespaces keyed by their declared global.
 */
export function validateBindings(
  request: CodingRunRequest,
  programFormat: CodingProgramFormat = 'function-body',
): Map<string, CodingBindingNamespace> {
  const bindings = new Map<string, CodingBindingNamespace>()
  for (const namespace of request.bindings) {
    if (!IDENTIFIER.test(namespace.global) || PORTABLE_RESERVED_WORDS.has(namespace.global)
      || (programFormat === 'scoped-repl' && namespace.global.includes(RESERVED_PREFIX))) {
      throw new Error(`qilin-coding-runtime-node: binding global ${JSON.stringify(namespace.global)} is not a usable identifier`)
    }
    // RESERVED_BINDING_GLOBALS is the seam's shared backend-owned set:
    // `console` is THIS backend's log-capture slot; the dunder entries exist
    // for the Python side — its seeded/wrapped slots plus the `__debug__`
    // compile-time constant — refused here too so the namespace list stays
    // portable across backends. The seam declaration is the single home for
    // why each entry is reserved.
    if (RESERVED_BINDING_GLOBALS.has(namespace.global)) {
      throw new Error(`qilin-coding-runtime-node: reserved binding global ${JSON.stringify(namespace.global)}`)
    }
    if (bindings.has(namespace.global)) {
      throw new Error(`qilin-coding-runtime-node: duplicate binding global ${JSON.stringify(namespace.global)}`)
    }
    bindings.set(namespace.global, namespace)
  }

  const errorClassNames = new Set<string>()
  for (const namespace of request.bindings) {
    const descriptor = namespace.errorClass
    if (!descriptor) continue
    if (!IDENTIFIER.test(descriptor.name) || PORTABLE_RESERVED_WORDS.has(descriptor.name)
      || (programFormat === 'scoped-repl' && descriptor.name.includes(RESERVED_PREFIX))) {
      throw new Error(`qilin-coding-runtime-node: binding error class ${JSON.stringify(descriptor.name)} is not a usable identifier`)
    }
    if (RESERVED_BINDING_GLOBALS.has(descriptor.name)) {
      throw new Error(`qilin-coding-runtime-node: reserved binding global ${JSON.stringify(descriptor.name)}`)
    }
    if (bindings.has(descriptor.name) || errorClassNames.has(descriptor.name)) {
      throw new Error(`qilin-coding-runtime-node: duplicate injected global ${JSON.stringify(descriptor.name)}`)
    }
    const member = descriptor.memberNameProperty
    if (member.length === 0 || RESERVED_ERROR_MEMBERS.has(member) || DUNDER_MEMBER.test(member)) {
      throw new Error(`qilin-coding-runtime-node: binding error member property ${JSON.stringify(descriptor.memberNameProperty)} is not usable`)
    }
    errorClassNames.add(descriptor.name)
  }
  return bindings
}

/**
 * Invoke a host binding and encode its lossless result or bounded-channel rejection.
 * @param id - Program-issued correlation identifier.
 * @param binding - Current evaluation's declared function, absent if it was removed.
 * @param args - Validated JSON arguments detached from the program.
 * @param signal - Evaluation-scoped signal aborted when the evaluation settles or is interrupted.
 * @returns A reply suitable for the runtime's bounded control channel.
 */
export async function replyToBinding(
  id: number,
  binding: CodingBindingFunction | undefined,
  args: CodingJsonValue,
  signal?: AbortSignal,
): Promise<ReplyMessage> {
  try {
    if (!binding) throw new Error('binding is unavailable in this evaluation; reacquire the current tool')
    const resolved = await binding(args, signal)
    const inspection = resolved instanceof CodingInspectableValue ? resolved.text : undefined
    const value = snapshotJsonValue(resolved instanceof CodingInspectableValue ? resolved.value : resolved)
    if (value === undefined) throw new Error('binding resolution must be lossless JSON')
    return {
      type: 'reply', id, ok: true, value: encodePtcJsonWire(value),
      ...inspection === undefined ? {} : { inspection },
    }
  } catch (error: unknown) {
    return { type: 'reply', id, ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
