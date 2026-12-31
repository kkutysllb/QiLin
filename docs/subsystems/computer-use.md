# Computer use

English | [中文](computer-use.zh.md)

Computer use lets a model observe and operate the local desktop through a configured provider. The shared QILIN capability is called **computer use**; **Cua Driver** names the upstream implementation.

The [`macOS CUA provider`](../../packages/computer-use/cua-macos/README.md) uses the [shared CUA objects and executor](../../packages/computer-use/cua/README.md), which enforce application consent through User Questions and profile configuration.

## Choose a provider

Mount [`qilin-computer-use`](../../packages/computer-use/computer-use/README.md) and one provider in the same composition. Both Cua Driver providers are experimental public npm packages and require explicit activation.

| Provider | Runtime |
|---|---|
| [Cua Driver MCP](../../packages/experimental/computer-use-cua-driver-mcp/README.md) | An already installed `cua-driver` executable connected through MCP |
| [Cua Driver native](../../packages/experimental/computer-use-cua-driver-native/README.md) | The platform-native runtime installed with the npm dependency |

Each provider supplies its upstream tool catalog. The shared service registers only a name and rejects any second provider, including another instance with the same name. It has no common desktop-operation methods or model-controlled selector.

## Lifetime and desktop sharing

A provider retains its registration while it shuts down its tools and owned resources. Startup failure releases the attempted registration. The MCP provider keeps its registration during reconnects.

One registered provider does not reserve a desktop for a Session. Callers coordinate complete observe, act, and verify workflows across Sessions and separate QILIN processes. A cancelled call cannot undo input that the desktop already received.

## Results and platform requirements

Tools use the normal execution pipeline and Session log. Image-capable model routes with an attachment store receive durable screenshots; unsupported image routes receive the existing MCP image diagnostic. Provider READMEs own installation, permission, and platform limitations.

The [decision record](../../.agents/notes/implemented/architecture/2026-09-12-computer-use-provider-registration.md) explains the registration-only service and the two Cua Driver integrations.

<!-- BEGIN GENERATED kylin-surface (gen-kylin-catalog.ts) — do not edit between markers -->

<a id="kylin-surface"></a>

## Cordis API

Generated from source by `scripts/gen-kylin-catalog.ts` (verified fresh by `pnpm run verify-kylin-catalog` in doc-sync; regenerate with `pnpm run gen-kylin-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../kylin-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [kylin-api/inherited.md](../kylin-api/inherited.md).

<a id="ctxappcastoverlays--appcastoverlays"></a>

### `ctx.appCastOverlays` — `AppCastOverlays`

Hosts independent overlay sources in registration order.

```ts cordis-catalog
/**
 * Subscribe a source to current and future preview targets. Each key has one owner.
 * @param source Provider of display data for a keyed Client overlay.
 * @returns Disposer withdrawing only this source and its subscriptions.
 */
register(source: AppCastOverlaySource): () => void
```

Source: [`packages/computer-use/app-cast/src/index.ts`](../../packages/computer-use/app-cast/src/index.ts)

<a id="ctxcomputeruse--computeruseregistry"></a>

### `ctx.computerUse` — `ComputerUseRegistry`

Owns one optional provider registration in the shared computer-use service.

```ts cordis-catalog
/**
 * Reserve the sole provider slot until the contribution is disposed.
 * A second registration fails even when it repeats the current name. Providers
 * must stop their tools and await owned work before releasing this registration.
 * @param name - provider-owned name used in registration diagnostics.
 * @returns the effect disposer for this exact registration.
 */
register(name: ComputerUseProviderName): () => Promise<void>
```

Source: [`packages/computer-use/computer-use/src/index.ts`](../../packages/computer-use/computer-use/src/index.ts)

<a id="ctxcuaaccess--cuaaccess"></a>

### `ctx.cuaAccess` — `CuaAccess`

Browser controls for provider-owned native permission and application decisions.

```ts cordis-catalog
/** Read the provider policy independently of native permissions.
 * @returns The applied setting and whether the active profile can edit it. Null means unsupported.
 */
@Remote systemInputConfiguration(): { blocked: boolean | null; writable: boolean }

/** Save the input policy and reload the provider with its corresponding tool schema.
 * @param blocked Whether to prohibit explicit system input.
 * @returns Completion after profile persistence and provider reconciliation.
 */
@Remote async setSystemInputBlocked(blocked: boolean): Promise<void>

/** Read whether a loaded plugin displays window previews.
 * @returns False hides the preference.
 */
@Remote previewAvailable(): boolean

/** Read whether a loaded plugin displays operation animations.
 * @returns False hides the preference.
 */
@Remote animationsAvailable(): boolean

/** Read coding-runtime execution state separately from native permission checks.
 * @returns Whether the shared runtime retains memory and has an editable profile entry.
 */
@Remote ptcConfiguration(): { persistent: boolean; writable: boolean }

/** Persist in-memory PTC execution through the existing profile editor and Loader lifecycle.
 * @returns Completion after the shared runtime reload; already-persistent runtimes are left intact.
 */
@Remote async enablePersistentPtc(): Promise<void>

/**
 * Read current saved decisions without waiting for native discovery, system checks, or icons.
 * @returns Current grants, refusals, and durable-storage availability.
 */
@Remote applications(): Promise<CuaApplicationState>

/**
 * Inspect system privileges independently of application decisions and icons.
 * @returns Platform-tagged access observations and native process metadata.
 */
@Remote async systemStatus(): Promise<CuaSystemPermissionState>

/**
 * Load presentation icons separately from application decisions.
 * @returns Optional native PNG icons keyed by saved icon target or executable path; applications without either are skipped.
 */
@Remote async applicationIcons(): Promise<Record<string, string>>

/**
 * Request the selected system privilege through the native provider.
 * @param permission macOS privilege to request.
 * @param locale Current Client language for provider-owned permission UI.
 * @returns Current permission observations; requesting does not establish consent.
 */
@Remote async requestPermission(permission: CuaSystemPermission, locale: string): Promise<CuaSystemPermissionState>

/**
 * Open the macOS privacy pane selected by the user.
 * @param permission Corresponding system privilege.
 * @param locale Current Client language for provider-owned recovery instructions.
 * @returns Completion after macOS accepted the open request.
 */
@Remote async openSettings(permission: CuaSystemPermission, locale: string): Promise<void>

/**
 * Remove saved always-allow consent so future sessions ask again without interrupting active sessions.
 * @param id Application identity displayed on the permission page.
 * @returns Completion after the saved decision is removed.
 */
@Remote revoke(id: CuaApplicationId): Promise<void>

/**
 * Load the icon of an application in this Session's panel. Without a live row, use the Session's saved decision.
 * @param sessionId - Session whose application icon to read.
 * @param id - Application whose icon to load.
 * @returns Native PNG data URL, or null when the application has no target or the target has no icon.
 */
@Remote async sessionAppIcon(sessionId: SessionId, id: CuaApplicationId): Promise<string | null>

/**
 * Stream the applications a live Session operated on through Computer Use window or `launchApp` operations. Yields
 * the current list immediately and a replacement whenever a qualifying operation, turn start/end, handle change, or
 * Agent disposal changes it; entries are kept in memory only and do not persist across Agent disposal or Host
 * restarts.
 * @param sessionId - Session whose live applications to watch.
 * @param signal - Stream lifetime.
 * @returns Complete live application list on each change.
 */
@Remote({ mode: 'stream' }) async *sessionApps(sessionId: SessionId, signal: AbortSignal): AsyncIterable<readonly CuaSessionApp[]>

/**
 * Remove saved always-deny decisions and legacy session refusals so future selections ask again without interrupting active sessions.
 * @param id Refused application displayed on the permission page.
 * @returns Completion after clearing saved denials; no permission is granted and no action is replayed.
 */
@Remote async retryApproval(id: CuaApplicationId): Promise<void>
```

Types: [SessionId](core.md)

Source: [`packages/computer-use/cua/src/access.ts`](../../packages/computer-use/cua/src/access.ts)

<a id="ctxcuacompanionlauncher--cuacompanionlauncher"></a>

### `ctx.cuaCompanionLauncher` — `CuaCompanionLauncher`

Starts the bundled capture companion as a child of the application holding the Screen Recording grant.

```ts cordis-catalog
/**
 * Start one companion under the platform helper and hold it for the signal lifetime.
 * @param kind - Bundled companion to start.
 * @param socket - Listening Host socket for the companion's standard input and output.
 * @param signal - Abandons startup or stops the running companion and releases the helper connection.
 * @returns Completion after the child writes its startup handshake to the socket. A failed start rejects with the helper error.
 */
startCompanion(kind: 'app-cast', socket: string, signal: AbortSignal): Promise<void>
```

Source: [`packages/computer-use/cua/src/types.ts`](../../packages/computer-use/cua/src/types.ts)

<a id="ctxcuaprograms--cuaprograms"></a>

### `ctx.cuaPrograms` — `CuaPrograms`

Host control over one Agent retained program environment; registered as `ctx.cuaPrograms`.

QiLin adaptation: the program tool runs on a dedicated `NodePtcRuntime` mounted in persistent-in-memory scoped-REPL mode with the calling Agent as state owner, instead of the upstream dedicated PTC runtime plus private tool registry. Programs reach the raw `cua` tool through a host-provided `tools.cua` binding, and a per-call bootstrap installs the global `cua` object from the bundled bridge on first use. Extensions add private `tools` bindings and initializer statements to that bootstrap; an extension change releases every retained environment so the next program starts with the current extension set, which stands in for the upstream runtime-stack rebuild.

```ts cordis-catalog
/**
 * Release one Agent's retained program environment: the retained variables and the program process exit, and
 * the next `cua_run_code` call starts a fresh environment that re-creates the `cua` global. The Agent, its
 * application grants and native connection, and the desktop applications themselves are unaffected. Held input
 * is released.
 * @param agent - Agent whose `cua_run_code` state owner is released.
 * @returns Completion after the environment release and held-input cleanup have settled.
 * @throws When environment or input cleanup fails, reporting both causes if both fail.
 */
release(agent: Agent): Promise<void>

/**
 * Release the Agent's tracked input while retaining its program variables and application grants.
 * Providers without held-input state support retain their existing cancellation behavior.
 * @param agent - Owner of the input to release.
 * @returns Completion after native acknowledgement, or rejection when cleanup is unconfirmed.
 */
releaseInputs(agent: Agent): Promise<void>

/**
 * Request-image target the provider delivered for a stored screenshot when `screenshotTarget` is configured.
 * A host that forwards screenshots outside a model request reads the same request version with it, so the
 * image a caller sees matches the coordinate space the provider mapped.
 * @param image - Durable screenshot attachment from a `cua` result.
 * @returns The fixed target, or undefined when the Agent's model route selects the delivered version.
 */
screenshotRequestTarget(image: ImageAttachmentRef): ImageRequestTarget | undefined

/**
 * Register a tool binding and initializer statement merged onto `globalThis.cua` inside `cua_run_code`.
 * An extension change releases the Agents' retained environments so the next program picks up the new set.
 * @param extension - Tool binding and initializer statement active until disposed.
 * @returns A one-shot disposer for this registration. Registrations of the same object share one
 * binding and initializer until the last disposer runs. A tool name already registered by another
 * extension or the built-in `cua` binding is rejected.
 */
registerExtension(extension: CuaProgramExtension): () => void
```

Types: [Agent](core.md) · [ImageAttachmentRef](attachment.md) · [ImageRequestTarget](attachment.md)

Source: [`packages/computer-use/cua/src/tool-registration.ts`](../../packages/computer-use/cua/src/tool-registration.ts)

<a id="ctxcuatools--cuatools"></a>

### `ctx.cuaTools` — `CuaTools`

Native tool contributions for Agent presets.

```ts cordis-catalog
/**
 * Install the tool, instructions and optional skill for the lifetime of the mounting scope.
 * @param scope - Preset scope that injected this service and owns the registrations.
 * @param exposedTool - Requested tool name. A provider configured with `agentPreset: false` always supplies `cua`.
 */
mount(scope: Context, exposedTool: 'cua' | 'cua_run_code'): void
```

Source: [`packages/computer-use/cua/src/tool-registration.ts`](../../packages/computer-use/cua/src/tool-registration.ts)

<a id="cua-events"></a>

### `cua/*` events

<a id="cuaoperation-prepare--parallel"></a>

#### `cua/operation-prepare` — parallel

The native helper has made every check that refuses a submitted operation before it acts, and is about to act; the operation can still fail afterwards. Emitted once for each native request that was submitted while this event had a listener, and never for a request that the helper refused. Only an operation with pointer input waits: the helper acts on it after every listener settles, or after its own bound on the wait. Every other operation, including a key or mouse-button release, acts without waiting for the listeners. A listener of `typeText` and `paste` receives the submitted text, which can contain secrets. A listener's rejection is logged and does not prevent the operation.

```ts cordis-catalog
/**
 * The native helper has made every check that refuses a submitted operation before it acts, and is about to act;
 * the operation can still fail afterwards. Emitted once for each native request that was submitted while this
 * event had a listener, and never for a request that the helper refused. Only an operation with pointer input
 * waits: the helper acts on it after every listener settles, or after its own bound on the wait. Every other
 * operation, including a key or mouse-button release, acts without waiting for the listeners. A listener of
 * `typeText` and `paste` receives the submitted text, which can contain secrets. A listener's rejection is logged
 * and does not prevent the operation.
 * @param event - Session, operation, the window it names, and its pointer, key or text input.
 * @mode parallel
 */
'cua/operation-prepare'(event: CuaOperationPrepareEvent): Promise<void> | void
```

Source: [`packages/computer-use/cua/src/types.ts`](../../packages/computer-use/cua/src/types.ts)

<a id="cuaoperation-submit--emit"></a>

#### `cua/operation-submit` — emit

An Agent's CUA operation is submitted to the native client, inside or outside a turn; the native helper then validates it and resolves its target. Emitted once for each native request, after application consent admits an operation that names an application handle.

```ts cordis-catalog
/**
 * An Agent's CUA operation is submitted to the native client, inside or outside a turn; the native helper then
 * validates it and resolves its target. Emitted once for each native request, after application consent admits
 * an operation that names an application handle.
 * @param event - Session, operation, target, input route and request completion.
 * @mode emit
 */
'cua/operation-submit'(event: CuaOperationSubmitEvent): void
```

Source: [`packages/computer-use/cua/src/types.ts`](../../packages/computer-use/cua/src/types.ts)
<!-- END GENERATED kylin-surface -->
