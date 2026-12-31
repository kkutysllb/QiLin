# Paper reading fallback reference

Use these routes only when no `agentero_*` reading or annotation tool is available.

## Text extraction

1. Call workspace dependencies to get the Python executable and bundled libraries.
2. Extract PDF text page by page with `pypdf` and write `research/reading/<paper-slug>.txt` (or JSON with `{page, text}` entries) so locators remain usable:

```python
from pypdf import PdfReader
reader = PdfReader('papers/smith2024retrieval.pdf')
for index, page in enumerate(reader.pages, start=1):
    text = page.extract_text() or ''
    print(f'--- page {index} ---')
    print(text)
```

3. If `pdftotext` is on PATH, `pdftotext -layout input.pdf output.txt` preserves columns better; check with `Get-Command pdftotext` or `command -v pdftotext` first.
4. For scanned PDFs with no text layer, report the failure. OCR only when the deployment has an OCR tool and the user approves. Never fill content from memory.

## Annotation file

Store annotations in `notes/<paper-slug>.annotations.json`:

```json
{
  "paper": "smith2024retrieval",
  "annotations": [
    {
      "id": "a1",
      "kind": "highlight | ask | translate",
      "page": 5,
      "quote": "Exact source sentence.",
      "comment": "Why it matters, question, or translation.",
      "updated": "2026-12-30"
    }
  ]
}
```

- `kind=highlight` needs `quote` and usually a `comment`; `kind=ask` needs `comment` with the question; `kind=translate` needs `quote` and `comment` containing the translation.
- Update by annotation `id`; never duplicate the same `(page, quote)` entry.
- Remove only on explicit user request.

## Reading levels

| Level | What was read | Support label |
|---|---|---|
| Abstract only | Title and abstract | provisional |
| Partial | Named sections or pages | section-scoped |
| Full text | Whole paper including methods and limitations | direct |

State the level in the reply and in any note created.
