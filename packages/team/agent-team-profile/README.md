---
description: "Enable team collaboration, tools, and the Web roster and task board with one experimental bundle."
kind: "package-bundle"
---

# @qilin-agent/agent-team-profile

English | [中文](README.zh.md)

## Summary

`qilin-agent-team-profile` enables [Agent Teams](../agent-team/README.md) collaboration, tools, and Web UI with one bundle. Delegate work to teammates and view members, shared tasks, and teammate sessions in Web. The layer is purely additive: it inserts the Agent Teams service, Team tools, and Team UI; the tools install and uninstall per Session following the conversation-level `team/mode` switch. Workflow can still create fresh children. Browser profile templates select the bundle, so Web and Desktop start with Agent Teams available; the model-menu switch turns collaboration on per conversation. The Plugins page hides it; a headless profile adds it explicitly.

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

### Install into a profile

Add the package to an initialized profile, then run a task that asks the Lead to delegate work:

```sh
qilin plugin --profile headless add @qilin-agent/agent-team-profile
qilin --profile headless "Use Agent Teams to split this task between two teammates, wait, and summarize."
```

The profile must already contain `@qilin-agent/base`, whose Subagent services and provider rows this layer consumes. Removing the package with `qilin plugin --profile <name> remove @qilin-agent/agent-team-profile` removes the bundle from the profile's ordered layer list.

Enable Agent Teams collaboration per conversation from the composer's model menu on Web or Desktop, or add the layer to a CLI Web profile with:

```sh
qilin plugin --profile web add @qilin-agent/agent-team-profile
```

In an existing profile’s `package.json`, keep `@qilin-agent/agent-team-profile` in `qilin.profile.bundles`. User patches targeting `ui-agent-team` still apply.

### What you get

The layer is purely additive: it inserts the Agent Teams domain and its scoped creation, roster, messaging, interruption, waiting, and task-board tools. Direct delegation uses `spawn_teammate`, which supports fresh and fork context. The Team tools install and uninstall per Agent following the Session's durable `team/mode` switch, so an off Session keeps the ordinary Subagent tools. Workflow retains the base profile’s `spawn` provider, while the underlying Subagent services and both providers remain available to teammates and workflow.

In Web and Desktop conversations, the [Team UI](../../client/ui-agent-team/README.md) displays the member roster and shared task board and opens teammate sessions. The same bundle switch controls the tools and browser UI. The Plugins page reads the bundle's [icon](icon.svg) from its `package.json.icon` declaration, including while the bundle is disabled.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The package's runtime content is [`cordis.patch.yml`](cordis.patch.yml). Applied after `qilin-base`, the patch inserts the Team service, tools, and UI with explicit providers and limits and disables no existing row. The UI plugin has an inert Host entry; only the Web Client loader mounts its browser entry, so headless needs no Web server.

| File | Role |
|---|---|
| [`cordis.patch.yml`](cordis.patch.yml) | Ordered patch over `qilin-base` |
| [`src/index.ts`](src/index.ts) | Empty module entry; the patch is the runtime content |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Experimental packages](../README.md) — incubation status and publication policy.
- [Agent Teams service](../agent-team/README.md) — durable roster and task board, plus direct messaging.
- [Agent Teams tools](../tool-agent-team/README.md) — the Team-scoped model tool surface.
- [Agent Teams browser UI](../../client/ui-agent-team/README.md) — roster, task board, and teammate session navigation.
- [Base bundle](../../bundle/base/README.md) — the profile layer this patch extends.

-----

<a id="model-experience"></a>
## Model Experience

### Team policy and tools

#### What the model sees

The Team policy and schemas belong to [`@qilin-agent/tool-agent-team`](../tool-agent-team/README.md). This bundle changes composition only: the Team tools are an additive scope installed while the Session's team/mode switch is on, and they are configured with `interrupt: false`. `spawn_teammate` is the direct delegation tool. Workflow’s `agent()` calls create fresh one-shot children; their prompts must contain the context needed for their tasks.

#### Token effect

The bundle adds the Team policy and tool schemas described by `@qilin-agent/tool-agent-team`; it adds no prompt text of its own.

#### KV Cache effect

The shared system prompt and tool schemas remain prefix-stable while the bundle patch and configured tool schemas remain unchanged. Team identity is appended through runtime-context snapshots; [Team tools](../tool-agent-team/README.md#model-experience) define snapshot reuse.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Opt-in only** — the package ships with the installation switched off; no shipped CLI, Web, SDK, ACP, or Python profile enables it.
- **Shared checkout** — every teammate observes the same working directory; this bundle adds no worktree isolation or filesystem locking.
- **Preset-scoped child controls** — Web presets can still mount continuable Subagent controls in their own scope; this top-level bundle does not replace those registrations.
- **Base profile required** — the patch depends on row ids and Subagent providers supplied by `qilin-base`; it is not a standalone profile.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
