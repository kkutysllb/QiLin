---
kind: upgrade-guide
description: "Session content search over the Remote connection is the streamed session/searchStream endpoint with archived, expanded, seen, and continuation options."
---

# Session content search streams over `session/searchStream`

English | [中文](guide.zh.md)

## Change

Session content search over the Remote connection runs only on the streamed endpoint `session/searchStream`, reached as `ctx.remote.session.searchStream(request, signal)`. There is no unary `session/search` endpoint in QiLin's Session controller. The stream sends `matches` batches in the order the index ranks them, followed by one `done` frame that carries `hasMore`, `available`, and `complete` (plus a coverage `progress` state while `complete` is false).

The request takes `archived` (`exclude`, `include`, or `only`; default `exclude`), `expanded` to request the expanded window capped by the controller's `searchExpandedLimit` (default `100`), `seen` session ids to leave out, and `continuation` to keep streaming from earlier frames. Sidebar content search consumes the same endpoint through the client's `sessions.searchStream`.

## Migration

1. Replace any scripted or manual call of a unary search with iteration over `ctx.remote.session.searchStream({ query, archived: 'include' }, signal)`. Collect `items` from every `matches` frame and read `hasMore`, `available`, and `complete` from the final `done` frame. Omit `archived` to leave archived Sessions out.
2. Pass `expanded: true` only when you need more than the first page; follow-up windows use `seen` and `continuation`.
3. Confirm the migration by running a search: the stream ends with a `done` frame, and the sidebar shows streamed highlighted matches.
