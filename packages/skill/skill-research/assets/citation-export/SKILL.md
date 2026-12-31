---
name: citation-export
description: Use when exporting or copying references in a citation format from the local library, selected papers, a folder, or the whole collection.
---

# Citation Export

Export references in the exact style the target requires and verify the output against the library selection.

## Detect the workbench

Check for `agentero_*` citation export tools in the available tool list, or run `agentero --help` when the CLI may be on PATH. Use Agentero when present; otherwise follow the file fallback. State which path produced the output.

## Agentero path

- Use the citation export operation with an explicit format and scope: selected citekeys, a filter, a folder, or the whole library. Formats include BibTeX, BibLaTeX, RIS, CSL-JSON, GB/T 7714, APA, MLA, IEEE, and Chicago; see [references/citation-styles.md](references/citation-styles.md) for format names and selection rules.
- For a single paper, request only that record and return the formatted entry in the reply. For a set, write to a file and report the path and count.
- Check exported keys and count against the requested selection. Report missing fields instead of filling them from memory.

## File fallback

- Source is `library.bib` (BibTeX) or a CSL-JSON file; use the conversion routes in [references/citation-styles.md](references/citation-styles.md).
- BibTeX, BibLaTeX, and selected-key filtering can be produced with a small Node or Python script. Styled output needs a CSL processor such as `pandoc --citeproc` with the right CSL style file. Check `pandoc --version` first and only claim styled output after the command ran.
- When pandoc or the needed CSL style is missing, deliver an available format (for example BibTeX or CSL-JSON) and state which formats could not be produced. Never fabricate a GB/T 7714, APA, or IEEE rendering.
- Keep the user's style; convert only on request. Write outputs under `research/refs/` unless the user names another path, and report the source file, format, scope, exported count, and output path.

## Verify before delivery

- Count entries and compare keys with the selection; spot-check author order, year, title, venue, and DOI format.
- When the export feeds a manuscript bibliography, run `citation-audit` on the manuscript and library before submission.
- Report every format requested, every format produced, and every format skipped with its reason.
