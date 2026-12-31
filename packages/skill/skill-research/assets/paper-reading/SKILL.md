---
name: paper-reading
description: Use when reading a paper or a page or layout region, extracting or analyzing paper content, or adding highlights, questions, or translations as annotations.
---

# Paper Reading

Read enough of the source to support the specific claim or question, and bring the exact passage back to the conversation with a locator.

## Detect the workbench

Check for `agentero_*` paper reading and annotation tools in the available tool list, or run `agentero --help` when the CLI may be on PATH. Use Agentero when present; otherwise follow the file fallback. Say which path read the paper.

## Agentero path

- Locate the paper in the library, then read, extract, or analyze the paper or a specific layout region. Inspect recorded regions before reading a specific table or figure.
- Annotate with the annotation operations: highlight (quote plus comment), ask (question anchored to a region or quote), and translate (source segment plus translation). Update an existing annotation instead of adding a duplicate; remove only on explicit user request.
- Use the translation operation for a passage. Keep the original quote alongside the translation and keep technical terms in the original unless the user fixed a translation.
- Return passages as: paper citekey or ID, page or region, verbatim quote, and a one-line gloss of why it matters. Do not present an unquoted paraphrase as a quote.

## File fallback

Use existing PDF and Office reading tools. When PDF text extraction is needed, call workspace dependencies and use bundled `pypdf` (or `pdftotext` when on PATH), writing extracted text under `research/reading/` with page boundaries preserved. For DOCX and PPTX use the Office tools. Follow [references/annotation-fallbacks.md](references/annotation-fallbacks.md) for extraction recipes and annotation storage in `notes/<paper-slug>.annotations.json`, plus the reading note from `paper-notes`.

- If a PDF has no text layer or extraction fails, say so and ask how to proceed. Do not infer content from the title or abstract.
- Read at the level needed: abstract for screening, full text for a core claim. State the level actually read.
- Keep the source file unchanged; write scratch extracts and annotations to separate files.

## Bring passages back

- Quote the sentence exactly with page or section, then add the brief answer or translation after it.
- Mark abstract-only support as provisional. A figure or table claim names the region.
- Save a durable note with `paper-notes` when the passage will support later writing.

## Handoff

Return what was read, locators, annotations added or updated, and any unreadable region. The reference file gives the JSON entry schema and extraction recipe.
