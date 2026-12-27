---
description: "Text-or-binary decision for file content by Git's rule, with strict UTF-8 decoding, in a browser and in Node."
kind: "package-library"
---

# @qilin-agent/util-text-detection

English | [中文](README.zh.md)

## Summary

Use `@qilin-agent/util-text-detection` when a Host or Client package must decide whether file content is text before it diffs or shows that content. `isBinary` applies Git's rule: content is binary when one of its first 8,000 bytes is a NUL byte. `decodeText` returns the text of content that is not binary and is valid UTF-8 throughout, and `undefined` otherwise. The package uses only `Uint8Array` and `TextDecoder`, keeps no state, and registers nothing.

## Table of Contents

- [Use this package](#use-this-package)
- [Text and binary content](#text-and-binary-content)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

It is a **library, not a service or plugin**: no `ctx` and registers nothing.

```ts
import { BINARY_PROBE_BYTES, decodeText, isBinary } from '@qilin-agent/util-text-detection'

declare const head: Uint8Array // the first BINARY_PROBE_BYTES bytes of a file
declare const content: Uint8Array // a complete file

const skip: boolean = isBinary(head)
const text: string | undefined = decodeText(content)
const probe: number = BINARY_PROBE_BYTES
```

`isBinary(bytes)` inspects at most the first `BINARY_PROBE_BYTES` bytes, so a caller may pass a complete file or only that many leading bytes; a NUL byte after them does not count. `decodeText(bytes)` needs the complete content; it returns `undefined` for binary or non-UTF-8 content and drops a leading byte order mark.

-----

<a id="text-and-binary-content"></a>
## Text and binary content

[`@qilin-agent/workspace-changes`](../../deliverables/workspace-changes/README.md) calls `isBinary` on each captured file, and the forge panel calls `decodeText` on untracked and working-tree files.

This is the test Git applies before it prints `Binary files differ`, so a file this package calls binary is one `git diff` shows without lines. UTF-16 text is binary by this rule, because its ASCII characters carry a NUL byte.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package classifies caller-owned byte content and registers nothing model-facing.

#### KV Cache effect

None; consumers own any request content.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **UTF-8 only** — `decodeText` reads no other encoding; UTF-16 and legacy code pages such as GBK return `undefined`, and a caller treats them as binary.
- **Two older checks stay separate** — `fileOperation` in `@qilin-agent/util-file-operations` samples 8,192 bytes inside a function that an execution host runs from its source text and that therefore imports nothing, and `@qilin-agent/workspace-files` rejects a NUL character in a decoded page. Content whose first NUL byte sits at offset 8,000 through 8,191 is text here and binary to a `FileSystem` read.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
