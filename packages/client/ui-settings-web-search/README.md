---
description: "The Web search and fetch settings page on the qilin web client's Plugins page: one provider menu per capability over the web namespace, the Search API result count over web-deepseek-api, and legacy Messages search settings over web-search-deepseek."
kind: "package-reference"
---

# @qilin-agent/client-ui-settings-web-search

English | [中文](README.zh.md)

## Summary

Open **Plugins** in the sidebar and select **Web search and fetch** in the Official group to choose which provider web search and web fetch use. Each capability has its own menu: the official providers first, then every other registered provider, and **Automatic** where the deployment composes none. The page edits the Host namespaces `web` (the selection), `web-deepseek-api` (Search API result count and read-only YAML endpoint overrides), and `web-search-deepseek` (legacy Messages search), and exists while the Host serves `web`.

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

**Web search provider** lists the DeepSeek Search API and DeepSeek server-side search first, then any other registered search provider. Selecting the DeepSeek Search API shows **Results per search** (1–50); selecting the legacy server-side search shows its API key, Messages **Base URL**, and **Maximum searches per request**. **Web fetch provider** lists direct fetch and the DeepSeek Fetch API; the Fetch API shows no settings of its own here. A provider registered with a description shows it under its menu; a selected id the Host no longer registers stays selectable and marked **not loaded**. Automatic search uses the DeepSeek Search API and states that each search is billed to the configured DeepSeek API key, with the Search & Fetch guide link beside it.

The API key never rides a settings response: the page writes it through the credentials domain under the reference the legacy section names (default `DEEPSEEK_API_KEY`) and reports whether the Host holds one. Endpoint fields set in YAML (`searchBaseURL`/`searchApiKeyEnv`/`fetchBaseURL`/`fetchApiKeyEnv`) are read-only here: a tag names the fields that override and no control is offered. One **Save** writes the API section, then the legacy section, then the selection, so a selection takes effect only after the settings it uses have landed; a refused section keeps every draft for correction. Selecting a provider the deployment already composes clears the user override instead of storing a copy.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Host half is an empty `apply`, present only so the package holds a Loader row the client module system serves the browser half for. The browser half binds each namespace through `ctx.configForms.get` and stages edits over the shared `SettingsFormModel` of `ui-primitives`: `WebSearchCardController` keeps one form per namespace, computes each menu from `ctx.remote.web.listProviders()` with the official providers first, and re-reads the list on `web/providers-changed` and `connection/reset`. The key control is staged in the selection form as a secret write that calls `ctx.remote.credentials.set` under the reference its draft belonged to, re-reads `credentials/describe` after settings publications (batched per publication wave), and drops its draft when the control disappears or the reference renames. `credentials/reference-updated` refreshes the badge; the page registers into `plugins.item` through `ctx.configForms.whileServed` over the `web` namespace.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [ui-plugin-manager](../ui-plugin-manager/README.md) — the Plugins page and the `plugins.item` slot the page registers into.
- [ui-settings](../ui-settings/README.md) — the settings scope and the served-namespace watch the page rides.
- [ui-primitives](../ui-primitives/README.md) — the settings form model and fields the sections render.
- [web](../../web/web/README.md) — the web service whose provider registry and Remote the menus read.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package is a browser-side settings surface that registers no model surface.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **YAML endpoint overrides are read-only** — `searchBaseURL`/`searchApiKeyEnv`/`fetchBaseURL`/`fetchApiKeyEnv` set in a deployment composition are named by a tag but cannot be edited here; edit the composition to change them.
- **The provider list re-reads on three signals only** — provider registration changes, reconnects, and **Retry**; a provider the Host registers without any of them shows up on the next of those.
- **No billing selection** — the page offers no credential-mode menus; authentication follows the QiLin credentials domain and `DEEPSEEK_API_KEY`.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
