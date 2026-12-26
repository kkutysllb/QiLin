---
description: "Host plugin that records the saved workspace environment a Session follows and lists its other directories in the model context."
kind: "package-reference"
timestamp: "2026-12-26T00:00:00.000Z"
---

# @qilin-agent/session-environment

English | [中文](README.zh.md)

## Summary

Use this package to record, per Session, which saved workspace environment the Session follows, and to list the environment's other directories in the model context. The registry owns the environments; this plugin owns the Session-side record and the model-visible listing. It adds one required-on-read session event and one prompt context section, so it is visible to the model through the context text but stores no event beyond the environment identity.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the plugin in any composition that runs agents with the workspace registry mounted. On a turn's first step it decides which environment the Session follows: the default environment of the workspace that accounts the Session, or, for a subagent Session, the environment its live creator follows. A Session whose log names no environment yet gets an `environment/change` event naming that environment's id; the event is required-on-read, so an older build refuses a log containing it unless the envelope carries `ignorable`.

The environment's other directories (every resource except the Session's own start directory) are inspected through the execution-world filesystem and listed in one prompt context section. A directory that is missing, relative, inside the Session's main folder, or inside another chosen directory is not listed; the listing refreshes at the start of each turn and the inspection runs once per listed turn.

<a id="understand-the-implementation"></a>
## Understand the implementation

| Entry | Role |
| --- | --- |
| [`src/index.ts`](src/index.ts) | Plugin body: the `environment` projection, the turn-start record, the listing refresh, and the prompt context section |
| [`src/follow.ts`](src/follow.ts) | Pure lookup of the other directories from the registry's current records |
| [`src/directories.ts`](src/directories.ts) | Pure selection rule: which listed directories are usable right now |

<a id="further-exploration"></a>
## Further Exploration

- The environments themselves live in the [workspace registry](../../workspace/workspace/README.md): `ctx.workspaceRegistry.environments`.
- The event's persistence acknowledgement is [2026-12-26-environment-change-event](../../../docs/persistence-changes/2026-12-26-environment-change-event.md).

<a id="model-experience"></a>
## Model Experience

### Followed-environment context

#### What the model sees

One prompt context section, `session-environment:other-directories`, rendered when the Session follows an environment with at least one other usable directory: `Other directories of this session: ["/a", "/b"].`

#### Token effect

The context section is empty for Sessions without a followed environment or without usable other directories, so unattached Sessions keep the context they had. The `environment/change` event names the environment id only and never enters the model transcript.

#### KV Cache effect

The section text changes only when the usable other-directory set changes, so it refreshes in place at the start of each turn without invalidating the conversation's reusable prefix beyond that section.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The plugin lists the followed environment's other directories in the model context but does not yet extend the session's `workspace-write` sandbox roots to them; QiLin's sandbox-policy service has no per-directory writable-root registration. A Session working in one of the other directories still needs its host-level read/write policy to cover that directory.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
