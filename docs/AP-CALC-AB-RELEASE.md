# AP Calculus AB release

Calc uses the same course, unit and topic picker, guide reader, flashcards, MCQ player, and released-writing screen as AP World. Students can enter numbers and expressions in the formatted math field. Numeric grading and attempt tracking run on the server. Symbolic work, sketches and written explanations use worked-answer self-check. Viewing an answer, revealing a flashcard or marking an official FRQ done does not create a scored receipt.

## Course coverage

- Eight unit guides cover all 81 AB topics with a FlippedMath video in each topic, 251 teaching sections and 67 guide figures.
- Formulas & Concepts has 324 original flashcards, four per topic. The practice collection holds 1,162 playable questions across the 81 topics, with at least eight in each. It includes 425 numeric questions, 360 with visual expression entry and worked self-check, 347 paper self-checks, and 30 MCQs.
- Released FRQs lists 138 official prompt and scoring-guide pairs. Every question appears in the relevant unit tabs using 78 inherited and 60 reviewed mappings. A question's completion mark follows it across unit tabs.
- The larger extracted worksheet candidate list remains an editorial artifact. Regeneration and grading are documented in [the native catalog notes](content/ap-calculus-ab/NATIVE-CATALOG.md). Source coverage and known gaps are in [the Calc content notes](content/ap-calculus-ab/unit-guides/README.md).
- Teachers can assign the 30 MCQs, 1,132 math problems, 324 formula and concept prompts, and 138 released FRQs. Assignment MCQs are auto-scored. Other Calc responses go to the teacher for review. The unit’s Released FRQs row uses official question links, and study guides remain in the course reader.

## Production inputs and rollout

Keep the current production AP World material from the existing private release input. It includes the approved AP World topic packages and written links under `content/v2-study`, archived revisions under `content/v2-study-archive`, approved reading guides if present, and their `public/study-media` files. Overlay this release's generated Calc topic packages, Calc unit manifest and referenced figures. The approved study catalog is a server build input. The app's routes do not serve those JSON files directly.

The launch is opt-in with `GETA5_V2_ENABLED=1` and `GETA5_V2_CALC_AB_LAUNCH=1` at build time. Keep the existing `GETA5_V2_WORLD_LAUNCH` configuration. On the World launch routes, the Calc entry becomes `/ap-calculus-ab` and typed practice is on `/study/numeric`. Keep staging and demo flags off. The legacy subject routes retain their existing behavior outside the Calc landing page.

Apply [the additive numeric receipt migration](../supabase/migrations/20261205185449_v2_calc_numeric.sql) before exposing Calc. It only extends the supported practice activity values and answer check. Existing Auth users, drafts and attempts keep their data. A signed-in graded response uses the existing transaction and increments the lifetime counter once. The owner activity breakdown includes numeric receipts under Numeric practice. The legacy `user_dashboard` CSV includes them in its lifetime counter and latest practice timestamp and retains its existing columns.

Follow [the study activity rollout](V2-STUDY-ACTIVITY.md) for shared study minutes, streaks, and the owner CSV.

Stage the exact release bundle with Vercel domain assignment skipped. Verify the Calc entry, scoped guide and embedded video, flashcards, recorded MCQ and numeric answers, and official FRQ links and completion marks. Verify the current AP World route and previously saved progress on the same build. Use an authorized test account when validating against the hosted database.

If rollback is needed, turn off the Calc launch flag in the replacement build or promote the previous production deployment. Keep the additive migration so accepted Calc attempts and drafts remain valid.

## Local verification

The Calc, AP World launch, unit-guide and topic-progress Jest suites pass. The Calc content Python checks pass. Running the full Jest suite also reproduced the same 17 failures in legacy drill, MCQ and exam configuration tests on both the release branch and its unchanged `origin/main` base. The local production rehearsal uses a synthetic account and an isolated PostgreSQL database. It does not exercise the hosted OAuth provider.
