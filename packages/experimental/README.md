---
description: "The experimental group map: publicly installable pre-stable prototypes."
kind: "package-group"
---

# packages/experimental

English | [中文](README.zh.md)

## Summary

The experimental group contains prototype capabilities whose contracts can change and carry no support promise. All current packages publish under their `@qilin-agent/experimental-*` names, including the opt-in Agent Teams composition, Auto review, Cua Driver providers, browser-use backends, CPython coding backend, and browser-worker preview libraries. Released products outside this group must not depend on experimental packages. The qilin installation ships the Agent Teams, voice input, Auto review, and Schedule packages as optional bundles switched on from the Web sidebar's Plugins page; the other packages are libraries or explicit compositions.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

| Package | Role | ctx key |
|---|---|---|
| [`speech-to-text`](speech-to-text/README.md) | Named speech recognition providers | `ctx.speechToText` |
| [`speech-to-text-sensevoice`](speech-to-text-sensevoice/README.md) | Managed local SenseVoice inference | — |
| [`api-speech-to-text`](api-speech-to-text/README.md) | Authenticated transient transcription Remote | `ctx.speechController` |
| [`client-ui-voice-input`](client-ui-voice-input/README.md) | Microphone capture and guarded draft insertion | — |
| [`voice-input-bundle`](voice-input-bundle/README.md) | Default-disabled optional voice input composition | — |
| [`text-to-speech`](text-to-speech/README.md) | Named speech synthesis providers | `ctx.textToSpeech` |
| [`text-to-speech-deepseek`](text-to-speech-deepseek/README.md) | DeepSeek cloud synthesis through the configured API key | — |
| [`read-aloud`](read-aloud/README.md) | Paced read-aloud Remote for assistant replies | `ctx.readAloud` |
| [`client-ui-read-aloud`](client-ui-read-aloud/README.md) | Read-aloud control in the message action row | — |
| [`read-aloud-bundle`](read-aloud-bundle/README.md) | Default-disabled optional read-aloud composition | — |
| [`client-ui-office-frame-forwarding`](client-ui-office-frame-forwarding/README.md) | Desktop native read-only Office preview client and Host service | `ctx.officePreview` |
| [`office-frame-forwarding-bundle`](office-frame-forwarding-bundle/README.md) | Default-disabled Desktop-only Office preview composition | — |
| [`forge`](forge/README.md) | Provider-neutral registry of code-host change requests with one shared polling loop | `ctx.forge` |
| [`forge-github`](forge-github/README.md) | GitHub provider reading the host `gh` CLI | — |
| [`forge-session`](forge-session/README.md) | Binds a Session to the change requests its commands touch | `ctx.forgeSession` |
| [`auto-review`](auto-review/README.md) | Explicit Web layer for same-model review before each native or coding inner tool call | — |
| [`claude-code-mods`](claude-code-mods/README.md) | Run Claude Code mods as plugins: their hook chains on harness extension points and a band above the prompt | `ctx.claudeCodeMods` |
| [`client-ui-claude-code-mods`](client-ui-claude-code-mods/README.md) | The Web band that draws a mod's tree above the prompt and sends button clicks back | — |
| [`client-ui-connectors`](client-ui-connectors/README.md) | Plugins page Connectors tab with official connectors and custom MCP servers | `connectors` |
| [`coding-runtime-python`](coding-runtime-python/README.md) | CPython subprocess backend for the coding-mode execution seam | `ctx.codingRuntime` |
| [`computer-use-cua-driver-mcp`](computer-use-cua-driver-mcp/README.md) | Use an installed Cua Driver through MCP | `ctx.computerUse` |
| [`computer-use-cua-driver-native`](computer-use-cua-driver-native/README.md) | Embed the Cua Driver native npm runtime | `ctx.computerUse` |
| [`browser-use-playwright-mcp`](browser-use-playwright-mcp/README.md) | Playwright browser tools over MCP | `ctx.browserUse` |
| [`browser-use-chrome-devtools-mcp`](browser-use-chrome-devtools-mcp/README.md) | Chrome DevTools inspection and browser control over MCP | `ctx.browserUse` |
| [`browser-use-stagehand-native`](browser-use-stagehand-native/README.md) | Stagehand browser operations with explicitly configured native models | `ctx.browserUse` |
| [`browser-use-runtime`](browser-use-runtime/README.md) | Session-owned browser resources shared by experimental providers | — |
| [`schedule-bundle`](schedule-bundle/README.md) | Optional Schedule, task page, and time context for the shipped Web composition | — |
| [`webworker-packer`](webworker-packer/README.md) | Builds the gzip-compressed VFS image consumed by the browser worker preview | library and CLI — no ctx key |
| [`webworker-runtime`](webworker-runtime/README.md) | Runs the harness plugin tree inside a dedicated browser worker | library and worker entry — no ctx key |

-----

<a id="related-documentation"></a>
## Related documentation

- [Experimental publication decision](../../.agents/notes/implemented/process/2026-09-12-experimental-publication-denylist.md) — public defaults and private exceptions.
- [Computer use](../../docs/subsystems/computer-use.md) — desktop provider choices.
- [Browser use](../../docs/subsystems/browser-use.md) — browser provider choices and Session ownership.
- [Agent Teams subsystem](../../docs/subsystems/agent-team.md) — durable Team types and the `ctx.agentTeams` service API.
- [Forges](../../docs/subsystems/forge.md) — change request providers, the shared polling loop, and Session bindings.
- [Experimental subtree rules](AGENTS.md) — what experimental status does and does not relax.

-----

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
