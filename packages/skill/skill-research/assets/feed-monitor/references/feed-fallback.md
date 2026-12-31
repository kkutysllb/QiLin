# Feed fallback reference

## State files

`research/feeds/subscriptions.json`:

```json
[
  { "id": "arxiv-cs-ai", "url": "https://rss.arxiv.org/rss/cs.AI", "title": "arXiv cs.AI" }
]
```

`research/feeds/seen.json`:

```json
{
  "<item-url-or-guid>": { "seenAt": "2026-12-30", "status": "seen | read | skipped", "title": "..." }
}
```

Use the item's canonical URL or GUID/arXiv ID as the key. Do not mark an item seen until it has been presented or processed.

## RSS and Atom fields

| Feed | Item | Fields to extract |
|---|---|---|
| RSS 2.0 | `<item>` | `title`, `link`, `pubDate`, `guid`, `description` |
| Atom 1.0 | `<entry>` | `title`, `link[rel=alternate]`, `published` or `updated`, `id`, `summary` |
| JSON Feed | `items[]` | `title`, `url`, `date_published`, `id`, `summary` |

Use the web fetch tool to retrieve the feed URL as text or HTML/XML, then parse with a Node or Python script when the payload is large. Report HTTP or parse failures rather than inventing entries.

## arXiv discovery

```text
https://export.arxiv.org/api/query?search_query=all:"retrieval augmented generation"&sortBy=submittedDate&sortOrder=descending&max_results=20
```

Use `Atom` entries `id`, `title`, `published`, `updated`, `summary`, and `link`. Respect arXiv rate limits: wait between requests and do not page aggressively. Record the exact query, sort, count, and fetch date in your reply.

## Triage output

Group new items by feed. For each: date, title, link, and a one-line relevance judgment. List skipped items with the reason (duplicate, off-topic, already read). Keep items not presented marked unread.
