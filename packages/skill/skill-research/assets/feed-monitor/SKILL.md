---
name: feed-monitor
description: Use when monitoring RSS or Atom feeds, refreshing subscriptions, triaging new items, marking items read, or discovering new arXiv papers on a topic.
---

# Feed Monitor

Monitor subscriptions to surface genuinely new items, and keep discovery separate from reading decisions.

## Detect the workbench

Check for `agentero_*` feed and arXiv discovery tools in the available tool list, or run `agentero --help` when the CLI may be on PATH. Use Agentero when present; otherwise follow the file fallback. Report the fetch date and which path ran.

## Agentero path

- List subscriptions, add a feed URL, refresh, list items, and mark items read or processed. Discover arXiv papers for a topic with the arXiv discovery operation.
- Deduplicate by item URL, GUID, or arXiv ID before presenting. Keep items unread until they are presented or the user asks to mark them; refresh only feeds in scope.
- For arXiv discovery, state the topic query, sort and count, and fetch date. Follow up with `paper-library` for imports and `paper-notes` for triage notes.

## File fallback

- Keep `research/feeds/subscriptions.json` (list of `{id, url, title}`), `research/feeds/seen.json` (map of item key to `{seenAt, status}`), and optionally `research/feeds/inbox.md` for triaged items. See [references/feed-fallback.md](references/feed-fallback.md).
- Fetch RSS, Atom, or JSON feeds with the web fetch tool, parse titles, links, publication dates, and summaries, and compare against seen keys. arXiv API queries use `https://export.arxiv.org/api/query?search_query=all:<terms>&sortBy=submittedDate&sortOrder=descending&max_results=20`.
- Record the fetch date and query. Report a failed fetch instead of filling items from memory; respect rate limits and do not repeat failed requests in a tight loop.
- Mark an item seen only after presenting or processing it. Never delete feed history silently.

## Output

Report new items grouped by feed with date, title, link, and a one-line relevance. List seen or skipped items separately. Include the next check date when the user asks for scheduled follow-up.

## Handoff

Items worth keeping go to `paper-library` for import and `paper-notes` for triage notes; a topic's arXiv discovery normally pairs with `literature-review`.
