# AP Gov and AP U.S. History progress

Set `GETA5_V2_HISTORY_COURSES=1` at build time alongside `GETA5_V2_ENABLED=1` to activate both courses in personal study. The same rollout flag guards the production topic packages, written indexes, and licensed stimulus routes. Keep the existing AP World and Calculus AB launch settings.

Apply [the course-selection migration](../supabase/migrations/20261214190000_v2_tenth_course.sql) before launch. It allows one additional saved course ID and preserves existing selections, drafts, receipts, and accounts. The approved course packets supply the answer keys and exact item versions for the existing practice-attempt endpoint.

| Signed-in endpoint | Contract |
| --- | --- |
| `GET /api/v2/progress/topics?course=gov&unit=1` | Returns distinct accepted current-version MCQs by topic. AP U.S. History uses `course=apush` and also tracks completion for current original writing. Omitting `course` retains the AP World behavior. |
| `GET` and `PUT /api/v2/progress/draft` with `activity=material` and `topics=written:<unit>` | Uses the verified account and course to save completion and optional reported points. Each score must fit the exact rubric limit in that unit's approved release index. |
| `GET` and `PUT /api/v2/progress/draft` with `activity=material` and `topics=released:<id>` | Reads or updates an individual response draft through the existing revision-checked transaction. The release ID must exist in the requested course's approved index. |
| `GET /v2/study/written/stimulus/<filename>` | Serves the approved PNG referenced by an active release. The same material access check protects the question and its figure. Responses are private and carry `no-store`. |

Released completion and reported points stay separate from graded practice receipts and topic completion. Teacher assignment access follows the existing classroom course controls.

Run `npm test -- --runInBand tests/v2-history-progress-routes.test.ts tests/v2-topic-progress.test.ts` for scope, ownership, rubric limits, private asset access, and progress badge coverage. Production account verification requires an authenticated preview against an isolated test database and the exact private catalog.
