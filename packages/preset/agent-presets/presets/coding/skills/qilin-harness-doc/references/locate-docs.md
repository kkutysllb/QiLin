# Locate documentation and sources

Answer for the running installation, not an unrelated checkout in the current working directory. Keep lookups read-only and cite the files and version used. The Host file-read tool can read Desktop's `app.asar`; use offset and limit for long files.

## Identify the installation

QiLin launches its shell from a verified profile or installation. Do not invent environment variables: QiLin does not export `DSH_INSTALL_DIR`, `DSH_PROFILE`, or `DSH_NODE_EXECUTABLE`, and the profile name is not an installation layout. The durable home is `$QILIN_HOME` (default `~/.qilin`); it holds profiles, sessions, user skills and authored presets, not the installation root.

When `cordis_inspect` is available, list the Host `Config` provider (`listConfigs`) for mounted entries and query one entry's `packageDir`; `Service` and `Tool` providers name the live registries. `plugin_manager` `list_bundles` reports each bundle's `availability` (`installation`, `profile`, or `missing`), `version`, and `source`. The running QiLin runtime version is the `version` in the `@qilin-agent/cli` or `@qilin-agent/app-boot` manifest of the installation you verified — not a copy resolved from a profile or another checkout.

## Source checkout

A checked-out QiLin tree contains `pnpm-workspace.yaml`, a root `package.json` named `@qilin-agent/root`, and `apps/cli/package.json` named `@qilin-agent/cli`. The loaded skill's own base directory can locate the candidate checkout: when it is `<root>/packages/preset/agent-presets/presets/coding/skills/qilin-harness-doc`, `<root>` is seven parents above. Verify the markers; a matching working-directory name is not evidence of the running installation.

Read `<root>/docs/user/index.md` for user documentation. Migration guides live under `<root>/docs/upgrade-guide/v<T>/`; the repository has no generated index, so list that directory and read each item's `guide.md` description as `references/upgrading.md` describes. Use `<root>/packages/README.md` to find the owning group, then `<root>/packages/<group>/<package>/README.md` and the owning file under `src/`. A checkout found only from the skill locates source but does not prove the running CLI version.

## Installed packages

Shipped packages resolve from the QiLin installation; profile-installed bundles live under the active profile's own installation. Use `plugin_manager` `list_bundles` or `cordis_inspect` `Config` to find a package directory rather than guessing a path from the shell's cwd. Read its `README.md` and, when present, the types under `lib/types/` or the owning `src/` file. Do not resolve a package from an unrelated checkout or a global npm prefix.

## Desktop

For the packaged Desktop app, confirm that the installation or loaded skill path lies inside `app.asar`. Read its manifest, docs, and package files through the Host file-read tool; `cordis_inspect` works for live providers. Native grep/glob, `ls`, `cat`, and the shell's `node` cannot traverse ASAR archives. Do not unpack the app to answer a question. For bounded directory listing inside the archive, read one directory through the Host runtime only when the available tools provide one; otherwise inspect the loaded skill's declared resources directly.

## Bounded lookup

Read one file at a time. Outside ASAR, search only a narrow known directory. Inside ASAR, never dump whole package trees. If a file is missing, state that limitation rather than substituting another version's documentation or source.
