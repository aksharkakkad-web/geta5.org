-- V2 classroom storage. Apply after 20261119140000_v2_progress.sql.
-- Runtime access is through the server-only RPC with an Auth-verified actor ID.
-- Teacher approvals are granted manually through an authorized administrative workflow.
create table if not exists public.v2_teacher_approvals (
  teacher_id uuid primary key references auth.users(id) on delete cascade,
  approved_at timestamptz not null default now()
);

create table if not exists public.v2_classrooms (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id),
  course text not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  join_code text not null unique default upper(left(replace(gen_random_uuid()::text, '-', ''), 16)),
  created_at timestamptz not null default now()
);

alter table public.v2_classrooms drop constraint if exists v2_classrooms_course_check;
alter table public.v2_classrooms add constraint v2_classrooms_course_check
  check (course ~ '^[a-z][a-z0-9-]{0,31}$');

create unique index if not exists v2_classrooms_names
  on public.v2_classrooms (teacher_id, course, lower(name));

create table if not exists public.v2_classroom_memberships (
  class_id uuid not null references public.v2_classrooms(id),
  student_id uuid not null references auth.users(id),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  joined_at timestamptz not null default now(),
  primary key (class_id, student_id)
);

create index if not exists v2_classroom_student_memberships
  on public.v2_classroom_memberships(student_id, class_id);

create table if not exists public.v2_classroom_join_limits (
  student_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  attempts integer not null check (attempts > 0)
);

create table if not exists public.v2_classroom_assignments (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id),
  publish_key uuid not null,
  course text not null,
  title text not null check (char_length(btrim(title)) between 1 and 90),
  instructions text not null default '' check (char_length(instructions) <= 2000),
  topics jsonb not null check (jsonb_typeof(topics) = 'array'),
  questions jsonb not null check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (teacher_id, publish_key)
);

create table if not exists public.v2_classroom_releases (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.v2_classroom_assignments(id),
  class_id uuid not null references public.v2_classrooms(id),
  release_at timestamptz not null,
  due_at timestamptz not null check (due_at > release_at),
  unique (assignment_id, class_id)
);

alter table public.v2_classroom_releases add column if not exists dashboard_from timestamptz;

create index if not exists v2_classroom_release_by_class
  on public.v2_classroom_releases(class_id, release_at, due_at);

create table if not exists public.v2_classroom_work (
  release_id uuid not null references public.v2_classroom_releases(id),
  student_id uuid not null references auth.users(id),
  eligible_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  answers jsonb not null default '{}' check (jsonb_typeof(answers) = 'object'),
  revision integer not null default 0 check (revision >= 0),
  received_at timestamptz,
  correct integer check (correct >= 0),
  reviewed_short_parts text[] not null default '{}',
  primary key (release_id, student_id),
  check ((received_at is null) = (correct is null))
);

alter table public.v2_classroom_assignments add column if not exists edit_revision integer not null default 0;
alter table public.v2_classroom_releases add column if not exists edit_revision integer not null default 0;
alter table public.v2_classroom_work add column if not exists graded jsonb not null default '{}';
alter table public.v2_classroom_work add column if not exists receipt_due_at timestamptz;
alter table public.v2_classroom_work add column if not exists receipt_title text;
alter table public.v2_classroom_work add column if not exists receipt_instructions text;

-- Existing submissions predate editing. Record the schedule and text they
-- received, preserving them during future edits and migration replays.
update public.v2_classroom_work w
set receipt_due_at = r.due_at, receipt_title = a.title, receipt_instructions = a.instructions
from public.v2_classroom_releases r
join public.v2_classroom_assignments a on a.id = r.assignment_id
where w.release_id = r.id and w.received_at is not null and w.receipt_due_at is null;

create table if not exists public.v2_classroom_assignment_edits (
  id bigint generated always as identity primary key,
  actor_id uuid not null references auth.users(id),
  assignment_id uuid not null references public.v2_classroom_assignments(id),
  release_id uuid not null references public.v2_classroom_releases(id),
  changed_at timestamptz not null default now(),
  previous jsonb not null,
  revised jsonb not null
);
create index if not exists v2_classroom_edits_by_assignment
  on public.v2_classroom_assignment_edits(assignment_id, id desc);
alter table public.v2_classroom_assignment_edits enable row level security;
revoke all on public.v2_classroom_assignment_edits from public, anon, authenticated, service_role;
grant select, insert on public.v2_classroom_assignment_edits to service_role;
grant usage on sequence public.v2_classroom_assignment_edits_id_seq to service_role;

create index if not exists v2_classroom_work_by_student
  on public.v2_classroom_work(student_id, release_id);

alter table public.v2_teacher_approvals enable row level security;
alter table public.v2_classrooms enable row level security;
alter table public.v2_classroom_memberships enable row level security;
alter table public.v2_classroom_join_limits enable row level security;
alter table public.v2_classroom_assignments enable row level security;
alter table public.v2_classroom_releases enable row level security;
alter table public.v2_classroom_work enable row level security;

revoke all on public.v2_teacher_approvals, public.v2_classrooms,
  public.v2_classroom_memberships, public.v2_classroom_join_limits,
  public.v2_classroom_assignments, public.v2_classroom_releases,
  public.v2_classroom_work from public, anon, authenticated;
grant select, insert, update, delete on public.v2_teacher_approvals, public.v2_classrooms,
  public.v2_classroom_memberships, public.v2_classroom_join_limits,
  public.v2_classroom_assignments, public.v2_classroom_releases,
  public.v2_classroom_work to service_role;

-- Normalizes and scores a submitted term against the frozen answer using
-- the same edit-distance thresholds as the study recall bank.
create or replace function public.v2_classroom_vocab_correct(p_input text, p_answer text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_input text;
  v_answer text;
  v_distance integer;
  v_input_len integer;
  v_answer_len integer;
  v_previous integer[];
  v_current integer[];
  v_i integer;
  v_j integer;
begin
  v_input := regexp_replace(translate(lower(regexp_replace(p_input, '^[[:space:]]+|[[:space:]]+$', '', 'g')), '-‐‑–—', '     '), '[[:space:]]+', ' ', 'g');
  v_answer := regexp_replace(translate(lower(regexp_replace(p_answer, '^[[:space:]]+|[[:space:]]+$', '', 'g')), '-‐‑–—', '     '), '[[:space:]]+', ' ', 'g');
  if v_input is null or v_input = '' or v_answer is null or v_answer = '' then return false; end if;
  if v_input = v_answer then return true; end if;
  v_input_len := char_length(v_input);
  v_answer_len := char_length(v_answer);
  v_distance := case when v_answer_len <= 5 then 1 when v_answer_len <= 10 then 2 else 3 end;
  if abs(v_input_len - v_answer_len) > v_distance then return false; end if;
  v_previous := array(select generate_series(0, v_answer_len));
  for v_i in 1..v_input_len loop
    v_current := array[v_i];
    for v_j in 1..v_answer_len loop
      v_current := array_append(v_current, least(
        v_previous[v_j + 1] + 1,
        v_current[v_j] + 1,
        v_previous[v_j] + case when substr(v_input, v_i, 1) = substr(v_answer, v_j, 1) then 0 else 1 end
      ));
    end loop;
    v_previous := v_current;
  end loop;
  return v_previous[v_answer_len + 1] <= v_distance;
end
$$;
revoke all on function public.v2_classroom_vocab_correct(text, text) from public, anon, authenticated;
grant execute on function public.v2_classroom_vocab_correct(text, text) to service_role;

create or replace function public.v2_classroom_answered_count(p_questions jsonb, p_answers jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select count(*)::int
  from jsonb_array_elements(p_questions) as items(q)
  where case when q->>'activity' in ('saq','dbq','leq') then
    p_answers ? (q->>'id') and not exists(
      select 1 from jsonb_array_elements(q->'parts') as parts(part)
      where btrim(coalesce(p_answers->(q->>'id')->>(part->>'id'), '')) = ''
    )
    else p_answers ? (q->>'id') end
$$;
revoke all on function public.v2_classroom_answered_count(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.v2_classroom_answered_count(jsonb, jsonb) to service_role;

create or replace function public.v2_classroom_request(p_actor uuid, p_action text, p_data jsonb default '{}')
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_teacher boolean := exists(select 1 from public.v2_teacher_approvals where teacher_id = p_actor);
  v_now timestamptz := now();
  v_class public.v2_classrooms%rowtype;
  v_assignment public.v2_classroom_assignments%rowtype;
  v_release public.v2_classroom_releases%rowtype;
  v_work public.v2_classroom_work%rowtype;
  v_schedules jsonb;
  v_schedule jsonb;
  v_question jsonb;
  v_part jsonb;
  v_response text;
  v_flag_key text;
  v_answers jsonb;
  v_outcomes jsonb := '{}'::jsonb;
  v_attempt_answer jsonb;
  v_correct integer := 0;
  v_is_correct boolean;
  v_attempt jsonb;
  v_join_attempts integer;
  v_replayed_id uuid;
  v_roster jsonb;
  v_previous jsonb;
  v_revised jsonb;
  v_edited_title text;
  v_edited_instructions text;
  v_edited_release timestamptz;
  v_edited_due timestamptz;
  v_edited_dashboard timestamptz;
  v_assignment_changed boolean;
  v_release_changed boolean;
  v_new_code text;
begin
  if p_actor is null then
    return jsonb_build_object('error', 'unauthorized');
  end if;

  if p_action = 'snapshot' then
    return jsonb_build_object(
      'teacher', v_teacher,
      'classes', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id, 'name', c.name, 'course', c.course, 'code', c.join_code,
          'studentCount', (select count(*) from public.v2_classroom_memberships m where m.class_id = c.id)
        ) order by c.course, c.name, c.id)
        from public.v2_classrooms c
        where v_teacher and c.teacher_id = p_actor
      ), '[]'::jsonb),
      'memberships', coalesce((
        select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'course', c.course) order by c.course, c.name, c.id)
        from public.v2_classroom_memberships m
        join public.v2_classrooms c on c.id = m.class_id
        where m.student_id = p_actor
      ), '[]'::jsonb),
      'teacherReleases', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', r.id, 'title', a.title, 'classId', c.id, 'className', c.name, 'course', c.course,
          'releaseAt', r.release_at, 'dueAt', r.due_at, 'dashboardFrom', r.dashboard_from, 'questionCount', jsonb_array_length(a.questions),
          'eligible', (select count(*) from public.v2_classroom_work w where w.release_id = r.id),
          'submitted', (select count(*) from public.v2_classroom_work w where w.release_id = r.id and w.received_at is not null)
        ) order by r.due_at, r.id)
        from public.v2_classroom_releases r
        join public.v2_classroom_assignments a on a.id = r.assignment_id
        join public.v2_classrooms c on c.id = r.class_id
        where v_teacher and a.teacher_id = p_actor and c.teacher_id = p_actor
      ), '[]'::jsonb),
      'studentReleases', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', r.id, 'title', coalesce(w.receipt_title, a.title), 'classId', c.id, 'className', c.name, 'course', c.course,
          'releaseAt', r.release_at, 'dueAt', coalesce(w.receipt_due_at, r.due_at), 'dashboardFrom', r.dashboard_from,
          'questionCount', jsonb_array_length(a.questions),
          'answered', public.v2_classroom_answered_count(a.questions, w.answers),
          'started', w.answers <> '{}'::jsonb, 'receivedAt', w.received_at
        ) order by r.due_at, r.id)
        from public.v2_classroom_work w
        join public.v2_classroom_releases r on r.id = w.release_id
        join public.v2_classroom_assignments a on a.id = r.assignment_id
        join public.v2_classrooms c on c.id = r.class_id
        join public.v2_classroom_memberships m on m.class_id = c.id and m.student_id = w.student_id
        where w.student_id = p_actor and r.release_at <= v_now
      ), '[]'::jsonb)
    );
  elsif p_action = 'create-class' then
    if not v_teacher then return jsonb_build_object('error', 'teacher_required'); end if;
    insert into public.v2_classrooms (teacher_id, course, name)
    values (p_actor, p_data->>'course', p_data->>'name')
    on conflict (teacher_id, course, lower(name)) do nothing
    returning * into v_class;
    if v_class.id is null then return jsonb_build_object('error', 'duplicate_class'); end if;
    return jsonb_build_object('id', v_class.id);
  elsif p_action = 'rotate-code' then
    if not v_teacher then return jsonb_build_object('error', 'teacher_required'); end if;
    select * into v_class from public.v2_classrooms
    where id = (p_data->>'classId')::uuid and teacher_id = p_actor for update;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    if v_class.join_code is distinct from p_data->>'currentCode' then
      return jsonb_build_object('error', 'code_changed');
    end if;
    loop
      v_new_code := upper(left(replace(gen_random_uuid()::text, '-', ''), 16));
      if v_new_code = v_class.join_code then continue; end if;
      begin
        update public.v2_classrooms set join_code = v_new_code where id = v_class.id;
        exit;
      exception when unique_violation then
        -- A collision must not rotate another class's code or change its roster.
        continue;
      end;
    end loop;
    return jsonb_build_object('code', v_new_code);
  elsif p_action = 'join' then
    insert into public.v2_classroom_join_limits (student_id, window_start, attempts)
    values (p_actor, v_now, 1)
    on conflict (student_id) do update
    set window_start = case when public.v2_classroom_join_limits.window_start < v_now - interval '15 minutes'
      then v_now else public.v2_classroom_join_limits.window_start end,
        attempts = case when public.v2_classroom_join_limits.window_start < v_now - interval '15 minutes'
      then 1 else least(public.v2_classroom_join_limits.attempts + 1, 11) end
    returning attempts into v_join_attempts;
    if v_join_attempts > 10 then return jsonb_build_object('error', 'join_rate_limited'); end if;
    -- Publish takes the same class lock before freezing recipients. Late joins
    -- are attached to work that can still be submitted, even after the deadline.
    select * into v_class from public.v2_classrooms
    where join_code = p_data->>'code' and teacher_id <> p_actor for update;
    if not found then return jsonb_build_object('error', 'invalid_code'); end if;
    insert into public.v2_classroom_memberships (class_id, student_id, display_name)
    values (v_class.id, p_actor, p_data->>'displayName')
    on conflict (class_id, student_id) do nothing;
    insert into public.v2_classroom_work (release_id, student_id)
    select r.id, p_actor from public.v2_classroom_releases r where r.class_id = v_class.id
    on conflict (release_id, student_id) do nothing;
    return jsonb_build_object('id', v_class.id, 'name', v_class.name);
  elsif p_action = 'publish' then
    if not v_teacher then return jsonb_build_object('error', 'teacher_required'); end if;
    -- A retry is scoped to this teacher and publication ID.
    select id into v_replayed_id from public.v2_classroom_assignments
    where teacher_id = p_actor and publish_key = (p_data->>'publishKey')::uuid;
    if found then return jsonb_build_object('id', v_replayed_id); end if;

    select jsonb_agg(period order by period->>'classId') into v_schedules
    from jsonb_array_elements(p_data->'schedules') as x(period);
    for v_schedule in select value from jsonb_array_elements(v_schedules) loop
      perform 1 from public.v2_classrooms
      where id = (v_schedule->>'classId')::uuid and teacher_id = p_actor and course = p_data->>'course'
      for update;
      if not found then return jsonb_build_object('error', 'invalid_period'); end if;
    end loop;

    insert into public.v2_classroom_assignments (teacher_id, publish_key, course, title, instructions, topics, questions)
    values (p_actor, (p_data->>'publishKey')::uuid, p_data->>'course', p_data->>'title',
      p_data->>'instructions', p_data->'topics', p_data->'questions')
    on conflict (teacher_id, publish_key) do nothing
    returning * into v_assignment;
    if v_assignment.id is null then
      select id into v_replayed_id from public.v2_classroom_assignments
      where teacher_id = p_actor and publish_key = (p_data->>'publishKey')::uuid;
      return jsonb_build_object('id', v_replayed_id);
    end if;

    for v_schedule in select value from jsonb_array_elements(v_schedules) loop
      insert into public.v2_classroom_releases (assignment_id, class_id, release_at, due_at, dashboard_from)
      values (v_assignment.id, (v_schedule->>'classId')::uuid,
        (v_schedule->>'releaseAt')::timestamptz, (v_schedule->>'dueAt')::timestamptz,
        (v_schedule->>'dashboardFrom')::timestamptz)
      returning * into v_release;
      insert into public.v2_classroom_work (release_id, student_id)
      select v_release.id, m.student_id from public.v2_classroom_memberships m where m.class_id = v_release.class_id;
    end loop;
    return jsonb_build_object('id', v_assignment.id);
  elsif p_action = 'roster' then
    if not v_teacher then return jsonb_build_object('error', 'teacher_required'); end if;
    select * into v_class from public.v2_classrooms
    where id = (p_data->>'classId')::uuid and teacher_id = p_actor;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    return jsonb_build_object('id', v_class.id, 'name', v_class.name, 'students', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.student_id, 'name', m.display_name, 'joinedAt', m.joined_at)
        order by m.display_name, m.student_id)
      from public.v2_classroom_memberships m where m.class_id = v_class.id
    ), '[]'::jsonb));
  elsif p_action in ('edit-settings', 'edit-assignment') then
    if not v_teacher then return jsonb_build_object('error', 'teacher_required'); end if;
    if p_action = 'edit-assignment' then
      select r.* into v_release from public.v2_classroom_releases r
      join public.v2_classrooms c on c.id = r.class_id
      where r.id = (p_data->>'releaseId')::uuid and c.teacher_id = p_actor for update of r;
    else
      select r.* into v_release from public.v2_classroom_releases r
      join public.v2_classrooms c on c.id = r.class_id
      where r.id = (p_data->>'releaseId')::uuid and c.teacher_id = p_actor;
    end if;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    if p_action = 'edit-assignment' then
      select * into v_assignment from public.v2_classroom_assignments
      where id = v_release.assignment_id and teacher_id = p_actor for update;
    else
      select * into v_assignment from public.v2_classroom_assignments
      where id = v_release.assignment_id and teacher_id = p_actor;
    end if;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;

    if p_action = 'edit-assignment' then
      v_edited_title := p_data->>'title';
      v_edited_instructions := p_data->>'instructions';
      v_edited_release := (p_data->>'releaseAt')::timestamptz;
      v_edited_due := (p_data->>'dueAt')::timestamptz;
      v_edited_dashboard := (p_data->>'dashboardFrom')::timestamptz;
      v_assignment_changed := (v_assignment.title, v_assignment.instructions)
        is distinct from (v_edited_title, v_edited_instructions);
      v_release_changed := (v_release.release_at, v_release.due_at, v_release.dashboard_from)
        is distinct from (v_edited_release, v_edited_due, v_edited_dashboard);
      if v_assignment_changed or v_release_changed then
        if v_assignment.edit_revision is distinct from (p_data->>'assignmentRevision')::integer
          or v_release.edit_revision is distinct from (p_data->>'releaseRevision')::integer then
          return jsonb_build_object('error', 'stale_edit');
        end if;
        if v_release.release_at <= clock_timestamp() and v_release.release_at <> v_edited_release then
          return jsonb_build_object('error', 'already_released');
        end if;
        v_previous := jsonb_build_object(
          'title', v_assignment.title, 'instructions', v_assignment.instructions,
          'releaseAt', v_release.release_at, 'dueAt', v_release.due_at,
          'dashboardFrom', v_release.dashboard_from
        );
        v_revised := jsonb_build_object(
          'title', v_edited_title, 'instructions', v_edited_instructions,
          'releaseAt', v_edited_release, 'dueAt', v_edited_due, 'dashboardFrom', v_edited_dashboard
        );
        if v_assignment_changed then
          update public.v2_classroom_assignments set title = v_edited_title,
            instructions = v_edited_instructions, edit_revision = edit_revision + 1
          where id = v_assignment.id returning * into v_assignment;
        end if;
        if v_release_changed then
          update public.v2_classroom_releases set release_at = v_edited_release, due_at = v_edited_due,
            dashboard_from = v_edited_dashboard, edit_revision = edit_revision + 1
          where id = v_release.id returning * into v_release;
        end if;
        insert into public.v2_classroom_assignment_edits (actor_id, assignment_id, release_id, previous, revised)
        values (p_actor, v_assignment.id, v_release.id, v_previous, v_revised);
      end if;
    end if;

    return jsonb_build_object(
      'id', v_release.id, 'className', (select name from public.v2_classrooms where id = v_release.class_id),
      'title', v_assignment.title, 'instructions', v_assignment.instructions,
      'assignmentRevision', v_assignment.edit_revision, 'releaseRevision', v_release.edit_revision,
      'releaseAt', v_release.release_at, 'dueAt', v_release.due_at, 'dashboardFrom', v_release.dashboard_from,
      'canEditRelease', v_release.release_at > clock_timestamp(),
      'history', coalesce((select jsonb_agg(to_jsonb(h) order by h.id desc) from (
        select e.id, e.changed_at as "changedAt", c.name as "className", e.previous, e.revised
        from public.v2_classroom_assignment_edits e
        join public.v2_classroom_releases r on r.id = e.release_id
        join public.v2_classrooms c on c.id = r.class_id
        where e.assignment_id = v_assignment.id and c.teacher_id = p_actor
        order by e.id desc limit 30
      ) h), '[]'::jsonb)
    );
  elsif p_action = 'report' then
    if not v_teacher then return jsonb_build_object('error', 'teacher_required'); end if;
    select r.* into v_release from public.v2_classroom_releases r
    join public.v2_classrooms c on c.id = r.class_id
    where r.id = (p_data->>'releaseId')::uuid and c.teacher_id = p_actor;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    select * into v_assignment from public.v2_classroom_assignments where id = v_release.assignment_id and teacher_id = p_actor;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', w.student_id, 'name', coalesce(m.display_name, 'Former student'), 'eligibleAt', w.eligible_at,
      'answers', case when w.received_at is null then '{}'::jsonb else w.answers end,
      'answered', public.v2_classroom_answered_count(v_assignment.questions, w.answers),
      'started', w.answers <> '{}'::jsonb, 'receivedAt', w.received_at, 'correct', w.correct,
      'reviewedShortParts', to_jsonb(w.reviewed_short_parts), 'receiptDueAt', w.receipt_due_at,
      'graded', w.graded
    ) order by m.display_name, w.student_id), '[]'::jsonb) into v_roster
    from public.v2_classroom_work w
    left join public.v2_classroom_memberships m on m.student_id = w.student_id and m.class_id = v_release.class_id
    where w.release_id = v_release.id;
    return jsonb_build_object(
      'title', v_assignment.title, 'classId', v_release.class_id,
      'className', (select name from public.v2_classrooms where id = v_release.class_id),
      'dueAt', v_release.due_at, 'releaseAt', v_release.release_at,
      'questions', v_assignment.questions, 'roster', v_roster
    );
  elsif p_action = 'review-flag' then
    if not v_teacher then return jsonb_build_object('error', 'teacher_required'); end if;
    select r.* into v_release from public.v2_classroom_releases r
    join public.v2_classrooms c on c.id = r.class_id
    where r.id = (p_data->>'releaseId')::uuid and c.teacher_id = p_actor;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    select * into v_assignment from public.v2_classroom_assignments where id = v_release.assignment_id and teacher_id = p_actor;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    select * into v_work from public.v2_classroom_work
    where release_id = v_release.id and student_id = (p_data->>'studentId')::uuid and received_at is not null
    for update;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    select question into v_question from jsonb_array_elements(v_assignment.questions) as items(question)
    where question->>'id' = p_data->>'questionId' and question->>'activity' in ('saq','dbq','leq');
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    select part into v_part from jsonb_array_elements(v_question->'parts') as parts(part)
    where part->>'id' = p_data->>'partId' and part->>'reviewIfShort' = 'true';
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    v_response := regexp_replace(v_work.answers->(v_question->>'id')->>(v_part->>'id'), '^[[:space:]]+|[[:space:]]+$', '', 'g');
    if v_response is null or v_response = ''
      or cardinality(regexp_split_to_array(v_response, '[[:space:]]+')) > 2 then
      return jsonb_build_object('error', 'unavailable');
    end if;
    v_flag_key := (v_question->>'id') || ':' || (v_part->>'id');
    update public.v2_classroom_work set reviewed_short_parts = array_append(reviewed_short_parts, v_flag_key)
    where release_id = v_release.id and student_id = (p_data->>'studentId')::uuid
      and not (v_flag_key = any(reviewed_short_parts));
    return jsonb_build_object('reviewed', true);
  elsif p_action in ('work', 'save', 'submit') then
    if p_action = 'submit' then
      -- Take the same release-then-assignment lock order as teacher edits.
      select r.* into v_release from public.v2_classroom_releases r
      join public.v2_classroom_memberships m on m.class_id = r.class_id
      where r.id = (p_data->>'releaseId')::uuid and m.student_id = p_actor and r.release_at <= v_now
      for share of r;
    else
      select r.* into v_release from public.v2_classroom_releases r
      join public.v2_classroom_memberships m on m.class_id = r.class_id
      where r.id = (p_data->>'releaseId')::uuid and m.student_id = p_actor and r.release_at <= v_now;
    end if;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    if p_action = 'submit' then
      select * into v_assignment from public.v2_classroom_assignments where id = v_release.assignment_id for share;
    else
      select * into v_assignment from public.v2_classroom_assignments where id = v_release.assignment_id;
    end if;
    if p_action = 'work' then
      select * into v_work from public.v2_classroom_work where release_id = v_release.id and student_id = p_actor;
    else
      select * into v_work from public.v2_classroom_work where release_id = v_release.id and student_id = p_actor for update;
    end if;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;

    if p_action in ('save', 'submit') and v_work.received_at is null then
      if (p_data->>'revision')::integer <> v_work.revision then
        return jsonb_build_object('error', 'stale_revision');
      end if;
      v_answers := p_data->'answers';
      if exists (
        select 1 from jsonb_each(v_answers) as response(item_id, response_value)
        where not exists (
          select 1 from jsonb_array_elements(v_assignment.questions) as items(question)
          where question->>'id' = item_id and (
            case when question->>'activity' in ('saq','dbq','leq') then
              jsonb_typeof(response_value) = 'object' and not exists (
                select 1 from jsonb_each(case when jsonb_typeof(response_value) = 'object' then response_value else '{}'::jsonb end) as x(part_id, part_text)
                where jsonb_typeof(part_text) <> 'string' or btrim(part_text #>> '{}') = ''
                  or char_length(part_text #>> '{}') > (case when question->>'activity' = 'saq' then 12000 else 20000 end)
                  or not exists(select 1 from jsonb_array_elements(question->'parts') as p(part) where part->>'id' = part_id)
              )
            when question->>'activity' = 'vocab' then jsonb_typeof(response_value) = 'string'
              and char_length(btrim(response_value #>> '{}')) between 1 and 240
            else jsonb_typeof(response_value) = 'string' and exists (
              select 1 from jsonb_array_elements(question->'choices') as options(choice)
              where choice->>'id' = response_value #>> '{}'
            ) end
          )
        )
      ) then return jsonb_build_object('error', 'invalid_answers'); end if;
      if p_action = 'submit' then
        if public.v2_classroom_answered_count(v_assignment.questions, v_answers) <> jsonb_array_length(v_assignment.questions) then
          return jsonb_build_object('error', 'incomplete');
        end if;
        for v_question in select value from jsonb_array_elements(v_assignment.questions) loop
          v_is_correct := case
            when v_question->>'activity' in ('saq','dbq','leq') then null
            when v_question->>'activity' = 'vocab' then
              public.v2_classroom_vocab_correct(v_answers->>(v_question->>'id'), v_question->>'correctTerm')
            else (v_answers->>(v_question->>'id')) = (v_question->>'correctChoiceId') end;
          if v_is_correct is not null then
            v_outcomes := v_outcomes || jsonb_build_object(v_question->>'id', v_is_correct);
            if v_is_correct then v_correct := v_correct + 1; end if;
          end if;
          v_attempt_answer := case when v_question->>'activity' in ('dbq','leq')
            then v_answers->(v_question->>'id')->'response'
            else v_answers->(v_question->>'id') end;
          v_attempt := public.v2_record_attempt(
            p_actor, gen_random_uuid(), v_release.id, v_question->>'id', v_question->>'version',
            coalesce(v_question->>'activity', 'mcq'), v_attempt_answer, v_is_correct, 'assignment'
          );
          if coalesce(v_attempt->>'status', '') not in ('accepted', 'replayed') then
            -- Throw to roll back all assignment attempts with the incomplete receipt.
            raise exception 'Assignment attempt could not be recorded' using errcode = 'P0001';
          end if;
        end loop;
      end if;
      update public.v2_classroom_work set
        answers = v_answers, revision = revision + 1, updated_at = v_now,
        received_at = case when p_action = 'submit' then clock_timestamp() else null end,
        correct = case when p_action = 'submit' then v_correct else null end,
        graded = case when p_action = 'submit' then v_outcomes else '{}'::jsonb end,
        receipt_due_at = case when p_action = 'submit' then v_release.due_at else null end,
        receipt_title = case when p_action = 'submit' then v_assignment.title else null end,
        receipt_instructions = case when p_action = 'submit' then v_assignment.instructions else null end
      where release_id = v_release.id and student_id = p_actor returning * into v_work;
    elsif p_action = 'save' then
      return jsonb_build_object('error', 'already_submitted');
    end if;

    return jsonb_build_object(
      'id', v_release.id, 'title', coalesce(v_work.receipt_title, v_assignment.title), 'classId', v_release.class_id,
      'className', (select name from public.v2_classrooms where id = v_release.class_id),
      'course', v_assignment.course, 'releaseAt', v_release.release_at, 'dueAt', coalesce(v_work.receipt_due_at, v_release.due_at),
      'questionCount', jsonb_array_length(v_assignment.questions), 'instructions', coalesce(v_work.receipt_instructions, v_assignment.instructions),
      'answers', v_work.answers, 'revision', v_work.revision, 'receivedAt', v_work.received_at, 'correct', v_work.correct,
      'graded', v_work.graded,
      'scoredCount', (select count(*) from jsonb_array_elements(v_assignment.questions) as items(question)
        where coalesce(question->>'activity','mcq') in ('mcq','vocab')),
      'questions', (select jsonb_agg(
        case when v_work.received_at is null then question - 'correctChoiceId' - 'correctTerm' else question end order by ordinal
      ) from jsonb_array_elements(v_assignment.questions) with ordinality as items(question, ordinal))
    );
  end if;
  return jsonb_build_object('error', 'invalid_action');
end;
$$;

revoke all on function public.v2_classroom_request(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.v2_classroom_request(uuid, text, jsonb) to service_role;
