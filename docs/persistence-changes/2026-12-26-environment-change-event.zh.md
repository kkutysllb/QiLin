---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-26-environment-change-event

[English](2026-12-26-environment-change-event.md) | 中文

## 概述

新增 environment/change 会话事件，记录该 Session 从此事件起跟随的已保存工作区环境。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

新增事件类型属于 same-version 变更：信封格式不变，此前写入的记录仍然有效，头部版本号不变。forward-only 墙来自 required-on-read：不认识该类型的构建会拒绝包含 environment/change 的日志，除非事件带信封的 ignorable 标记。事件只命名环境；目录仍存于 workspace 域，任何读取方都不从该事件派生模型可见内容。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/session/session-environment/tests packages/workspace/workspace/tests：投影折叠与必读行为由 session-environment 与 workspace 套件覆盖；verify-persistence-changes 将该迁移分类为 root-added、same-version，并重新生成 gen-persistence-catalog。

<a id="dev-note"></a>
## 开发备注

无。
