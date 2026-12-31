# Reading note format reference

## File name and slug

- File: `notes/<paper-slug>.md`.
- Slug: the library citekey when one exists; otherwise lowercase ASCII of `firstAuthor YEAR short-title` joined by hyphens (for example `smith-2024-retrieval`).
- One reading note per paper; do not create a second file for the same paper under a different slug.

## Template

```markdown
---
paper: smith2024retrieval
title: "Full Paper Title"
authors: ["Jane Smith", "John Doe"]
year: 2024
doi: "10.xxxx/xxxxx"
arxiv: ""
status: reading
tags: [topic, method]
updated: 2026-12-30
---

# Full Paper Title

## Papers
- [@smith2024retrieval] Smith, J., & Doe, J. (2024). Full Paper Title. Venue. https://doi.org/10.xxxx/xxxxx — read: full text

## Summary
One-paragraph summary of what the paper claims and how it supports it.

## Notes
### 2026-12-30 — Section 3, p. 5
- Claim: ... (direct quote: "...")
- Relevance to our project: ...
- Open question: ...

## Annotations
Link to `smith2024retrieval.annotations.json` when `paper-reading` stored annotations.
```

List every paper the note cites or draws on under `## Papers`, with citekey, authors, year, title, identifier, and the read level. Quote verbatim text in quotation marks with a page or section locator. Keep any YAML value containing `: ` quoted.

## Append and search

- Append: read the note, add a new dated heading under `## Notes` (or a new bullet), update `updated`, and keep earlier entries unchanged.
- Search content across notes with the available content-grep tool over `notes/`; report matching files and lines, then read each matching note before summarizing it.
- Search metadata (for example status or tags) by grepping frontmatter fields; do not rely on file names alone.
- If the same paper has both a note and an annotations file, report them together.
