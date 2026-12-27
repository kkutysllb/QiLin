---
kind: upgrade-guide
description: "The client command service definition moved to its own package; providers inherit it from @qilin-agent/client-commands."
---

# Client command service definition

English | [中文](guide.zh.md)

## Change

The `ctx.commandUi` Service Definition moved from `@qilin-agent/client-ui-commands` to the new `@qilin-agent/client-commands`. Loading the definition package alone publishes no service; `ui-commands` is the shipped provider. A custom command provider now extends `CommandUi` from `@qilin-agent/client-commands/client`, implements `dismiss` and `popupFor`, and declares `@qilin-agent/client-commands/client` in `qilin.client.external`.

Business packages keep consuming the mounted service through `inject: ['commandUi']`; their imports of `CommandContribution`, `CommandDecoration`, `SelectOption`, and the other contract types now resolve from the definition package. The old `@qilin-agent/client-ui-commands/client` entry keeps re-exporting those type names as a deprecated compatibility alias, removed after the v0.4 upgrade window. Its `PopupSelectController` and popup view stay in place.

## Migration

1. Type-only consumers: repoint contract-type imports to `@qilin-agent/client-commands/client`, or keep the old specifier until the alias is removed.
2. Custom providers: replace the `extends Service` provider with `extends CommandUi` from the definition package and declare the `qilin.client.external` row.
3. Mount order: load the definition before the provider in custom compositions; the standard composition already does.
4. Load a composition with a registered client command and confirm its menu row and dismissal behave as before.
