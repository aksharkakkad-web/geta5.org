-- Run on a disposable database with the V2 classroom migrations applied.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, is_anonymous) values
  ('00000000-0000-4000-8000-000000000521', false),
  ('00000000-0000-4000-8000-000000000522', false);

set local role service_role;
do $$
declare
  teacher_id constant uuid := '00000000-0000-4000-8000-000000000521';
  student_id constant uuid := '00000000-0000-4000-8000-000000000522';
  fixture_class uuid;
  fixture_assignment uuid;
  fixture_release uuid;
  publication jsonb;
  work jsonb;
  submission jsonb;
  questions constant jsonb := '[
    {"id":"teacher-00000000-0000-4000-8000-000000000523","version":"teacher-v1","topic":"1.1",
      "prompt":"Teacher multiple choice","stimulus":null,"choices":[{"id":"A","text":"A"},{"id":"B","text":"B"}],"correctChoiceId":"B"},
    {"id":"bank-question","version":"reviewed-v1","topic":"1.1","prompt":"Edited bank question","stimulus":"Bank source",
      "choices":[{"id":"old-a","text":"C"},{"id":"old-b","text":"D"}],"correctChoiceId":"old-b"},
    {"id":"teacher-00000000-0000-4000-8000-000000000524","version":"teacher-v1","topic":"1.1","activity":"leq",
      "prompt":"Teacher written question","stimulus":"Teacher source","parts":[{"id":"response","prompt":"Teacher written question","reviewIfShort":true}]}
  ]'::jsonb;
begin
  assert public.v2_enable_classroom_tools(teacher_id)->>'enabled' = 'true';
  fixture_class := (public.v2_classroom_request(teacher_id, 'create-class',
    '{"course":"world","name":"Assignment draft fixture"}')->>'id')::uuid;
  insert into public.v2_classroom_memberships (class_id, student_id, display_name)
    values (fixture_class, student_id, 'Fixture Student');

  publication := jsonb_build_object('course', 'world', 'title', 'Assignment draft fixture', 'instructions', '',
    'publishKey', gen_random_uuid(), 'topics', '["1.1"]'::jsonb, 'questions', questions,
    'schedules', jsonb_build_array(jsonb_build_object(
      'classId', fixture_class, 'releaseAt', now() - interval '1 hour', 'dueAt', now() + interval '1 day')));
  fixture_assignment := (public.v2_classroom_request(teacher_id, 'publish', publication)->>'id')::uuid;
  assert fixture_assignment is not null;
  assert public.v2_classroom_request(teacher_id, 'publish', jsonb_set(publication, '{questions}', '[]')) ->> 'id' = fixture_assignment::text;
  assert (select a.questions from public.v2_classroom_assignments a where a.id = fixture_assignment) = questions;
  select r.id into strict fixture_release from public.v2_classroom_releases r where r.assignment_id = fixture_assignment;

  work := public.v2_classroom_request(student_id, 'work', jsonb_build_object('releaseId', fixture_release));
  assert jsonb_array_length(work->'questions') = 3;
  assert not ((work->'questions'->0) ? 'correctChoiceId');
  assert not ((work->'questions'->1) ? 'correctChoiceId');
  assert work->'questions'->2->>'stimulus' = 'Teacher source';

  submission := jsonb_build_object('releaseId', fixture_release, 'revision', 0, 'answers', jsonb_build_object(
    questions->0->>'id', 'B', questions->1->>'id', 'old-a',
    questions->2->>'id', jsonb_build_object('response', 'A complete synthetic written response.')));
  work := public.v2_classroom_request(student_id, 'submit', submission);
  assert work->>'receivedAt' is not null;
  assert work->>'scoredCount' = '2';
  assert work->>'correct' = '1';
  assert work->'graded'->>(questions->0->>'id') = 'true';
  assert work->'graded'->>(questions->1->>'id') = 'false';
  assert work->'graded'->>(questions->2->>'id') is null;
  assert work->'questions' = questions;
end
$$;

rollback;
