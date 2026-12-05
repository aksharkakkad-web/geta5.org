# Released AP Calculus AB free-response catalog

The December 4, 2026 source audit verified **138 questions across 23 College Board releases**. Coverage is standard releases from 2004–2013, 2019, and 2023–2026, plus 2004–2011 Form B. Each item has separate official prompt and scoring-guide PDF links and one-based page numbers for both. The six 2026 items use the newly published AP Central pair. The catalog contains links and metadata only. [College Board's current AP Calculus AB archive](https://apcentral.collegeboard.org/courses/ap-calculus-ab/exam/past-exam-questions)

## Files and local commands

- `sources.json` records publisher URLs, SHA-256 hashes, PDF page numbers, calculator evidence, and source gaps.
- `catalog.json` is the deterministic integration payload. Append `#page=` and the matching page number to each URL when displaying it. Entries are sorted from newest to oldest, then by form and question number.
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

`calculator` comes from the original PDF directions, so older releases can have a different calculator split from the current exam. `units` come from matching legacy standard form records and carry the label `unitMapping: "legacy"`. New release and Form B entries without an inherited map carry `unitMapping: "unmapped"`. No legacy prompt, response, rubric, or example text is included in the output. The course staging build layers the six independently reviewed 2026 topic associations from `reviewed-unit-tags.json` onto that catalog. The underlying link-only export remains reproducible from its original inputs.

## Source gaps

All 120 legacy records parse after a one-character JSON escape repair in 2023 question 4. The older 2014–2018 and 2021–2022 standard sets still have local metadata. This audit did not verify a working public official question/rubric pair for those years. A 2014 rubric is reachable but its matching question PDF returned access denied to the local verifier. Public official 2002–2003 prompts were verified, with scoring guides still unpaired. A public official pair was not verified for the exceptional 2020 administration. The detailed gaps are in `sources.json`. Older and alternate-form coverage is limited to the releases found and verified during this audit.
