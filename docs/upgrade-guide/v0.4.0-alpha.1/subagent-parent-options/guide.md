---
kind: upgrade-guide
description: "The subagent package no longer exports parentAgentOptionsForDelegation; read the parent route from the session request header and use the exported child-option helpers."
---

# Replace `parentAgentOptionsForDelegation`

English | [中文](guide.zh.md)

## Change

`@qilin-agent/subagent` no longer exports `parentAgentOptionsForDelegation`. Plugins that read the parent's model route or prepare local child options use the session request header and the package's exported helpers.

## Migration

1. Remove the `parentAgentOptionsForDelegation` import. Read the current provider, model, and optional reasoning effort from `parent.session.requestHeader()?.config`; it returns `undefined` before the parent's first request, in which case the creation options on `parent.options` hold the route. Read the output limit from `parent.options.maxTokens`.
2. To prepare a local child, use `resolveChildAgentOptions(parent, requested, childDepth)` from the same package. Pass the depth returned by `resolveChildDepth(parent, maxDepth)`.
3. Type-check the plugin. Switch the parent's model before its next request and verify that a new child with no overrides inherits that model and the parent's output limit.
