---
kind: upgrade-guide
description: "Custom clients need the code viewer to preview ordinary text and source files in the sidebar."
---

# Sidebar text previews require the code viewer

English | [中文](guide.zh.md)

## Change

The sidebar previously displayed plain text when the code viewer was unavailable. Ordinary text and source files now share the code viewer. If the viewer is missing or fails to load or mount, the preview shows an error. The built-in Plain text option and the `text` renderer are gone; the `newFilePreview` config field remains accepted as an inert setting.

## Migration

1. If you maintain a custom client plugin list, install and enable `@qilin-agent/client-ui-code-viewer` alongside `@qilin-agent/client-ui-sidebar-documentpreview`. The default `@qilin-agent/web-app` bundle already includes both.
2. If a plugin selects the built-in text renderer by ID, replace `@qilin-agent/client-ui-sidebar-documentpreview/text` with `@qilin-agent/client-ui-sidebar-documentpreview/code`.
3. Open a nonempty `.txt` file in the sidebar. Check that the text and line numbers appear.
