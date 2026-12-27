---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-16-browser-screenshot-css-viewport

[English](2026-12-16-browser-screenshot-css-viewport.md) | 中文

## 概述

为 ImageAttachmentRef 增加可选字段 coordinateSpace，让单次引用可以携带整张图片的逻辑宽高。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-16-browser-screenshot-css-viewport
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-12-25-session-format-v8"
    after: "93f794da88e95cad398b5043f0c0aab4b6bbd421b75d8e7da504d0f3a2ce8438"
    decision: same-version
  - root: "event:assistant/attempt"
    previous: "2026-12-26-compaction-payload-and-response-identifiers"
    after: "af64c097cc8ef3666081b6e48cb0a098024051cdc24bb3036c3c2d398b389dc6"
    decision: same-version
  - root: "event:assistant/message"
    previous: "2026-12-26-compaction-payload-and-response-identifiers"
    after: "1aa9aa4a2183464508d2320974b6ab1b2d77856b7b2dcce985e0f46c73cc33de"
    decision: same-version
  - root: "event:compaction/summary"
    previous: "2026-12-26-compaction-payload-and-response-identifiers"
    after: "129ae3cbc7a2debbf1ead635159a780a2323ab4500bdb72207c4b9c6bf597436"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-12-25-session-format-v8"
    after: "1a3cd58714ed4be602827bbd97cb27214aa522945b894a031e99b1c945589545"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-12-25-session-format-v8"
    after: "e47a901e4317b1665c027eb2b2694295ae461c69f7c215456aadb3c3770515b6"
    decision: same-version
  - root: "event:system/message"
    previous: "2026-09-16-session-format-v4"
    after: "993e54c88fca380f302731ec99b10118ac963b7993afb163cab1a17842ad7556"
    decision: same-version
  - root: "event:team/message/queued"
    previous: "2026-09-16-session-format-v4"
    after: "1fa6a64ee8aa6c24bfca308e4bd2e06519c40a1367e43884c32aebdd27b4336c"
    decision: same-version
  - root: "event:tool/ptc-dispatch"
    previous: "2026-10-10-source-attribution-and-ptc-metadata"
    after: "668e4c45489885dbfad921dc5020c70d3f6fc35b0977cf181dce6a75c82875eb"
    decision: same-version
  - root: "event:tool/result"
    previous: "2026-09-16-session-format-v4"
    after: "8a9a687f0835dea0323d71d17dce86c3230c6903eb641780c3eecc4984ef11f9"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-12-25-session-format-v8"
    after: "6dc17a458ed80d3bc6deebcb7869fa23aff3846eacb2e9810e6afac6e32b0e16"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

旧版读取方忽略该可选字段，照常显示图片；新版读取方在字段缺失时省略换算提示。存储字节与图片标识不变，因此按 same-version 处理。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/llm/llm/tests/content.spec.ts packages/llm/llm-deepseek/tests/serialize.spec.ts packages/attachment/attachment-local/tests/store.spec.ts 及 session-controller 附件相关测试全部通过。

<a id="dev-note"></a>
## 开发备注

无。
