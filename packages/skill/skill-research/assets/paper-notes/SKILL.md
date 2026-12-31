---
name: paper-notes
description: Use when creating, reading, updating, appending, or searching reading notes for papers in the local library or a research knowledge base.
---

# Paper Notes

Reading notes record what a source actually says and where, so a manuscript claim can be traced back to a paper section. Write notes only from text you read; mark summaries and inferences as such.

## Detect the workbench

Check for `agentero_*` note tools in the available tool list, or run `agentero --help` when the CLI may be on PATH. Use Agentero when present; otherwise follow the file fallback below. Report which path was used and never claim an Agentero operation ran without the tool.

## Agentero path

- List notes for a paper, read a note, write a new note, append new findings, fetch or generate a paper note from the library record, and search notes by keyword or tag.
- Read the existing note before writing. Prefer append for incremental reading; overwrite only when the user asks to rewrite. Do not delete a note without explicit confirmation.
- Open every note by listing the papers it cites or draws on: citekey, authors and year, title, DOI or arXiv ID, and reading status. Keep that list in sync when the note starts referencing another paper.
- Cite page, section, or a short verbatim quote for claims that will be reused; mark abstract-only statements as provisional.
- Search notes by running the note search operation with the user's keywords, then read matching notes and report the hit list with identifiers. State the query and scope searched.

## File fallback

Use `notes/<paper-slug>.md` with YAML frontmatter. Read [references/note-format.md](references/note-format.md) for the template, slug rules, and search commands. Use the file tools; create parent directories when missing; never overwrite an existing note without reading it first. Search with content grep over `notes/`, then read the matches.

- The note's opening `## Papers` section lists the cited papers with the same fields as the Agentero path, before any notes body.
- Keep one reading note per paper. A topic note may live beside them, but it must still list its papers at the top.
- Append new dated entries instead of rewriting earlier observations; mark corrections explicitly.
- Never invent page numbers, quotes, or paper metadata. If extraction omitted pages, say so.

## Quality rules

- Quote verbatim inside quotation marks with a locator; paraphrase outside quotation marks.
- Separate source findings from the user's questions and from your own hypotheses.
- A note is not evidence that the whole paper was read; record the read level (abstract, sections, or full text).

## Handoff

Notes feed `research-writing`, the `literature-review` evidence map, and `citation-audit`. Report: operation, note id or path, papers listed, and any gaps.
