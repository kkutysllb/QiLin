# Vendored Packages

This directory contains source-vendored copies of the Cordis framework and its foundation libraries. They are copied into this monorepo instead of being depended on via npm, so that the harness fully owns its framework layer (auditable, patchable, pinned).

All vendored packages are **renamed into the `@qilin-agent` scope** (`cordis` → `@qilin-agent/kylin`, `@cordisjs/plugin-<x>` → `@qilin-agent/kylin-plugin-<x>`): every harness package declares `@qilin-agent/kylin` as a peer dependency, so publishing the harness publishes this framework layer too, and a publication under the upstream names would squat them on the registry. Directory names and upstream version numbers are deliberately unchanged, so the manifest below still reads as an upstream snapshot. `pnpm-workspace.yaml#linkWorkspacePackages` makes those preserved semver ranges resolve these pinned workspaces, including imports from built `lib/`. The `hygiene` gate `verify-vendored-links` asserts every vendored name resolves to a workspace `link:` in `pnpm-lock.yaml` with no registry copy alongside. Schemastery's manifest additionally declares a conditional `exports` map (import → `.mjs`, require → `.cjs`): pnpm links the directory itself, so without `exports` Node's ESM resolver would fall back to `main` and load the CJS entry whose lazy `require('@qilin-agent/cosmokit')` can race ESM loading of the same linked module under module-hook hosts (vitest). Upstream MIT `LICENSE` files are preserved in each package directory.

This file covers the manifest, the local-modification log, and the procedure for **updating** an existing vendored package. To **add a new** one, see the cookbook guide: [docs/cookbook/adding-a-vendored-package.md](../docs/cookbook/adding-a-vendored-package.md).

The [Cordis rc.11 upgrade plan](cordis-rc11-upgrade-plan.md) records the earlier package scope, PR dependencies and disposition of the local modifications. The current vendored source was re-synced to the upstream `dsh-v0.4.0-rc.1` tag's `vendor/` directory (Cordis `4.3.0` lineage, upstream vendor release commit `eb17ffaf4cc9f1357d631af5628096bc682f9b90`), bringing the Fiber `signal`/`task()` lifecycle API and the `ctx.std` namespace with `std:timer`. Upstream release labels decouple from vendored source content (a release can bump vendor version fields without moving `vendor/*/src`), so capability judgements read the manifest and sources, never the version number alone.

## Manifest

Upstream workspace: `cordis-workspace` (local checkout: `~/repos/cordis-workspace`). Sourced from the upstream `dsh-v0.4.0-rc.1` tag's `vendor/` directory (upstream vendor release commit `eb17ffaf4cc9f1357d631af5628096bc682f9b90`), which carries Cordis `4.3.0`, Loader `1.3.0`, Include `1.3.0`, and the upstream local modifications P1–P19 plus the rc.1 Fiber-task changes. The upstream manifest table still lists older package commits; the versions below are the ones carried by the vendored manifests.

| Directory | npm name | Upstream name | Version | Upstream repo | Commit |
|---|---|---|---|---|---|
| `cosmokit/` | `@qilin-agent/cosmokit` | `cosmokit` | 1.11.0 | https://github.com/deepseek-harness/cosmokit | `eb17ffaf4cc9f1357d631af5628096bc682f9b90` |
| `schemastery/` | `@qilin-agent/schemastery` | `schemastery` | 3.21.0 | https://github.com/deepseek-harness/schemastery (`packages/core`) | `eb17ffaf4cc9f1357d631af5628096bc682f9b90` |
| `cordis/` | `@qilin-agent/kylin` | `cordis` | 4.3.0 | https://github.com/cordiverse/cordis (`packages/core`) | `eb17ffaf4cc9f1357d631af5628096bc682f9b90` |
| `loader/` | `@qilin-agent/kylin-plugin-loader` | `@cordisjs/plugin-loader` | 1.3.0 | https://github.com/cordiverse/cordis (`packages/loader`) | `eb17ffaf4cc9f1357d631af5628096bc682f9b90` |
| `include/` | `@qilin-agent/kylin-plugin-include` | `@cordisjs/plugin-include` | 1.3.0 | https://github.com/cordiverse/cordis (`packages/include`) | `eb17ffaf4cc9f1357d631af5628096bc682f9b90` |
| `group/` | `@qilin-agent/kylin-plugin-group` | `@cordisjs/plugin-group` | 1.3.0 | https://github.com/deepseek-harness/cordis (`packages/group`) | `eb17ffaf4cc9f1357d631af5628096bc682f9b90` |
| `timer/` | `@qilin-agent/kylin-plugin-timer` | `@cordisjs/plugin-timer` | 1.4.0 | https://github.com/cordiverse/cordis (`packages/timer`) | `eb17ffaf4cc9f1357d631af5628096bc682f9b90` |
| `hmr/` | `@qilin-agent/kylin-plugin-hmr` | `@cordisjs/plugin-hmr` | 1.3.0 | https://github.com/deepseek-harness/cordis (`packages/hmr`) | `eb17ffaf4cc9f1357d631af5628096bc682f9b90` |
| `logger-console/` | `@qilin-agent/kylin-plugin-logger-console` | `@cordisjs/plugin-logger-console` | 1.3.0 | https://github.com/deepseek-harness/cordis (`packages/logger-console`) | `eb17ffaf4cc9f1357d631af5628096bc682f9b90` |

Third-party dependencies of the vendored packages stay on npm: `@standard-schema/spec`, `yaml`, `chokidar`, `picomatch`, `@babel/code-frame`, `supports-color`, `node-addon-require-builtin`.

Intentionally **not** vendored (verified unused by this set): `reggol`, `@cordisjs/utils`, `@cordisjs/element`, `@cordisjs/fetch-file`, `@cordisjs/http`, `@cordisjs/unyaml` (dev-time YAML import hook only).

## Local modifications

After the `dsh-v0.4.0-rc.1` sync the vendored `src/` trees equal that tag's `vendor/` tree file for file; the Commit column names the upstream harness snapshot commit that carries this synced vendor tree, while the Upstream repo column names each package's source repository. The upstream snapshot carries its own patches P1–P19 (locale removal, lifecycle hardening, JSDoc enrichment, HMR watcher readiness, Include patch/YAML exports and persistence results, configuration access and volatile config, Loader module identity/lifecycle/explicit-colon ids, Web resolver and cache keys, and silent `.` → `:` service-key normalization), which are part of the snapshot and not relisted here. The remaining QiLin divergences from the upstream snapshot are listed below. Each entry has a stable ID: remove an entry when its divergence no longer exists, and never renumber or reuse IDs.

- **V2 · All `package.json` files**: regenerated for QiLin releases with `@qilin-agent` names, QiLin release versions (the upstream version each sync brought is in the manifest table), precise bundled-runtime and `lib/types/**/*.d.ts` / `.d.ts.map` file entries, source exports where applicable, and declaration metadata pointing at `lib/types`. Dependency and peer-dependency ranges follow upstream; `hmr` declares `esbuild` as a direct dev dependency because its source imports the `BuildFailure` type and pnpm's strict workspace resolution requires the owner package to name that dependency, `loader` requires `node-addon-require-builtin@^0.1.10`, and `include` depends on `yaml@^2.9.0`. The `repository` URL points at this repository and `engines` carries QiLin's Node range, so these files are the one vendored surface that is not an upstream snapshot.
17. **`@qilin-agent` rescope**: every vendored manifest `name`, every internal dependency entry among the vendored set, and every module specifier that reaches them use the scoped names in the manifest table's `npm name` column. Directory names, version numbers, and dependency ranges are unchanged, and no upstream runtime identifier is renamed — `Symbol.for('schemastery')` and Schemastery's `vendor:` metadata field keep their upstream values. Re-apply with `pnpm run rescope-vendor --apply` after a sync; the table's two name columns are the mapping, restated for consumers in [docs/rescope.md](../docs/rescope.md).
- **V28 · Local README copies**: `schemastery/README.md`, `loader/README.md` and `include/README.md` retain QiLin's local documentation from the previous sync rather than the upstream snapshot's README changes; no runtime behavior depends on them.
- **V29 · `cordis/src/utils.ts` legacy timer alias**: `normalizeServiceName` maps the old `timer` service key to `std:timer` for one compatibility window so DSH-era plugins that inject or read `timer` keep working. Upstream has no such alias. Remove this entry after the first post-3.1.15 release that drops legacy rc.1 plugin compatibility and re-sync the upstream file.

### Retired entries

- **V1, V3–V16, V18–V27 — superseded by the upstream snapshot.** Their behavior now lives in the upstream `dsh-v0.4.0-rc.1` vendor tree copied during the rc.1 sync (including the former V11 Include exports, V14 persistence, V15 configuration access, V22 volatile config, V23 module identity, V25 loader lifecycle, V26 cross-tree moves and V27 explicit ids containing `:`). The IDs are retired and never reused; QiLin's consumers were migrated to the upstream Include `parseEntryYaml` / `stringifyEntryYaml` / `PatchResult` API, colon-joined service keys, and `ctx[Context.root]`.

## Sync procedure

To update a vendored package from upstream:

1. In the upstream workspace, note `git rev-parse HEAD` of the relevant submodule or tag.
2. Copy the package's `src/` (and `bin.js`, `README.md`, `LICENSE` if changed) over the vendored directory.
3. Re-apply the local modifications listed above (or drop them if upstream made them unnecessary — update the log either way, retiring the ID).
4. Update the version and commit hash in the manifest table.
5. Run `pnpm install && pnpm run test && pnpm run build` at the repo root.
