# Agent Note: Computer use mounts through a preset's tool-cua row

Status: implemented

English | [中文](2026-12-31-tool-cua-preset-mounting.zh.md)

## Problem

Native Computer use providers previously contributed their tool, operation instructions, and optional skill to every Agent as soon as the Host provider was active. A preset could not opt out, choose the exposed form, or save its own choice, and `cua-mcp` carried a separate `agentPreset` selector. QiLin keeps its `coding` and `standard` presets and needs Computer use to be an explicit per-preset choice that follows the preset revision.

## Decision

`@qilin-agent/tool-cua` is a per-preset plugin whose row in a preset's `agent.cordis.yml` subscribes to the Host's optional `cuaTools` service scoped to that preset. Its `config.exposedTool` defaults to `cua_run_code`; a preset using `tools.cua` inside `run_code` sets `cua`; a provider configured with `agentPreset: false` still serves only raw calls. Both shipped `coding` and `standard` presets mount the row with `exposedTool: cua_run_code`. The Computer use service switches to `cuaTools.mount(scope, exposedTool)`, `cua-mcp` drops its `agentPreset` config, and an Agent without a preset keeps its existing tool. Enabling native Computer use on the Host remains a separate profile switch, and unloading the provider withdraws its contributions from every preset while each preset's saved choice stays in place.

## Alternatives considered

**Keep the Host-level global tool contribution.** Every Agent got the tool whether its preset wanted it or not, and a saved preset list could not represent the choice; preset-scoped mounting lets each preset own its tool list and revision.

**Keep `cua-mcp`'s `agentPreset` field as the selector.** That duplicated the preset's own row list and mixed a provider-side filter with preset composition; moving the choice to the preset's `tool-cua` row gives one owner.

**Mount the tool automatically in every preset unless disabled.** Auto-mounting would surprise custom presets and saved plugin lists and would make the tool model-visible without an explicit preset revision.

## Consequences

Custom presets and saved replacements of built-in plugin lists need the `tool-cua` row to expose `cua_run_code` or `cua`; presets without the row expose no CUA tool, while Agents without a preset keep their existing tool. The model-visible tool list becomes platform-dependent because only an active Host provider supplies the tool, and preset revisions isolate changes from existing Agents. The package README and configuration catalog document the row, and tests cover preset-scoped mounting, raw-only providers, and withdrawal on provider unload.
