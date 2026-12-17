---
description: "Compatibility row for native tool registration; QiLin's shared ToolRuntime already exposes scoped tools directly."
kind: "package-reference"
---

# @qilin-agent/tool-registry-native

English | [中文](README.zh.md)

## Summary

This package preserves the native-registry profile row used by compositions that mount native tool registries. In QiLin the shared ToolRuntime serves scoped tools directly, so the plugin contributes no separate root registry and holds no state.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the row when a composition names a native tool registry:

```yaml
- name: '@qilin-agent/tool-registry-native'
```

The row injects `tools` and does nothing else.

## Model Experience

None, as this compatibility row registers no prompt, tool, or model-visible output.

#### KV Cache effect

None.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Compatibility only** — the package is a no-op compatibility surface; QiLin's ToolRuntime owns tool registration and dispatch.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
