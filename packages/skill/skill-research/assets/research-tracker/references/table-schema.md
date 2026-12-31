# Research table reference

## Agentero `.table.json`

A `.table.json` file stores one research table with typed columns and rows. Before writing, query the existing rows and inspect the schema. Prefer patch for changing named fields on matching rows and upsert for adding or replacing one keyed row. Do not rewrite the whole file when a row-level operation is available.

Suggested columns for a reading log:

| Column | Type | Meaning |
|---|---|---|
| `date` | date | Session date (ISO 8601) |
| `paper` | text | Citekey or library ID |
| `title` | text | Paper title for quick scanning |
| `section` | text | Pages or sections read |
| `takeaway` | text | One or two sentences of what was learned |
| `next_action` | text | Follow-up question or task |
| `status` | text | `unread`, `reading`, or `read` |

## Fallback CSV and JSON

- CSV: `research/tables/<name>.csv`, UTF-8, first row header, one record per row, comma-separated with quoting when a value contains a comma or quote.
- JSON: `research/tables/<name>.json`, either an array of row objects or `{ "columns": [...], "rows": [...] }`.
- Keep raw and derived tables separate. Do not edit an exported file in place; write a new file.

## Analysis examples

Pandas:

```python
import pandas as pd
df = pd.read_csv('research/tables/reading-log.csv')
by_month = df.groupby(df['date'].str[:7]).size()
print(by_month)
```

DuckDB SQL (Agentero analytics):

```sql
SELECT substr(date, 1, 7) AS month, count(*) AS sessions
FROM reading_log
GROUP BY 1
ORDER BY 1
```

## Parquet export

With Agentero, use the analytics export operation to the requested path. In the file fallback, export parquet only after confirming `import pyarrow` works; otherwise deliver CSV/JSON and report the missing dependency. Record the source table, row count, query/script, and output path.

## Reading log fallback

`research/reading-log.md`:

```markdown
| Date | Paper | Citekey | Pages or section | Key takeaway | Next action |
|---|---|---|---|---|---|
| 2026-12-30 | Full title | smith2024retrieval | Sec. 3, pp. 5-7 | One-sentence takeaway | Check baseline numbers |
```

Append one row per session. Never edit or delete earlier rows; add a correction row or note instead.
