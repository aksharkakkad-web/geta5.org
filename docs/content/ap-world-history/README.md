# AP World released written practice

The reviewed prompt bank covers 67 College Board questions. It includes all eight questions from each legacy release from 2021 through 2025, with both sets for 2023–2025, and three previously approved questions from 2026. The private unit manifest also preserves two original GetA5 SAQs.

The legacy expansion adds 42 questions to the original selection, including 19 SAQs, six DBQs, and 17 individual LEQs. LEQ choices use their official question numbers, so a released exam’s three options have separate IDs and scores. Each addition has one primary course unit based on the question's tested material. The expansion keeps existing assignments, IDs, and prompt text intact.

The question bank contains paraphrased prompts and exact official source and rubric page references. The 25 questions that require an excerpt, image, or set of documents link to that source from the app. The four older PDFs in the archive allowlist are original College Board releases captured by the Internet Archive. Their live AP Central URLs currently redirect to the exam index. The archived 2021 question PDF matches the existing legacy copy byte-for-byte. The 2021 and 2022 rubric pages use the criteria in effect when those questions were released. [College Board’s released exams](https://apcentral.collegeboard.org/courses/ap-world-history/exam/past-exam-questions)

Generate the expanded manifest from the current private release input. The command creates a new file and checks for duplicate release questions by year, form, activity, and question number.

```sh
python3 scripts/content/expand_world_released_catalog.py /absolute/path/to/unit-written-links.json /private/tmp/expanded-unit-written-links.json
```

The reviewed prompt bank alone does not change which questions students can see. The resulting manifest belongs in the separately managed private release bundle.
