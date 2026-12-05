# FlippedMath Calculus AB extraction

The local extractor inventories the public Version 1 links in the eight AB units, downloads and hashes the PDFs, and makes a geometrically indexed candidate worksheet bank. Its topic scope follows the College Board course framework. Six BC-only topics and the explicitly BC-only documents linked from combined review pages stay outside the AB bank. The separate FlippedMath FRQ page links to College Board material and is outside this extractor. Paid and secure resources are outside the source list.

- [FlippedMath Version 1 source](https://calculus.flippedmath.com/version-1.html)
- [College Board course framework](https://apcentral.collegeboard.org/media/pdf/ap-calculus-ab-and-bc-course-and-exam-description.pdf)

## Reproduce

The extractor uses Python 3 and macOS Swift/PDFKit. It uses no AI, paid API, or third-party command-line dependencies. Run from the repository root:

```sh
python3 -u scripts/content/flippedmath_calc_ab_course.py \
  --cache /tmp/geta5-flippedmath-ab-course-cache \
  --out .content-runs/calculus-ab/flippedmath
```

Use `--offline` with the same cache to rerun without network reads. Keeping the cache keeps the input snapshots. Each document is identified by the original HTTPS URL and SHA-256 of its bytes. Its local cache filename is the SHA-256 of the source URL plus its extension. The index and inventory report hashes instead of storing PDF bodies in Git.

- `inventory.json` records the course links, document roles and source hashes, lesson coverage, analyzed page counts, exclusions, and layout exceptions.
- `bank.json` records each distinct candidate ID, worksheet URL and content hash, page, printed number, relative PDF rectangle, possible format, key references, and holds. Rectangles are normalized top-left coordinates in `[left, top, right, bottom]` order.
- `summary.json` gives counts by unit and heuristic format, acquisition errors, and hold totals. Counts are for candidate records and their evidence.

## Status and review

The automated rectangles are editorial locators. They can miss figures, shared directions, footnotes, question boundaries or continuation pages. PDF text often drops math punctuation and layout. The format field remains unclassified unless the extractor sees supporting text or a reviewed pilot record supplies a type. The solution URLs are candidate sources for comparison. Corrective answer-key page locators are available where PDFKit found a printed answer heading. Inspect the source visuals, directions, question parts and matching solution before converting a candidate to native study data.

The 44 pilot records use already reviewed crop boundaries and preserve their stable IDs. Every new automated item is held for region and math verification, answer matching, and item-level provenance. An explicit Test Prep section or third-party marker raises a stronger hold. The known reused End of Unit 8 AB corrective item on page 2, question 7 has a specific provenance hold. Worksheet permission covers FlippedMath's own questions, so a blank source mark alone does not establish reuse rights. These files are local review artifacts outside the serving paths.

Run the targeted tests:

```sh
python3 -m unittest discover -s scripts/content -p flippedmath_calc_ab_course_test.py
```
