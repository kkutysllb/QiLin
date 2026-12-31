---
description: "Session V8 to V9 identity edge for the released rewind origin."
kind: "package-reference"
---

# Session Format V8 to V9

English | [中文](README.zh.md)

## Summary

The V8-to-V9 edge is an identity migration. The `rewind` value of the Session header `origin` field shipped inside V8 publications before it was registered as a format change, so V9 exists to complete that version bump. V9 keeps every V8 structural rule: the same header fields, the same event envelopes, and the same physical JSONL framing, so the edge moves only the version literal.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)

-----

<a id="use-this-package"></a>
## Use this package

The session format catalog loads this package from its `qilin.sessionFormatMigration` manifest, `8 → 9`. Restoring a V8 log passes every header and event through `sessionFormatV8ToV9`, which moves the version literal to 9 and changes nothing else: ids, coordinates, references, inherited cuts, the `subagent`, `side`, and `rewind` origin values, and stored `agentPreset` strings survive verbatim. Plugin records in the `plugin:` namespace are ignorable events that V9 can represent, so the stage forwards them unchanged. `restoreReleasedV9Artifact` then validates the rows as V9.

A V8 log that a pre-rc.5 reader rejects for its unknown `rewind` origin migrates through the same path: the identity migration accepts the full released V8 header union, so a log written by 3.1.15-rc.5 or later restores as V9. A V9 log is refused by every older reader through its version check.

<a id="understand-the-implementation"></a>
## Understand the implementation

`releasedV9SessionFormatCodec` frames rows through the released V8 codec and renames the version literal. `restoreReleasedV9Artifact` repeats the released V8 structural checks for V9 generation, including the active delivery watermark recorded at version 9, Team-mode and retry payload rules, and the V8 header admission that already contains the `rewind` origin. The edge owns no transformation of its own: it reads V8 rows, renames the version, and validates the result. There are no refusal cases beyond the V8 admission itself; a header field outside the released V8 set is rejected with the V8 validator's own error.

## Model Experience

### Historical restoration

#### What the model sees

Nothing differs. A restored V8 Session presents the same messages, tool results, and request headers as the V8 reader did, including sessions whose header records `origin: rewind`.

#### Token effect

The edge rewrites only the header version literal, so a restored Session requests the same tokens as its V8 form.

#### KV Cache effect

Nothing rebuilt a request from these rows before the V9 reader saw them, so the rename changes no recorded request and restored prompt prefixes keep their bytes.

## Known Limitations and Deferred Work

- **Identity only** — the codec keeps the V8 framing, so a V9 file differs from a V8 file only in the header version literal; no other byte moves.
- **No stored-file rewrite** — persistence owns read preparation and publishing the immutable successor; this library reads and writes no file.

<a id="dev-note"></a>
### Dev Note

None.
