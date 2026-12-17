---
description: "Enable the change request panel and worktree Sessions from the Plugins page."
kind: "package-bundle"
---

# @qilin-agent/experimental-forge-bundle

English | [中文](README.zh.md)

## Summary

Review each Session's change requests, checks, and diffs, start a new Session in a Git worktree, or ask the model to create one during a conversation. Enable Change requests & worktrees on the Web or Desktop Plugins page; shipped profiles leave it disabled. GitHub status comes from the Host's signed-in `gh` CLI; local worktree creation does not require GitHub authentication.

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

Open Plugins and enable Change requests & worktrees in the Official group. In a Git workspace, check Worktree in the composer before the first message to start the Session in a new worktree. In a Session whose directory is inside a Git checkout, the Session panel shows the checkout row, the local-changes row, and the bound change requests. The bundle also adds a Code review entry to the left sidebar's Extensions section: its page lists the signed-in user's GitHub pull requests from every configured host, opens one in a detail pane with its description, status, changes, and chat, and opens a single change request in a right-sidebar tab. GitHub pull requests that the Session creates with `gh pr create`, opens with `gh pr view`, `gh pr edit`, or `gh pr checkout`, or works on as its branch or updates with a later `git push`, appear as change requests without further steps. Run `gh auth login --hostname <host>` in a terminal to sign in; the panel shows the command when sign-in is missing. The [panel package](../client-ui-forge/README.md#use-this-package) describes each control.

The same switch enables the model's [`enter_worktree` / `exit_worktree`](../tool-worktree/README.md) tools. Turning it off removes both the panel and the tool while retaining existing checkouts and branches. Selecting this bundle also retires a selected standalone `@qilin-agent/experimental-tool-worktree` entry, and the Plugins page says so once: both bundles insert the same `worktree` and `tool-worktree` rows, so the duplicate ids would leave those controls read-only. The [upgrade guide](../../../docs/upgrade-guide/v0.2.2-alpha.2/forge-worktree-entry/guide.md) carries the manual steps older releases still need.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Maintainer details — click to expand</summary>

The bundle mounts the forge registry, GitHub provider, Session bindings, the worktree model tool, and the Session-panel surfaces. One top-level `worktree` service serves both the tool and the panel, and the panel is a top-level `forge-panel` row, so a profile can override its configuration id or turn the panel off with `disabled: true` without touching the tool. The panel records worktrees requested before a Session starts; model-created worktrees do not acquire the panel's recovery records. The rows use the Session projection, working-directory, filesystem, subprocess, and sandbox services from base-backed profiles.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

[Forge subsystem](../../../docs/subsystems/forge.md) · [Session bindings](../forge-session/README.md) · [Panel](../client-ui-forge/README.md)

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through the [`enter_worktree` / `exit_worktree`](../tool-worktree/README.md#model-experience) tools and the [panel’s directory notice](../client-ui-forge/README.md#model-experience) for Sessions that start in a worktree.

#### KV Cache effect

Enabling or disabling the bundle changes the model's tool schema list. Calls append tool results and directory context; see the [tool's cache behavior](../tool-worktree/README.md#model-experience).

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- GitHub is the only code host provider, and the bundle serves github.com until another host is added: the page of its GitHub row on the Plugins page adds a GitHub Enterprise host and writes it to the profile patch, in the `forge-github` row's [`hosts`](../forge-github/README.md#use-this-package). No provider recognizes GitLab or other hosts.
- The model has no tool for bound change requests yet.

-----

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
