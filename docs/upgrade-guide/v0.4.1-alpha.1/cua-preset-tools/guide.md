---
kind: upgrade-guide
description: "Custom Agent presets and saved plugin lists need an explicit tool-cua row to use native Computer use."
---

# Enable Computer use in an Agent preset

English | [中文](guide.zh.md)

## Change

Native providers previously added a tool and instructions to every Agent. A preset now receives the tool, instructions, and optional `computer-use` skill only when it mounts `@qilin-agent/tool-cua`. This affects custom presets and saved replacements of built-in plugin lists. QiLin's shipped `coding` and `standard` presets mount this row with `exposedTool: cua_run_code`; `coding` and `standard` remain the two built-in presets and the default and picker stay unchanged. Agents without a preset keep their existing tool.

## Migration

1. In the profile's `cordis.patch.yml` or the preset's `agent.cordis.yml`, add this row to the preset's row list. To disable Computer use for this preset, omit the row or set `disabled: true` alongside `name`.

   ```yaml
   - id: tool-cua
     name: '@qilin-agent/tool-cua'
     config:
       exposedTool: cua_run_code
   ```

2. For a preset that uses `tools.cua` inside `run_code`, change `exposedTool` to `cua`. Move any custom raw preset selection from the native provider's `agentPreset` field to this row. A provider with `agentPreset: false` still serves only raw calls.
3. Enable Computer use on the Host and start a new session in each affected preset. Check the model's tool list or the bindings inside `run_code`. A preset without the row should have neither CUA tool.
