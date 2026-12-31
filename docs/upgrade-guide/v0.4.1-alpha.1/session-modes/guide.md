---
kind: upgrade-guide
description: "QiLin keeps its existing session modes: the coding and standard presets, their default, and the selector stay unchanged."
---

# QiLin keeps its existing session modes

English | [中文](guide.zh.md)

## Change

QiLin does not adopt the upstream session-mode defaulting or the removal of the built-in Creator preset. QiLin's built-in presets remain `coding` (the programmatic tool-call presentation plus runtime authoring) and `standard` (native tool schemas); `coding` is the default for new sessions and both presets stay visible in the selector. QiLin introduces no `availability` preset field, no Chat mode preset, no Legacy tier, and no session-mode settings page. Saved user defaults and the new-session chip keep their existing behavior.

QiLin does adopt two preset-related changes from this release: `ctx.agentPresets.select` replaces `recompose` (see [the preset selection guide](../agent-preset-select/guide.md)), and both built-in presets mount `@qilin-agent/tool-cua` with `exposedTool: cua_run_code` (see [the Computer use preset guide](../cua-preset-tools/guide.md)). Headless already defaults new and resumed tasks to `run_code`, with `apps/cli/config/examples/native.patch.yml` available for individual tool results.

## Migration

1. No session-mode migration is required. Sessions and scheduled tasks keep their recorded preset IDs, and the selector continues to list `coding` and `standard`.
2. If a custom preset or saved plugin list needs native Computer use, add the `tool-cua` row described in [the Computer use preset guide](../cua-preset-tools/guide.md). Presets without the row receive no CUA tool.
3. If a custom plugin calls `agentPresets.recompose`, switch to `agentPresets.select` as described in [the preset selection guide](../agent-preset-select/guide.md).
4. Check headless automation that reads `tool_result.error.code`: the programmatic default stays `run_code`, and Auto error codes are listed in [the Auto review guide](../auto-review-response-review/guide.md).
