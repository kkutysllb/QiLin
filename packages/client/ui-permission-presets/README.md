---
description: "Permission preset surfaces for the Web GUI: the General settings default row and the /permission picker for the current session; for users and maintainers of permission policy."
kind: "package-reference"
---

# @qilin-agent/client-ui-permission-presets

English | [中文](README.zh.md)

## Summary

Choose permission presets for the current Web session or future sessions. General settings changes only the future default; the composer and `/permission` pickers switch the current session. Default Web offers Read Only, Workspace Write, Full access, and while the Auto integration is live, experimental Auto with an `EXP` badge. Visible Full access and Auto selections require risk acknowledgement; `/permission <preset>` executes directly. The `permissionModes` registry supplies mode labels, icons, and confirmation copy; one shared confirmation host serves every surface and persists "Don't remind me next time" in `permission.skipConfirmations`.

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

Mount this plugin alongside the settings, commands, and conversation packages. General settings receives the future-default row; the composer receives the `conversation.input.permission` control, and bare `/permission` opens the slash picker. Current-session controls require both the Session projection and a complete catalog snapshot. A permission-less composition exposes neither current-session controls nor the Settings row.

### The picker

An ordinary-session pick submits the `/permission <preset>` command line; a local continuable child pick uses `subagents.setPermissionByUser`, which persists a child-only switch even while that child is cold. The argument-bearing form (`/permission <preset>` typed directly) still switches directly; the decoration replaces only the bare invocation. This package registers Read Only, Workspace Write, Full access, and Auto review in the `permissionModes` registry with icons and localized labels—`Read Only`, `Workspace Write`, `Full access`, and `Auto` in English and `仅可查看`, `工作区内修改`, `完全权限`, and `自动审查` in Chinese. The Auto confirmation adds its review model row, a Plugins settings action, and the token-cost note through the keyed `permission.confirmation.content` slot. Explicit host labels remain unchanged, unknown kebab-case names render in title case, and `auto` carries an `EXP` badge in menu options plus an experimental-risk confirmation. A mode whose Host catalog entry requires confirmation stays unavailable until a registration supplies the warning copy. The selected composer control shows the mode without the badge. `custom` is display state, never a target.

When the live catalog withdraws a preset, the composer closes its pending confirmation and shows the Session's current value instead of an unavailable optimistic pick. Every catalog invalidation — the payload-free notification or a connection-generation change — closes an open slash picker or its confirmation without consuming the draft, while publishing the result of a read the picker waits for leaves it open with its failure and retry state; reopening reads the current catalog. A submitted command remains busy until its response settles.

### The Settings row

The row derives its options from the host catalog's available default choices, uses the same registered mode labels as the current-session picker, and writes one settings mutation. The effective default is the saved `defaultPreset` while the catalog offers it, otherwise the catalog's own default. Choosing a gated default opens the shared confirmation dialog with its default-target copy; checking the opt-out appends the preset to `skipConfirmations` in the same settings write. The value applies only when a later session is created; changing it never switches or rewrites the current session.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The General row reads the explicitly exposed `permission` Settings descriptor through `ctx.configForms` and writes one `settings.mutate` path operation with the descriptor revision; its observable rides the slot system's `hooks` compartment, so the renderer owns React hook binding, and a push invalidation refetches the descriptor. The value is read only when a later session is created. The current-session surface is a popupSelect decoration hung on the host `/permission` command (`ctx.commandUi.decorate`): the host command keeps its slash-menu row, argument-bearing form, and durable lifecycle logging, while the decoration replaces only the bare invocation with the picker. One process-scoped directory subscribes to the payload-free catalog notification before its first Remote read and publishes only the latest complete success for the active connection generation. A winning failure or connection reset clears the old snapshot, which hides the composer seat until a later existing trigger retries, while the slash picker stays available and shows the failure with its retry; stale-generation and disposed settlements are ignored. Its public observables are `{ value }` and `invalidations`, one tick per catalog notification or connection-generation change; failures remain internal to imperative loading. Both the slash popup and composer seat consume that shared catalog, while the Session `permissions` projection supplies only `currentValue`. A permission mode registers its presentation through the `permissionModes` registry, mounted as a browser service for the plugin lifetime; mode resolvers run on every render and confirmation so a locale switch needs no re-registration. The confirmation controller mirrors `skipConfirmations` from the same settings describe view into an observable set, clears that state when the connection generation changes, and declines an open dialog when its preset leaves the catalog or loses its confirmation copy. The shared confirmation host renders on the `shell.overlay` list slot, exposes `permission.confirmation.content` as a keyed child slot for mode-owned middle content, and renders the consent checkbox plus the persistent opt-out checkbox; the `/permission` popup hands its picks to that host through the popupSelect `confirm` gate.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the permission surface is not enough. They move from the browser surfaces to the host policy and the command shell.

- [qilin-permission-presets](../../interaction/permission-presets/README.md) — the host-side permission preset policy these surfaces write.
- [ui-commands](../ui-commands/README.md) — the popupSelect shell the `/permission` decoration registers into.
- [ui-conversation](../ui-conversation/README.md) — the composer seat that joins this shared catalog with the Session's current value.
- [Client package map](../README.md) — adjacent browser UI packages.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through the permission facts its two surfaces write: the Settings row causes a future session to start with whole-value knob events, while the `/permission` picker appends the selected current-session preset. Sandbox and approval consumers resolve their own knob events; selecting `auto` additionally activates the host Auto integration's independent per-call reviewer.

#### KV Cache effect

No direct invalidation; the knob consumers own any request-prefix changes.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits define the current permission surfaces. They are current package constraints, not a general policy comparison or a task backlog.

- **The Settings row is Web-only** — non-Web clients may still switch the current session through `/permission`, but do not receive this browser contribution.
- **Auto review is available only while its host integration is live** — it appears in pickers and as a default choice only while the host catalog offers it; an explicitly typed `/permission auto` is already explicit consent.
- **Preset descriptions come from the host unless a mode registers one** — the built-in modes and Auto supply localized descriptions; other host presets keep the description the host publishes.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
