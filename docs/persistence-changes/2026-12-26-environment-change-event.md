---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-26-environment-change-event

English | [中文](2026-12-26-environment-change-event.zh.md)

## Summary

Adds the environment/change session event, which names the saved workspace environment a Session follows from that event on.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-26-environment-change-event
baseline: false
changes:
  - root: "event:environment/change"
    previous: null
    after: "4d13dc1a7baea97829a93e28695221ee552c7b4cb29edfe9da30087703858b48"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Adding an event type is a same-version transition: the envelope format is unchanged, so records written before this change stay valid and no header version increases. The forward-only wall comes from required-on-read: a build that does not know the type refuses a log containing environment/change unless the event carries the envelope's ignorable marker. The event names the environment only; its directories stay in the workspace domain, and no reader derives model-visible content from the event.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/session/session-environment/tests packages/workspace/workspace/tests: the projection fold and required-on-read behavior are covered by the session-environment and workspace suites; verify-persistence-changes classifies the transition as root-added, same-version, and gen-persistence-catalog is regenerated.

<a id="dev-note"></a>
## Dev Note

None.
