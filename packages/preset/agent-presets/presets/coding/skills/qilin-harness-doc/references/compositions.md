# Editing QiLin compositions

Every capability in QiLin is a plugin row in a `cordis.yml`. Changing what an agent can do means changing which rows are composed for it. Load `references/composition-reference.md` for the Loader patch dialect and `references/packages.md` for the plugin packages a preset can mount.

## Where presets live

Agent presets are directories, one per preset. Each holds `agent.cordis.yml` (the plugin entry list) and optionally `preset.yml` with `name`, `description`, and for shipped presets `order`. The shipped presets (`standard`, `coding`) live in the installed `@qilin-agent/agent-presets` package under `presets/<id>/`; they are read-only deployment assets. Locally authored presets live under ${QILIN_HOME:-$HOME/.qilin}/.agent-presets/<id>/. The `agent-presets` Loader row selects the root set and default; inspect its `Config` when you need the deployment's configured roots.

**Never edit, delete, or overwrite a shipped preset.** An upgrade overwrites it, and corrupting it disables the composition the session is running. Read a shipped preset as a template, copy its whole directory (composition, metadata, skills, assets) into the user root under a new id, then edit the copy. Refuse an existing destination and remove the copied roster `order`.

## Create or change a preset

1. Copy a shipped preset directory into the user root, or copy an existing user preset. Keep its skills and assets beside `agent.cordis.yml`.
2. Edit `preset.yml` (`name`, `description`; no `order` for user presets) and `agent.cordis.yml` with the file tools.
3. Ask the user to select the new preset in the Web picker and start a new session; the authoring agent cannot start a Web session through inspection. Validate the YAML and referenced files with file tools, then report which checks ran and that activation remains unverified until a session mounts it.

A preset whose composition is missing, unparsable, or names a module that cannot be resolved is listed on the roster as broken with the reason and cannot compose a session. Existing sessions keep the generation they started with. Installing a bundle or changing profile state needs the user's request and the normal approval policy.

## Decide the plane first

**Host composition** holds shared registries and cross-session services: `tools`, `systemPrompt`, `agents`, `sessions`, persistence, settings, credentials, sandbox and approval policies, model routes, and the subagent registry with its spawn/fork backends. One instance per process.

**Agent preset** holds what one session contributes to those registries: its tool plugins, persona and prompt sections, compaction policy, and skills. A preset that publishes a service must isolate the provider and all its consumers in one `isolate` realm; a service consumed outside the agent plane belongs on the Host instead. Scope controls contributions and event visibility; `isolate` controls service instances. Use ordinary Cordis groups for nested plugin lists, keep `!!js` expressions only in plugin configuration or `disabled`, and resolve assets from installed packages rather than a preset directory.

## What not to move into a preset

`agent-loop` registers the one agent factory and rejects a second. Session persistence must stay host-side. The sandbox, approval, and permission rows are a deliberate boundary: a preset is exactly as privileged as the plugins it names.

## Profile-wide changes

For new plugin code or capabilities shared by every session, author a workspace bundle and install it with `plugin_manager` `install_bundle`; follow `references/plugin-development.md`. Do not edit the profile's `cordis.patch.yml` by hand.
