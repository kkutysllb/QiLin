---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-31-title-llm-request-reasoning-effort

[English](2026-12-31-title-llm-request-reasoning-effort.md) | 中文

## 概述

为 `session/title-llm-request` 事件载荷新增可选的 `reasoningEffort` 字段，使已记录的标题请求可以携带其路由请求解析出的推理强度。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

新增可选事件体属性属于 same-version 变更。此前写入的记录省略 `reasoningEffort` 且仍然有效；早于该字段的读取方忽略这一额外属性，当前读取方把缺失视为请求记录时没有解析出推理强度，因此回放与转录输出不变。信封与 `SessionHeader.version` 保持不变。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/session/session-title-llm/tests/llm.spec.ts：18 个测试通过。verify-persistence-changes 将 `event:session/title-llm-request.data.reasoningEffort` 报告为新增可选属性（允许 same-version），其快照是该根的完整变更后 schema。

<a id="dev-note"></a>
## 开发备注

无。
