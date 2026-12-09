-- Self-check receipts count as practice and keep the existing null-correctness rule.
alter table public.v2_practice_attempts
  drop constraint v2_practice_attempts_activity_check,
  add constraint v2_practice_attempts_activity_check
    check (activity in ('mcq', 'vocab', 'numeric', 'saq', 'dbq', 'leq', 'calc_self_check'));
