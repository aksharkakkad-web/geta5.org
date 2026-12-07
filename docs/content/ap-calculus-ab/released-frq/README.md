# Released AP Calculus AB free-response catalog

The December 4, 2026 source audit verified **138 questions across 23 College Board releases**. Coverage is standard releases from 2004–2013, 2019, and 2023–2026, plus 2004–2011 Form B. Each item has separate official prompt and scoring-guide PDF links and one-based page numbers for both. The six 2026 items use the newly published AP Central pair. The catalog contains links and metadata only. [College Board's current AP Calculus AB archive](https://apcentral.collegeboard.org/courses/ap-calculus-ab/exam/past-exam-questions)

## Files and local commands

- `native-questions.json` contains the in-app prompts reviewed against their official PDF pages. It covers the complete 2025 and 2026 releases plus 2023 question 4. Use catalog IDs and check the context, every lettered part, math, tables and figure crops before adding an entry. The other catalog questions use their official question link with a saved response field.
- `sources.json` records publisher URLs, SHA-256 hashes, PDF page numbers, calculator evidence, and source gaps.
- `catalog.json` is the deterministic integration payload. Append `#page=` and the matching page number to each URL when displaying it. Entries are sorted from newest to oldest, then by form and question number.
- `reviewed-unit-tags.json` records the topics directly tested by 60 questions, grouped by the matching official question and scoring-guide URLs.
- `scripts/content/calc_ab_released_frq.py` builds the catalog from the source ledger and the existing local FRQ unit metadata. The normal build is offline.

Run from the repository root:

```sh
python3 scripts/content/calc_ab_released_frq.py
python3 -m unittest discover -s scripts/content -p 'test_calc_ab_released_frq.py'
```

On macOS with Swift and PDFKit, recheck source headers, expected PDF hashes, page locators, and calculator instructions. This uses a local scratch cache for official PDFs.

```sh
python3 scripts/content/calc_ab_released_frq.py --verify --cache /tmp/geta5-calc-ab-released-pdfs
```

`calculator` comes from the original PDF directions, so older releases can have a different calculator split from the current exam. The 78 inherited mappings carry `unitMapping: "legacy"`. The 60 mappings reviewed from the official questions and scoring guides cover 2026, 2004 standard, and Form B from 2004 through 2011. The offline catalog build validates their source URLs and topic codes, derives their unit assignments, and labels them `unitMapping: "reviewed"`. Both student views use this catalog for release metadata and PDF links.

## Source gaps

All 120 legacy records parse after a one-character JSON escape repair in 2023 question 4. The older 2014–2018 and 2021–2022 standard sets still have local metadata. The follow-up checks did not obtain working public official question and scoring pairs for those years. Some indexed PDFs, including the 2018 prompts and 2021 scoring guide, currently redirect to a general archive page. The 2014 scoring guide and 2002–2003 prompts have unpaired sources. A public official pair was not verified for the exceptional 2020 administration. The detailed gaps are in `sources.json`.
