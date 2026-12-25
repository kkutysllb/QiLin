---
description: "Direct registry row that presents an agent preset's tools through the generated coding SDK."
kind: "package-reference"
---

# @qilin-agent/tool-registry-ptc

English | [中文](README.zh.md)

## Summary

This package is the coding tool registry row an agent preset declares directly in its plugins list. Inside its own scope it waits for the host's coding runtime and then presents the shared registry through the generated coding SDK (`run_code` plus the `tools:sdk` section), so a coding preset needs no selector row and no `config.mode`.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Declare the row in an agent preset's plugins list — never mounted from inside another plugin:

```yaml
- id: tool-registry-ptc
  name: '@qilin-agent/tool-registry-ptc'
```

The row takes no config. It injects `tools`, waits for `codingRuntime`, and calls `ctx.tools.presentAs('coding')` for the mounting scope. A preset that declares the row against a deployment that composes no coding runtime fails at mount, named in the preset's activation audit. A preset that wants the native default declares no registry row at all; the inert [`@qilin-agent/tool-registry-native`](../tool-registry-native/README.md) row remains for compositions that name one explicitly.

## Model Experience

Indirectly, through `ctx.tools.presentAs('coding')`: this row causes the shared tool registry to present `run_code` plus the generated `tools:sdk` SDK section to the covered agents; the [tools package](../tools/README.md) owns that presentation and its text.

#### KV Cache effect

Indirect and replacement-shaped: the row itself appends nothing. Switching a scope between the native and coding presentations replaces the model-visible tool surface between requests, which invalidates the prefix those requests shared. Sessions that keep one presentation keep their prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **One presentation per scope** — the row composes with no other presentation declaration on the same scope; a conflicting `presentAs` fails loud at the registry, per its own rule.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The row mirrors the deprecated selector's coding branch without the `config.mode` union: `mode` disappears because the package name now carries the choice. The wait stays inside `apply` (not in `inject`) so a `native` deployment keeps mounting the inert native row without a coding runtime.

</details>
