---
kind: upgrade-guide
description: "会话内容搜索从 ctx.sessionQuery 全文索引改由 ctx.sessionSearch 提供方承担，模型搜索工具的参数有变化。"
---

# 会话内容搜索改由会话搜索提供方承担

[English](guide.md) | 中文

## 变更

在此版本之前，侧边栏内容搜索以及 `@qilin-agent/experimental-session-search` 配置包中的 `session_search` 与 `session_event_search` 工具使用 `ctx.sessionQuery` 的全文索引。只有配置文件在 `session-query-sqlite` 行上设置 `openAt` 后，该索引才会打开。

现在两者都通过 `ctx.sessionSearch` 搜索，由 `@qilin-agent/session-search-sqlite` 提供。它通过 `ctx.sessionPersistence` 读取会话，因此覆盖每一种持久化后端，包括默认的 JSONL 存储与 SQLite，并按存储来源和索引设置在 `<QiLin 主目录>/cache/session-search/` 中选择文件。查询匹配折叠后的子串：空白分隔词条，每个词条都必须出现，引号括起的片段是一个短语，因此词的片段、数字与 CJK 文本都能匹配。标题、提示、回复、思考内容与工具调用默认进入索引；提供方设置 `indexToolResults` 后工具结果也可搜索。`session-query-sqlite` 的 `openAt` 设置不再控制这次搜索；没有提供方时工具会报告搜索不可用。

两个模型搜索工具的参数有变化：不再接受 `availability`、`event_types`、`event_surfaces` 与 `surfaces`，新增可选的 `fields` 列表，用于选择标题、提示、回复、思考内容、工具调用或工具结果。

## 迁移

1. 如果只是为了启用内容搜索而在 `session-query-sqlite` 行上添加了 `openAt` 覆盖，请将其移除；它不再控制内容搜索。若仍在使用 `ctx.sessionQuery` 全文搜索，则保留它。
2. 从调用 `session_search` 或 `session_event_search` 的提示词、技能或脚本中移除已删除的参数，需要缩小搜索范围时传入 `fields`。
3. 在侧边栏中搜索早先某条回复里的词以确认迁移：结果会显示包含该词的摘要。
