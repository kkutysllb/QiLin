---
description: "Plugins page Connectors tab: lists official connectors and manages custom MCP servers with Codex and Claude Code import."
kind: "package-bundle"
---

# @qilin-agent/experimental-client-ui-connectors

English | [中文](README.zh.md)

## Summary

This experimental optional bundle adds a **Connectors** tab to the Plugins page. The tab lists the official connectors with their brand icons, installs a missing connector through the plugin page's install dialog, switches an installed connector on or off, and opens its bundle page. Below the official list, the tab manages custom MCP servers stored as `mcp-client` rows in QiLin's home patch layer, and imports servers from the Codex, Claude Code, Kimi Code, ZCode, and Antigravity configuration files.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Enable **Connectors** under **Plugins → Experimental plugins**. The **Connectors** tab then appears beside the plugin lists. Each official row shows a brand icon, name, and description; when the running QiLin version is known, a missing connector shows **Install**, which opens the plugin install dialog with `package@version`. Installed connectors carry an enable switch and their title opens the bundle page.

**Add MCP server** opens an inline form for a local command or a remote URL. Local commands require explicit acknowledgement that QiLin runs them with the user's privileges; remote URLs must use http or https. Saved rows live in `$QILIN_HOME/cordis.patch.yml`. On a saved server's page, **Test connection** probes the saved row and waits until the form has no changes; after a successful save the form shows the saved entry, so entered secret values leave the inputs and the test becomes available on the same page. A refused save, or an edit made while a save runs, keeps the draft. **Import MCP servers** scans `$CODEX_HOME/config.toml` (or `~/.codex/config.toml`), `.claude.json` under `$CLAUDE_CONFIG_DIR` (or the home directory), `mcp.json` under `$KIMI_CODE_HOME` (or `~/.kimi-code`), `config.json` under `~/.zcode/cli`, and `mcp_config.json` under `~/.gemini/config`, previews user and project servers, marks unsupported or name-conflicting entries, and writes the selected remote URLs or commands only — headers, environment variables, tokens, and OAuth are not copied. The five files' lists share one source switch on a track: a thumb slides to the pressed button, the buttons keep one line, and the track scrolls sideways where the dialog is too narrow for them.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Maintainer details — click to expand</summary>

The Host class `Connectors` extends `TypertRemoteService` and exposes `listServers`, `saveServer`, `removeServer`, `setServerEnabled`, `scanImports`, and `importServers`. `src/file.ts` edits only the managed `mcp-client` config keys through the YAML document API so comments and unrelated nodes survive; writes are serialized and atomic with mode 0600. Import digests bind a preview to the source file content and resolved target; a changed or held entry is skipped. The browser half mounts its own generated Remote contribution, registers the `connectors` tab in `plugins.tab`, and reads official bundle states through `remote.pluginManager.listBundles`.

</details>

-----

<a id="model-experience"></a>
## Model Experience

### Custom MCP server tools

#### What the model sees

Saving or enabling a custom server writes an `mcp-client` row; after the home patch reloads, that server registers its `mcp__<serverName>__*` tools for later requests. Importing and listing add no prompt or tool text themselves.

#### Token effect

Each enabled server adds its tool schemas and server instructions to every request until it is disabled or removed.

#### KV Cache effect

Adding, enabling, disabling, or removing a server changes the tool definition prefix and can reduce provider-side cache reuse from the first changed definition.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Official connector packages are not bundled here** — the tab lists QiLin's intended official connector package names and opens the install dialog, but the vendor connector bundles and their CLI/MCP account integrations are separate packages not ported in this change.
- **Custom server form is limited** — headers, environment variables, bearer tokens, OAuth settings, and connection probing are not editable; existing unmanaged keys in a row are preserved.
- **Patch layer only** — custom servers live in the home patch and are shown from that file, not from every composed bundle layer.

<a id="dev-note"></a>
### Dev Note

Brand icons, preview illustrations, locales, and the bundle detail documents originate from the upstream `client-ui-connectors` package and are rescoped to QiLin.
