---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-31-session-origin-rewind

English | [中文](2026-12-31-session-origin-rewind.zh.md)

## Summary

The Session header `origin` field gained the `rewind` value while the writer remained V8, and the change shipped inside the 3.1.15 prereleases without a registered version bump. This record acknowledges that shipped extension and completes it with the V9 identity writer: `SESSION_FORMAT_VERSION` moves to 9, and the adjacent `@qilin-agent/session-format-v8-to-v9` edge migrates V8 logs by renaming only the header version literal.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-31-session-origin-rewind
baseline: false
changes:
  - root: "JsonlHeaderLine"
    previous: "2026-09-11-initial"
    after: "0ecc98d3806bb58fde0cede1efee694f7731bdcbf8078cfd8acf703b155d39d9"
    decision: version-bump
  - root: "SessionHeader"
    previous: "2026-12-25-session-format-v8"
    after: "2447b951191c7e85949df51cfffd5d2db9f971f51d65f1658d1872d731681ae8"
    decision: version-bump
```

<a id="compatibility"></a>
## Compatibility

V9 readers accept `origin` values `subagent`, `side`, and `rewind`. Logs that the 3.1.15-rc.5, rc.1, and rc.2 builds wrote at V8 with `rewind` origins migrate through the identity V8-to-V9 edge unchanged besides the version literal, keeping every id, coordinate, reference, inherited cut, and plugin record. V8 readers published before rc.5 reject a stored `rewind` origin as an unknown header value; those readers are not patched retroactively. A V9 log is refused by every V8-and-older reader through its header version check, and no reader falls back to a predecessor generation.

<a id="verification"></a>
## Verification

`pnpm run verify-persistence-formats` verified complete format references v0 through v9 from the archived V8 snapshot. `pnpm run verify-persistence-changes` passes after this record. `gen-session-format-catalog --check` confirms the adjacent chain reaches the V9 writer, and the focused session-format tests cover header identity, event pass-through, inherited cuts, and delivery watermark admission.

<a id="dev-note"></a>
## Dev Note

None.
