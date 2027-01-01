---
description: "MCP client bridge for deployments and maintainers choosing, configuring, or debugging connections to external MCP servers whose tools register on ctx.tools."
kind: "package-reference"
---

# @qilin-agent/mcp-client

English | [中文](README.zh.md)

## Summary

`qilin-mcp-client` lets the model use tools and resources from external Model Context Protocol (MCP) servers. Configure one server per entry; its tools use names such as `mcp__github__create_issue`. No server is enabled by default. Shipped profiles already provide [shared resource discovery and reading](../mcp-resources/README.md). An empty caller scope adds no MCP tools or prompt text. Server instructions join the logged system prompt as literal text; MCP prompt templates are unsupported. Slow or crashed servers can delay startup or fail calls until recovery.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Add `qilin-mcp-client` when the model should call tools from an external MCP server as if they were native. Give each server a unique name and transport. The official SDK selects the 2026-07-28 protocol when available and falls back to supported legacy revisions. Choose stdio for a local program and Streamable HTTP for a service; stdio negotiation starts a temporary probe process before the serving process.

### Minimal configuration

Add one entry per server; nothing else is required. After the harness starts, the server's tools appear in the model's tool list.

```yaml
- id: mcp-github
  name: '@qilin-agent/mcp-client'
  config:
    serverName: github
    transport: stdio
    command: npx
    args: ['-y', '@modelcontextprotocol/server-github']
    env:
      GITHUB_TOKEN: !!js process.env.GITHUB_TOKEN

- id: mcp-web
  name: '@qilin-agent/mcp-client'
  config:
    serverName: web
    transport: streamable-http
    url: http://localhost:3000/mcp
    headers:
      Authorization: !!js '`Bearer ${process.env.MCP_TOKEN}`'
```

| Field | Default | Meaning |
|---|---|---|
| `transport` | required | `stdio` or `streamable-http` |
| `serverName` | required | Namespace for the server's tool names; `[A-Za-z0-9_-]{1,32}`, unique inside one registration scope |
| `command` / `args` / `env` / `cwd` | — | stdio: executable, arguments, extra env merged over scrubbed ambient env, working directory |
| `url` / `headers` | — | streamable-http: endpoint URL and extra request headers |
| `toolCallTimeoutMs` | `60,000` | Timeout per `tools/call` or resource request |
| `maxInstructionBytes` | `32,768` | Maximum UTF-8 bytes of server instructions including attribution; longer instructions are cut to fit |
| `failOnStartupError` | `false` | Reject plugin activation when the initial connection or tool synchronization fails |
| `reconnect.enabled` | `true` | Reconnect automatically after a lost connection |
| `reconnect.initialDelayMs` | `500` | First reconnect delay; doubles per consecutive failed attempt |
| `reconnect.maxDelayMs` | `30,000` | Backoff ceiling; also the uptime after which the attempt budget resets |
| `reconnect.maxAttempts` | `10` | Consecutive failed attempts per outage before giving up |
| `toolLoading` | `eager` | `eager` registers every tool; `on-demand` lists them in the prompt behind a loader tool |
| `catalogDescriptionMaxLength` | `160` | On-demand mode: maximum characters of one catalog entry's summary |
| `oauth.credentialKey` | — | streamable-http: `mcp-client/<id>` credential-record address for this server's grant; requires a mounted credentials provider |
| `oauth.clientId` / `oauth.scope` | — | Pre-registered OAuth client and requested scope; omission enables dynamic registration and the server's challenge scope |
| `oauth.requestTimeoutMs` | `10,000` | Deadline per authorization-server request |
| `oauth.authorizationTimeoutMs` | `600,000` | Deadline through the browser callback and token exchange |
| `closeTimeoutMs` | `5,000` | streamable-http: deadline for authorization cleanup and settlement |

The generated [configuration catalog](../../../docs/config-catalog.md#qilin-agentmcp-client) is the exhaustive source for every accepted field.

After startup, the server's tools appear as `mcp__<serverName>__<tool>` — try a prompt that uses one. If the initial connection fails, the harness still starts but no tools from that server appear, and an error is logged. Setting `failOnStartupError: true` rejects plugin activation; [app-boot's startup policy](../../boot/app-boot/README.md) still permits an optional MCP entry to fail without aborting the harness.

### OAuth authorization

Streamable HTTP servers that require OAuth authenticate through the credential store. Set `oauth.credentialKey` to a `mcp-client/<id>` address; a saved grant at that address authenticates every connection, and a token close to expiry is refreshed there in the background — the next request uses the rotated tokens without a restart. A committed replacement grant restarts the connection immediately; a missing, expired, or rejected grant stops reconnection and the connection waits until a new grant commits.

The grant is stored as an opaque credential record, so values never appear in configuration or logs, and OAuth requests are restricted to HTTPS endpoints (loopback HTTP excepted) with redirects refused. This package exports the authorization owner (`McpOAuthAuthorization`) that drives the browser flow and commits the grant; a composition that wants a sign-in button loads `@qilin-agent/authorization` and `@qilin-agent/host-webserver` and wires the owner's `start` to its own surface.

### Tool naming and coexistence

The model sees each tool under a stable server-qualified name: `mcp__<serverName>__<rawName>`, for example `mcp__github__create_issue` — the same naming shape Claude Code and Codex use. Names stay stable while the server keeps the same tool name, so session history and permission rules survive restarts and reloads. Two servers can both offer a tool named `search` and coexist as `mcp__github__search` and `mcp__web__search`.

- Two servers publishing the same tool name (for example `search`) coexist under their own namespaces.
- Two entries using the same server name: the later one fails to load with a clear error.
- A server that lists the same tool twice gets its tool list rejected as invalid, and the previous tool set stays active.
- The SDK owns discovery pagination and its page limit. A discovery failure preserves the previous tools; malformed cursor chains follow the SDK's behavior.
- An update that conflicts with an already-registered tool name is rejected entirely — you never get a partial tool set from that server.

### Calling tools and reading results

When the model calls an MCP tool, the call runs against the remote server with a per-call timeout (default 60 seconds) and can be cancelled like any other tool call. The result comes back as ordinary text in block order; resource links appear as text with their name and URI. If the server reports an error, the call fails visibly — the model does not see a fake success.

Images are supported when the current model accepts image input and the harness attachment feature is enabled; they then appear in the conversation like other images. Otherwise — and for audio or embedded resources — the model sees a clear diagnostic message instead of nothing.

### Startup, updates, and reconnection

The server's tools appear before the harness starts its first turn. When the server changes its tool list, the model's tool set updates automatically; if the update fails, the previous tool set keeps working.

When a server connection drops — for example a local server process crashes — the plugin reconnects automatically with delays that double from 500 ms up to 30 s and then refreshes the tool set; reconnect progress is visible in the logs. During an outage the last known tools stay listed but calls to them fail until the server recovers. After ten consecutive failed attempts the server's tools are removed and reconnection stops until you reload the configuration or restart the harness; a server that stays connected for a while resets that counter. Set `reconnect.enabled: false` to disable automatic reconnection — tools then stay listed but fail until you reload. Editing the configuration entry reloads the server connection in place, and unchanged names stay unchanged.

When a Streamable HTTP server forgets its session, the plugin keeps the expired connection open for one reconnect delay instead of tearing it down immediately. A call the server refuses for the expired session is reported as not run and is sent once more on the replacement connection, so the model does not repeat a call that already failed; calls the server still accepts return their results during the delay, and calls still awaiting an answer fail as a closed connection.

### On-demand tool loading

Set `toolLoading: on-demand` to keep a large server's tools out of the model's tool list. The system prompt instead lists the server's tools under `On-demand tools from MCP server <serverName>` with a one-line summary each (capped by `catalogDescriptionMaxLength`), together with a loader tool named `mcp__<serverName>__load_tools`. When the model calls the loader with the names it needs, those tools register for that agent only and stay available for the agent's lifetime; they leave with the agent, and a generation change that drops a loaded tool removes it. Tool calls then carry only the loader and the loaded tools, while the full list stays one loader call away.

### Failure codes

Tool and resource failures carry stable codes: `MCP_TOOL_ERROR` (the server answered with an error result), `MCP_INVALID_RESULT` (the result violates the MCP schema or the tool's advertised output schema), `MCP_CONNECTION_CLOSED` (the connection closed while the request was in flight), `MCP_TIMEOUT`, `MCP_SERVER_UNAVAILABLE` (the server was disconnected, or refused a request because it forgot the session and no replay succeeded), and `MCP_REQUEST_FAILED` for any other protocol failure. Authorization shortfalls surface as `MCP_AUTHORIZATION_REQUIRED` (with the reason: `missing`, `expired`, `rejected`, `scope`, or `binding`) and local OAuth failures as `MCP_OAUTH_FAILED`.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains the design decisions behind the bridge and points at the code that realizes them; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design philosophy

- **Server-qualified identity.** Every MCP tool has the stable identity `(serverName, rawName)`. The namespace is local configuration, never the remote `serverInfo.name` — the remote name is untrusted, not unique across deployments, and can change on upgrade, none of which may silently rename model-facing tools.
- **Naming is a pinned contract.** Public names are pure functions of `(serverName, rawName)` and satisfy the DeepSeek function-name contract; lossy normalization appends a 12-hex-char SHA-256 hash so distinct identities never collapse. Session history and permission rules therefore survive HMR swaps, re-syncs, and other servers' changes.
- **The raw name is the only wire name.** `tools/call` always receives the raw name; the public name is never sent to the server and never parsed to recover the raw name.
- **Full generation or none.** Syncs swap generations atomically: a fetch failure keeps the previous generation, and a registration conflict rolls back the entire attempted generation.
- **One canonical value, one projection.** The executor returns the protocol-complete canonical `McpResult`; a separate ordered projection prepares Native content, and `finalizeContent` installs it only when the registry's post-execute result is unchanged, so policy blocks and value replacements stay authoritative.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config` schema, `serverName` reservation, activation await |
| [`src/connection.ts`](src/connection.ts) | Connection supervisor: client generations, reconnect policy, attempt budget, disposal |
| [`src/server-context.ts`](src/server-context.ts) | Resource-provider registration and literal server instructions |
| [`src/tools.ts`](src/tools.ts) | Tool bridge: discovery, naming, registration swap, execution, image projection |
| [`src/transport.ts`](src/transport.ts) | Transport factory: stdio spawn with scrubbed env, Streamable HTTP |
| [`src/diagnostic.ts`](src/diagnostic.ts) | Failure classification: stable error codes for local and request failures |
| [`src/oauth.ts`](src/oauth.ts) | Explicit browser authorization owner: callback, flow, and cleanup under one attempt |
| [`src/oauth-credentials.ts`](src/oauth-credentials.ts) | Durable grant records and passive refresh serialized by the credential store |
| [`src/oauth-options.ts`](src/oauth-options.ts) | OAuth configuration validation and authorization budgets |
| [`src/tool-loading.ts`](src/tool-loading.ts) | Per-agent on-demand loader tool, prompt catalog, and loaded-tool scopes |

The exported `createMcpToolDefinition(ctx, options)` adapts an upstream tool schema and raw-result callback to the same canonical values, errors, and durable image projection. Each callback receives the exact `ToolExecution`, including its Agent and cancellation signal; SDK spec-type validation checks its result before projection. Callers own registration, cancellation deadlines, and provider teardown. The native Cua Driver provider uses this adapter without opening an MCP transport.

### Lifecycle and sync

`apply` resolves the reconnect policy, reserves the `serverName` inside the current registration scope, starts the supervisor, and awaits the initial connection plus discovery. Independent Agent scopes may reuse the same namespace because their tools and transports are isolated; a duplicate inside one scope fails at load. The supervisor serializes every sync — initial, notification, and reconnect — through one queue so two syncs can never interleave their dispose-previous/register-next swap. Disposal cancels pending reconnects, closes the negotiating transport or attached client, waits for the in-flight attempt and queued syncs to quiesce, and unregisters the current generation.

The SDK receives tool-list changes through legacy notifications or a modern subscription. The supervisor queues each re-sync; a fetch failure keeps the previous generation registered, while a registration conflict rolls back the attempted generation. Each outage shares one attempt budget: after `maxAttempts` consecutive failures the tools are unregistered and reconnection stops, and a connection that stays up past `maxDelayMs` resets the budget.

### Tool execution internals

A tool call uses the SDK with the raw name, complete tool definition, JSON arguments, abort signal, and configured timeout. The bridge validates the advertised output schema at listing time: a schema outside the supported subset marks the tool so every call fails with `MCP_INVALID_RESULT`, and a successful result that violates the schema fails the same way. Failures classify through `mcpRequestError`, so callers route on `code` rather than parsing messages. A call the server refused for an expired session carries a `McpSessionRefused` handle whose `replacement` promise resolves with the replacement generation's attempts; `sendAgain` replays the call there once. Canonical success is `{ content: JsonValue[], structuredContent? }`, preserving valid MCP JSON blocks for programmatic and coding mode callers. An MCP `isError` result throws before image persistence. The bridge validates each image batch before saving it; a refusal projects every image as diagnostic text. For a server that does not advertise `resources`, resource and template lists return empty pages without calling the SDK, whose fallback writes a diagnostic to stdout, where the ACP profile carries JSON-RPC.

### OAuth grants and passive refresh

The grant record binds the endpoint, issuer, client registration, and configured client ID and scope; a record that no longer matches fails as `binding` instead of sending requests. Passive refresh runs inside the credential store's `modifyRecord` write lock: an expired access token triggers one `refreshAuthorization` call, a concurrent rotation is detected by comparing access tokens and leaves the rotated record untouched, and the response's tokens replace the record with a fresh expiry. The Streamable HTTP transport receives a token provider that reads the current grant before every request and an `onUnauthorized` hook that refreshes once and retries; every OAuth fetch refuses redirects and non-HTTPS endpoints. The explicit authorization owner registers one browser callback route under a hash of the credential key, validates `state` in constant time, validates the issuer echo, and commits the exchanged grant through the credential store, which the authorization seam confirms.

### Environment scrubbing (stdio)

The child environment starts from the subprocess seam's `scrubbedParentEnv()` — ambient names matching `/KEY|PASSWORD|SECRET|TOKEN/i` and ambient `QILIN_*` names are dropped — and the configured `env` merges on top, so explicit overrides survive. The MCP SDK owns the actual spawn; this package shares the scrub definition, not the spawn path.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package-level contract is not enough. They move from the shared tool registry to the bridge's design evidence and worked example configurations.

- [Tools subsystem reference](../../../docs/subsystems/tools.md) — the `ToolRuntime` and `ctx.tools.register()` contract that receives the bridged tools.
- [MCP client plugin Agent Note](../../../.agents/notes/implemented/feature/2026-07-07-mcp-client-plugin.md) — the naming invariants, discovery and execution design, alternatives, and consequences.
- [Canonical tool output contract Agent Note](../../../.agents/notes/implemented/architecture/2026-07-20-canonical-tool-output-contract.md) — how MCP results map into the canonical tool-output contract.
- [Third-party memory MCP guide](../../../docs/user/guide/mcp-memory.md) — three memory-server overlays using this package.
- [Generated configuration catalog](../../../docs/config-catalog.md#qilin-agentmcp-client) — every accepted config field and its source declaration.

-----

<a id="model-experience"></a>
## Model Experience

### Discovered MCP tools

#### What the model sees

After discovery succeeds, SDK-admitted MCP tools appear as native tools named `mcp__<serverName>__<rawName>` (or their deterministic normalized form), with the server description and input schema. A re-sync replaces the generation; disposal or an exhausted reconnect budget removes it. A server without the tools capability connects with an empty tool set.

#### Token effect

The tool descriptions and input schemas enter every request while the tools are registered; re-syncs replace rather than accumulate schemas, and the server-qualified name adds tokens to every tool definition and call. A configured client also enables the [shared resource tools and server-name prompt](../mcp-resources/README.md#model-experience).

#### KV Cache effect

The tool-definition prefix stays stable while the discovered set and schemas are unchanged. A re-sync that adds, removes, renames, or changes a tool replaces definitions and may invalidate reuse from the first changed schema token onward; a reconnect that recovers an unchanged list reproduces identical definitions and stays prefix-stable.

### Tool-call history and results

#### What the model sees

The public tool name and JSON arguments remain in assistant history. The canonical value retains the complete MCP JSON blocks and optional structured content for programmatic and coding mode callers; supported image blocks project beside text in their original order after exact route-capability proof. Refused images, audio, embedded resources, resource links, and unknown blocks remain visible as bounded text diagnostics, and MCP `isError` rejects the call before image persistence.

#### Token effect

Arguments, mapped text, and durable image references are retained until compaction. Inline MCP base64 stays only in the execution-local canonical value and is never copied into a session event; the provider reads verified bytes from the attachment store. Audio and embedded-resource payloads stay out of model context.

#### KV Cache effect

Append-only; newly visible content follows the reusable request prefix and does not invalidate existing KV-cache entries.

### Server instructions

#### What the model sees

One server-labeled section contains the nonblank instructions returned by each successful connection. Absent or blank instructions add no prompt text. Braces remain literal. When the labeled instructions exceed `maxInstructionBytes`, the connection proceeds and the section keeps the longest prefix of whole characters that fits together with a closing `...`; a limit that fits no character of the instructions publishes no section. A replacement connection publishes its instructions only after discovery succeeds; disposal or exhausted recovery removes the section.

#### Token effect

Each server's instructions contribute at most `maxInstructionBytes` bytes of text to model requests while their scoped section is active. Resource documents enter history only through explicit resource reads.

#### KV Cache effect

Unchanged instructions retain identical prompt text. Updated or removed instructions change the next assembled system message and its reusable prefix.

### On-demand tool catalog

#### What the model sees

With `toolLoading: on-demand`, the server's tools appear as a catalog section — sorted raw names with one capped summary line each — plus a loader tool that takes the names to load. Loading registers the selected tools for that agent only; the model then calls them like native tools, and disposal of the agent or the generation removes them.

#### Token effect

The catalog replaces the tool schemas: each entry costs one summary line instead of a full description and input schema, and the loader adds one tool definition. Loaded tools add their full schemas on load and keep them for the agent's lifetime.

#### KV Cache effect

The catalog text is stable while the server's tool list is unchanged; a generation change rewrites the catalog and loaded definitions follow the agent's history. Loading a tool changes only that agent's subsequent requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe what you cannot do with this plugin and when it needs operational attention. They are current package constraints, not a comparison with other MCP clients or a task backlog.

- **Resources are read on demand** — shipped profiles provide the [shared resource service](../mcp-resources/README.md); resource subscriptions and MCP prompt templates are unsupported.
- **Startup and discovery timeouts are inherited from the MCP SDK** — the plugin exposes no separate connection or discovery timeout. Negotiation and discovery use the SDK's 60-second request default; discovery also uses its page limit. Plugin unload closes the transport before awaiting teardown; a startup attempt already in flight settles first, because `fiber.signal` aborts when the fiber enters unloading.
- **Reconnect handles failed negotiation and transport close** — a failed initial probe or crashed stdio child uses the configured reconnect budget. Once HTTP is connected, request failures use the SDK transport's recovery rather than respawning the connection.
- **Image is the only durable rich-result bridge** — PNG, JPEG, WebP, and GIF enter Native context after exact capability proof. Audio and embedded-resource payloads remain execution-local with explicit diagnostics, while resource links preserve only their name and URI as text.
- **Invalid protocol results or output schemas fail through the SDK** — the bridge does not accept legacy `toolResult` substitutes or bypass advertised schema validation.
- **Task-required MCP tools are rejected at call time** — a tool that requires the task-based execution extension throws instead of bridging; the extension is not implemented.
- **OAuth has no built-in sign-in surface** — the authorization owner is exported for compositions that provide one; without such a surface, a server requiring OAuth stays in the waiting state until a grant commits through the credential store.
- **On-demand loading is per agent, not per session** — a new agent starts with the loader only and must load again; there is no cross-agent share of loaded sets.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

This Dev Note is working context for maintainers: open design questions and directions that are not decided. It is explicitly non-authoritative — shipped behavior, limits, and accepted rationale live in the sections above, the package code, and the linked Agent Notes.

- The public-name algorithm is a v1 contract pinned by tests; changing it after release would break session history and permission rules.
- An explicit QILIN-owned connection and discovery timeout is an open direction; the SDK's 60-second default bounds startup requests.
- Reconnect ownership for Streamable HTTP is open: per-request retry is SDK behavior, and the supervisor could also own the HTTP generation.
- MCP prompt templates need a separate user-selection and invocation mechanism.
- The pinned MCP SDK is still evolving; a breaking upstream change requires updating the bridge.

</details>
