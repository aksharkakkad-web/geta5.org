# Score Report — Design Spec

**Date:** 2026-07-05
**Status:** Approved (design), pending implementation plan
**Surface:** New global page `/score-report`

## Purpose

Let students self-report their AP exam scores (1–5) for the classes they took, with
a screenshot as proof, tied to a $25 gift-card giveaway. Reports land in Supabase so
the owner can review them directly. A student can report scores for multiple classes.

## Requirements

- Auth required (Supabase email/password login) — every report is tied to an account.
- Screenshot proof is **required** for every submission (private storage).
- Collect a **phone number** for giveaway contact. No gift-card preference collected.
  Phone is saved to `localStorage` after the first submission and **autofilled** on
  subsequent reports so the student types it only once.
- A **"posted a review/video for geta5"** checkbox that (per owner) doubles a student's
  chances. Verification and winner selection are manual, done by the owner — no in-app logic.
- **Raffle-ticket framing:** each reported score = **1 raffle ticket**; checking the
  review/video box makes that report worth **2 tickets**. The UI shows a running ticket
  tally and per-report ticket count. This is purely presentational — no ticket data is
  stored; the count is derived from the student's reports (`posted_review` doubles).
- Support reporting **multiple classes** — one report per subject per user.
- Data must be visible in the owner's Supabase project (table + storage). **No in-app
  admin panel** — the owner uses the Supabase dashboard.

## Non-Goals (YAGNI)

- Automated winner selection / drawing / gift-card issuance.
- Review-link verification or OCR of screenshots.
- In-app admin dashboard section (owner reviews in Supabase directly).
- Editing/deleting past reports beyond re-submitting a subject (upsert overwrites).

## Architecture

### Screenshot storage — Supabase Storage (private bucket)

Chosen over base64-in-DB (row bloat, multi-MB fragility) and third-party services
(needless dependency). The browser uploads the image **directly** to Storage using the
existing authenticated browser client (`lib/supabase-browser.ts`), so multi-MB files
never pass through an API route. The DB row stores only the file path.

- Bucket: `score-proofs`, **private**.
- Path convention: `{user_id}/{subject}-{timestamp}.{ext}`.
- Storage RLS:
  - INSERT: `authenticated` role AND object path's first folder segment equals `auth.uid()`
    (users can only write into their own folder).
  - SELECT: none for `anon`/`authenticated`. Owner views via the Supabase Storage
    dashboard; any programmatic read uses signed URLs from a trusted server context.

### Data — new table `score_reports`

| column | type | constraints |
|---|---|---|
| `id` | uuid | PK, default `gen_random_uuid()` |
| `user_id` | uuid | not null, FK → `auth.users(id)` |
| `subject` | text | not null (subject slug, e.g. `ap-calculus-bc`) |
| `score` | smallint | not null, CHECK `score BETWEEN 1 AND 5` |
| `phone` | text | not null |
| `screenshot_path` | text | not null |
| `posted_review` | boolean | not null, default `false` |
| `created_at` | timestamptz | not null, default `now()` |
| `updated_at` | timestamptz | not null, default `now()` |

- Unique constraint on `(user_id, subject)` — one report per class; re-submitting upserts
  (updates score/phone/screenshot/posted_review and bumps `updated_at`).
- Table RLS:
  - INSERT / UPDATE: `user_id = auth.uid()`.
  - SELECT: `user_id = auth.uid()` (a student sees only their own reports; the owner reads
    via the Supabase dashboard / service role).

### Flow

1. **Upload:** Browser authenticated client uploads the chosen image to
   `score-proofs/{user_id}/{subject}-{timestamp}.{ext}` → returns `screenshot_path`.
2. **Submit:** `POST /api/score-report` with
   `{ subject, score, phone, posted_review, screenshot_path }`.
3. **Persist:** Server route (patterned on `app/api/feedback/route.ts`):
   - Rate-limit by IP (reuse the in-memory limiter pattern).
   - `supabase.auth.getUser()` — reject 401 if no user.
   - Validate: `score` integer 1–5; `subject` in the known subject-slug list;
     `phone` non-empty, digits/`+`/`-`/`()`/spaces only, ≤ 32 chars; `posted_review`
     boolean; `screenshot_path` is a string that starts with `{user.id}/` (prevents
     pointing at another user's file).
   - Upsert into `score_reports` on `(user_id, subject)`. RLS enforces ownership.
   - Return `{ ok: true }` or an error status.

## UI — `/score-report`

Auth-gated with the existing `AuthGuard` component. Built to
`design-system/ascendly/MASTER.md` (read before implementing UI).

- **Giveaway banner:** "Used geta5 to study? Report your AP score for a chance to win a
  $25 gift card of your choice — post a review or video about geta5 to double your chances."
- **Form:**
  - Subject dropdown (live subjects, from the subjects util).
  - Score dropdown — 1, 2, 3, 4, 5.
  - Phone number input — prefilled from `localStorage` (`ascendly_score_report_phone`)
    if a previous report saved one; still editable.
  - Screenshot upload — image only, **required**, with an inline preview and a
    client-side size/type check before upload.
  - Checkbox: "I posted a review/video about geta5 (doubles my chances)".
  - Submit button with pending/success/error states. On success, persist the phone to
    `localStorage`.
- **Raffle-ticket messaging:** near the form, "Each score you report earns a raffle ticket
  🎟️ — post a review/video to double it." A running tally ("You have N raffle tickets")
  reflects the student's reports (1 per report, 2 if `posted_review`).
- **Your reported scores:** a list below the form showing each subject the user has already
  reported (subject · score · date · ticket count for that report). Selecting a subject
  already in the list re-submits (upsert). Choosing a new subject adds another class.
- Entry point: link in the global nav/header.

### localStorage

- `ascendly_score_report_phone`: string — the last phone number the student entered; used
  to autofill the phone field on return. (Add to the canonical `LS_KEYS` list in
  `utils/localStorage.ts` and the CLAUDE.md localStorage inventory during implementation.)

## Testing

- Server route: rejects unauthenticated (401); rejects invalid score / unknown subject /
  bad phone / foreign `screenshot_path`; rate-limits; upserts correctly on repeat subject.
- Storage RLS: a user cannot upload into another user's folder; cannot read others' proofs.
- Table RLS: a user cannot read another user's reports.
- UI: required-field enforcement (screenshot + phone + score + subject); upload preview;
  multiple-class flow; re-submit overwrites; success/error surfaced.
- Auth gate: page redirects/blocks when logged out.

## Open Items

None blocking. Winner selection, review verification, and gift-card fulfillment are
manual owner actions outside the app.
