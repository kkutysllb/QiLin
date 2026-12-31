---
name: paper-library
description: Use when importing papers, listing or curating a local literature library, or updating paper metadata, reading status, tags, relations, and catalog integrity.
---

# Paper Library

Keep one local source of truth for papers so later search, notes, reading, and citation work reuse verified records instead of re-fetching them.

## Detect the workbench

Before choosing a path, check whether Agentero is available: look for `agentero_*` paper tools in the available tool list, or run `agentero --help` in the shell when the CLI may be on PATH. Confirm each operation's exact tool or command name from its description or help output; the operation names below are not a substitute for checking. Record the chosen path (Agentero or file fallback) in the progress note or final report. Never claim an Agentero operation ran when the tool and CLI were absent.

## Agentero path

- Search before importing to avoid duplicates: match on DOI, arXiv ID, and normalized title.
- Import arXiv IDs, DOIs, and links with the paper import operation, BibTeX with the BibTeX import, and local PDFs with the PDF import. Download missing full text only when the user wants reading or extraction.
- List and inspect entries with the paper get/list operations; update metadata, reading status, and tags on the existing record rather than re-importing it.
- Record relations (cites, cited-by, related, or versions of the same work) on the record; do not duplicate a paper to express a relation.
- Run vault info/check first, and repair only findings the check reports. Never delete papers, notes, or files without explicit user confirmation; report what a repair would change before running it.
- Report what was added, updated, deduplicated, or left unchanged.

## File fallback

Use the workspace's file and shell tools with the minimal layout in [references/fallback-library.md](references/fallback-library.md): `papers/<citekey>.pdf` for full text, `library.bib` as the canonical bibliography, and optional `papers/<citekey>.meta.json` for reading status, tags, and relations. Reuse the citekey as the record key.

- Import metadata from Crossref, arXiv, or the publisher page with the web tools; never hand-write missing authors, year, venue, or identifier from memory.
- When `library.bib` already holds the DOI, arXiv ID, or same normalized title, merge into that entry instead of appending a second one.
- Before reporting library state, check `papers/` against `library.bib`: entries with no file, files with no entry, duplicate keys, and duplicate DOIs are reported separately.
- Repair only after the user agrees, or when the repair is mechanical (for example adding a missing optional sidecar). Never remove a PDF or BibTeX entry without confirmation.
- Report: path used, items imported/updated/merged, identifiers verified, and unresolved records.

## Handoff

The verified library feeds `paper-notes` for reading notes, `paper-reading` for full-text work, `citation-export` for formatted output, and `citation-audit` for verification. Return citekeys and identifiers so later steps do not re-key records.
