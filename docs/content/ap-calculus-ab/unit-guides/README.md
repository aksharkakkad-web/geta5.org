# Calc AB unit guides and practice

The local [Calc AB course](http://127.0.0.1:3047/v2/calc-pilot/course.html) is organized into eight guides. The build checks all 81 AB topics against the [College Board course framework](https://apcentral.collegeboard.org/courses/ap-calculus-ab) and the FlippedMath lesson inventory. Each subunit keeps its embedded FlippedMath lesson, an original explanation, and at least two original practice questions with worked answers. Topics 5.4 and 5.5 keep their previously reviewed pilot lessons. Verified worksheet practice is linked from matching subunits.

The [question bank](http://127.0.0.1:3047/v2/calc-pilot/bank.html) links to practice for each topic, offers reviewed FlippedMath MCQs and numeric blanks, and opens the released College Board prompt and scoring PDF at the corresponding page. The unit guides link to relevant released tasks using the FRQ catalog's legacy unit associations and separately reviewed 2026 tags. Questions may assess more than one unit. See the [official source coverage and gaps](../released-frq/README.md).

The [Formulas & Concepts deck](http://127.0.0.1:3047/v2/calc-pilot/formulas.html) groups original recall cards by AP subunit. Each topic has a concept card and additional prompts that fit the skill. Formula answers include relevant conditions and a short example where it helps. The deck uses reveal and self-check. Its references include the College Board framework, the reviewed unit guides, and Cengage's public Larson 11e chapter outline as a coverage cross-check. The staging builder checks scope, card IDs, and math rendering without changing the guides.

## Build the review

Follow the [pilot instructions](../../flippedmath-calculus-ab-pilot.md) to set up the local staging directory, fonts, and the two exact worksheet previews. The [course extraction instructions](../flippedmath-course/README.md) produce the pinned inventory, worksheet candidates, and local source cache.

```sh
python3 scripts/content/calc_ab_course_stage.py \
  --inventory .content-runs/calculus-ab/flippedmath/inventory.json \
  --worksheets .content-runs/calculus-ab/flippedmath/bank.json \
  --cache /tmp/geta5-flippedmath-ab-course-cache --out "$PILOT_ROOT/stage"

python3 scripts/content/calc_ab_bank_preview.py \
  --released docs/content/ap-calculus-ab/released-frq/catalog.json \
  --worksheets .content-runs/calculus-ab/flippedmath/bank.json \
  --reviewed-mcq docs/content/ap-calculus-ab/flippedmath-mcq-*.json \
  --reviewed-blank docs/content/ap-calculus-ab/flippedmath-blank-*.json \
  --course-coverage "$PILOT_ROOT/stage/course-coverage.json" \
  --cache "$PILOT_ROOT/cache" --out "$PILOT_ROOT/stage/bank.html"
```

Run the course builder after the pilot builder so the complete Unit 5 page replaces the two-topic preview. The optional `--allow-partial` flag leaves guides still in review unlinked in the course index. The normal build requires all eight guide files and rejects incomplete topic lists, missing video references, bad math markup, duplicate IDs, and unsupported numeric keys. The worksheet candidate index and coverage JSON are private review artifacts. Student practice comes from the checked items. The [independent review](REVIEW.md) covers scope, the practice answers, and the released FRQ links.

Numeric answer fields use the same visual editor for integers, decimals and fractions. Each field has symbol keys for the minus sign, decimal point and fraction. Numeric answers retain exact rational grading. The plain input remains available if the visual editor cannot load.

Featured practice questions marked `response: "expression"` have an optional visual math field. Typing `1/2` creates a stacked fraction in the field. A single row of symbol keys inserts editable integrals, derivatives, limits and other math at the cursor. On smaller screens, swipe the row to reach more symbols. Each key has an accessible name. Use physical arrow keys or tap the on-screen arrows to move the cursor. Press Tab or tap a blank to fill it. The preview serves the pinned MathLive editor and its fonts locally and loads them for nearby numeric blanks or when a student opens an expression field. Students compare their expressions with the worked answer. Typed work stays on the page until it is refreshed or closed.

```sh
python3 -m unittest discover -s scripts/content -p test_calc_ab_course_stage.py
```
