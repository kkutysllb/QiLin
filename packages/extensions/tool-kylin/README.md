---
description: "Read-only runtime API discovery for agents developing and configuring installed Harness plugins."
kind: "package-reference"
---

# @qilin-agent/tool-kylin

English | [中文](README.zh.md)

## Summary

Inspect Host and Client runtime APIs before writing plugin code. The coding mode (which carries the runtime-authoring surface) provides these read-only tools alongside Plugin Manager, which owns persistent profile changes. The inspection registry is supplied by the Kylin host runner; browser queries need a connected page.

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

The coding mode includes this toolset. Other compositions mount `@qilin-agent/tool-kylin` alongside the host runner that provides `cordisInspect`. Call `cordis_inspect` without `query` to discover providers, then call it with a `query` for a provider's exact methods and types, or for the live `Config` provider's projected JSON Schema of one running entry. Use [Plugin Manager](../../boot/plugin-manager/README.md) to install bundles containing plugin code or MCP configuration.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

Host providers combine generated Service/Event catalogs, the running Loader's declared `Config` schemas projected through [`@qilin-agent/app-boot`](../../boot/app-boot/README.md), and the requesting agent's tool registry. Client providers synchronize their manifests through the existing inspection registry and answer queries from a connected page. The tool plugin owns its registrations through Kylin effects; disposal removes the tool. It registers no system prompt section: the `qilin-harness-doc` skill carried by the coding preset owns the model-facing guidance for inspection, plugin authoring, MCP setup, and upgrades.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Plugin Manager](../../boot/plugin-manager/README.md) — persistent bundle installation and enablement.
- [Kylin host runner](../kylin-host-runner/README.md) — inspection registry and existing runtime consumers.

<a id="model-experience"></a>
## Model Experience

### Runtime inspection

#### What the model sees

The [tool catalog](../../../docs/tool-catalog.md#qilin-agenttool-kylin) describes two read-only inspection tools. The plugin adds no system prompt section of its own; the coding preset's `qilin-harness-doc` skill directs persistent changes through Plugin Manager, describes MCP setup, and covers Client packaging and slot registration. Query results contain the requested API declarations or live tool schemas.

#### Token effect

Both tool schemas enter model requests while this plugin is visible. Query results append to the transcript; exact queries avoid loading unrelated declarations.

#### KV Cache effect

Unchanged schemas remain prefix-stable. Query results append to history; enabling other plugins can change subsequent tool schemas.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Client queries need a responding page and use the Host runner's [bounded wait and retry policy](../kylin-host-runner/README.md#client-inspection). Inspection cannot invoke service methods, configure plugins, or execute generated code.

<a id="dev-note"></a>
### Dev Note

None.
