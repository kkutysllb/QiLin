---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-25-session-format-v8

[English](2026-12-25-session-format-v8.md) | 中文

## 概述

记录 Session 格式 V8 写入器：版本字面量 8、把退役的 ptc 预置标签改写为 coding，以及 V8 写入器发出的消息来源、team/mode 与标题请求联合类型新增项。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

已有 V7 日志仍可读取：V7 到 V8 边只改写版本字面量，以及 header 和 agent-preset/selected 事件中保存的 ptc 预置标签。V8 新增了按必需读取的消息来源类型（timeline-priority、cua-activity、cua-held-inputs、cua-inputs-released、session-auto-resume）、team/mode 的 user 来源，以及当前的 session/title-llm-request 消息联合类型。V7 读取器会拒绝此类日志而不是静默丢弃来源，因此写入器标记为 8；不会原地修改任何已发布的 V7 数据。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/session/session-format-v7-to-v8/tests：11 个测试通过。pnpm exec vitest run packages/session/session-format-catalog/tests：35 个测试通过。pnpm run verify-persistence-formats：v0 到 v8 已验证（9 份完整引用）。

<a id="dev-note"></a>
## 开发备注

无。
