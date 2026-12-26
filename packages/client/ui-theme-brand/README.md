---
description: "QiLin brand color skin for the Web client: alias-token overrides layered over the user's active light or dark palette."
kind: "package-reference"
---

# @qilin-agent/client-ui-theme-brand

English | [中文](README.zh.md)

## Summary

Mount this plugin beside [`ui-theme`](../ui-theme/README.md) to ship selectable color packs. Each pack registers one `ctx.theme` skin: the user's `light`, `dark`, or `system` preference and every base token stay untouched, and only the alias tokens the pack owns are replaced while it is selected. Packs carry the product's own palette plus neutral alternatives, identified by their palette rather than a product name. Unloading the plugin restores the platform palette because every registration is a Kylin effect, and the durable skin choice survives its provider so a later load restores the user's pick.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The `qilin` profile mounts this package through its bundle patch, so no configuration is required; the same patch sets `skin: qilin` on the `ui-theme` row, making the dark-gold pack the product default. The package's node half registers every pack's canvas colors with the Host boot registry, so the first paint already uses the selected pack's background. A deployment that wants another palette with the same base theme ships its own pack and selects it through the appearance row; the light/dark/system preference keeps composing underneath. Any user who picks a different pack switches away from the default, and the choice persists across restarts. The desktop welcome page and the Windows installer palettes are generated from the product pack by `apps/desktop/scripts/gen-desktop-theme.ts`, whose `--check` gate rejects stale artifacts.

### Shipped packs

| Id | Label | Light canvas | Dark canvas | Accent (light / dark) |
|---|---|---|---|---|
| `qilin` | 玄金 / Xuanjin | `#f8f5ee` | `#0d0b09` | `#8f6f2e` / `#c9a24a` |
| `blush` | 浅樱 / Blush | `#fbf6f4` | `#141010` | `#b25b74` / `#f2bccb` |
| `mono` | 黑白 / Mono | `#f4f4f4` | `#000000` | `#1a1a1a` / `#f2f2f2` |
| `verdant` | 墨绿 / Verdant | `#f1f6f2` | `#0a120e` | `#2f6b4b` / `#8fd0a8` |

A pack covers the same semantic families in every scheme — accent, link, canvas and layer surfaces, sidebar, component fills, ink labels, hairlines and hovers, the secondary button family, and the code/scrollbar reading surfaces — so switching packs never leaves a component on the previous palette. Module and card fills (`--qilin-alias-bg-module-platform`, `--qilin-alias-card-fill`, `--qilin-alias-bg-layer-4`) follow each pack's recessed selector or hover-solid fill, so cards, tabs, tags, and form fields repaint with the skin. Tokens a pack does not name stay with the base palettes.

The dark-gold pack is the "Xuanjin" landing VI in both schemes: the dark values transplant the landing tokens verbatim, the light values derive the warm-paper counterpart ([decision note](../../../.agents/notes/implemented/architecture/2026-09-14-xuanjin-dual-scheme-palette.md)). Its tokens are grouped by family in [packs/qilin.ts](src/packs/qilin.ts).

| Role | Token | Light | Dark |
|---|---|---|---|
| Accent | `--qilin-alias-brand-primary` | `#8f6f2e` (gold-700) | `#c9a24a` (gold-500) |
| Canvas | `--qilin-alias-bg-base` | `#f8f5ee` (paper) | `#0d0b09` (landing bg) |
| Sidebar | `--qilin-specific-sidebar-fill` | `#f1ece0` | `#0d0b09` |
| Link | `--qilin-alias-link` | `#7d6126` (5.3:1 on paper) | `#f3dc9e` (14.5:1) |
| Seal | `--qilin-specific-brand-seal-fill` | `#b7352c` | `#c94a40` |

Feature components consume these through the `--qilin-alias-*` aliases they already use, so the palette reaches the sidebar, composer, conversation, and deliverables without any component being aware of QiLin. Hover keeps each platform's convention (dark brightens toward gold-300, light deepens toward the link gold), state colors and the ongoing blue stay with the base palettes, and `--qilin-specific-brand-seal-fill` carries the seal's own cinnabar for surfaces that must match the stamp; its two values are stops of the seal gradient in `ui-brand`.

<a id="dev-note"></a>
## Dev Note

None.

<a id="model-experience"></a>
## Model Experience

None, as colors are browser presentation and never enter a model request or the session log.

#### KV Cache effect

None; the theme contributes no prompt text.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Tokens without a current component consumer stay with the base palettes; a future consumer that needs the warm values joins this skin rather than re-deriving them.
- The spec mounts the production theme runtime and a real boot registry, and the bundle spec asserts the product patch sets `skin: qilin`. A browser-rendered assertion for the assembled surface is still manual.
- A skin the user selects but whose provider is disabled keeps the base scheme background for the pre-plugin frame, because the boot registry only knows colors from mounted providers.
