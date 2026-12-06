# Native Calc AB catalog

The native course has 81 topic packages across eight units, with a video in each topic guide and 324 Formula & Concept cards. The 1,162 practice questions include original prompts, reviewed FlippedMath numeric and self-check practice, and 30 multiple-choice questions across five topics.

The teacher-readiness review added graph, table, and formula interpretation to 4.1, both indeterminate forms to 4.7, and Extreme Value Theorem and local versus absolute extrema practice to 5.2. The worksheet source manifests retain their original source locations when the student-facing wording or solution is corrected.

The worksheet imports include all 44 reviewed prompts from the 5.4 and 5.5 pilot, along with pinned graph, limit, Intermediate Value Theorem, Power Rule, inverse-derivative, local-linearity, Riemann-sum and definite-integral question families. The package generator checks source hashes against the AB inventory and preserves shared directions, graphs and tables. Numeric prompts need an exact reviewed key per field. Expression and notebook prompts use the worked solution. Three review-sheet questions map to the skill in their verified solution, two to 1.9 and one to 6.3. The remaining candidate inventory stays in editorial review. All images are content-addressed.

The launch covers personal Calc study. Classroom assignment creation requires a player that preserves Calc math and image answer choices.

## Build

The checked-in `content/v2-study/calc-ab/`, `content/v2-study/calc-ab-units.json` and `public/study-media/` assets are ready for the native Next build. The source PDFs and lesson cache are needed to regenerate them. They stay out of the deployed artifact.

Use the [FlippedMath extraction instructions](flippedmath-course/README.md) to create the pinned inventory and cache, or the read-only worksheet cache from the [pilot instructions](../flippedmath-calculus-ab-pilot.md). The generator accepts the course cache's URL-hashed PDFs and the pilot cache's original filenames. It runs offline and rejects missing or changed pinned PDFs when it needs a worksheet image.

```sh
python3 scripts/content/calc_ab_packages.py \
  --inventory .content-runs/calculus-ab/flippedmath/inventory.json \
  --lesson-cache "$LESSON_CACHE" \
  --pdf-cache "$WORKSHEET_CACHE" \
  --minimum-practice 8 \
  --verify-rendering
```

The release build checks each subtopic for at least eight questions across typed practice, worked self-checks, and MCQs. Extra verified questions are included. The build checks original question and answer source hashes against the inventory, rejects repeated source question locators, and renders the guides, flashcards, prompts, solutions, and choices to check their math markup.

The build keeps IDs stable and versions change with the topic payload. Flashcard IDs have their own namespace. Numeric answer alternatives are stored separately in the server package and omitted from the student activity payload. Worked explanations are available for self-checking.

The offline topic scripts in `scripts/content/flippedmath_calc_ab_topic_*.py` regenerate the 1.2, 1.16, 2.5, 6.2 corrective and 6.6 manifests. Each accepts the pinned `--cache`. The 6.2 and 6.6 scripts also take `--bank` with the extracted candidate index. Use `--help` for their output paths. These scripts independently check the worksheet answers against the graph, interval crossings, derivative rules or integral calculations. The other reviewed source manifests are checked in directly.

## Numeric progress

Migration `20261205185449_v2_calc_numeric.sql` adds the numeric activity to the signed-in receipt and draft checks before Calc is enabled. Signed-in students submit one string per blank to the existing attempts endpoint. It accepts exact rational numeric forms and any explicit decimal equivalents in the reviewed key. The server checks all blanks, and a valid answered question adds one receipt to the lifetime total using the existing retry and session/item deduplication. Symbolic expressions, notebook work and flashcard self-checks do not create numeric receipts. Other courses keep their existing storage behavior.

Review locally with `npm test -- --runInBand tests/v2-calc-catalog.test.ts`. Run `psql -X -f tests/v2-calc-numeric-db.sql` only on a fresh disposable PostgreSQL database. The database check uses a synthetic account and covers the existing lifetime baseline, receipt retries, rejection of a missing numeric grade, draft storage and client-role restrictions. This check passed on PostgreSQL 17.
