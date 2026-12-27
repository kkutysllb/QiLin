---
kind: upgrade-guide
description: "Session content search moved from the ctx.sessionQuery full-text index to the ctx.sessionSearch provider, and the model search tools changed their parameters."
---

# Session content search moved to the session search provider

English | [中文](guide.zh.md)

## Change

Before this release, sidebar content search and the `session_search` and `session_event_search` tools of the `@qilin-agent/experimental-session-search` bundle used the full-text index of `ctx.sessionQuery`. That index stayed closed until a profile set `openAt` on the `session-query-sqlite` row.

Now both search through `ctx.sessionSearch`, which `@qilin-agent/session-search-sqlite` provides. It reads Sessions through `ctx.sessionPersistence`, so it covers every persistence backend, including the default JSONL storage and SQLite, and selects a file under `<QiLin home>/cache/session-search/` for that store and its indexing settings. A query matches folded substrings: whitespace separates terms, every term must occur, and a quoted span is one phrase, so word fragments, numbers, and CJK text match. Titles, prompts, responses, thinking, and tool calls are indexed by default; tool results are searchable when the provider sets `indexToolResults`. The `openAt` setting of `session-query-sqlite` no longer gates this search; without a provider the tools report search unavailable.

The two model search tools changed their parameters: `availability`, `event_types`, `event_surfaces`, and `surfaces` are not accepted, and an optional `fields` list selects titles, prompts, responses, thinking, tool calls, or tool results.

## Migration

1. Remove any `openAt` override you added to the `session-query-sqlite` row only to enable content search; it no longer gates content search. Keep it if you still use `ctx.sessionQuery` full-text search.
2. Remove the dropped parameters from prompts, skills, or scripts that call `session_search` or `session_event_search`, and pass `fields` to narrow a search.
3. Confirm the migration by searching for a word from an earlier reply in the sidebar: the result shows an excerpt that contains the word.
