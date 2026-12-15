---
description: "Package map for Host Office conversion and reusable PDF results."
kind: "package-group"
---

# document/ — Office conversion

English | [中文](README.zh.md)

## Summary

Convert, recalculate, and render authorized Office files on the Host. The shared service runs LibreOffice kit. Targets with a declared native engine use it; other targets use Node WASM. The model reaches it through the `document_render`, `document_convert`, and `document_recalculate` tools.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

Each package owns its configuration and lifetime rules; the subsystem reference describes their shared conversion operation.

| Package | Role | ctx key |
|---|---|---|
| [office-to-pdf](office-to-pdf/README.md) | Authorized Office bytes to complete PDFs, converted files, recalculated workbooks, and rendered images with bounded queues and caching | `ctx.officeToPdf` |
| [office-read](office-read/README.md) | Read-only DOCX, XLSX, and PPTX content in process, without a converter | none (library) |
| [tool-office-read](tool-office-read/README.md) | The model-facing `office_read` tool over the reader | none (tool) |
| [tool-document](tool-document/README.md) | The model-facing `document_render`, `document_convert`, and `document_recalculate` tools over the Office service | none (tool) |

-----

<a id="related-documentation"></a>
## Related documentation

Consumers own source authorization and presentation.

- [Document conversion](../../docs/subsystems/office-to-pdf.md) — shared operation and generated service reference.
- [Independent kit ownership](../../.agents/notes/implemented/architecture/2026-09-14-independent-libreoffice-kit.md) — engine distribution and application integration.
- [Workspace Files](../api/workspace-files/README.md) — authorized bounded source reads.
- [Office skills](../skill/skill-office/README.md) — the single `office` skill: authoring guidance plus the render, convert, and recalculate routes; `office_read` covers reading content.
- [Document preview](../client/ui-sidebar-documentpreview/README.md) — Host conversion rendered as the preview body.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
