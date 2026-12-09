\set ON_ERROR_STOP on
-- Use only in an empty, disposable PostgreSQL database.
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create table public.user_stats (
  user_id uuid primary key references auth.users on delete cascade,
  total_questions integer
);
grant select on public.user_stats to service_role;
\ir ../supabase/migrations/20261119140000_v2_progress.sql
\ir ../supabase/migrations/20261126224253_v2_ninth_course.sql
\ir ../supabase/migrations/20261128210444_v2_legacy_high_water.sql

insert into auth.users values ('00000000-0000-4000-8000-000000000001');
insert into public.user_stats values ('00000000-0000-4000-8000-000000000001', 128);

set role service_role;
select public.v2_record_attempt('00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000020',
  'world-mcq', 'world-v1', 'mcq', '"A"', true);
reset role;
\ir ../supabase/migrations/20261205185449_v2_calc_numeric.sql

set role service_role;
do $$
declare
  learner constant uuid := '00000000-0000-4000-8000-000000000001';
  numeric_attempt constant uuid := '00000000-0000-4000-8000-000000000012';
  null_attempt constant uuid := '00000000-0000-4000-8000-000000000013';
  session_id constant uuid := '00000000-0000-4000-8000-000000000020';
  result jsonb;
begin
  assert public.v2_get_progress(learner)->>'questionTotal' = '129';
  result := public.v2_record_attempt(learner, numeric_attempt, session_id, 'calc-numeric',
    'calc-v1', 'numeric', '["1/2"]', true);
  assert result = '{"status":"accepted","questionTotal":130,"correct":true}'::jsonb;
  result := public.v2_record_attempt(learner, numeric_attempt, session_id, 'calc-numeric',
    'calc-v1', 'numeric', '["0"]', false);
  assert result = '{"status":"replayed","questionTotal":130,"correct":true}'::jsonb;
  begin
    perform public.v2_record_attempt(learner, null_attempt, session_id, 'calc-invalid',
      'calc-v1', 'numeric', '["1/2"]', null);
    raise exception 'An objectively graded attempt accepted a missing grade';
  exception when check_violation then null;
  end;
  assert public.v2_get_progress(learner)->>'questionTotal' = '130';
  result := public.v2_save_draft(learner, 'numeric', 'calc-ab', '1.4@calc-v1', '{"answers":["1/2"]}', 0);
  assert result = '{"status":"saved","draft":{"answers":["1/2"]},"revision":1}'::jsonb;
  assert (select count(*) from public.v2_practice_attempts where user_id = learner) = 2;
end
$$;
reset role;

\ir ../supabase/migrations/20261209150000_v2_calc_self_check.sql

set role service_role;
do $$
declare
  learner constant uuid := '00000000-0000-4000-8000-000000000001';
  first_attempt constant uuid := '00000000-0000-4000-8000-000000000014';
  retry_attempt constant uuid := '00000000-0000-4000-8000-000000000015';
  next_attempt constant uuid := '00000000-0000-4000-8000-000000000016';
  invalid_attempt constant uuid := '00000000-0000-4000-8000-000000000017';
  another_attempt constant uuid := '00000000-0000-4000-8000-000000000018';
  first_session constant uuid := '00000000-0000-4000-8000-000000000020';
  next_session constant uuid := '00000000-0000-4000-8000-000000000021';
  completion constant jsonb := '{"completed":true}';
  marked_right constant jsonb := '{"completed":true,"selfGrade":"right"}';
  marked_wrong constant jsonb := '{"completed":true,"selfGrade":"wrong"}';
  result jsonb;
begin
  assert public.v2_get_progress(learner)->>'questionTotal' = '130';
  result := public.v2_record_attempt(learner, first_attempt, first_session, 'calc-self-check',
    'calc-v1', 'calc_self_check', completion, null);
  assert result = '{"status":"accepted","questionTotal":131,"correct":null}'::jsonb;
  result := public.v2_record_attempt(learner, first_attempt, first_session, 'calc-self-check',
    'calc-v1', 'calc_self_check', marked_right, null);
  assert result = '{"status":"replayed","questionTotal":131,"correct":null}'::jsonb;
  result := public.v2_record_attempt(learner, retry_attempt, first_session, 'calc-self-check',
    'calc-v1', 'calc_self_check', marked_wrong, null);
  assert result = '{"status":"replayed","questionTotal":131,"correct":null}'::jsonb;
  result := public.v2_record_attempt(learner, next_attempt, next_session, 'calc-self-check',
    'calc-v1', 'calc_self_check', marked_right, null);
  assert result = '{"status":"accepted","questionTotal":132,"correct":null}'::jsonb;
  result := public.v2_record_attempt(learner, retry_attempt, next_session, 'calc-self-check',
    'calc-v1', 'calc_self_check', marked_wrong, null);
  assert result = '{"status":"replayed","questionTotal":132,"correct":null}'::jsonb;
  assert (select answer->>'selfGrade' from public.v2_practice_attempts where user_id = learner
    and session_id = next_session and item_id = 'calc-self-check'
    and source = 'practice' and activity = 'calc_self_check') = 'right';
  result := public.v2_record_attempt(learner, another_attempt, next_session, 'calc-another-self-check',
    'calc-v1', 'calc_self_check', marked_wrong, null);
  assert result = '{"status":"accepted","questionTotal":133,"correct":null}'::jsonb;
  begin
    perform public.v2_record_attempt(learner, invalid_attempt, first_session, 'calc-invalid-completion',
      'calc-v1', 'calc_self_check', marked_right, true);
    raise exception 'A self-check attempt accepted a score';
  exception when check_violation then null;
  end;
  assert public.v2_get_progress(learner)->>'questionTotal' = '133';
  assert (select count(*) from public.v2_practice_attempts where user_id = learner) = 5;
  assert (select answer from public.v2_practice_attempts where user_id = learner
    and attempt_id = first_attempt and activity = 'calc_self_check' and is_correct is null) = completion;
  assert (select answer from public.v2_practice_attempts where user_id = learner
    and attempt_id = next_attempt and activity = 'calc_self_check' and is_correct is null) = marked_right;
  assert (select answer from public.v2_practice_attempts where user_id = learner
    and attempt_id = another_attempt and activity = 'calc_self_check' and is_correct is null) = marked_wrong;
end
$$;
reset role;

set role authenticated;
do $$
begin
  assert not has_table_privilege('public.v2_practice_attempts', 'select');
  assert not has_table_privilege('public.v2_study_drafts', 'update');
  assert not has_function_privilege('public.v2_record_attempt(uuid,uuid,uuid,text,text,text,jsonb,boolean,text)', 'execute');
end
$$;
reset role;
