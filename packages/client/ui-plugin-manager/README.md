---
description: "Manage the profile's plugin bundles, their rows, and the plugins' configuration from the Plugins page."
kind: "package-reference"
---

# @qilin-agent/client-ui-plugin-manager

English | [中文](README.zh.md)

## Summary

Use the **Manage plugins** view, opened from the sidebar **Plugins** row, to manage the profile's installed bundles and the official bundles shipped switched off. The Installed workspace pairs a grouped, searchable sidebar — installed plugins, built-in settings sections, experimental extensions, and sections contributed by other plugins such as Connectors — with an adjustable detail column. Switch bundles and rows on and off, install once the Host reads the spec, watch pnpm's output, stop a run, and enable what it added. **Check for updates** compares the manageable layers with their registries; the **Plugin catalog** searches GitHub's plugin topic.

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

Open the **Plugins** page from the sidebar **Plugins** row. The page reads the inventory and the bundles through `api-remotes` when first opened; a Host without a managed profile shows the page as unavailable. Three category tabs split the inventory: **Built-in** lists the official plugins that registered a configuration page and the installation's promoted bundles; **Experimental** lists the bundles the installation ships switched off — off until switched on, without an uninstall, and tagged **Beta** — with a **More** entry for the catalogue's held-back experiments; **Third-party** lists the bundles the profile holds. Cards are listed by name, so switching a bundle on or off does not move its card. A dependency without a bundle patch is not a plugin and is not listed unless the profile selects it, in which case it carries a problem tag. Global configuration remains on the configuration pages this view hosts.

The page bar and the More list's back-and-title row stay pinned: the main header and the list share one scroll container, so header controls move with the scroll position until they reach their compact positions and follow the same coordinates back. The header keeps its resting layout height, so moving its controls never changes the list's scroll range, and a barely scrolling list can stop before the header is fully compact. With tabs present the subtitle and title scroll out and the tabs settle beside Refresh and Add plugin where space permits; on narrow pages the tabs and icon actions share a row beneath the heading where they fit, otherwise the tabs stay above the actions. The compact bar keeps 16px below its controls, macOS adds the frame's titlebar clearance, and only with the sidebar collapsed does it keep 8px above them in addition. Detail pages scroll their head row with their content.

A bundle's page shows the bundle's detail document first among its sections, without a heading of its own: the bundle's long description in the current UI language, as Markdown with images. It is the Markdown file that `meta.detail` in the bundle's `locale/<language>.json` names, otherwise the bundle's README, read by [`pluginManager.readBundleDetail`](../../boot/plugin-manager/README.md#bundle-detail-documents) in the [document order of `plugin-detail`](../../util/plugin-detail/README.md#document-order); the repository a bundle declares is not read. An installed bundle's document comes from its own files without network access, and an on-demand Official bundle's from the npm file CDNs at its offered version. While the document loads the section shows three skeleton lines; a bundle without a document shows no section; a failed read names its reason with **Retry**. Raw HTML is omitted, relative images load from the Host beside the document, relative links stay text, and a document taller than the section's height limit scrolls inside it. A bundle whose files are not installed, such as an on-demand Official bundle, is read from the npm file CDNs: its read first asks the Host's registry comparison and, when npmmirror answered fastest, reads it and its images from npmmirror first. An installed bundle's read does not wait for the comparison. Any profile change and a connection reset read shown documents again. Every built-in and experimental plugin detail page ends with a DSH/QiLin dual-engine adaptation note; third-party bundle pages and row pages omit it.

The Agent Teams Web UI and Auto Authorization Review packages have localized names and descriptions that follow the UI language. The Agent Teams layer (`@qilin-agent/agent-team-profile`) is a switched layer: the browser templates select it by default, so it is no optional bundle, yet this page lists it among the Experimental bundles with a switch, as [`SWITCHED_LAYERS`](../../util/official-bundles/README.md) names it; a refusal, or a write the Host can only apply at the next start, leaves the card's switch where it was and states the outcome on the card. The Session header's Team tag opens the Team page and does not select the layer. Their detail pages retain the full npm package name; other packages display their short package name and original description.

### Installing a bundle

**Add plugin** takes a package name with an optional version, a Git address, a tarball, or an absolute local path; the dialog says a package name is what follows `qilin plugin add` in a README. The chevron beside **Add plugin** offers the second path: **Have the Agent create a plugin** returns to the reusable blank session in the conversation view, where the request goes out as an ordinary message and any typed draft is kept. **Not sure what to enter?** under the field opens a guide that shows the three common forms with an example each; **Use example** drops one into the field. **Install** first asks the Host to read what the spec names (`pluginManager.inspect`): a name the list already shows, a name the registry does not have, a path without a package, a package without a bundle patch, or a spec pnpm would refuse comes back under the field as one sentence, with the spec kept for editing. An accepted spec opens the installing screen, which shows the package's name, one-liner, and version as the Host read them and folds pnpm's command and output behind **Show install details**. Each command line stays on one line and scrolls horizontally; selecting its text includes offscreen arguments. A finished install offers **Enable now**, which switches the new bundle on, closes the dialog, and scrolls the list to it; closing instead leaves it installed and off. A failed install says what went wrong in one line — the registry or network could not be reached, the package was not found, the disk is full, the profile is not writable, pnpm blocked a build script — with pnpm's output behind the details and **Retry** at hand; the Host has already put the profile files back. When pnpm blocked a dependency's install scripts, the failed screen lists the packages whose scripts wait for permission and offers **Allow these scripts and retry** in place of **Retry**; the Host saves the permission in the profile's `pnpm-workspace.yaml`, which a failed run leaves as pnpm wrote it, then runs pnpm again, and the installed screen names what was allowed. A successful installation does not certify that a module can activate. The failed screen names the step that failed as well: when the install command succeeded and enabling the bundle is what failed, it says so beside the run's reason, and the details show the Host's complete log path after the captured output (or say that no terminal output reached the details).

The **Registry** control beside the spec names the registry the install asks first, chosen from what the Host answers for `pluginManager.registries()`: pnpm's own configured registry, the configured fallbacks (npmmirror ships as one), and a typed address that must start with `http://` or `https://`. Opening the dialog reads that list and pings the public registries through `pluginRegistryProbe.fastest()`; when pnpm's own registry is npm's and the mirror is configured, the faster of the two is selected until the person chooses otherwise, and the last manual choice is remembered across dialogs. A run that cannot reach one registry continues through the next — while a private registry is asked alone — and the dialog names each attempt with the registry it asked; a failure no registry could answer for says which were tried.

During installation, **Cancel install** asks the Host to stop the run and shows **Stopping installation…** until the Host confirms. Loading the bundle cannot be cancelled. Once confirmed, the dialog returns to the spec, ready to install again, and a toast says the installation was cancelled; the manifest and lockfile are back as they were, while downloaded files can remain. Closing the dialog while the run is in progress asks the Host to stop it the same way, and the dialog closes once the Host confirms; while the Host prepares, stops, or loads, the dialog cannot be closed. A connection error does not confirm cancellation: the running screen says so and cancelling can be tried again.

### Checking for updates

The toolbar's check control asks the Host to compare every manageable layer — the installation's shipped bundles included — with its registry's latest version (`pluginManager.checkUpdates`) and reports each layer with a newer version as `current → latest`. **Update** removes the installed package and installs the offered version with the same selection through the Host's install path, leaving the layer's place in the profile as it is; a package that stays uninstalled after a failed installation is reported as such, and a change that waits for the next start says so in a toast that names why. A layer the registry could not answer for offers nothing, and when no layer is behind the block says everything is up to date. The block closes with its own control; a check that fails reports the reason in the block and can be run again.

### Browsing the plugin catalog

The plugin catalog below the cards searches GitHub for the repositories the `dsh-plugin` topic tags (`pluginManager.catalog`), most starred first, and pages through the answer with **Load more**. Each result shows the repository, its description, and its star count, and opens it on GitHub. **Install** puts the repository address into the install dialog as the spec, so the Host reads it and the person approves the installation there, exactly as for a typed spec.

### Updating a registry bundle

A third-party bundle installed from a registry, which the Host marks `updatable`, has a **Versions** section on its page above its rows. Opening the page asks the Host for [its newer versions](../../boot/plugin-manager/README.md#use-this-package) once; **Check again** asks again. The section shows one summary row: checking, up to date with the time of the last check, an update to the newest version that declares a bundle, accepts the running QiLin, and is neither deprecated nor a prerelease, newer versions that need a QiLin update with the QiLin peers they need, or a failed check with the registry that failed last and **Retry**. A summary with newer versions unfolds into one row per version, newest first, with its dist-tags, prerelease and deprecated tags, why it cannot be installed, its publication date, and **Update** for an installable version; the installed version closes the list. Below it, the registry that answered is marked **Fallback** when an earlier registry failed, beside the time of the check and **Show prereleases**. A failed check unfolds through **Details** into every registry asked, its role, what it failed with, and pnpm's words. Bundles installed from a link, a path, git, or a tarball, and Official bundles, show no Versions section. Older versions are never offered.

After the checks, the list toolbar says how many plugins can be updated, that all are up to date, or that some checks failed, and cards with an update show **Update available**. The detail head adds **Update to** with the offered version. During a manual refresh the Refresh button shows the current check count while checks run, and the toolbar keeps a screen-reader status sentence for the loading or checking step.

**Update** opens a confirmation with the installed and target versions, the registry it installs from, and that a failed installation keeps or reinstalls the installed version. While the Host runs the update the dialog lists the steps it announced and stays open. The outcome says that the new version runs, that it waits for a restart with the Host's reason, that the target was refused before anything changed, that removing the installed version failed, that the target could not be installed while the installed version stayed in place, that the update failed and the previous version was reinstalled, or that the reinstallation failed too and the plugin is not installed; a failed run unfolds pnpm's output. When the target installation leaves build scripts pending, the dialog lists them and offers **Allow these scripts and retry**; the Host saves those approvals before removing the old version, a stale approval refuses before anything changes, and a successful retry reports what was allowed. A long outcome scrolls inside the dialog while its footer stays visible. A lost answer says that the result is unknown and the list is read again.

### Switching a bundle

A bundle's page shows its full package name under the title, the spec that installs it elsewhere. A bundle's switch changes its layer selection. A profile with HMR recomposes before the operation completes; one without HMR, and a bundle a higher layer overrides, say so in a toast. A bundle the Host cannot read carries a problem tag and its reason on its page and cannot be switched on; one that provides the management components stays locked. An enabled bundle whose rows hold no active fiber carries a **Not running** tag and one line naming why: it declares no runnable row, every row it declares is switched off, a row failed to load, or this launch did not load it. A live row clears both. The Host answers with error codes, which the page's dictionary words; pnpm's and the Loader's own diagnostics are shown as they are. The page excludes the bundles every profile ships as its own composition (`@qilin-agent/base`, `@qilin-agent/web-app`, and the surface apps) from cards and counts even when the profile holds them as dependencies or the Host reports an error; the Host inventory remains complete. A shipped bundle the profile owns — one whose installed copy resolves ahead of the installation's, so it can be upgraded in place — is instead listed: its card carries the version the profile resolves, and its layer switch is locked with the reason, because dropping the entry would not survive the next load; the update itself is the updates list's action, and the layer's rows stay switchable.

### Switching one row of a bundle

A row's switch on the bundle's page calls `pluginManager.setPluginEnabled`, which writes the row's `disabled` override into the profile's `cordis.patch.yml`. The tree recomposes at once on a profile with HMR, so the row's host half unmounts or mounts while the rest of the bundle keeps running, and the page follows the client module graph without reloading. Rows show their fiber phase as the Host runs them. The switch appears only on a bundle that is on; a row without a live entry, or one the Host will not address through the profile patch, is locked with the Host's reason. A list longer than ten rows gets a filter over the row ids.

### Configuration pages

When a bundle contributes its own `plugins.bundle.config` entry, that entry is the bundle's configuration surface: the page renders it on the bundle's page and names no configurable plugin itself.

A plugin that carries its own configuration renders it on this page through three slots the page declares: `plugins.item` (list) for an official plugin, listed in the Official group by its `label`; `plugins.bundle.config` (keyed by the bundle's package name) for a bundle's own configuration, shown on the bundle's page between its description and its rows; and `plugins.row.config` (keyed by `<package name>#<row id>`) for one row's configuration, which gives that row a **Configure** control that opens the row's page — headed by the row's title, row id, and module, with the package description or, when it has none, the entry's `view: 'summary'`. The page asks every entry for two views through its owner props: `view: 'summary'` for the one-liner under the title, `view: 'page'` for the form with its own save control, and — for a `page` view whose Host entry the settings document serves — `form`, the shared `ConfigPageForm` (accepted values plus one atomic mutate) that the page reads from `ctx.configForms`; an entry that keeps its own controls ignores it. Only a save writes: the page draws the title, icon, and crumb, and the entry's form drops its staged edits when the page is left. The four host-plane pages the installation ships — the shell executor, the agent loop, subagent model selection, and the DeepSeek search provider — come from [ui-settings-plugins](../ui-settings-plugins/README.md), registered while the Host serves their namespaces. A bundle's browser half registers the same way.

```tsx ignore-check
ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
  name: 'plugins.bundle.config',
  key: '@acme/qilin-sidebar-bundle',
  locale: 'acmeSidebar',
}, ({ t, view, form }) => view === 'page' ? <SidebarForm t={t} form={form} /> : null))
```

The registration exists while the bundle is on, so a bundle that is off shows no configuration.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

The page's two lists and their Experimental badge read the installation's bundle admission from [`@qilin-agent/official-bundles`](../../util/official-bundles/README.md): the optional bundles the main list always holds, the ones the More list ranks last until the profile enables them, the built-in profile layers the page hides, and the bundles that carry the badge. The More list holds the badged bundles alone, and a bundle the catalogue no longer marks Experimental always stays on the main list, in the built-in group — promotion is one deletion from that set. A bundle the installation offers therefore reaches the page from one shared package instead of a client-side copy of its name.

Package management uses the profile's dependency records: installed bundles can be toggled and removed; installation-owned bundles remain locked. A selected bundle that neither the profile nor the installation holds also offers uninstall, which only removes it from the profile's bundle list. This distinction does not select startup failure policy.

<details>
<summary>Implementation internals — click to expand</summary>

### Registration

The browser plugin registers the Plugins page as the keyed `main` panel (`key: 'plugins'`) and its sidebar row (`sidebar.panellist`, id `plugins`, order 30, label from this package's dictionary) through `ctx.slots.inject()`, so the page follows late slot declaration, locale changes and teardown. The page is global and belongs to no Session; it occupies the center column while the sidebar stays visible. Display text comes from package metadata and the page's dictionary. Cross-plugin navigation goes through `ctx.pluginNavigation`, which aims the shared navigation store at a list or one bundle and calls `ctx.layout.selectPanel('plugins')` to select the panel.

### The store

`PluginManagerController` owns the bundle views, busy keys, notices, install progress and the uninstall confirmation. Each read asks the inventory whether the Host manages a profile, then joins `listBundles` with `listPlugins` into one view per bundle, whose rows carry the live entry's enablement and fiber phase. It coalesces overlapping reads, refreshes after operations, on `plugin-manager/changed`, and on reconnect, and ignores late results after disposal. Each official row shows the localized display text the Host reads from the bundle's exported locale files, falling back to the technical name and the manifest description; a package with copy of its own in the manager keeps that copy. A manual refresh keeps the cached list, shows a spinner on the Refresh control until the reads and the update checks it starts settle and at least 400 ms have elapsed, and ignores repeated requests; background reads never show it and check nothing. During that refresh the store publishes whether it is loading the list or checking a package position, and waits for a version check another action already started instead of starting a second one. With a loaded list, a failed manual refresh keeps the cached content and raises a `refresh-failed` toast on the frame-wide overlay seat, including after leaving the panel; before any successful read, the failure stays inline with Retry in a card whose retry keeps its own width. Install output is grouped by job id. The install dialog moves `idle → checking → starting → running → done | failed`, with `cancelling` and `applying` as the Host reports them. The check runs under an `AbortController` that going back or closing aborts, and its settlement is dropped; a run is stopped only through `pluginManager.cancelInstall`, whose answer the dialog waits for. A change the Host could not apply, a restart it waits for, and an override by a higher layer become toasts that retire on their own. The update check and the catalog search are reads of their own: each keeps its status and its failure text in the block that asked, so a failed lookup leaves the cards as they were.

### Configuration slots

The page's `main` registration declares `plugins.item`, `plugins.item.preview`, `plugins.item.control`, `plugins.bundle.activation`, `plugins.bundle.config`, `plugins.bundle.settings`, `plugins.row.config`, `plugins.add.actions`, `plugins.tab`, `plugins.section.detail`, and the `plugins.detail.*` list as its children, so the slots exist while the page does and a registrant's `ctx.slots.inject` waits for them. `configLedgerSource` projects the three ledgers into one observable — the official items in ledger order with their labels resolved in the active locale, and the bundle and row keys — cached until a ledger or the locale moves; the page binds it as `useConfigLedger` beside the store and never names a configurable plugin itself. Which page is open is page-local state: the cards, a bundle, or an official plugin. Other Client plugins contribute workspace sections through `ctx.pluginSections` — a keyed section list with each section's rows and, under `plugins.section.detail`, its detail view — and open them with `ctx.pluginNavigation.openSection(id, target)`; `ctx.pluginNavigation.openBundle(packageName)` still opens bundle details without changing the current Session, and an absent bundle displays the list. Package failures render through `PackageErrorNotice` with collapsible diagnostics, and the page's client-plugin synchronization failures render through `ClientSyncNotice` with a retry, independent of the Host's bundle list. Selection reconciles against the Host inventory: a package the Host confirms removed drops out of the selection without treating refresh failures or upgrade intermediates as removals. A registration lives with the browser half that made it. `qilin-client-modules` attaches a package's browser half to the Loader row whose specifier is the bare package name, so every page a bundle registers for itself goes away when that row is switched off; a sub-plugin whose page must outlive the other rows ships as its own package. Official plugin cards render their `docs/preview*.svg` hero images through the build-time `__QILIN_OFFICIAL_PREVIEWS__` index, so the web bundle ships only the previews the built-in packages actually carry, and the shared `plugins.detail.shell` Factory gives the page's detail views and external section details one hero, 16:9 preview stage, and facts-block implementation with `PluginDetailSkeleton` covering its loading state.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

These pages cover the Settings tab, the Remote calls, and the Host-side manager.

- [ui-settings](../ui-settings/README.md) — the Settings shell; [ui-settings-plugins](../ui-settings-plugins/README.md) — the official configuration pages that register into this page's slots.
- [api-remotes](../../api/remotes/README.md) — the Remote BFF surface behind `pluginManager.*` and `pluginInventory.*`.
- [plugin-manager](../../boot/plugin-manager/README.md) — the Host-side manager this page drives.
- [official bundles](../../util/official-bundles/README.md) — the bundle admission and placement lists this page reads.
- [ui-settings-plugins](../ui-settings-plugins/README.md) — the official configuration pages that register into this page's slots.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package is a browser-side management surface that registers nothing model-facing.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits define the reach of the management view; they are current package constraints.

- **Only bundles are managed** — a dependency without a bundle patch is refused before it installs; one the profile already holds is left off the page unless the profile selects it, and loading plain plugin modules stays a file operation.
- **Rows show a phase, not a reason** — a failed row reads as failed without the Host's error text; the Host log has it.
- **One install at a time** — the dialog runs one pnpm command; a second spec waits for the first to finish.
- **Updates follow the registry's `latest` tags** — the check offers the layers the profile manages and upgrades them to their latest version; pinning a specific version still means typing the spec.
- **The management view is a standalone main panel** — the keyed `main` registration and its child slots stay with this package; the sidebar row selects it without opening Settings.
- **A lost installation reply is not recoverable** — the Host exposes no `waitForInstall`, so the dialog reports a transport failure instead of asking the Host for the run's result.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
