# QiLin version and plugin compatibility

Read the running QiLin version before declaring a compatibility requirement. `plugin_manager` `list_bundles` reports each bundle's `version` and activation diagnostics; `cordis_inspect` can read the `Config` entry of a mounted package and its `packageDir`. Otherwise identify the installation per `references/locate-docs.md`: the `version` in the installed `@qilin-agent/cli` or `@qilin-agent/app-boot` manifest is the runtime version. A `package.json` under a profile's `node_modules`, a lockfile, or an unrelated checkout may be an older copy and does not identify the running version.

QiLin ≥3.1 checks `@qilin-agent/*` entries in `peerDependencies` against the running runtime version. An incompatible plugin is refused with the code `incompatible-version`, carrying `runtimeVersion`, the plugin's `requirements`, and the unmet ranges. QiLin does not read an `engines.dsh` field; declare the runtime peer instead:

```json
{ "peerDependencies": { "@qilin-agent/tools": "^3.1.13-rc.3" } }
```

Use the running version as the lower bound, copied exactly with any prerelease suffix: for a running `3.1.13-rc.3`, `^3.1.13` rejects it while `^3.1.13-rc.3` accepts it. Prereleases take part in matching, so `^3.1.13-rc.3` accepts `3.1.13-rc.4`, `3.1.13`, and `3.2.0`, but not `3.1.12`. `workspace:^`, `workspace:~`, and `workspace:*` refer to the current runtime; other empty or invalid ranges are incompatible. Only harness packages in `@qilin-agent/*` count: the vendored framework packages `@qilin-agent/kylin`, `@qilin-agent/cosmokit`, `@qilin-agent/schemastery`, `@qilin-agent/node-addon-system`, and `@qilin-agent/kylin-plugin-*` are versioned independently and ignored by this check. A plugin without runtime peers loads on any version.

Correct the range rather than requesting a version exemption for a plugin you are writing. An exact-version exemption (`qilin plugin allow-version` or the plugin manager) accepts the risk for one `name@version` on one runtime version; it is a risk acceptance, not a fix.
