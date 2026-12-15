---
description: "Model-facing document_render, document_convert, and document_recalculate tools over the shared Office service."
kind: "package-reference"
---

# @qilin-agent/tool-document

English | [中文](README.zh.md)

## Summary

Register `document_render`, `document_convert`, and `document_recalculate` so a model can inspect and transform Office files: one call renders document pages, slides, or worksheet areas as images in the tool result, one converts a document to another format, and one recalculates spreadsheet formulas. Every call reads its source through the mounted filesystem backend and runs the engine through the shared [`office-to-pdf`](../office-to-pdf/README.md) service.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Compose the plugin where models should render, convert, or recalculate Office documents. It requires the `tools` registry and an `fs` backend, and it calls the `officeToPdf` service for engine work; a deployment without that service fails every call with an "unavailable" refusal rather than a missing tool. `document_render` takes an `input` path plus optional `pages`, `sheet`, `range`, and `dpi`; `document_convert` takes an `input` path, a `format`, and an optional `sheet` for CSV export; `document_recalculate` takes an `input` path and a `format`.

`maxImages`, `maxImagePixels`, `maxImageDimension`, and `maxImageBytes` bound one render; the attachment service's own limits apply on top, and the smaller bound wins.

<a id="understand-the-implementation"></a>
## Understand the implementation

Each call resolves its input through the filesystem backend, stats it, and reads one byte before the service runs, so a call that cannot read the source never reaches the engine. The source descriptor the service receives re-checks the file version before and after the bounded read and refuses a source that changed meanwhile. The service admits the work, reads the source inside its reservation, runs the engine in a private scratch directory, and removes that directory when the operation settles.

A conversion or recalculation lands in the service's private output store. The tool returns the stored file's absolute path and tells the model to copy it to its destination with the shell; the tool itself writes no workspace file. A workspace on a remote host cannot read that host path, so the tool refuses the operation instead of returning an unreachable file. A render stores each produced PNG in the attachment service and returns the attachment references, so the images reach the model as image blocks in the tool result.

## Model Experience

### Rendering and conversion

#### What the model sees

`document_render` returns a summary line naming the file, the page count, the resolution, and the raster engine, followed by one label and one image per rendered page or worksheet area. `document_convert` and `document_recalculate` return one line naming the source, the target format, the size, and the temporary file, plus the instruction to copy that file with the shell.

#### Token effect

A render costs one summary line and one label per page plus the image blocks; the images are bounded by the render limits and by the attachment service's per-message limits. A conversion costs one line.

#### KV Cache effect

None. The tools return file content or images; they change no prompt prefix and no recorded request.

## Known Limitations and Deferred Work

- **No skill gate** — the three tools are visible to every agent in a composition that mounts this plugin, whether or not the `office` skill is loaded; the skill adds the workflow guidance, not the capability.
- **No renderer selection** — the provider has one raster path, so a call cannot ask for a different backend.
- **PDF conversion is unsupported** — `document_convert` refuses a PDF source; only `document_render` accepts one.
- **The output file is temporary** — a converted file is removed when its retention expires or the conversation ends, so the model must copy it before the turn ends.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
