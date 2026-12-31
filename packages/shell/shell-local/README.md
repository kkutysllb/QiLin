---
description: "Share bounded one-shot command execution across local shell providers while keeping each dialect's arguments and environment."
kind: "package-reference"
---

# @qilin-agent/shell-local

English | [中文](README.zh.md)

## Summary

The Bash and PowerShell providers use this library to run each local command in a fresh process. They share limits, cancellation and output handling. Each provider chooses its arguments and terminal environment. Consumers that only need the [execution interface](../shell/README.md) can omit this library.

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

`shell-local` supplies the abstract `LocalShellExecutor` base. It has no plugin entry to mount. Select [Bash](../bash-local/README.md) or [PowerShell](../pwsh-local/README.md) as the `ctx.shell` provider. Both require `ctx.subprocess`. PowerShell also supports `pwshPath`.

Provider authors can build the common configuration schema from `LocalShellConfigFields`.

```text
import z from '@qilin-agent/schemastery'
import { LocalShellConfigFields } from '@qilin-agent/shell-local'

const Config = z.object(LocalShellConfigFields)
```

Call `resolve(request)` on the mounted provider to get a command spec without starting a process. If a budget fails validation, `LocalShellError.code` identifies the input to correct. For `LOCAL_SHELL_INVALID_CONFIG`, fix the provider settings. For `LOCAL_SHELL_INVALID_REQUEST`, fix the caller's `timeoutMs` or `stdoutMaxBytes`. Harness error serialization records the error name and code in tool results.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

The [provider base](src/index.ts) resolves the working directory and limits. At spawn it applies the terminal environment, then `env`, then `qilinEnv`. The subprocess service enforces each stream's memory and spill limits. `executeArgv` keeps the consuming cursor separate from offset reads and the final result.

Foreground `execute()`/`run()` and preparation share one deadline: expiry during preparation returns a timed-out handle with empty output, and caller cancellation during preparation rejects with the caller's reason. `start()` arms no deadline and follows only the caller's signal. Neither path permits a late spawn.

The executor records the first stop cause at settlement. Only its own timer firing first reports `timedOut: true`; an upstream deadline with the same timeout code counts as cancellation. A cancellation after `done` and before the first `result()` read cannot change the result. A spawn failure leaves a readable stderr note and rejects `result()` with the original error.

The subprocess service keeps running commands alive across executor reloads and stops them when the service is disposed.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Shell execution](../shell/README.md) describes the shared execution handle and executor contract.
- [Bash executor](../bash-local/README.md) describes the POSIX provider and its settings.
- [PowerShell executor](../pwsh-local/README.md) describes executable selection and encoding.
- [Bash sandbox](../bash-sandbox/README.md) and [PowerShell sandbox](../pwsh-sandbox/README.md) prepare confined arguments and report sandbox facts.
- [Bash executor subsystem](../../../docs/subsystems/shell.md) documents the shared request/spec vocabulary.

-----

<a id="model-experience"></a>
## Model Experience

### Shell command outcomes

#### What the model sees

`qilin-tool-bash` and `qilin-tool-pwsh` render command outcomes produced through this library; the library itself registers no prompt, tool schema, or session event.

#### Token effect

This package adds no tokens of its own; the bound comes from the configured output caps and the consumers' rendering.

#### KV Cache effect

No direct invalidation; the named consumers own any request-prefix changes.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

This package handles one command per process.

- A subsequent command cannot reuse shell variables or an interactive terminal from a previous command.
- File confinement requires a sandbox provider.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers</summary>

The configuration catalog reads literal injection lists from concrete plugin classes. Keep the subprocess dependency visible there as well as on the inherited base.

</details>
