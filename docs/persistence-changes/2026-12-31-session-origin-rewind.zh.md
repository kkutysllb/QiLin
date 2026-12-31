---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-31-session-origin-rewind

[English](2026-12-31-session-origin-rewind.md) | 中文

## 概述

Session 头部 `origin` 字段在写入器仍为 V8 时加入了 `rewind` 取值，并且该变更随 3.1.15 预发布版本发出时没有登记版本升级。本记录确认这一已发布的扩展并用 V9 恒等写入器补齐它：`SESSION_FORMAT_VERSION` 移到 9，相邻包 `@qilin-agent/session-format-v8-to-v9` 通过只改写头部版本字面量来迁移 V8 日志。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

V9 读取器接纳 `origin` 取值 `subagent`、`side` 与 `rewind`。3.1.15-rc.5、rc.1、rc.2 构建以 V8 写出的含 `rewind` origin 日志经恒等的 V8→V9 边界迁移，除版本字面量外逐字节不变，保留全部 id、坐标、引用、继承切点与插件记录。rc.5 之前发布的 V8 读取器把存储的 `rewind` origin 当作未知头部值拒绝，这些读取器不会被追溯修补。V9 日志被所有 V8 及更旧的读取器按头部版本检查拒绝，任何读取器都不会回落到前驱代。

<a id="verification"></a>
## 验证

`pnpm run verify-persistence-formats` 依据归档的 V8 快照校验了 v0 到 v9 的完整格式参考。本记录写入后 `pnpm run verify-persistence-changes` 通过。`gen-session-format-catalog --check` 确认相邻链到达 V9 写入器，聚焦的 session-format 测试覆盖头部恒等、事件透传、继承切点与投递水位准入。

<a id="dev-note"></a>
## 开发备注

无。
