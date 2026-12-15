---
name: office
description: Create, read, edit, and validate Word, PowerPoint, and Excel files; render Office files and PDFs; convert or recalculate. Load first to enable document_render, document_convert, document_recalculate.
---

# Office tasks

`document_render`, `document_convert`, and `document_recalculate` become available on the next step when the deployment mounts the document tools; load `office` again if one is missing later. The LibreOffice Kit CLI section below is the fallback for a deployment without them. Bundled Python includes `pypdf` for existing PDFs.

- python-docx, python-pptx, and openpyxl cannot open legacy `.doc`, `.ppt`, or `.xls` files; convert them with `document_convert` first.
- Word: change text inside runs; assigning `paragraph.text` drops the paragraph's run formatting. Chinese, Japanese, and Korean text needs a `w:eastAsia` font in addition to `run.font.name`.
- PowerPoint: python-pptx cannot measure whether text fits its box; render changed slides to check overflow and overlap.
- Excel: openpyxl writes formulas without calculated values; use `document_recalculate` when results must show. Writing a pandas DataFrame over an existing workbook drops its other sheets, formulas, and formatting.

Keep the original file unless the user asks to replace it.

## Choose the format workflow

Read the matching format file with the `read` tool before creating, editing, or validating that format: `docx.md` for Word, `pptx.md` for PowerPoint, `xlsx.md` for Excel. Each names the library, the edit rules, and the checks for that format.

## Python environment

Follow an explicit user or applicable AGENTS.md requirement for a Python environment. Otherwise call `load_workspace_dependencies` and run scripts with its Python executable and bundled libraries. Do not install packages or search for a system Python for the default workflow. If the tool is unavailable, use an already configured environment and report a missing dependency only when it prevents the requested operation.

Keep source scripts, intermediate files, and final documents in the task workspace; the runtime and this skill directory are read-only resources. Name Python scripts for their task, such as `edit_docx.py`; avoid module names such as `inspect.py`, `docx.py`, or `zipfile.py` that shadow imported libraries.

## Check the saved file

`scripts/check_office.py` reads a DOCX, PPTX, or XLSX package and reports its structure and extracted text without rendering or evaluating formulas:

```text
python3 scripts/check_office.py INPUT.docx --count --contains "expected text"
```

Reopen the saved file with its library and verify the requested content, related formatting, and unchanged content that must be preserved. Creating a file or changing content with incidental basic formatting needs no extra operation; render when the user asks for images, when the task is about layout, spacing, sizing, or alignment, or when the format file requires it.

## Render, convert, and recalculate

Prefer the document tools: `document_render` returns page images in the tool result, and `document_convert` and `document_recalculate` return a temporary file that you copy to its destination with the shell.

When the deployment mounts no document tools, use the LibreOffice Kit CLI paths below. In Bash, invoke `"<node>" "<cli>"`; in PowerShell, invoke `& "<node>" "<cli>"`. Prefer the bundled LibreOffice; if the Office sidecar is missing, follow [sidecar setup](references/sidecar.md) and ask the user before downloading it.

```text
"<node>" "<cli>" render --input <final-file> --output-dir <new-directory> --pages "1,3,4"
"<node>" "<cli>" convert --input <final-office-file> --output <new-file.pdf>
"<node>" "<cli>" recalculate --input <workbook.xlsx> --output <recalculated.xlsx>
```

A fully transparent or uniformly blank image of populated content is a renderer failure: report it once, stop visual checks for the task, and finish the applicable content and structure checks.

## Deliver

Call `present({"files":[{"path":"report.docx"}]})` with the actual final file path. It exposes the current source file without copying or preserving its bytes, so keep that file in place and leave intermediate images and reports out of delivery unless requested. If `present` is unavailable, use the session's supported file delivery method.
