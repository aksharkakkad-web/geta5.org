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

## Practice progress

Migration `20261205185449_v2_calc_numeric.sql` adds the numeric activity to the signed-in receipt and draft checks. Signed-in students submit one string per blank to the existing attempts endpoint. It accepts exact rational numeric forms and any explicit decimal equivalents in the reviewed key. The server checks all blanks, and a valid submission adds one receipt to the lifetime total.

Migration `20261209150000_v2_calc_self_check.sql` lets students count the 357 expression questions and 352 notebook questions. After reviewing the worked solution, students select **I got it right** or **I got it wrong**. Either choice records one completion per question per session. The attempt stores the self-grade with a null automatic score, and study history labels it as self-graded. Opening a solution or skipping does not submit a completion. Older completion receipts display as completed. The migration adds credit going forward.

Review locally with `npm test -- --runInBand tests/v2-calc-catalog.test.ts tests/v2-calc-practice.test.tsx`. Run `psql -X -f tests/v2-calc-numeric-db.sql` only on a fresh disposable PostgreSQL database. The database check uses a synthetic account and covers the existing lifetime baseline, receipt retries, numeric grades, self-check completions, draft storage and client-role restrictions.

## Grading more practice

The expression pilot enables **Check answer** on 15 version-pinned questions in 2.5, 2.6, 6.4 and 6.8. The server compares polynomials exactly. Equivalent factored and expanded forms count as correct, including fractions and common MathLive notation. Versioned answer keys stay server-side except in the local development demo. If the checker cannot interpret an expression, students can revise their input or view the solution and self-grade. A saved attempt keeps its first result when a retry switches between automatic checking and self-grading.

- The pilot accepts single-variable polynomials with nonnegative integer powers and rational coefficients, and can represent exact multiples of π. Inputs with variable denominators, roots, trigonometric functions or an arbitrary constant of integration use the self-check flow. The pilot's three antiderivative items each give an initial condition that uniquely determines the constant.
- The separate key map `content/v2-study-keys/calc-ab-expressions.json` pins each key to the topic package version. Verify the expected polynomial and the prompt's domain before adding a key. `npm test -- --runInBand tests/v2-algebraic-answers.test.ts tests/v2-calc-expression-receipts.test.ts tests/v2-calc-practice.test.tsx` covers equivalent forms, rejected inputs and the mixed practice flow.

For future grading work:

- For a single derivative or other expression, review a separate server-side key with the allowed variables and domain. Accept algebraically equivalent forms with the intended domain. Include tests for changes to signs, exponents, and excluded points. For an indefinite integral, require the constant of integration when the question asks for the general family, and check that differentiating the submitted antiderivative gives the integrand on its domain.
- For a problem with several checkable parts, give each part its own field. For example, in 5.4 students can enter the signs of the derivative on four intervals and select local maximum, local minimum or neither at each critical number.
- For a sketch or proof, give students a worked solution and a rubric. Where the question has specific graph features or reasoning steps that can be checked objectively, those can become separately graded fields.
