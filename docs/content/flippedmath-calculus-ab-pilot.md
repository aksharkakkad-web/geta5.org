# FlippedMath Calculus AB pilot

The [full course staging build](ap-calculus-ab/unit-guides/README.md) assembles all eight unit guides. This document describes the two-topic pilot and worksheet bank.

Topics 5.4 and 5.5 are available as a local pilot and together in the Unit 5 guide preview. The unit page renders the same full topic sections in order, each with its own embedded video. The full Unit 5 topic list is still outside this preview. The guide follows the AP World reading pattern with an embedded topic video at the top, full conceptual explanations, worked examples, accessible tables, light emphasis, diagrams tied to the worked math, and a short recap. The reading layout and question cards use GetA5's shared design tokens and components.

The worksheet map imports 44 questions across six public Version 1 PDFs. Each prompt uses native text and KaTeX and retains the source wording, values, math and printed question number. Eight original graph stimuli are cropped as figures with reviewed text alternatives. Each item has an in-app GetA5 answer explanation. Six questions have verified numeric checks in the browser, including two with separate maximum and minimum blanks. The pilot includes ten original flashcards, one notebook sketch with a reference and self-check, and a seeded original first derivative test problem.

The owner reported written permission from FlippedMath on December 4, 2026 to use its questions. Source credit lives at the topic level and the source PDF, solution URL and crop locators remain in the editorial data. Seven Test Prep items stay outside the manifest pending provenance review. The original question variants are GetA5-authored. Released College Board FRQs link to the official archive, which includes the prompts and scoring guidelines.

## Build and preview

Use Python, Node with the repository's existing dependencies installed, and Poppler's `pdfinfo` and `pdftoppm`. Build into a fresh scratch directory:

```sh
PILOT_ROOT=$(mktemp -d /tmp/geta5-calc-pilot.XXXXXX)
python3 scripts/content/flippedmath_calc_ab.py --out "$PILOT_ROOT/stage" --cache "$PILOT_ROOT/cache"
GETA5_V2_STAGING_CONTENT=1 GETA5_V2_STAGING_CONTENT_DIR="$PILOT_ROOT/stage" \
  npm run dev -- --port 3047 --hostname 127.0.0.1
```

Open the [Unit 5 guide preview](http://127.0.0.1:3047/v2/calc-pilot/unit-5.html), [Topic 5.4](http://127.0.0.1:3047/v2/calc-pilot/5.4.html), or [Topic 5.5](http://127.0.0.1:3047/v2/calc-pilot/5.5.html). The development route exposes the review pages and their assets when the staging flags are set. The generated `calc-ab/` topic packages are staging candidates for the regular guide and vocab catalog. Question text and graphics should pass editorial review against the PDFs before public integration.

The worksheet map pins each source PDF by SHA-256 and records the page, crop, printed label, response format, and solution location. The importer uses the item's position within the map as its ID suffix. Keep entries in their original order when updating an existing source, and use a new source revision when its questions are reordered. A source PDF whose bytes diverge from the pin stops the import. A rerun with identical inputs and renderer versions produces identical files. The matching native JSON files carry the human-verified transcriptions, figure crops, and original feedback. The build requires exact ID coverage and rejects invalid math rendering. The regular V2 study renderer still needs a Calc-specific deployment decision and integration for scored written practice and released FRQs.


## Course bank review

The [local bank preview](http://127.0.0.1:3047/v2/calc-pilot/bank.html) combines verified interactive FlippedMath MCQs and fill-in-the-blank practice, the eight-unit worksheet candidate index, and released AP questions linked to the exact official scoring pages. The current build includes 30 playable MCQs, 18 standalone fill-in-the-blank questions, 138 official FRQ pairs, and 3,011 worksheet candidates. Candidate locators are for editorial review. They keep automated crop, format, and provenance uncertainty visible.

Use the [FlippedMath course extraction instructions](ap-calculus-ab/flippedmath-course/README.md) and [released FRQ build instructions](ap-calculus-ab/released-frq/README.md) to regenerate the catalogs. Then render the bank into the same local staging directory as the guides.

```sh
python3 scripts/content/calc_ab_bank_preview.py \
  --released docs/content/ap-calculus-ab/released-frq/catalog.json \
  --worksheets .content-runs/calculus-ab/flippedmath/bank.json \
  --reviewed-mcq docs/content/ap-calculus-ab/flippedmath-mcq-*.json \
  --reviewed-blank docs/content/ap-calculus-ab/flippedmath-blank-*.json \
  --cache "$PILOT_ROOT/cache" --out "$PILOT_ROOT/stage/bank.html"
```

The interactive section includes items with checked original wording, option order, answer key and first-party provenance evidence. The review data records the issues that prevent other candidates from entering the interactive section. The released FRQ index links to the official prompt first. Students can open the matching scoring guidelines from Check your work after solving on paper.

The two pilot guides cite [OpenStax Calculus Volume 1](https://openstax.org/details/books/calculus-volume-1) for textbook explanations, plus the College Board CED for scope and FlippedMath for topic teaching. This is a reference for GetA5's original prose and examples. [Cengage lists the Larson and Edwards 12th edition](https://www.cengage.com/c/calculus-of-a-single-variable-12e-larson-edwards/9780357749142) as a paid ebook.

Run the narrow regression checks with:

```sh
python3 -m unittest discover -s scripts/content -p test_flippedmath_calc_ab.py
```
