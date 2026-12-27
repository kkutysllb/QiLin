---
kind: upgrade-guide
description: "Custom Web compositions need to mount the input trigger service outside the candidate menu."
---

# Input trigger service and menu

English | [中文](guide.zh.md)

## Change

`@qilin-agent/client-ui-input-trigger` displays the candidate menu and no longer provides `inputTriggers`. The engine — trigger detection, candidate sources, and per-session pick routing — moved to the new `@qilin-agent/client-input-trigger`, which the standard Web composition already mounts.

The old package's `/client` entry keeps re-exporting the trigger types for third-party plugins; this compatibility alias is deprecated and will be removed after the v0.4 upgrade window. Runtime values (`InputTriggerService`, `InputTriggerController`) are available only from the new package.

## Migration

1. If a custom composition mounts the menu directly, mount `@qilin-agent/client-input-trigger` as well.
2. Import `InputTriggerService`, `InputTriggerController`, and the trigger types' runtime values from `@qilin-agent/client-input-trigger/client`.
3. Type-only imports may keep the old `@qilin-agent/client-ui-input-trigger/client` specifier until the alias is removed.
4. Enable commands, type `/` in the composer, and confirm candidates appear.
