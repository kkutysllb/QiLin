# Agent Note: Change requests and worktrees are Session-panel surfaces

Status: implemented

English | [中文](2026-12-17-forge-worktree-panel-merge.zh.md)

## Problem

The forge panel lived in the right Sidebar as its own `forge-panel` tab kind, behind a Session header button that opened and closed it, while the worktree setup/state and the local changes lived in a second `forge-changes`-address surfaces. DSH has since folded the standalone Git worktree bundle into its change-request and worktree bundle and moved the change-request, checkout, and local-changes views into the Session panel's Environment area, leaving no Sidebar tab or header button for them. QiLin's forge UI still carried the Sidebar tab, its guide entry, the header toggle, and the separate "Git 工作树" standalone plugin card.

## Decision

Align the forge UX with DSH's merged form:

- **Sidebar tab removed.** `client-ui-forge` registers no `forge-panel` tab type, no `sidebar.right.pane.tab` body/title, no guide entry, and no `conversation.session.header.utilities` button. The `forge-changes` changes view stays a Sidebar resource tab (opened from the Session-panel rows and the change-request card's view action). `ForgeTab`, `ForgeTabTitle`, `HeaderButton`, and `LocalChangesCard` are deleted; `ForgeChangesService.kinds` drops the removed `panel` member and keeps `changes`.
- **Session panel surfaces.** The Session panel's Environment section gains three rows after the project row (order 20/30/40): the checkout row (branch/worktree kind, path tooltip, directory context menu, Restore for a removed worktree, also refreshing on mount and window focus), the local-changes row (changed-file count with added/deleted lines, opens the changes view, Create change request in its menu when eligible), and the connection row (stream lost notice with Retry). A new `change-requests` section (order 100, first custom section after Environment) renders the bound change-request cards with sign-in status, per-Session expand/unfold choices in an exclusive `createChangeRequestsSectionStore`, and the existing `forge.change-request.card.actions` child slot; its title count registers in `conversation.session.panel.section.actions`.
- **Standalone worktree card retired from the page.** `@qilin-agent/experimental-tool-worktree` moves from `MORE_BUNDLES`/`EXPERIMENTAL_BUNDLES` into `HIDDEN_BUNDLES`, matching the upstream where the standalone tool bundle has no card and the combined "变更请求与工作树" bundle carries the worktree tools. `SUPERSEDED_BUNDLES` keeps retiring a selected standalone entry when the combined forge bundle is enabled.
- The forge bundle's own card stays: DSH also lists "变更请求与工作树" as the single experimental bundle.

## Alternatives considered

**Keep the Sidebar tab and add the panel section beside it.** Two homes for the same change requests, a header button to hide or show the tab, and the Environment rows in a second place. DSH removed the Sidebar surface when the panel was added; the port follows that shape.

**Keep the standalone worktree card and only hide it when the forge bundle is enabled.** The Plugins page would still show two cards for one capability and let a person enable duplicate `worktree`/`tool-worktree` rows; hiding the standalone bundle fixes the duplication the SUPERSEDED mapping was only patching.

## Consequences

The right Sidebar loses the change-request overview tab and the Session header loses the forge toggle; opening the changes view still happens from the Environment row or a card. The Session panel now carries the Git checkout, local changes, disconnect state, and bound change requests. Snapshots/e2e that captured the Sidebar guide or the header utilities change shape. `ForgeChangesService.kinds` has one member; any external consumer that named `panel` must drop it.

## Verification

- `pnpm vitest run packages/experimental/client-ui-forge packages/util/official-bundles packages/client/ui-plugin-manager packages/boot/app-boot/tests/profile.spec.ts packages/experimental/forge-bundle packages/experimental/tool-worktree packages/experimental/worktree` — 1447 passing, including the new Session-panel forge spec (rows, section, sign-in, fold, card actions) and the updated mount registrations.
- `pnpm run typecheck` is clean; `pnpm run verify-client-ui-i18n` passed; `gen-client-catalog` regenerated the slot catalog.
