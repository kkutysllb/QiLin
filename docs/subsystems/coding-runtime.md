# coding runtime

English | [中文](coding-runtime.zh.md)

The coding-mode execution [capability seam](../../.agents/notes/implemented/architecture/2026-06-13-capability-seams.md) supplies `ctx.codingRuntime` through [qilin-coding-runtime](../../packages/coding-runtime/coding-runtime). It runs one program against host bindings and reports output, failure and applicable sandbox facts. coding-mode execution is optional rather than part of [the agent-loop spine](core.md). The [coding foundation](../../.agents/notes/implemented/feature/2026-06-15-ptc.md) owns registry presentation, the [typed-return contract](../../.agents/notes/implemented/feature/2026-07-20-ptc-typed-tool-returns.md) owns binding values, and the [sandboxed Node decision](../../.agents/notes/implemented/architecture/2026-09-11-sandboxed-node-ptc-runtime.md) owns the shipped execution provider.

Source: [`packages/coding-runtime/coding-runtime/src/types.ts`](../../packages/coding-runtime/coding-runtime/src/types.ts)

## The run: request in, result out

`CodingRunRequest` contains the program, bindings, cancellation and optional execution choices. The provider's `resolve` validates supported choices and applies its deployment defaults; `run` receives a `CodingRunSpec` with an explicit directory and deadline choice. An omitted timeout uses provider defaults, a number requests a capped elapsed budget, and `null` requests no elapsed deadline. Providers reject unsupported choices before execution:

```ts type-equiv
/**
 * Caller inputs for one program. The provider's resolve method validates supported
 * options and supplies directory, deadline, and authority before execution.
 */
interface CodingRunRequest {
  /**
   * The program source, in the runtime's {@link ../index.ts | language}. It
   * follows the provider's programFormat: an async function body supports
   * top-level `await` and `return`; a REPL supports top-level declarations,
   * `await`, and a final expression. The completion value becomes
   * {@link CodingRunResult.value}.
   */
  program: string
  /**
   * Object-identity owner for optional in-memory state. Omission requests a fresh
   * environment. Consumers must await runtime.release(owner) when the owner ends.
   * Stateless providers ignore this field; retained state is never durable.
   */
  stateOwner?: object
  /** Host functions exposed to the program, one global object per namespace. */
  bindings: CodingBindingNamespace[]
  /** Working directory in the mounted filesystem and subprocess execution world. */
  cwd?: string
  /**
   * Elapsed execution budget in milliseconds. Omission uses provider defaults;
   * null requests no deadline. Providers validate and cap numeric budgets or reject unsupported choices.
   */
  timeoutMs?: number | null
  /** Resolved authority for this execution. Providers without confinement reject an explicit policy. */
  sandboxPolicy?: SandboxExecutionPolicy
  /**
   * Abort the run: the runtime stops the program (hard, even mid-loop) and
   * resolves with a {@link CodingRunFailure} of kind `'abort'`. In-flight
   * binding calls are the CALLER's to settle — the runtime only stops asking.
   */
  signal?: AbortSignal
  /**
   * Drop the program's completion value instead of returning it as
   * {@link CodingRunResult.value}. The completion is neither decoded nor
   * validated, so a completion that is not lossless JSON — a REPL's final
   * expression evaluating to a function, for example — does not fail the run.
   */
  discardCompletion?: boolean
}
```

```ts type-equiv
/** Fully resolved execution inputs; run never supplies a missing directory or deadline choice. */
interface CodingRunSpec extends CodingRunRequest {
  /** Absolute directory in the provider's execution world. */
  cwd: string
  /** Positive finite elapsed budget in milliseconds after provider capping, or null for no deadline. */
  timeoutMs: number | null
}
```

```ts type-equiv
/** File confinement applied to a program, independently of its terminal outcome. */
interface CodingRunSandbox {
  /** File-effect mode used for this execution. */
  mode: SandboxMode
  /** Program failure text matched backend diagnostics; not enforcement proof or an exhaustive denial record. */
  denied: boolean
  /** Completeness reported by the selected confining backend; absent for full access. */
  enforcement?: SandboxEnforcement
}
```

Program failures resolve through `CodingRunResult.error`; invalid caller inputs may reject before execution. Sandbox mode, observed denial and enforcement completeness are separate facts, so a successful program does not by itself prove that every requested restriction was enforced:

```ts type-equiv
/**
 * The outcome of one run. An error is a FIELD on a resolved result, never a
 * rejection of `run()` — reporting a failed program is the caller's job, not
 * an exception path.
 */
interface CodingRunResult {
  /** Applied file policy and observed denial, when the provider enforces file policy. */
  sandbox?: CodingRunSandbox
  /**
   * The program's completion value (a return or final REPL expression), when it ran to
   * completion and the value crossed the runtime's lossless-JSON boundary.
   * Invalid or over-limit completions fail the run instead of substituting a
   * rendered string; a failed or value-less run leaves this absent.
   */
  value?: CodingJsonValue
  /**
   * Captured text. Each source channel preserves emission order; interleaving
   * across independent channels is backend-dependent. Bounded only as part of
   * the outer result.
   */
  logs: string[]
  /** Present iff the run failed; see {@link CodingRunFailure} for the taxonomy. */
  error?: CodingRunFailure
}
```

## Bindings: host functions as program globals

Each `CodingBindingNamespace` becomes a global object of async callables; coding passes `tools`. Arguments and resolutions must be lossless JSON. Providers enforce their own transport caps; the seam sets no uniform binding-byte limit. An optional error-class descriptor creates program-visible typed rejections without naming a consumer inside the runtime. Binding names are own properties, so `__proto__` cannot traverse a prototype:

```ts type-equiv
/**
 * Program-visible typed rejection for one binding namespace. The runtime
 * injects a real error constructor under `name`; rejected member calls become
 * its instances and expose the exact member name through
 * `memberNameProperty`. Both strings are runtime data rather than knowledge
 * of a particular consumer such as coding mode.
 */
interface CodingBindingErrorClass {
  /** Constructor global and resulting `Error.name`; same portable identifier rule as {@link CodingBindingNamespace.global}. */
  name: string
  /**
   * Non-empty own property for the member name. The portable exclusion set is
   * `RESERVED_ERROR_MEMBERS` plus dunder-form names (`__x__`, non-empty
   * middle), enforced identically by every backend; any other name —
   * identifiers or not — is accepted everywhere.
   */
  memberNameProperty: string
}
```

```ts type-equiv
/**
 * A named group of {@link CodingBindingFunction}s the runtime exposes to the
 * program as one global object (e.g. `tools`). Function names are arbitrary
 * strings — a runtime must treat names like `__proto__` or `constructor` as
 * ordinary own properties (null-prototype construction), never as prototype
 * collisions.
 */
interface CodingBindingNamespace {
  /**
   * The global identifier the program sees. Must match the LANGUAGE-PORTABLE
   * identifier subset `[A-Za-z_][A-Za-z0-9_]*` and no language's reserved
   * words, so the same namespace list works against every backend regardless
   * of `language` — a JS-only spelling like `$tools` is rejected by design,
   * not just by the Python backend. Names that satisfy the identifier rule but
   * name a backend-owned slot (`RESERVED_BINDING_GLOBALS`, e.g. `console`,
   * `__qilin_main__`) are also refused everywhere; see its declaration for the
   * exact set and why each entry is reserved.
   */
  global: string
  /** The callable members, keyed by the exact name the program calls. */
  functions: Record<string, CodingBindingFunction>
  /** Optional program-visible typed rejection contract for this namespace. */
  errorClass?: CodingBindingErrorClass
}
```

```ts type-equiv
/** A lossless JSON value transferable through the dependency-light Service Definition. */
type CodingJsonValue = null | boolean | number | string | CodingJsonValue[] | { [key: string]: CodingJsonValue }
```

```ts type-equiv
/** Source evaluation form, independent of retained program state. */
type CodingProgramFormat = 'function-body' | 'repl' | 'script' | 'scoped-repl'
```

```ts public-api
/** A binding result whose unchanged object or array displays the supplied text when inspected directly. */
declare class CodingInspectableValue {
  readonly [key: string]: CodingJsonValue;
  /** The JSON object or array delivered unchanged to the program. */
  readonly value: CodingJsonValue[] | { [key: string]: CodingJsonValue };
  /** Text shown by a direct inspection of the unchanged value; empty text emits nothing. */
  readonly text: string;
  /**
   * Associate an object or array with its host-authored inspection text.
   * @param value - Lossless JSON data retained for programmatic access.
   * @param text - Text to display instead of generic object formatting.
   */
  constructor(value: CodingJsonValue[] | { [key: string]: CodingJsonValue }, text: string);
}
```

Providers report their syntax through `programFormat`. A binding may return a `CodingInspectableValue`: its lossless JSON value reaches the program unchanged, while its host-authored text is displayed only when that unchanged value is inspected directly. Bindings also receive an evaluation-scoped `AbortSignal` that aborts on completion, timeout, cancellation, or disposal.

```ts type-equiv
/**
 * One host-side function exposed to the program as an async callable. The
 * runtime bridges calls to it (possibly across a serialization boundary), so
 * `args` must be lossless JSON; resolutions also support a host-issued
 * {@link CodingInspectableValue} whose JSON value is delivered to the program
 * and whose text is shown only when that unchanged value is inspected
 * directly. A runtime rejects a lossy or non-cloneable value with a
 * descriptive error rather than corrupting the run. No seam-level byte cap
 * applies to a binding resolution. A rejection of this function surfaces
 * inside the program as a rejection of the corresponding call. The runtime
 * passes an `AbortSignal` that aborts as soon as the evaluation ends or is
 * interrupted (normal completion, timeout, cancellation or disposal).
 */
type CodingBindingFunction = (args: unknown, signal?: AbortSignal) => Promise<CodingJsonValue | CodingInspectableValue>
```

## Captured output and the failure taxonomy

Logs are plain strings. Each source channel preserves emission order, while interleaving across independent channels is backend-dependent because channel metadata is not part of the seam. The runtime captures the program's console and stream output, and consumers render only the text. Implementations cap the serialized outer log-array plus completion-value or failure-message payload; fixed result-envelope syntax and consumer presentation whitespace are not part of that variable-payload ledger. Overflow is an explicit failure rather than in-band value substitution.

Failure kinds are **orthogonal outcomes reported independently** (per [defensive-patterns](../defensive-patterns.md)): a budget expiry is not an exception, an abort is not a timeout, and a substrate death (e.g. OOM) is neither:

```ts type-equiv
/**
 * Why a run failed. The kinds are orthogonal outcomes reported independently
 * (per docs/defensive-patterns.md): a budget expiry is not an exception, an
 * abort is not a timeout, and a substrate death is neither.
 *
 * - `'exception'` — the program threw or failed to parse/transform.
 * - `'timeout'` — an implementation-owned budget expired; the message says which.
 * - `'abort'` — {@link CodingRunRequest.signal} fired.
 * - `'worker-exit'` — the execution substrate never started or died without settling (e.g. a spawn error, OOM).
 * - `'invalid-output'` — the completion value was not lossless JSON.
 * - `'output-limit'` — the serialized outer logs/value/diagnostic exceeded the configured cap.
 * - `'protocol'` — the program sent invalid or over-budget control traffic.
 * - `'sandbox-unavailable'` — required confinement could not be established.
 */
interface CodingRunFailure {
  /** The failure class (see the interface doc for each kind's meaning). */
  kind: 'exception' | 'timeout' | 'abort' | 'worker-exit' | 'invalid-output' | 'output-limit' | 'protocol' | 'sandbox-unavailable'
  /** Human-readable detail, suitable for feeding back to a model to self-correct. */
  message: string
}
```

## The service

`CodingRuntime` is defined in [`src/index.ts`](../../packages/coding-runtime/coding-runtime/src/index.ts). `resolve(request)` returns complete execution inputs, and `run(spec)` executes them. `executionInstructions` supplies provider-owned usage guidance for consumer presentation. `timeout` reports the configured elapsed-time default and maximum when per-call overrides are supported; `resolve` still validates and caps each request. `language` selects supported program presentation; `isolation` describes the substrate without claiming security. `sandboxMode` advertises file-policy support, with `undefined` for a provider that does not supply confinement. Each implementation keeps program state separate between runs and terminates and awaits active executions during disposal.

<!-- BEGIN GENERATED kylin-surface (gen-kylin-catalog.ts) — do not edit between markers -->

<a id="kylin-surface"></a>

## Cordis API

Generated from source by `scripts/gen-kylin-catalog.ts` (verified fresh by `pnpm run verify-kylin-catalog` in doc-sync; regenerate with `pnpm run gen-kylin-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../kylin-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [kylin-api/inherited.md](../kylin-api/inherited.md).

<a id="ctxcodingruntime--codingruntime-abstract-seam"></a>

### `ctx.codingRuntime` — `CodingRuntime` (abstract seam)

Registers one `ctx.codingRuntime` implementation. Program, budget, abort, and substrate failures resolve in CodingRunResult; only Service Definition contract misuse rejects. Implementations bridge structured-cloneable bindings, materialize each declared namespace rejection class, treat programs as hostile peers, isolate distinct state owners, and terminate and await in-flight runs during disposal.

```ts cordis-catalog
/**
 * Release an owner's retained environment and await its execution resources.
 * Stateless providers have no retained resources to release.
 * @param owner - The exact object supplied as the request's state owner.
 * @returns Completion after all owned execution resources have been released.
 * @throws When managed resource cleanup fails.
 */
release(owner: object): Promise<void>

/**
 * Resolve supported options and provider defaults before execution.
 * @param request - Program, bindings, cancellation and optional execution choices.
 * @returns Complete directory, deadline and supported authority for run.
 * @throws When an explicit choice is invalid or unsupported by this provider.
 */
abstract resolve(request: CodingRunRequest): CodingRunSpec

/**
 * Execute resolved inputs; program outcomes resolve as result fields.
 * @param spec - directory, deadline, program, bindings, cancellation and supported policy.
 * @returns Captured output and the execution outcome.
 */
abstract run(spec: CodingRunSpec): Promise<CodingRunResult>
```

Source: [`packages/coding-runtime/coding-runtime/src/index.ts`](../../packages/coding-runtime/coding-runtime/src/index.ts)
<!-- END GENERATED kylin-surface -->
