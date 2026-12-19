# Agent Note: Agent Teams collaboration is a conversation-level switch

Status: implemented

English | [中文](2026-12-17-agent-teams-conversation-mode.zh.md)

## Problem

Agent Teams was switched globally at the bundle level: the `agent-team-profile` layer disabled the legacy `tool-subagent*` tools for every conversation and the Plugins page offered the layer as a card, while the Session header carried a tag that only opened the team page. A person who wanted ordinary delegation in one conversation and Team collaboration in another could not choose per conversation, and turning the Team layer off removed the tools and UI everywhere. The `team/mode` event already existed but only recorded the automatic `composition` transition: nothing wrote `'off'`, nothing read it to gate tools, and the `agentTeam` wire projection carried the roster and tasks without the mode.

## Decision

Agent Teams collaboration is a per-conversation persisted switch, aligned with the DSH entry point:

- `TeamService.setEnabled(caller, enabled)` appends `team/mode` with `{ mode: 'on' | 'off', source: 'user' }` only when the mode changes, flushes, and refuses any caller that is not the Team Lead (`TEAM_LEAD_REQUIRED`). `isEnabled(agent)` reads the mode of the agent's Team root Session. The wire face is `@Remote('setEnabled') remoteSetEnabled`. The `team/mode` payload `source` accepts `'composition' | 'user'`.
- The `agentTeam` projection's wire view now carries `mode` (view cache keyed by members, tasks, and mode), so the browser can render the switch state from the same projection the board reads.
- `tool-agent-team` installs the Team tools, the `team:policy` section, and the `team:identity` context only while the root Session's Team mode is `on`, and removes them when it switches `off` (and re-installs on `on`) by observing `session/event` for `team/mode` (the `sessionProjections.onEventChanged` listener collides between consumers; the session event bus is the multi-listener standard). The required `team:identity` runtime context announces that Team collaboration is enabled and lists the available Team tools, so enabling the conversation switch produces an explicit model-visible runtime-context update on the next request, including under the coding preset where top-level tool declarations remain `run_code`. A conversation with mode `off` keeps the ordinary subagent tools.
- `agent-team-profile` becomes a pure additive layer: it inserts `agent-team`, `tool-agent-team`, and `ui-agent-team` and no longer disables `tool-subagent`, `tool-subagent-control`, `tool-subagent-list-agents`, or `tool-subagent-fork`. The bundled `tool-agent-team` config keeps `interrupt: false`.
- The layer is hidden from the Plugins page (`HIDDEN_BUNDLES`); `SWITCHED_LAYERS` is empty. `app-boot` still lists the layer in the shipped profile templates.
- The browser entry point is a composer control: `ui-conversation` exposes the session-scoped `conversation.input.team` slot immediately right of `conversation.input.permission`, and `ui-agent-team` registers a compact icon label with a `Switch` there. Turning the switch off in a conversation that has already used a model (`modelSelection.lastUsed !== null`) opens a Session-targeted confirmation in `conversation.input.overlay` before the write. Addressed and listed subagent Sessions render no control: the switch belongs to the Lead conversation.

## Alternatives considered

**Keep the global bundle card and add a per-conversation switch.** Two controlling surfaces for one mode, a disagreement between bundle activation and conversation state, and the Plugins page card would still lead a person to think the switch is global. The request was to remove the global setting, so the layer is hidden and the mode is the only control.

**Gate Team tools at execution time like plan-mode.** Execution-time refusal keeps the tool definitions and guidance in every request and makes the model discover the refusal; the loop already records mid-session tool additions and removals (`developer/message`), so request-time install/remove hides the disabled surface honestly and matches DSH.

**Put the switch in the Session header tag.** The header tag was removed with the sidebar page; a compact control beside the permission chip keeps conversation settings beside the composer affected by them instead of recreating removed header chrome.

**Store the switch only on the client.** The mode must gate the model request, so it has to be durable in the Lead Session log; the client is a reader of the projection, not the owner.

## Consequences

Each conversation starts with Team mode `off` (no `team/mode` event; tools remain subagent-style) until the person turns it on beside the permission control. Turning it on makes the Team tools and guidance appear on the next request and adds the Team enablement notice to the runtime-context snapshot; direct tool declarations also record `developer/message` additions. Turning it off removes them and never stops live teammates or deletes tasks. The profile bundles are still loaded by default, so the service and UI exist without a global switch. The `agentTeam` projection view JSON gains `mode`.

## Verification

- `pnpm vitest run packages/team/agent-team packages/team/tool-agent-team packages/team/agent-team-profile packages/util/official-bundles` — 146 passing, including the mode switch domain branches, the projection view mode and cache, and the dynamic tool install/remove on `team/mode`.
- `pnpm vitest run packages/client/ui-conversation packages/client/ui-agent-team` — covering the composer `conversation.input.team` seat, the icon-label Switch, the confirmation flow, and the agentTeams `setEnabled` wiring.
- `pnpm run typecheck` is clean; `pnpm run gen-typert` regenerated `lib/typert.remote-client.*` with `setEnabled`.
