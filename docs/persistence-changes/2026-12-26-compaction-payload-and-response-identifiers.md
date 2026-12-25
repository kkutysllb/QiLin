---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-26-compaction-payload-and-response-identifiers

English | [中文](2026-12-26-compaction-payload-and-response-identifiers.zh.md)

## Summary

Records three forward-only payload additions in one transition: optional omittedSeqs and toolResultLimits on compaction/summary; optional requestId and traceId on the finish stream chunk embedded in assistant/message and assistant/attempt; and optional traceId beside the existing requestId on LlmFailure embedded in assistant/attempt, llm/retry, and turn/end, plus the optional maxTokens on the max-tokens finish reason that carries the output cap the runtime sent the adapter after lowering it.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-26-compaction-payload-and-response-identifiers
baseline: false
changes:
  - root: "event:assistant/attempt"
    previous: "2026-09-16-session-format-v4"
    after: "7323031df422e3c96b18399d8e6708b71cc1ed1b8e610ca45aae03973402f419"
    decision: same-version
  - root: "event:assistant/message"
    previous: "2026-09-16-session-format-v4"
    after: "4a9b6cf68576cc86f3aca7d0d7e053ed401cee2fd418c0d06d12cda2d171dcc9"
    decision: same-version
  - root: "event:compaction/summary"
    previous: "2026-09-16-session-format-v4"
    after: "870649c8ab0dd25e5f0824ee27e86e89fb1439a1c34a92b944c00f7e6066e25c"
    decision: same-version
  - root: "event:llm/retry"
    previous: "2026-09-14-image-offload"
    after: "a46242b8f76249cec6462634fb4e036246a7bbfea82c3a120e1f5030a7a870a5"
    decision: same-version
  - root: "event:turn/end"
    previous: "2026-09-16-session-format-v4"
    after: "34d20b20d7ac6a09b0eaceb2e8bd19eb2fe5df16f83b16390e8fedb3f51cf3f5"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Every added property is optional, so existing records stay valid: an absent identifier means the response carried none or the writing version did not record one; an absent maxTokens means the adapter received the request's own cap; absent omissions fields mean the summary request carried every replaced node whole, which is every record written before this change. No reader derives messages, prices, replay, retry decisions, or the surface from the new fields: request assembly, projections, and expandAssistantStream keep the raw finish chunk losslessly, BlockAssembler reads only reason and replayState, and the compaction engine reads the lowered cap only from the live finish of the attempt that just ended. Older readers keep the fields as opaque data and replay the same surface.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/llm/llm packages/llm/llm-deepseek packages/compaction packages/core/agent-loop: 2,800+ passing tests, including a finish chunk with both identifiers surviving the durable accumulator round trip, a reply cut at a lowered cap whose reason carries that cap, region transaction cases asserting omittedSeqs and toolResultLimits with a log replay, and the JSONL persistence suites over assistant and turn events.

<a id="dev-note"></a>
## Dev Note

None.
