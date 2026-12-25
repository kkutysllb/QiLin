---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-25-session-format-v8

English | [中文](2026-12-25-session-format-v8.zh.md)

## Summary

Records the Session format V8 writer: version literal 8, the retired ptc preset label rewritten to coding, and the message-source, team/mode, and title-request union additions that the V8 writer emits.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-25-session-format-v8
baseline: false
changes:
  - root: "SessionHeader"
    previous: "2026-11-13-team-mode-and-catalog-names"
    after: "41e7a1d053788f8d385cde23ad47c44ff703e3497e9dc8a02e74b711b479bfd6"
    decision: version-bump
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-05-retired-fixture-source"
    after: "739a17d74644b0faf1a804bc52614dd7e6cf7916f4717833e68cb4164c2e0442"
    decision: version-bump
  - root: "event:developer/message"
    previous: "2026-11-05-retired-fixture-source"
    after: "49a1696e143c992025067e9cbf5be60bc2a2d783831489930286110e51b4c807"
    decision: version-bump
  - root: "event:session/title-llm-request"
    previous: "2026-11-05-retired-fixture-source"
    after: "0ad18905cfd9838d14c3c890e93902f9523e2ea5e85503c0211bb90408c0d3e4"
    decision: version-bump
  - root: "event:team/mode"
    previous: "2026-11-13-team-mode-and-catalog-names"
    after: "09ab8029e8cdf61abbf2e10fd59105524b1415f5b9c0d5cae098ef05ff3733aa"
    decision: version-bump
  - root: "event:user/message"
    previous: "2026-11-05-retired-fixture-source"
    after: "3777faa68dbcbcf9509eb9a3888d73b66fb6096c8ceab18fa10c78df45699586"
    decision: version-bump
```

<a id="compatibility"></a>
## Compatibility

Existing V7 logs remain readable: the V7-to-V8 edge rewrites only the version literal and the stored ptc preset label in the header and agent-preset/selected events. V8 adds required-on-read message source kinds (timeline-priority, cua-activity, cua-held-inputs, cua-inputs-released, session-auto-resume), the user source on team/mode, and the current session/title-llm-request message union. A V7 reader refuses such a log instead of silently dropping the source, so the writer stamps 8; no released V7 data is modified in place.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/session/session-format-v7-to-v8/tests: 11 tests passed. pnpm exec vitest run packages/session/session-format-catalog/tests: 35 tests passed. pnpm run verify-persistence-formats: v0 through v8 verified (9 complete references).

<a id="dev-note"></a>
## Dev Note

None.
