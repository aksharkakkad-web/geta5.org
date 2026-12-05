-- Run on a disposable database after applying the V2 migrations.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, is_anonymous, deleted_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-000000000601', false, null, '{}'),
  ('00000000-0000-4000-8000-000000000602', false, null, '{}'),
  ('00000000-0000-4000-8000-000000000603', false, null, '{"full_name":"  Test\nStudent  "}'),
  ('00000000-0000-4000-8000-000000000604', false, null, '{"full_name":"fixture@school.example"}'),
  ('00000000-0000-4000-8000-000000000605', true, null, '{}'),
  ('00000000-0000-4000-8000-000000000606', false, now(), '{}'),
  ('00000000-0000-4000-8000-000000000607', false, null, '{}');

do $$
begin
  assert not has_function_privilege('authenticated', 'public.v2_classroom_join_requests(uuid,text,jsonb)', 'EXECUTE');
  assert not has_function_privilege('anon', 'public.v2_classroom_join_requests(uuid,text,jsonb)', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'public.v2_classroom_request(uuid,text,jsonb)', 'EXECUTE');
  assert not has_table_privilege('anon', 'v2_private.classroom_join_requests', 'SELECT');
  assert not has_table_privilege('authenticated', 'v2_private.classroom_join_requests', 'INSERT');
  assert not has_table_privilege('service_role', 'auth.users', 'SELECT');
end
$$;

set local role service_role;
do $$
declare
  teacher constant uuid := '00000000-0000-4000-8000-000000000601';
  other_teacher constant uuid := '00000000-0000-4000-8000-000000000602';
  student constant uuid := '00000000-0000-4000-8000-000000000603';
  other_student constant uuid := '00000000-0000-4000-8000-000000000604';
  legacy_student constant uuid := '00000000-0000-4000-8000-000000000607';
  target_class uuid;
  different_class uuid;
  request_id uuid;
  other_request_id uuid;
  current_code text;
  request_data jsonb;
  class_data jsonb;
  decision jsonb;
  response jsonb;
  fixture_assignment_id uuid;
  active_release uuid;
  archived_release uuid;
  publish_data jsonb;
begin
  perform public.v2_enable_classroom_tools(teacher);
  perform public.v2_enable_classroom_tools(other_teacher);
  target_class := (public.v2_classroom_request(teacher, 'create-class',
    '{"course":"world","name":"Approval fixture"}')->>'id')::uuid;
  different_class := (public.v2_classroom_request(teacher, 'create-class',
    '{"course":"world","name":"Another class"}')->>'id')::uuid;
  class_data := jsonb_build_object('classId', target_class);
  select join_code into strict current_code from public.v2_classrooms where id = target_class;
  request_data := jsonb_build_object('code', current_code);
  publish_data := jsonb_build_object(
    'course', 'world', 'title', 'Synthetic assignment', 'instructions', '', 'topics', '[]'::jsonb,
    'questions', '[{"id":"q1","activity":"mcq","prompt":"Synthetic question","choices":[{"id":"a","text":"First"},{"id":"b","text":"Second"}],"correctChoiceId":"a"}]'::jsonb,
    'schedules', jsonb_build_array(jsonb_build_object(
      'classId', target_class, 'releaseAt', now() - interval '1 hour', 'dueAt', now() + interval '1 day'
    ))
  );
  fixture_assignment_id := (public.v2_classroom_request(teacher, 'publish',
    publish_data || jsonb_build_object('publishKey', gen_random_uuid()))->>'id')::uuid;
  select id into strict active_release from public.v2_classroom_releases r where r.assignment_id = fixture_assignment_id;
  fixture_assignment_id := (public.v2_classroom_request(teacher, 'publish',
    publish_data || jsonb_build_object('publishKey', gen_random_uuid()))->>'id')::uuid;
  select id into strict archived_release from public.v2_classroom_releases r where r.assignment_id = fixture_assignment_id;
  perform public.v2_classroom_request(teacher, 'archive-release', jsonb_build_object('releaseId', archived_release));

  assert public.v2_classroom_join_requests(null, 'request', request_data)->>'error' = 'unauthorized';
  assert public.v2_classroom_join_requests('00000000-0000-4000-8000-000000000605', 'request', request_data)->>'error' = 'unauthorized';
  assert public.v2_classroom_join_requests('00000000-0000-4000-8000-000000000606', 'request', request_data)->>'error' = 'unauthorized';
  assert public.v2_classroom_join_requests(gen_random_uuid(), 'request', request_data)->>'error' = 'unauthorized';
  assert public.v2_classroom_join_requests(teacher, 'request', request_data)->>'error' = 'invalid_code';
  assert public.v2_classroom_join_requests(student, 'request', '{"code":"INVALID"}')->>'error' = 'invalid_code';

  assert public.v2_classroom_join_requests(student, 'request', request_data)
    = '{"name":"Approval fixture","pending":true}'::jsonb;
  response := public.v2_classroom_join_requests(teacher, 'list', class_data)->'requests';
  assert jsonb_array_length(response) = 1;
  assert response->0->>'name' = 'Test Student';
  assert response->0->>'requestedAt' is not null;
  assert (response->0) - 'id' - 'name' - 'requestedAt' = '{}'::jsonb;
  request_id := (response->0->>'id')::uuid;
  decision := class_data || jsonb_build_object('requestId', request_id, 'approve', true);
  assert public.v2_classroom_join_requests(student, 'request', request_data)->>'pending' = 'true';
  assert public.v2_classroom_join_requests(teacher, 'list', class_data)->'requests' = response;
  assert public.v2_classroom_join_requests(student, 'pending')->'requests'
    = jsonb_build_array(class_data || '{"name":"Approval fixture"}'::jsonb);
  assert public.v2_classroom_join_requests(other_student, 'pending')->'requests' = '[]'::jsonb;
  assert public.v2_classroom_join_requests(student, 'list', class_data)->>'error' = 'teacher_required';
  assert public.v2_classroom_join_requests(other_teacher, 'list', class_data)->>'error' = 'not_found';
  assert public.v2_classroom_join_requests(other_teacher, 'decide', decision)->>'error' = 'not_found';
  assert public.v2_classroom_join_requests(teacher, 'decide',
    decision || jsonb_build_object('classId', different_class))->>'error' = 'not_found';

  response := public.v2_classroom_request(student, 'snapshot');
  assert response->'memberships' = '[]'::jsonb and response->'studentReleases' = '[]'::jsonb;
  assert public.v2_classroom_request(student, 'work', jsonb_build_object('releaseId', active_release))->>'error' = 'unavailable';
  assert not exists(select 1 from public.v2_classroom_work where student_id = student);

  for i in 1..7 loop
    assert public.v2_classroom_join_requests(student, 'request', '{"code":"INVALID"}')->>'error' = 'invalid_code';
  end loop;
  assert public.v2_classroom_join_requests(student, 'request', request_data)->>'error' = 'join_rate_limited';
  response := public.v2_classroom_request(teacher, 'rotate-code', class_data || jsonb_build_object('currentCode', current_code));
  assert response->>'code' <> current_code;
  request_data := jsonb_build_object('code', response->>'code');
  assert public.v2_classroom_join_requests(teacher, 'decide', decision) = '{"ok":true}'::jsonb;
  assert public.v2_classroom_join_requests(teacher, 'decide', decision) = '{"ok":true}'::jsonb;
  assert public.v2_classroom_join_requests(teacher, 'list', class_data)->'requests' = '[]'::jsonb;
  assert public.v2_classroom_join_requests(student, 'pending')->'requests' = '[]'::jsonb;
  assert (select display_name from public.v2_classroom_memberships where class_id = target_class
    and student_id = student) = 'Test Student';
  assert (select count(*) from public.v2_classroom_work where student_id = student) = 1;
  assert not exists(select 1 from public.v2_classroom_work where student_id = student and release_id = archived_release);
  response := public.v2_classroom_request(student, 'snapshot');
  assert response->'memberships'->0->>'id' = target_class::text;
  assert response->'studentReleases'->0->>'id' = active_release::text;
  response := public.v2_classroom_request(student, 'work', jsonb_build_object('releaseId', active_release));
  assert response->'questions'->0->>'prompt' = 'Synthetic question';
  assert not ((response->'questions'->0) ? 'correctChoiceId');

  update public.v2_classroom_join_limits set window_start = now() - interval '16 minutes' where student_id = student;
  assert public.v2_classroom_join_requests(student, 'request', request_data)->>'pending' = 'false';
  assert public.v2_classroom_request(teacher, 'remove-student',
    class_data || jsonb_build_object('studentId', student))->>'removed' = 'true';
  assert public.v2_classroom_join_requests(student, 'request', request_data)->>'error' = 'removed_from_class';
  assert public.v2_classroom_join_requests(teacher, 'decide', decision) = '{"ok":true}'::jsonb;
  assert public.v2_classroom_request(student, 'snapshot')->'memberships' = '[]'::jsonb;

  assert public.v2_classroom_join_requests(other_student, 'request', request_data)->>'pending' = 'true';
  response := public.v2_classroom_join_requests(teacher, 'list', class_data)->'requests';
  assert response->0->>'name' = 'Student 00000604';
  other_request_id := (response->0->>'id')::uuid;
  decision := class_data || jsonb_build_object('requestId', other_request_id, 'approve', false);
  assert public.v2_classroom_join_requests(teacher, 'decide', decision) = '{"ok":true}'::jsonb;
  assert public.v2_classroom_join_requests(other_student, 'pending')->'requests' = '[]'::jsonb;
  assert public.v2_classroom_join_requests(other_student, 'request', request_data)->>'pending' = 'true';
  response := public.v2_classroom_join_requests(teacher, 'list', class_data)->'requests';
  assert (response->0->>'id')::uuid <> other_request_id;
  assert public.v2_classroom_join_requests(teacher, 'decide',
    decision || '{"approve":true}'::jsonb)->>'error' = 'not_found';
  assert public.v2_classroom_request(other_student, 'snapshot')->'memberships' = '[]'::jsonb;

  -- An existing membership can use the popup without losing its roster name.
  insert into public.v2_classroom_memberships (class_id, student_id, display_name)
  values (target_class, legacy_student, 'Existing Name');
  assert public.v2_classroom_join_requests(legacy_student, 'request', request_data)
    = '{"name":"Approval fixture","pending":false}'::jsonb;
  assert (select display_name from public.v2_classroom_memberships where class_id = target_class
    and student_id = legacy_student) = 'Existing Name';
end
$$;

rollback;
