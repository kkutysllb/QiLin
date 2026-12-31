---
kind: upgrade-guide
description: "QiLin keeps binary Remote results as base64 strings; the upstream Blob transport is deferred to a separate project."
---

# Binary Remote results stay base64 strings in QiLin

English | [中文](guide.zh.md)

## Change

QiLin does not adopt the upstream browser binary transport. Unary Remote results and document preview content in the browser keep carrying binary data as base64 strings. QiLin's gateway, connection and Typert protocol layers never implemented the binary RPC transport that later carries `Blob` values, so the browser-facing behavior documented by upstream dsh-v0.4.1-alpha.1 does not apply here. Moving QiLin onto a binary transport layer is a separate project.

Document preview content keeps `content.kind === 'bytes'` with `content.data` as the base64 string. Request arguments and the existing multipart handling stay unchanged.

Third-party impact: a DSH-era browser plugin that expects a `Uint8Array` or `Blob` from `workspaceFiles.readBytes` receives a base64 string from QiLin instead; decode it before passing it to browser APIs that accept bytes.

## Migration

1. Nothing to migrate for QiLin plugins and built-in surfaces; keep reading base64 strings with the existing helpers. Do not accept upstream's `Blob` contract in code that runs on QiLin.
2. In custom document preview renderers, keep using `content.data` as the existing base64 string and its current length field; do not switch to `content.data.size` or `arrayBuffer()`.
3. Read a known file and a range of it; check that each result decodes to the expected bytes and that the file still renders in custom previews. A future release that adds a binary transport layer carries its own guide.
