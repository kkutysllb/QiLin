# File-library fallback reference

Use this layout when no `agentero_*` tool and no working `agentero` CLI are available. The workspace is the vault root.

| Path | Meaning |
|---|---|
| `papers/<citekey>.pdf` | Full text of one paper. One file per citekey. |
| `library.bib` | Canonical BibTeX records for every paper in the library. |
| `papers/<citekey>.meta.json` | Optional sidecar: `status`, `tags`, `relations`. |
| `notes/<paper-slug>.md` | Reading note, owned by `paper-notes`. |
| `research/reading/` | Extracted text or reading scratch files, owned by `paper-reading`. |

## Citekey rules

- Form: `firstAuthorFamilyNameYEARkeyword`, ASCII lowercase (for example `smith2024retrieval`).
- Keep the citekey stable after first import; rename only on explicit user request and update every referring note and export.
- Use the same citekey in `library.bib`, the PDF filename, the sidecar, and notes.
- If two records collide, disambiguate with a letter suffix (`smith2024retrievala`) rather than overwriting.

## Minimal BibTeX entry

```bibtex
@article{smith2024retrieval,
  title = {Full Title as Published},
  author = {Smith, Jane and Doe, John},
  journal = {Venue Name},
  year = {2024},
  volume = {12},
  pages = {1--20},
  doi = {10.xxxx/xxxxx},
  url = {https://doi.org/10.xxxx/xxxxx}
}
```

Record only fields you actually retrieved; omit unknown fields instead of guessing. Prefer `@article`, `@inproceedings`, `@book`, or `@misc` according to the record type. For arXiv preprints use `@misc` with `eprint`, `archivePrefix = {arXiv}`, and `primaryClass` when known.

## Sidecar schema

```json
{
  "status": "unread | reading | read",
  "tags": ["topic", "method"],
  "relations": [
    { "type": "cites | cited-by | related | version-of", "target": "othercitekey" }
  ]
}
```

The sidecar is optional; create it only when status, tags, or relations exist. Do not store bibliographic metadata in the sidecar; `library.bib` owns it.

## Integrity check

Report these four groups before any repair:

1. `library.bib` entries with no `papers/<citekey>.pdf`.
2. Files in `papers/` with no `library.bib` entry.
3. Duplicate BibTeX keys.
4. Duplicate DOIs or arXiv IDs across entries, and near-duplicate normalized titles.

## Import and merge steps

1. Look up the record (DOI or arXiv ID) through Crossref, arXiv, or the publisher page with the web tools.
2. Check `library.bib` and `papers/` for the same DOI, arXiv ID, or normalized title.
3. If new: append the entry, save the PDF as `papers/<citekey>.pdf`, and optionally write the sidecar.
4. If existing: update differing fields only when the new source is authoritative, and keep one record.
5. Report the citekey, identifier, and what changed.
