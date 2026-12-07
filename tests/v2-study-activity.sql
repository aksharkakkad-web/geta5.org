-- Run after the activity migration against an isolated database with legacy schema.
begin;

do $$
declare
  learner uuid := gen_random_uuid();
  empty_account uuid := gen_random_uuid();
  utc_today date := (statement_timestamp() at time zone 'UTC')::date;
  current_time_utc timestamptz := statement_timestamp();
  report record;
  day_start timestamptz;
begin
  insert into auth.users(id) values (learner), (empty_account);
  insert into public.user_stats(user_id, total_questions, total_seconds, streak_count, streak_last_date)
    values (learner, 15, 120, 3, utc_today - 3);
  update public.user_stats set total_seconds = 0, streak_count = 0, streak_last_date = null where user_id = learner;
  insert into public.v2_study_progress(user_id) values (learner);

  -- Two answer days extend the legacy streak. Two answers on the same day count once.
  insert into public.v2_practice_attempts(user_id, attempt_id, session_id, source, item_id, item_version, activity, answer, is_correct, accepted_at)
  select learner, gen_random_uuid(), gen_random_uuid(), 'practice', 'fixture', 'test', 'mcq', '1', true,
    (utc_today - offset_by)::timestamp at time zone 'UTC' from unnest(array[2, 1, 1]) as offset_by;

  select * into strict report from public.v2_study_activity_summary(learner);
  assert report.active_seconds = 120 and report.streak_count = 5, 'preserve legacy minutes and extend a consecutive streak through yesterday';
  select * into strict report from public.v2_study_activity_summary(empty_account);
  assert report.active_seconds = 0 and report.streak_count = 0, 'unused accounts have zero activity';
  insert into public.user_stats(user_id, total_seconds, streak_count, streak_last_date)
    values (empty_account, 100, 5, '2026-02-31');
  select * into strict report from public.v2_study_activity_summary(empty_account);
  assert report.active_seconds = 100 and report.streak_count = 0, 'malformed legacy dates cannot break minutes or create a streak';

  assert public.v2_record_study_window(learner, current_time_utc - interval '22 seconds', current_time_utc - interval '6 seconds');
  assert public.v2_record_study_window(learner, current_time_utc - interval '15 seconds', current_time_utc - interval '2 seconds');
  assert public.v2_record_study_window(learner, current_time_utc - interval '22 seconds', current_time_utc - interval '6 seconds');
  assert not public.v2_record_study_window(learner, current_time_utc - interval '35 seconds', current_time_utc);
  assert not public.v2_record_study_window(learner, current_time_utc - interval '100 seconds', current_time_utc - interval '95 seconds');
  assert not public.v2_record_study_window(learner, current_time_utc, current_time_utc + interval '10 seconds');
  select * into strict report from public.v2_study_activity_summary(learner);
  assert report.active_seconds = 140 and report.streak_count = 5, 'overlaps and retries count once, short visits do not extend a streak';
  assert report.last_study_at = current_time_utc - interval '2 seconds', 'report receives most recent exact window end';

  day_start := utc_today::timestamp at time zone 'UTC';
  insert into public.v2_study_activity_days as saved(user_id, study_day, active_windows)
    values (learner, utc_today, tstzmultirange(tstzrange(day_start, day_start + interval '60 seconds', '[)')))
    on conflict (user_id, study_day) do update set active_windows = saved.active_windows + excluded.active_windows;
  select * into strict report from public.v2_study_activity_summary(learner);
  assert report.streak_count = 6, 'one active minute today extends the streak';
  delete from public.v2_practice_attempts where user_id = learner;
  select * into strict report from public.v2_study_activity_summary(learner);
  assert report.streak_count = 1, 'a missed day separates old and current streaks';
end
$$;

do $$
begin
  assert not has_table_privilege('anon', 'public.v2_study_activity_days', 'SELECT');
  assert not has_table_privilege('authenticated', 'public.v2_study_activity_days', 'SELECT');
  assert not has_function_privilege('authenticated', 'public.v2_study_activity_summary(uuid)', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'public.v2_record_study_window(uuid,timestamptz,timestamptz)', 'EXECUTE');
end
$$;

rollback;
