# AP World reading release

The redesigned welcome and dashboard use the launch routes when `GETA5_V2_ENABLED=1` and `GETA5_V2_WORLD_LAUNCH=1`. The existing production settings keep the full switch and fixture content off. Students can select courses from the welcome screen, resume saved topic selections, and return from a study session to the same set of activities.

My courses uses full-width cards for up to four courses and a two-column layout from five on wider screens. With one or two courses, the cards grow with viewport height up to a cap. Manage courses opens the saved course picker. Join a class and Send feedback are in the dashboard header. Feedback uses the existing categories and server-recorded submission date. Account holds personal study totals, minutes, and streak.

The guide opens with a recap and highlighted terms. It offers a Heimler topic lesson or a labeled unit review, detailed reading, and expandable citations. Text, image, and table stimuli share a reading layout. Topic 6.1 uses the independently reviewed AMSCO-aligned revision. The previous exact package is archived so saved versioned links can still open it. MCQ and vocabulary records are carried unchanged.

## Typed recall

Typed recall uses the same answer check in the browser and on the server. It accepts common spellings, reviewed alternate names, and a small typo in a word while keeping dates, numbered terms, and short acronyms distinct.

## Account access

Email sign-in is the fallback when a school blocks Google sign-in. New users create a GetA5 password with an inbox they can access. When email signup requires confirmation, the page offers the same inbox, sign-in, and password-reset steps for both new and already-registered addresses. Supabase Auth owns account creation and duplicate handling.

## Released writing practice

The reviewed unit-written manifest in the private release catalog determines which AP World tasks are available. The in-app prompt bank in `docs/content/ap-world-history/released-questions.json` covers 67 released tasks from 2021–2026, including all 42 questions restored from the legacy bank. Two original SAQs bring the total to 69. Each paraphrased prompt was checked against its official question and scoring pages. When a task needs an excerpt, poster, or documents, students open the original material from the writing screen. A prompt is displayed inline only when its approved question ID, source URL, and page match. Otherwise students can open the official question and write in GetA5. The 2021 and 2022 sources use verified archived copies of the College Board PDFs. See the [written bank audit and rebuild instructions](content/ap-world-history/README.md) before packing the private release catalog. [College Board released exams and scoring guidelines](https://apcentral.collegeboard.org/courses/ap-world-history/exam/past-exam-questions)

AP World SAQs are worth 3 points, DBQs 7 points, and LEQs 6 points. Scores are student-reported and saved with the unit’s existing completion marks. A score of zero and a completed question without a score stay distinct.

## Student release announcements

Add student-facing announcements to `public/data/changelog.json` only when Akshar explicitly requests one. Give each entry a stable unique ID and an ISO release date. Entries are newest-first and can share a release date. Set optional `highlights` for a short bullet list on the dashboard and use `body` for the full text and legacy notice. Keep published IDs stable. When removing a published entry, preserve saved acknowledgments in `utils/changelog.ts` so older notes stay dismissed.

The dashboard opens unseen notes and has a **What's new** link for the five most recent entries. It shares the existing browser acknowledgment with legacy pages. On a browser without an acknowledgment, the dashboard shows only the youngest release day if it is less than a week old. Announcements are checked when the dashboard loads, leaving active study screens uninterrupted.

## Loading states

GetA5 V2 routes use shared skeletons during navigation and while restoring client data. The placeholders match the upcoming screen, including the welcome picker, course cards, topics, activities, practice, guides, writing, and classroom lists. Screen readers receive a short loading status. Shimmer runs for three passes and reduced motion uses static placeholders. Forms retain their pending button labels during actions such as saving or submitting.

On the first eligible welcome in a browser tab, Ollie makes one silent zipline entrance above the course picker. The picker stays usable during the animation. Reduced motion skips the entrance, and returning students with saved courses go directly to their dashboard.

## Production inputs

Build from the release commit plus the separately managed, reviewed `content/v2-study` catalog, its `content/v2-study-archive` revisions, and the approved `public/study-media` assets. The account-gated catalog and its answer keys belong in the production build input. Stage a production build with Vercel domain assignment skipped, verify it, and then promote it. The writing changes use the existing draft schema. Follow [the study activity rollout](V2-STUDY-ACTIVITY.md) before enabling minutes and streaks.

### Git-connected production builds

On the Vercel project that serves geta5.app, set the Build Command to `npm run build:production`. Preview builds continue to run the regular Next.js build. The production command requires the launch flags above and downloads the reviewed bundle from the private `geta5-release-catalog` bucket in the existing GetA5 Supabase project. It uses the existing server-only Supabase connection, verifies the pinned SHA-256 digest and checks study packages and image references before Next.js runs. The build fails if required inputs are missing or do not match the digest.

To publish a reviewed catalog version, run `node scripts/production-catalog.mjs pack /absolute/path/to/reviewed-release /private/tmp/catalog.json.gz` from the repository. Upload the output to the private bucket as `<digest>.json.gz` using the printed digest. Set `GETA5_RELEASE_CATALOG_SHA256` to that digest in the production Vercel environment. Leave earlier bundles in place for repeatable builds. Keep the bundle and storage credentials outside the public repository.

Keep automatic promotion off while setting up the build. Verify a staged Git-connected production build includes the current catalog, then enable automatic promotion when the build and release checks are ready. Check the homepage, dashboard, two AP World study topics, an archived revision, a legacy course, and the guest progress endpoint.

## Teacher import demo

Open `/v2/classroom/question-demo` in development or on a protected Vercel Preview created with `GETA5_V2_TEACHER_DEMO=1` and `GETA5_V2_ENABLED=1`. It exercises question-bank selection, draft edits and removals, worksheet and reading-passage import, and student preview using fixture data. The demo simulates publishing and resets when reloaded. The production classroom uses its existing server-owned assignment builder.

## Unit guide reader

Store one original Markdown guide per AP World unit in `content/v2-unit-guides/world/<unit>.md`. Use a short introduction and a numbered `## 1.1 · Topic title` style heading for every course-outline topic in order. Under each heading, include the reading, a `**Quiz recap**` marker, and a `### Sources` heading. List the textbook section, printed pages, and supplemental references there. The reader assigns each topic's Heimler lesson from the existing verified video map. A section with a synthesis review labels the video as a unit review.

The existing Study Guide activity opens at the overview when a whole unit is selected, or at the relevant section for a narrower selection. The topic links jump within the unit, and Back to activities preserves the original selection. The server reads guides after the existing study sign-in check. Earlier revision links continue to load the exact topic package. If a unit Markdown file is missing or incomplete, the app falls back to the topic package.

Each topic starts with a reading, recap, and video jump row. Key terms use the reading font at semibold weight. The video section contains a lazy-loaded YouTube player with native controls, plus a link to the original video. The player starts only when the student presses play.

For local testing with the reviewed topic catalog present, use `GETA5_V2_DEMO=1 GETA5_V2_ENABLED=1 GETA5_V2_WORLD_LAUNCH=1 npm run dev`. Unit-guide drafts render in development. For production, copy approved unit guides into the private release input with the topic catalog and set `GETA5_V2_UNIT_GUIDES=1` at runtime after editorial approval.
