---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-26-compaction-payload-and-response-identifiers

[English](2026-12-26-compaction-payload-and-response-identifiers.md) | 中文

## 概述

在一次迁移中记录三项 forward-only 载荷新增：compaction/summary 上可选的 omittedSeqs 与 toolResultLimits；assistant/message 与 assistant/attempt 内嵌 finish 流块的可选 requestId 与 traceId；以及 assistant/attempt、llm/retry、turn/end 内嵌 LlmFailure 在既有 requestId 旁新增的可选 traceId，外加 max-tokens 结束原因上的可选 maxTokens，携带运行时调低输出上限后实际发给适配器的 cap。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

所有新增属性均为可选，既有记录仍然有效：标识符缺席表示响应未携带或写入版本未记录；maxTokens 缺席表示适配器收到的是请求自身的 cap；省略字段缺席表示摘要请求完整携带了全部被替换节点，即本变更之前写入的每条记录。没有任何读取方从新字段推导消息、定价、重放、重试决策或表面：请求装配、投影与 expandAssistantStream 无损保留原始 finish 块，BlockAssembler 只读取 reason 与 replayState，压缩引擎只从刚结束尝试的实时 finish 读取调低后的 cap。更旧的读者将这些字段视为不透明数据，重放出相同表面。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/llm/llm packages/llm/llm-deepseek packages/compaction packages/core/agent-loop：2,800+ 测试通过，包括携带双标识符的 finish 块通过持久累加器往返、在调低 cap 处被截断的回复其结束原因携带该 cap、断言 omittedSeqs 与 toolResultLimits 并重放日志的区域事务用例，以及覆盖 assistant 与 turn 事件的 JSONL 持久化套件。

<a id="dev-note"></a>
## 开发备注

无。
