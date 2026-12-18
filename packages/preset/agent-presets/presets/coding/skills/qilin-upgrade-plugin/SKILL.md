---
name: qilin-upgrade-plugin
description: Use when installed QiLin plugins stopped loading after a QiLin upgrade, or when asked to find, fix, re-enable, upgrade, or check compatibility of profile plugins against the running QiLin version.
---

# Upgrade installed plugins

QiLin refuses a plugin whose declared runtime peers reject the running version: it skips the bundle, or disables one plugin row with an `incompatible-version` diagnostic. The `plugin_manager` tool and the references below own their rules; this skill owns the order to apply them.

Loading this skill does not authorize changes. Report unless the user asks for a fix.

## 1. Find what is blocked

`list_bundles` and `list_plugins` report the two levels; read their results as the tool documents them. A refused row and a row the user switched off both show as inactive. `plugin_manager` results and startup diagnostics carry the reason; the Host log or the profile's launcher output reports skipped bundles and disabled rows. Ask the user for that output when the session lacks it.

- `enabled` records the saved selection, not the compatibility verdict: a plugin the user disabled after it broke is still refused.
- Each compatibility refusal names `runtimeVersion` and the plugin's unmet `requirements`; record each blocked package, its resolved version, `source`, and the newest release its requirements accept.

## 2. Classify it

Read `../qilin-harness-doc/references/upgrading.md` and follow it for the release delta; it owns how to pick the guides and the starting release. Then decide:

- **Stale declaration**: the runtime peer ranges exclude a release that runs the plugin, and no applicable guide item reaches a surface the plugin uses.
- **Changed surface**: the plugin uses something a guide item renamed, removed, or changed.

A refusal naming another version than you inspected means the profile resolves a different copy.

## 3. Apply the fix

Where the fix can land decides the action:

- **A `link:` or `file:` source**: widen a stale `@qilin-agent/*` peer range, or apply the guide item; rebuild if the plugin ships built files. Read `../qilin-harness-doc/references/version.md` before editing a range.
- **A registry release**: install a release whose requirements pass; the tool's compatibility check decides.
- **The QiLin installation**: report it; do not edit packaged copies.

Follow the `nextStep` in each change result. Never patch a registry-installed copy under the profile's `node_modules`. A version exemption is a risk acceptance, never a fix.

## 4. Re-enable and verify

Restore what the refusal disabled, then follow `application` and `nextStep`. A still-denied row is denied again on the next composition.

Verify with fresh `list_bundles` and `list_plugins` results and one operation of each plugin. Report the version, the requirement before and after, and any remaining risk.
