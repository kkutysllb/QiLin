# Citation format and conversion reference

## Agentero formats and scope

| Format | Typical use |
|---|---|
| BibTeX | LaTeX manuscripts and BibTeX-based reference managers |
| BibLaTeX | LaTeX with BibLaTeX/biber |
| RIS | Reference managers and journal systems |
| CSL-JSON | Pandoc citeproc, Zotero, and programmatic styles |
| GB/T 7714 | Chinese journal and thesis bibliographies |
| APA | Social sciences and many journals |
| MLA | Humanities |
| IEEE | Engineering and computer science |
| Chicago | Humanities and some social sciences |

Scope arguments: selected citekeys, a filter (tag, status, year, author), a folder, or the entire library. Always confirm the scope in the reply so the user knows what was exported.

## Fallback conversion routes

1. **BibTeX / BibLaTeX / selected keys** - filter `library.bib` with a small script; preserve field values verbatim. Do not re-order or drop required fields.
2. **CSL-JSON** - convert from BibTeX with pandoc when available:

```text
pandoc --citeproc --bibliography library.bib --to csljson --output research/refs/library.csl.json
```

3. **Styled bibliography** - check `pandoc --version` first; use a CSL style file for the target style:

```text
pandoc --citeproc --bibliography library.bib --csl <style>.csl --output research/refs/bibliography.md
```

Common CSL style identifiers: `apa.csl` (APA 7), `ieee.csl`, `modern-language-association.csl`, `chicago-author-date.csl`. For GB/T 7714 use a CSL file for the national standard (for example `china-national-standard-gb-t-7714-2015-numeric.csl`) if one is present locally or supplied by the user; do not assume a file path.

4. **RIS** - produce with a small script from CSL-JSON (`TY`, `AU`, `TI`, `JO`, `PY`, `VL`, `IS`, `SP`, `EP`, `DO`, `UR`) when no reference manager CLI is available.

## Single-paper copy

Extract exactly one record in the requested style and return it in the reply. Keep the citekey and identifier alongside it so the user can paste it into the manuscript or library.

## Limitations to state

- Pandoc missing from PATH: only BibTeX/BibLaTeX/selected-key filtering is reliable without a script; state the limitation.
- Missing CSL style file: do not fake the style; ask for the style file or provide CSL-JSON/BibTeX.
- Missing metadata fields: report `missing fields` per entry instead of guessing.
