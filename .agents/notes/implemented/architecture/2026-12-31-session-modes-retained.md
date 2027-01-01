# Agent Note: QiLin keeps its existing session modes

Status: implemented

English | [中文](2026-12-31-session-modes-retained.zh.md)

## Problem

Upstream dsh-v0.4.1-alpha.1 defaults sessions to programmatic tool calls, makes Standard a Legacy tier disabled by default, hides Minimal, removes the built-in Creator preset, and adds an `availability` field plus Chat and mode-setting surfaces. QiLin's product branches depend on the current `coding` and `standard` presets, their default, and the existing selector, so adopting upstream's session-mode model would change behavior for every QiLin branch.

## Decision

QiLin adopts none of the upstream session-mode defaulting. Built-in presets remain `coding` (the programmatic tool-call presentation plus runtime authoring, the upstream `ptc` equivalent) and `standard` (native tool schemas); `coding` stays the default for new sessions and both presets stay visible in the selector. Presets gain no `availability` field, QiLin adds no Chat mode preset, no Legacy tier, no Minimal hiding, no mode settings page, and no Creator preset removal. Saved user defaults, the new-session chip, and the KCoder/KStock/KToon/KSrw/lingshu branches keep their existing behavior. The upstream session-mode availability note's Chat import detection projection (`hasDeepSeekChatHistory`) is not added either: no Chat preset or mode-selection surface reads a session-history import flag.

QiLin adopts only two preset-related changes from this release: `ctx.agentPresets.select(agent, id)` replaces `recompose`, serializes changes per Agent, checks the Session lock, records `agent-preset/selected`, and rejects with `agent-preset/locked`; and both built-in presets mount `@qilin-agent/tool-cua` with `exposedTool: cua_run_code` so native Computer use is opt-in per preset. The Computer use mounting decision is recorded in the [tool-cua preset mounting note](../feature/2026-12-31-tool-cua-preset-mounting.md), and the product difference stays documented in the upgrade guides.

## Alternatives considered

**Adopt upstream session-mode defaulting.** It would change the default preset, hide `standard` behind Legacy, and break the product branches' saved defaults and selectors without a QiLin user benefit.

**Adopt only the `availability` field and Chat mode.** Partial adoption would add UI and preset semantics with no current QiLin consumer and still require permanent curation of upstream diffs.

**Keep `agentPresets.recompose`.** It changed bindings without checking the Session lock or recording the selection, so a live Agent could switch mid-turn inconsistently.

## Consequences

Upstream preset-related changes need deliberate manual curation on each alignment, recorded as a product difference in the upgrade guides and this note. The existing [per-session preset decision](2026-08-03-per-session-agent-presets.md) and [host-plane ownership](2026-08-10-host-plane-ownership-after-presets.md) notes remain authoritative for preset composition. Tests pin the default `coding` preset, the visible `standard` preset, and the absence of the upstream mode-defaulting fields.
