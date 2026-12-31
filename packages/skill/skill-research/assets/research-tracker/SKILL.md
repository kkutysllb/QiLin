---
name: research-tracker
description: Use when maintaining research data tables, querying or analyzing them, exporting analysis results, or logging reading sessions for a research project.
---

# Research Tracker

Keep research data in inspectable tables and run analysis through queries whose inputs and outputs can be rerun.

## Detect the workbench

Check for `agentero_*` table and analytics tools in the available tool list, or run `agentero --help` when the CLI may be on PATH. Use Agentero when present; otherwise follow the file fallback. Report which engine ran each query.

## Agentero path

- Inspect a table's schema before writing and query existing rows first. Use the table query, upsert, and patch operations on `.table.json` files: upsert needs a stable key, and patch changes named fields on matching rows. Do not overwrite the whole table for a small change.
- Run analytics queries (DuckDB SQL) for aggregation, joins, and filtering, and export parquet with the analytics export operation to the requested path. Record the SQL, source table, row count, and output path.
- Keep reading sessions in the project's reading-log table or in paper notes: one row per session with date, paper, pages or sections read, key takeaway, and next action. [references/table-schema.md](references/table-schema.md) lists suggested columns.

## File fallback

- Use CSV (UTF-8 with header) or JSON tables under `research/tables/`; preserve existing columns and values when adding rows. Do not invent cells; write blanks or `null` and report them.
- Analyze with the workspace Python payload (`pandas`). Write scripts under `research/scripts/` and save derived outputs under `research/data/`. Export parquet only if `pyarrow` imports; otherwise report the missing dependency and deliver CSV or JSON.
- Reading log fallback: `research/reading-log.md` markdown table with Date | Paper | Citekey | Pages or section | Key takeaway | Next action. Append rows; never rewrite history.
- Report the query or script, row counts, output paths, and any skipped or missing data.

## Rules

- Preserve raw data. Write derived tables to a new file or clearly named column.
- Mark planning or mock values. Do not present them as measured results.
- Run the script or query and read its output before reporting numbers.
- When the user asks to export parquet and the engine is unavailable, state that clearly and offer CSV/JSON instead.

## Handoff

Derived tables feed `scientific-figures` and `statistical-analysis`. Report the table name, key column, row count, and the exact command or SQL used.
