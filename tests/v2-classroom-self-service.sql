-- Run on a disposable database after applying the V2 migrations.
-- All users and coursework below are synthetic and are rolled back.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, is_anonymous, deleted_at) values
  ('00000000-0000-4000-8000-000000000501', false, null),
  ('00000000-0000-4000-8000-000000000502', false, null),
  ('00000000-0000-4000-8000-000000000503', true, null),
  ('00000000-0000-4000-8000-000000000504', false, now());
insert into public.v2_teacher_approvals (teacher_id)
  values ('00000000-0000-4000-8000-000000000502');

do $$
begin
  assert not has_function_privilege('authenticated', 'public.v2_enable_classroom_tools(uuid)', 'EXECUTE');
  assert not has_function_privilege('anon', 'public.v2_enable_classroom_tools(uuid)', 'EXECUTE');
  assert not has_schema_privilege('authenticated', 'v2_private', 'USAGE');
  assert not has_table_privilege('authenticated', 'public.v2_teacher_approvals', 'INSERT');
  assert not has_table_privilege('service_role', 'auth.users', 'SELECT');
end
$$;

set local role service_role;
do $$
declare
  self_teacher constant uuid := '00000000-0000-4000-8000-000000000501';
  pilot_teacher constant uuid := '00000000-0000-4000-8000-000000000502';
  self_class uuid;
  other_class uuid;
  other_code text;
  snapshot jsonb;
begin
  assert public.v2_enable_classroom_tools(null)->>'error' = 'unauthorized';
  assert public.v2_enable_classroom_tools('00000000-0000-4000-8000-000000000503')->>'error' = 'unauthorized';
  assert public.v2_enable_classroom_tools('00000000-0000-4000-8000-000000000504')->>'error' = 'unauthorized';
  assert public.v2_enable_classroom_tools('00000000-0000-4000-8000-000000000505')->>'error' = 'unauthorized';
  assert public.v2_classroom_request(self_teacher, 'snapshot')->>'teacher' = 'false';
  assert public.v2_enable_classroom_tools(self_teacher) = '{"enabled":true}'::jsonb;
  assert public.v2_enable_classroom_tools(self_teacher) = '{"enabled":true}'::jsonb;
  assert public.v2_enable_classroom_tools(pilot_teacher) = '{"enabled":true}'::jsonb;
  assert (select self_service from public.v2_teacher_approvals where teacher_id = self_teacher) is true;
  assert (select self_service from public.v2_teacher_approvals where teacher_id = pilot_teacher) is false;
  assert (select count(*) from public.v2_teacher_approvals where teacher_id in (self_teacher, pilot_teacher)) = 2;

  self_class := (public.v2_classroom_request(self_teacher, 'create-class',
    '{"course":"world","name":"Self-service fixture"}')->>'id')::uuid;
  other_class := (public.v2_classroom_request(pilot_teacher, 'create-class',
    '{"course":"world","name":"Manual approval fixture"}')->>'id')::uuid;
  snapshot := public.v2_classroom_request(self_teacher, 'snapshot');
  assert snapshot->>'teacher' = 'true';
  assert jsonb_array_length(snapshot->'classes') = 1;
  assert snapshot->'classes'->0->>'id' = self_class::text;
  assert public.v2_classroom_overview(self_teacher, self_class)->>'error' is null;
  assert public.v2_classroom_overview(self_teacher, other_class)->>'error' = 'unavailable';
  assert public.v2_classroom_request(self_teacher, 'roster',
    jsonb_build_object('classId', other_class))->>'error' = 'unavailable';
  assert public.v2_classroom_request(self_teacher, 'publish',
    jsonb_build_object('course', 'world', 'publishKey', gen_random_uuid(), 'schedules',
      jsonb_build_array(jsonb_build_object('classId', other_class))))->>'error' = 'invalid_period';

  other_code := public.v2_classroom_request(pilot_teacher, 'snapshot')->'classes'->0->>'code';
  assert public.v2_classroom_request(self_teacher, 'join',
    '{"code":"0000000000000000","displayName":"Fixture Student"}')->>'error' = 'invalid_code';
  assert public.v2_classroom_request(self_teacher, 'join',
    jsonb_build_object('code', other_code, 'displayName', 'Fixture Student'))->>'id' = other_class::text;
end
$$;
reset role;

insert into public.v2_efficacy_forms (id, form_key, version, skills, questions, synthetic)
select ('00000000-0000-4000-8000-00000000051' || n)::uuid, 'self-service-fixture-' || n, 1,
  array['fixture-skill'], jsonb_build_array(jsonb_build_object(
    'id', 'fixture-item-' || n, 'prompt', 'Synthetic item',
    'choices', '[{"id":"a","text":"First"},{"id":"b","text":"Second"}]'::jsonb,
    'correctChoiceId', 'a'
  )), true
from generate_series(1, 3) n;

insert into public.v2_efficacy_pilots (
  class_id, title, protocol_version, approved_at,
  baseline_form_id, baseline_from, baseline_until,
  post_form_id, post_from, post_until, delayed_form_id, delayed_from, delayed_until
)
select id, 'Synthetic pilot', 'fixture-1', now() - interval '2 days',
  '00000000-0000-4000-8000-000000000511', now() - interval '1 day', now() + interval '1 day',
  '00000000-0000-4000-8000-000000000512', now() + interval '2 days', now() + interval '3 days',
  '00000000-0000-4000-8000-000000000513', now() + interval '4 days', now() + interval '5 days'
from public.v2_classrooms where teacher_id in (
  '00000000-0000-4000-8000-000000000501', '00000000-0000-4000-8000-000000000502'
);

insert into public.v2_efficacy_enrollments (pilot_id, student_id, consented_at)
select p.id, '00000000-0000-4000-8000-000000000501', now() - interval '1 hour'
from public.v2_efficacy_pilots p join public.v2_classrooms c on c.id = p.class_id
where c.teacher_id = '00000000-0000-4000-8000-000000000502';

set local role service_role;
do $$
declare
  self_teacher constant uuid := '00000000-0000-4000-8000-000000000501';
  pilot_teacher constant uuid := '00000000-0000-4000-8000-000000000502';
  self_pilot uuid;
  other_pilot uuid;
  snapshot jsonb;
begin
  select p.id into strict self_pilot from public.v2_efficacy_pilots p
    join public.v2_classrooms c on c.id = p.class_id where c.teacher_id = self_teacher;
  select p.id into strict other_pilot from public.v2_efficacy_pilots p
    join public.v2_classrooms c on c.id = p.class_id where c.teacher_id = pilot_teacher;
  snapshot := public.v2_efficacy_request(self_teacher, 'list');
  assert jsonb_array_length(snapshot->'reports') = 0;
  assert jsonb_array_length(snapshot->'checks') = 1;
  assert snapshot->'checks'->0->>'id' = other_pilot::text;
  assert public.v2_efficacy_request(self_teacher, 'report',
    jsonb_build_object('pilotId', self_pilot))->>'error' = 'not_found';
  assert public.v2_efficacy_request(self_teacher, 'form',
    jsonb_build_object('pilotId', other_pilot, 'phase', 'baseline'))->>'status' = 'open';
  assert jsonb_array_length(public.v2_efficacy_request(pilot_teacher, 'list')->'reports') = 1;
  assert public.v2_efficacy_request(pilot_teacher, 'report',
    jsonb_build_object('pilotId', other_pilot))->>'enrolled' = '1';
end
$$;

rollback;
