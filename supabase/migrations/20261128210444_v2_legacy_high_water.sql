-- AP World-first mixed site, approved by Akshar November 28, 2026.
-- One account's lifetime total is its highest saved legacy total plus each unique accepted
-- V2 receipt once. Example: legacy 128 and two V2 receipts show 130; a later legacy save of
-- 138 shows 140; a stale legacy save of 129 or a replayed V2 receipt still shows 140.
--
-- Additive. No row is rewritten, and no table, column, grant or policy changes.
-- * public.user_stats.total_questions can no longer go down on UPDATE. This covers the legacy
--   routes, direct PostgREST/Data API clients and the UPDATE half of INSERT ... ON CONFLICT.
--   Only that column is raised; every other column in the write is stored as written.
-- * v2_study_progress.legacy_question_base keeps its meaning: the legacy value when the
--   account's first V2 receipt was accepted. It is never rewritten here, so a rolled-back or
--   lowered legacy snapshot before this migration still cannot pull an old V2 account below it.
-- * The V2 total reads greatest(frozen base, current legacy, 0) + accepted V2 receipts.
--   Legacy and V2 counts are added once each; no two legacy snapshots are ever summed.
--
-- Lock order is unchanged. The trigger reads only OLD and NEW of the row already locked by
-- the legacy writer. v2_record_attempt still locks only the learner's v2_study_progress row
-- and reads user_stats without a lock, so the two writers share no lock and cannot deadlock.

create function public.v2_keep_legacy_total_high_water()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Never carry one account's total onto another account's row.
  if new.user_id is distinct from old.user_id then
    return new;
  end if;
  -- A null or lower incoming total keeps the stored one. greatest() ignores nulls.
  new.total_questions := greatest(old.total_questions, new.total_questions);
  return new;
end
$$;

revoke all on function public.v2_keep_legacy_total_high_water() from public, anon, authenticated;

-- No WHEN clause, so the trigger does not pin the column type for later schema changes.
create trigger v2_legacy_total_high_water
  before update on public.user_stats
  for each row
  execute function public.v2_keep_legacy_total_high_water();

create or replace function public.v2_get_progress(p_user_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'questionTotal',
      greatest(progress.legacy_question_base, legacy.total_questions, 0)
      + coalesce(progress.v2_question_count, 0),
    'courses', progress.courses
  )
  from (select p_user_id as user_id) as learner
  left join public.v2_study_progress as progress on progress.user_id = learner.user_id
  left join public.user_stats as legacy on legacy.user_id = learner.user_id
$$;

create or replace function public.v2_record_attempt(
  p_user_id uuid,
  p_attempt_id uuid,
  p_session_id uuid,
  p_item_id text,
  p_item_version text,
  p_activity text,
  p_answer jsonb,
  p_correct boolean,
  p_source text default 'practice'
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  progress public.v2_study_progress%rowtype;
  receipt public.v2_practice_attempts%rowtype;
  live_legacy bigint;
  base bigint;
begin
  insert into public.v2_study_progress (user_id)
    values (p_user_id) on conflict (user_id) do nothing;

  -- Serialize all receipts for one learner. The receipt and count commit together.
  select p.* into strict progress
    from public.v2_study_progress p where p.user_id = p_user_id for update;

  select a.* into receipt from public.v2_practice_attempts a
    where a.user_id = p_user_id and a.attempt_id = p_attempt_id;
  if found and (receipt.session_id, receipt.item_id, receipt.source)
      is distinct from (p_session_id, p_item_id, p_source) then
    return jsonb_build_object('status', 'attempt_conflict');
  end if;

  -- Read, not locked: the legacy writer never waits on a V2 receipt or the reverse.
  select greatest(s.total_questions, 0) into live_legacy
    from public.user_stats s where s.user_id = p_user_id;

  select a.* into receipt from public.v2_practice_attempts a
    where a.user_id = p_user_id
      and a.session_id = p_session_id and a.item_id = p_item_id and a.source = p_source;
  if found then
    return jsonb_build_object(
      'status', 'replayed',
      'questionTotal', greatest(progress.legacy_question_base, live_legacy, 0) + progress.v2_question_count,
      'correct', receipt.is_correct
    );
  end if;

  base := coalesce(progress.legacy_question_base, live_legacy, 0);

  insert into public.v2_practice_attempts
    (user_id, attempt_id, session_id, source, item_id, item_version, activity, answer, is_correct)
    values (p_user_id, p_attempt_id, p_session_id, p_source, p_item_id, p_item_version, p_activity, p_answer, p_correct);

  update public.v2_study_progress
    set legacy_question_base = base, v2_question_count = progress.v2_question_count + 1
    where user_id = p_user_id;

  return jsonb_build_object(
    'status', 'accepted',
    'questionTotal', greatest(base, live_legacy, 0) + progress.v2_question_count + 1,
    'correct', p_correct
  );
end
$$;

-- create or replace keeps the existing grants; restate them so the result does not depend on that.
revoke all on function public.v2_get_progress(uuid) from public, anon, authenticated;
revoke all on function public.v2_record_attempt(uuid, uuid, uuid, text, text, text, jsonb, boolean, text) from public, anon, authenticated;
grant execute on function public.v2_get_progress(uuid) to service_role;
grant execute on function public.v2_record_attempt(uuid, uuid, uuid, text, text, text, jsonb, boolean, text) to service_role;
