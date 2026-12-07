-- Allow signed-in, server-graded Calc numeric practice and its drafts.
-- Leave the guest allowance, existing receipts, and existing counters intact.
alter table public.v2_practice_attempts
  drop constraint v2_practice_attempts_activity_check,
  drop constraint v2_practice_attempts_check,
  add constraint v2_practice_attempts_activity_check
    check (activity in ('mcq', 'vocab', 'numeric', 'saq', 'dbq', 'leq')),
  add constraint v2_practice_attempts_check
    check ((activity in ('mcq', 'vocab', 'numeric')) = (is_correct is not null));

alter table public.v2_study_drafts
  drop constraint v2_study_drafts_activity_check,
  add constraint v2_study_drafts_activity_check
    check (activity in ('mcq', 'vocab', 'numeric', 'saq', 'dbq', 'leq', 'guide', 'material'));
