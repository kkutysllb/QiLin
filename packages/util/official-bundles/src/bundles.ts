/**
 * The bundle package names the QiLin installation offers, hides, orders, marks
 * experimental, or installs on demand. The Host admits bundles from these lists
 * and the Plugins page renders from them, so neither keeps a copy of its own.
 */

/**
 * Built-in profile layers and bundles with no page of their own. Their Host
 * availability and activation stay intact; the Plugins page leaves them out.
 * The automation tasks layer is always on and has no switch at all, so the page
 * keeps no control for it.
 */
export const HIDDEN_BUNDLES: ReadonlySet<string> = new Set([
  '@qilin-agent/base',
  // The Team collaboration switch lives in the conversation, not on the page;
  // an installed profile still lists it in dependencies, so the page must
  // still recognize it instead of surfacing it as an unrecognized plugin.
  '@qilin-agent/agent-team-profile',
  // The standalone worktree tool bundle is folded into the change-request and
  // worktree bundle; the combined layer enables the same tools, so the
  // standalone package keeps no card of its own.
  '@qilin-agent/experimental-tool-worktree',
  '@qilin-agent/web-app',
  '@qilin-agent/headless',
  '@qilin-agent/sdk-app',
  '@qilin-agent/acp-app',
  '@qilin-agent/sdk-minimal',
  // Retired below, but kept out of the page: an installed profile still lists it
  // in dependencies, so it would otherwise surface as an unrecognized plugin.
  '@qilin-agent/experimental-schedule-bundle',
  '@qilin-agent/cua-mcp',
])

/**
 * Shipped profile layers the Plugins page lists with a switch, as it lists the
 * optional bundles. The browser templates select each one by default, so none
 * is an optional bundle (`OPTIONAL_BUNDLES`), yet a person switches it off and
 * on again from its card. An empty set means every shipped layer is either
 * hidden or switched from a per-feature control instead.
 */
export const SWITCHED_LAYERS: ReadonlySet<string> = new Set([])

/**
 * The optional bundles the Plugins page always holds on its main list, in this
 * order. {@link MORE_BUNDLES}, not this list, decides whether a bundle appears
 * on the main list.
 */
export const EXTENSION_BUNDLES: readonly string[] = [
  '@qilin-agent/kylin-images-bundle',
  '@qilin-agent/animations-bundle',
  '@qilin-agent/skills-bundle',
  '@qilin-agent/experimental-forge-bundle',
  '@qilin-agent/experimental-voice-input-bundle',
  '@qilin-agent/experimental-auto-review',
  '@qilin-agent/experimental-client-ui-connectors',
]

/**
 * The bundles the product ships as always-on built-ins: the Plugins page hides
 * their switch and the Host refuses to disable them, so a profile hand-edit, a
 * stale toggle, or a CLI call cannot strand a surface the product guarantees
 * (变更请求与工作树 is part of the product, not a preview).
 */
export const ALWAYS_ON_BUNDLES: ReadonlySet<string> = new Set([
  '@qilin-agent/experimental-forge-bundle',
])

/**

 * The optional bundles the main list leaves out until the profile enables them;
 * the More list holds every eligible bundle and ranks these last, in this order.
 */
export const MORE_BUNDLES: readonly string[] = [
  '@qilin-agent/experimental-cot-translation-bundle',
  '@qilin-agent/experimental-timeline',
  '@qilin-agent/experimental-terminal-bundle',
  '@qilin-agent/experimental-session-search',
  '@qilin-agent/experimental-session-titles-bundle',
  '@qilin-agent/experimental-badge-skill-bundle',
  '@qilin-agent/experimental-ralph-bundle',
  '@qilin-agent/experimental-plugin-market-bundle',
  '@qilin-agent/experimental-deepseek-chat-import',
  '@qilin-agent/experimental-session-auto-resume',
]

/**
 * Official bundles the Plugins page marks with the Experimental badge. A bundle
 * outside this set renders without the badge and belongs to the built-in plugin
 * group, so promotion is one deletion here rather than a rename of the packages.
 */
export const EXPERIMENTAL_BUNDLES: ReadonlySet<string> = new Set([
  '@qilin-agent/experimental-auto-review',
  '@qilin-agent/experimental-badge-skill-bundle',
  '@qilin-agent/experimental-cot-translation-bundle',
  '@qilin-agent/experimental-plugin-market-bundle',
  '@qilin-agent/experimental-ralph-bundle',
  '@qilin-agent/experimental-session-search',
  '@qilin-agent/experimental-session-titles-bundle',
  '@qilin-agent/experimental-terminal-bundle',
  '@qilin-agent/experimental-voice-input-bundle',
  '@qilin-agent/experimental-deepseek-chat-import',
  '@qilin-agent/experimental-client-ui-connectors',
  '@qilin-agent/experimental-timeline',
  '@qilin-agent/experimental-session-auto-resume',
])

/**
 * Bundles the product no longer ships. A profile that still selects one keeps
 * booting: app-boot drops the name from `qilin.profile.bundles` while loading the
 * profile and reports the removal, instead of failing on a bundle nothing installs.
 */
export const RETIRED_BUNDLES: ReadonlySet<string> = new Set([
  '@qilin-agent/experimental-inspector-profile',
  // Its three rows (time-context, schedule, ui-schedule) joined the default Web
  // composition, so the always-on automation surface no longer needs a bundle.
  '@qilin-agent/experimental-schedule-bundle',
  // Superseded by the forge bundle: a profile that still selects the standalone
  // worktree bundle drops it at load, so the forge rows are the only ones applied.
  '@qilin-agent/experimental-tool-worktree',
])

/**
 * Bundles renamed by a package move, keyed by the retired name. App-boot
 * rewrites the name in `qilin.profile.bundles` (and its `dependencies` key)
 * while loading a profile, so an installation that predates the rename keeps
 * booting on the shipped replacement without editing files by hand.
 */
export const RENAMED_BUNDLES: Readonly<Record<string, string>> = {
  '@qilin-agent/experimental-agent-team-profile': '@qilin-agent/agent-team-profile',
}

/**
 * Bundles a profile's selected bundle replaces, keyed by the replacing bundle. The
 * forge bundle inserts the same `worktree` and `tool-worktree` rows the standalone
 * worktree bundle ships, so a profile that keeps both selects duplicate ids and the
 * rows those ids feed stay read-only; selecting the replacing bundle retires the other.
 */
export const SUPERSEDED_BUNDLES: Readonly<Record<string, readonly string[]>> = {
  '@qilin-agent/experimental-forge-bundle': ['@qilin-agent/experimental-tool-worktree'],
}

/**
 * Public QiLin releases the Plugins page offers for on-demand installation.
 * Nothing named here ships inside the QiLin distribution: selecting one installs
 * it into the running installation before its profile layer applies, and the
 * generated catalog in `@qilin-agent/app-boot` carries its display metadata.
 * The list is empty while the product ships no on-demand provider backend, and
 * every consumer then offers nothing and shows no on-demand affordance.
 */
export const ON_DEMAND_BUNDLES: readonly string[] = []

/**
 * Official connector bundles: public QiLin release members published at the
 * QiLin version and installed separately. The installation does not ship them;
 * the Connectors tab lists them from this order, and
 * `OFFICIAL_CONNECTOR_CATALOG` embeds their package-owned metadata.
 */
export const CONNECTOR_BUNDLES: readonly string[] = [
  '@qilin-agent/feishu',
  '@qilin-agent/wecom',
  '@qilin-agent/dingtalk',
  '@qilin-agent/tencent-meeting',
  '@qilin-agent/notion',
  '@qilin-agent/tencent-docs',
  '@qilin-agent/linear',
]
