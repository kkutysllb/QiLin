---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-31-title-llm-request-reasoning-effort

English | [中文](2026-12-31-title-llm-request-reasoning-effort.zh.md)

## Summary

Adds the optional `reasoningEffort` field to the `session/title-llm-request` event payload so a recorded title request can carry the reasoning effort its routed request resolved.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-31-title-llm-request-reasoning-effort
baseline: false
changes:
  - root: "event:session/title-llm-request"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "ab08c8f68f9e0078d97327c409fa51b9edb964a01a91440fc29a06e89764ba4b"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Adding an optional event-body property is a same-version change. Records written before this change omit `reasoningEffort` and stay valid; readers that predate it ignore the extra property, and the current reader treats its absence as a request recorded without a resolved reasoning effort, so replay and transcript output do not change. The envelope and `SessionHeader.version` stay the same.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/session/session-title-llm/tests/llm.spec.ts: 18 tests passed. verify-persistence-changes reports `event:session/title-llm-request.data.reasoningEffort` as an optional property added (same-version allowed), and its snapshot is the complete after schema for that root.

<a id="dev-note"></a>
## Dev Note

None.
