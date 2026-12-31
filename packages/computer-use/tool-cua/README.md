---
description: "Choose which Agent presets can operate authorized desktop applications and how they call native Computer use."
kind: "package-reference"
---

# @qilin-agent/tool-cua

English | [中文](README.zh.md)

## Summary

Enable Computer use for one Agent preset while the Host's native provider is running. Choose a standalone program or a raw tool. Other presets keep their own settings, and application grants remain on the Host.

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

Add this row to the preset's `agent.cordis.yml`. Omit the row or set `disabled: true` alongside `name` to disable the tool, instructions and skill for this preset. Turning off Computer use on the Plugins page withdraws it from every preset and preserves each preset's choice.

```yaml
- id: tool-cua
  name: '@qilin-agent/tool-cua'
  config:
    exposedTool: cua_run_code
```

The shipped `coding` and `standard` presets mount this row with `exposedTool: cua_run_code`. Set `exposedTool: cua` for direct tool calls, or for `tools.cua` inside `run_code`. The `exposedTool` default is `cua_run_code`; see the generated [configuration catalog](../../../docs/config-catalog.md#qilin-agenttool-cua). A provider configured with `agentPreset: false` serves only raw calls, so a `cua_run_code` row receives the raw `cua` tool instead.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation details</summary>

[The plugin](src/index.ts) subscribes to the Host's optional `cuaTools` service in the preset scope. Unloading the provider withdraws the contributions from every preset. Updating a preset affects new Agents while existing Agents retain their preset revision.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Computer use](../cua/README.md) covers permission settings, runtime requirements and operation instructions.
- [Agent presets](../../preset/agent-presets/README.md) describes preset compositions.

<a id="model-experience"></a>
## Model Experience

### Computer use

#### What the model sees

The selected tool, its [operation instructions](../cua/README.md#model-experience) and the optional `computer-use` skill belong to the same scope.

#### Token effect

Omitting the plugin removes the tool schema, instructions and packaged skill listing from the preset.

#### KV Cache effect

Changing tool availability can change the request prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The Host must enable native Computer use. A provider configured with `agentPreset: false` supplies only the raw form.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
