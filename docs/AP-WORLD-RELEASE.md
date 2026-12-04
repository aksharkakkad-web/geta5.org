# AP World reading release

The redesigned welcome and dashboard use the launch routes when `GETA5_V2_ENABLED=1` and `GETA5_V2_WORLD_LAUNCH=1`. The existing production settings keep the full switch and fixture content off. Students can select courses from the welcome screen, resume saved topic selections, and return from a study session to the same set of activities.

The guide opens with a recap and highlighted terms. It offers a Heimler topic lesson or a labeled unit review, detailed reading, and expandable citations. Text, image, and table stimuli share a reading layout. Topic 6.1 uses the independently reviewed AMSCO-aligned revision. The previous exact package is archived so saved versioned links can still open it. MCQ and vocabulary records are carried unchanged.

## Production inputs

Build from the release commit plus the separately managed, reviewed `content/v2-study` catalog, its `content/v2-study-archive` revisions, and the approved `public/study-media` assets. The account-gated catalog and its answer keys belong in the production build input. Stage a production build with Vercel domain assignment skipped, verify it, and then promote it. The release requires no additional database migration on the existing production schema.

## Teacher import demo

In development, open `/v2/classroom/question-demo`. It exercises question-bank selection, draft edits and removals, worksheet and reading-passage import, and student preview using local fixture data. The demo simulates publishing and resets when reloaded. The production classroom uses the approved teacher flow and its existing server-owned assignment builder.
