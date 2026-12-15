# AP Gov and AP U.S. History release

The student release includes 60 AP Gov topics, 105 AP U.S. History topics, 2,160 multiple-choice questions, 1,056 typed-recall cards, and 42 released FRQs. AP U.S. History also has 14 original written tasks. The operating notes for authenticated progress and course limits are in [AP History Courses Progress](AP-HISTORY-COURSES-PROGRESS.md).

## Required AP Gov documents

- Topic 1.1 connects the Gettysburg Address to the Declaration's equality principle and government by the people. [Library of Congress transcript](https://wwws.loc.gov/exhibits/civil-war-in-america/ext/al0186p1.html)
- Topic 1.7 uses Federalist No. 39 to explain the national and federal features of the Constitution. [National Archives Founders Online](https://founders.archives.gov/documents/Madison/01-10-02-0234)
- Topic 3.12 explains the wartime scope of the Emancipation Proclamation and the nationwide constitutional change through the Thirteenth Amendment. [Emancipation Proclamation](https://www.archives.gov/milestone-documents/emancipation-proclamation) · [Thirteenth Amendment](https://www.archives.gov/milestone-documents/13th-amendment)

Each section gives a worked example and cites its primary source separately from the AMSCO material. [College Board framework clarification](https://apcentral.collegeboard.org/media/pdf/ap-us-government-and-politics-course-and-exam-description-clarifications.pdf#page=2)

## Catalog

The approved topic JSON, official FRQ text, and nine stimulus images travel in the existing private release catalog. The production build validates the pinned digest and the references from each unit index to the native releases. The app serves official graphics only on authenticated requests. The owner confirmed College Board reuse approval through its permissions process.

Regenerate the two preview catalogs and FRQ manifests from their reviewed content worktrees. Unpack the existing approved catalog into a private baseline directory and keep its current archive, media, and course files. Pass all paths as absolute paths. The output directory for the assembly and the final file must be new paths outside the repository.

```sh
node scripts/content/assemble-history-release.mjs \
  "$baseline_dir" "$gov_stage_dir" "$apush_stage_dir" \
  "$gov_frq_dir" "$apush_frq_dir" "$release_dir"
node scripts/production-catalog.mjs pack "$release_dir" "$bundle_path"
```

## Activation

After the exact release is approved, retain the current catalog pin and production deployment for rollback. Upload the verified bundle to the private `geta5-release-catalog` bucket at `<sha256>.json.gz`. Apply the additive saved-course-capacity migration and set the production catalog digest and `GETA5_V2_HISTORY_COURSES=1` before the release build. Keep the existing AP World and Calculus launch flags. Verify that World, Calc, Gov, and AP U.S. History display in that order and that each course's study and account paths work.

If activation needs to be rolled back, restore the previous deployment or restore its catalog pin and turn off the history flag before rebuilding. The course-capacity migration widens the existing constraint and preserves saved data. Keep the widened constraint in place so accounts with ten saved courses can still access them after rollback.
