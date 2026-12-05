# Native Calc AB catalog

The native course has 81 topic packages across eight units, with a video in each topic guide, 162 Formula & Concept cards, and 162 original practice prompts. The reviewed FlippedMath worksheets add 30 multiple-choice questions and 18 numeric blanks. The 180 typed and self-check practice prompts include 103 numeric questions, 28 visual expression self-checks and 49 other self-checks.

Worksheet imports require an eligible first-party review record and the exact source PDF when an image is needed. Existing source lesson mappings are reused. Three review-sheet questions map by the skill in their verified solution. The two Unit 1 questions are on connecting representations of limits (1.9), and the Unit 6 question uses a Riemann sum (6.3). Held or wholesale worksheet extracts are outside the package. Original guide images come from the existing reviewed graphs, sign chart and diagrams. The PNGs are content-addressed and rendered with the existing guide chart code.

The launch covers personal Calc study. Classroom assignment creation requires a player that preserves Calc math and image answer choices.

## Build

The checked-in `content/v2-study/calc-ab/`, `content/v2-study/calc-ab-units.json` and `public/study-media/` assets are ready for the native Next build. The source PDFs and lesson cache are needed to regenerate them. They stay out of the deployed artifact.

Use the [FlippedMath extraction instructions](flippedmath-course/README.md) to create the pinned inventory and cached lesson pages, and the [pilot instructions](../flippedmath-calculus-ab-pilot.md) for the worksheet cache. The worksheet cache uses the original PDF filenames. The package generator runs offline and rejects a missing or changed pinned source if it needs a worksheet image. In a worktree, use the full paths to those inventories and caches.

```sh
python3 scripts/content/calc_ab_packages.py \
  --inventory .content-runs/calculus-ab/flippedmath/inventory.json \
  --lesson-cache "$LESSON_CACHE" \
  --pdf-cache "$WORKSHEET_CACHE"
```

The build keeps IDs stable and versions change with the topic payload. Flashcard IDs have their own namespace. Numeric answer alternatives are stored separately in the server package and omitted from the student activity payload. Worked explanations are available for self-checking.

## Numeric progress

Migration `20261205185449_v2_calc_numeric.sql` adds the numeric activity to the signed-in receipt and draft checks before Calc is enabled. Signed-in students submit one string per blank to the existing attempts endpoint. It accepts exact rational numeric forms and any explicit decimal equivalents in the reviewed key. The server checks all blanks, and a valid answered question adds one receipt to the lifetime total using the existing retry and session/item deduplication. Symbolic expressions, notebook work and flashcard self-checks do not create numeric receipts. Other courses keep their existing storage behavior.

Review locally with `npm test -- --runInBand tests/v2-calc-catalog.test.ts`. Run `psql -X -f tests/v2-calc-numeric-db.sql` only on a fresh disposable PostgreSQL database. The database check uses a synthetic account and covers the existing lifetime baseline, receipt retries, rejection of a missing numeric grade, draft storage and client-role restrictions. This check passed on PostgreSQL 17.
