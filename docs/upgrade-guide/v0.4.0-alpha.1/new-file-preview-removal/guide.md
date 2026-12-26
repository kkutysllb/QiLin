---
kind: upgrade-guide
description: "The `newFilePreview` field of `ui-sidebar-documentpreview` chooses the body of the right sidebar's code preview: the code block view by default, or the read-only CodeMirror code viewer when the General settings switch turns it on."
---

# The `newFilePreview` switch chooses the code preview

English | [中文](guide.zh.md)

## Change

The `newFilePreview` field of the `ui-sidebar-documentpreview` entry chooses the body of the right sidebar's code preview. `false`, the default, renders the incrementally highlighted code block with its banner copy control; `true` replaces the body with the shared `code.viewer` Component Factory: a read-only CodeMirror view with source line numbers, syntax highlighting, wrap, file-local search, and copy controls that exclude line numbers. The **Enable new file preview** switch under **Settings → General** writes the field; the entry declares it `Volatile`, so the switch swaps the body of open code previews live and writes persist in the active Host profile without reloading the browser page.

When the switch is on, **Find in file** toggles a docked search bar and binds `Mod+F` (`Command+F` on macOS, `Ctrl+F` elsewhere) while the keyboard service is mounted, unless an active command already carries a user-saved `Mod+F` override, which keeps precedence. See the [code viewer](../../../../packages/client/ui-code-viewer/README.md#syntax-highlighting-diff-lines-search-and-copy) README for the full key list and fallback behavior.

When the `code.viewer` factory is missing from a custom client roster, or its editor fails to load, the body falls back to plain-text rows; a fresh mount forgets a per-address editor failure. Toggling the switch off returns the code block view without a reload.

## Migration

1. To keep the previous code block view everywhere, do nothing: the field defaults to `false`. To adopt the code viewer, enable **Enable new file preview** under **Settings → General**, or set the field in the profile patch:

   ```yaml
   - id: ui-sidebar-documentpreview
     config:
       newFilePreview: true
   ```

2. If you maintain a custom client plugin roster instead of composing the shipped web application bundle, install and include `@qilin-agent/client-ui-code-viewer` alongside `@qilin-agent/client-ui-sidebar-documentpreview`; without it, an enabled code preview falls back to plain text without viewer controls.
3. Search your configuration files for `newFilePreview` to see where the switch or a profile already wrote it; remove stale entries whose value no longer matches the behavior you want. Restart QiLin, open a source file from the right sidebar, and confirm the preview body you expect.
