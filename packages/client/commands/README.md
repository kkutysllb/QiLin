---
description: "How custom Web compositions supply the client command service definition that ui-commands implements."
kind: "package-reference"
---

# @qilin-agent/client-commands

English | [中文](README.zh.md)

## Summary

The Service Definition for `ctx.commandUi`: registration, decoration, dismissal, and per-session picker resolution for client commands and Host command decorations. Loading it alone publishes no service; [ui-commands](../ui-commands/README.md) is the shipped provider.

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

Business packages do not depend on this package: they consume the already-mounted `ctx.commandUi` through their existing inject declarations. Only a custom command provider extends [CommandUi](src/client/index.ts) from `@qilin-agent/client-commands/client`, implements `dismiss` and `popupFor`, and declares the definition package in `qilin.client.external`.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

[CommandUi](src/client/index.ts) owns the contribution and decoration registries. Each registration rides the calling plugin's fiber, so the caller's disposal releases the name. Duplicate names throw before the registry changes.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [ui-commands](../ui-commands/README.md) — the shipped provider and the composer menu.
- [input-trigger](../input-trigger/README.md) — the trigger pipeline the `/` source registers into.

-----

<a id="model-experience"></a>
## Model Experience

None, as registration and dismissal only populate client command menus and alter no model request.

#### KV Cache effect

None. This package does not assemble model requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The definition exposes no query face: consumers read command availability through their own remotes.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
