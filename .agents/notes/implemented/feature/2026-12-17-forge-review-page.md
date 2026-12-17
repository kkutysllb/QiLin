# Agent Note: The forge Code review page comes to the Session panel and left sidebar

Status: implemented

English | [中文](2026-12-17-forge-review-page.zh.md)

## Problem

After the change-request and worktree bundle was merged and its Session-panel surfaces were ported, QiLin still lacked the DSH Code review entry: enabling the bundle showed no left-sidebar navigation row and no review page. The forge client package was a 2026-11-16 snapshot of `client-ui-forge`, so the review page, its streams, its conversation chat tab, the review tab type, and the updated changes view, change-request card, and host settings were absent. The sidebar also had no place for the count of change requests that ask the user for a review.

## Decision

Bring `experimental/client-ui-forge` up to the DSH version that ships the Code review page, keeping QiLin-only extensions:

- **Host.** Sync the host files (`index.ts`, `panel.ts`, `states.ts`, `worktree.ts`, `parse.ts`, `review-cache.ts`, `types.ts`) and add `viewer-lists.ts`, `local-write.ts`, `restore.ts`, and `branch-name.ts`. The new `review*` Remote methods name change requests by URL and need no Session; the page's lists and count stream only while a reader streams them. Keep QiLin's `git-workspace.ts` Remote methods (snapshot, branch, commit, push, compare, GitHub CLI) and its config (`ghCommand`, `ghTimeoutMs`).
- **Client.** Sync `src/client/**`, including `review-page/` (list, detail, status, activity, chat, navigation count, store), `ReviewTab.tsx`, `review-address.ts`, the updated `ChangesTab.tsx`, `ChangeRequestCard.tsx`, `ChangeRequestOverview.tsx`, `HostSettings.tsx`, `WorktreeNameDialog.tsx`, and the "Forge.module.css" sheets. The host settings row stays GitHub-only because QiLin has no GitLab provider.
- **Left sidebar.** `ui-sidebar` gains the `sidebar.panellist.trailing` list slot, the `sidebar.panel.trailing` Component Factory, and the row-end rendering and styles. Rows without a declared section keep joining the Extensions (`扩展`) section, so the Code review row appears under that header beside other plugin panels.
- **Primitives.** Add `MarqueeText`/`useHoverMarquee`, `IconEyeOutlineRegular`, and `IconFilesDiffOutlineRegular`, extend `Menu` with `search`, `submenuBackLabel`, and selected submenu rows, extend `HoverCard` with `side`/`gap`/`surface`, and extend `Modal` with `tone="warning"`. The theme gains the `--qilin-alias-card-fill*` and `--qilin-alias-hovercard-*` tokens their sheets name (with their `--dsw-*` compatibility aliases).
- **QiLin conversation adaptation.** QiLin's `ui-conversation` has no workspace-picker handler or `headline` input for embedded conversation content yet, so the review chat tab drops `connectWorkspace`/`workspaceFailed`/`moveTo` and the `headline` owner prop; the conversation still starts in the matching or most recent Workspace and embeds the shared Chat view. The mount also no longer listens to the Workspace bulk-archive event that QiLin's workspace plugin does not emit; the single-Session archive notice keeps its worktree cleanup behaviour.
- **Tests.** Port DSH's forge tests (76 files, 1,819 cases) and keep QiLin's `git-workspace.host.spec.ts`; adapt expectations to QiLin's synchronous-free harness (`plainSession` is async), the conversation contract above, and the repository's fixture providers.

## Alternatives considered

**Write a QiLin-only review page over the old changes view.** Less code copied, but it would fork the review UI from DSH right after the previous alignment established the merged shape, and the unchanged old `ChangesTab`/`ChangeRequestCard` lacked the pieces the page reads (status control, review state, check rows, worktree naming).

**Keep the old QiLin forge client and add only a nav row.** The page needs host streams and URL-addressed read/action methods that did not exist; a stub would not open or show change requests.

## Consequences

- The forge client and host now match the DSH implementation of this release; the `review*` Remote surface and `viewer-lists` are available to other plugins, and the catalog generator (when the unrelated type-link baseline is resolved) should list them.
- The left sidebar shows a count badge for change requests that ask the reviewer, which required the new trailing seat; `ui-primitives` gained new exports, so the shell's static module table must be rebuilt with the changed bundles.
- QiLin's embedded review conversation has no Workspace picker inside the chat tab and uses the default hero headline; picking another Workspace there is deferred until `ui-conversation` carries the upstream handler and headline input.
- Some style-gate failures in `ui-theme` (corner-shape, neutral hairline borders, focus-ring token, unresolved tokens) and the type-link catalog checks are pre-existing repository baseline issues outside this change.

## Verification

- `pnpm vitest run packages/experimental/client-ui-forge/tests` — 76 files, 1,819 tests passing.
- `pnpm vitest run packages/client/ui-sidebar/tests packages/client/ui-primitives/tests` — passing; the icon count test now covers 108 glyphs (216 icon exports).
- `tsc -b tsconfig.host.json` and `tsc -b tsconfig.client.json` — no errors.
- `pnpm run gen-client-catalog`, `pnpm run verify-client-catalog`, `pnpm run verify-client-ui-i18n` — clean.
