---
kind: upgrade-guide
description: "Schedule 从 SourceErrorCode 中移除 SOURCE_DISPOSAL_FAILED，因为 Cordis 会分别处理控制器与存储清理。"
---

# Schedule 清理失败

[English](guide.md) | 中文

## 变更

`@qilin-agent/schedule` 不再把存储与 Session 控制器的清理失败合并为 `SOURCE_DISPOSAL_FAILED` 错误。Cordis 会分别报告每一项清理失败。`SourceErrorCode` 联合类型不再包含该情况。

## 迁移

1. 从 `SourceErrorCode` 的 switch 分支中移除 `SOURCE_DISPOSAL_FAILED`。查看 Host 日志中的每项清理失败，而不是读取聚合原因。
2. 对插件做类型检查，并确认它在 Schedule 重启后仍能处理投递错误。
