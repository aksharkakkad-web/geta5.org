-- V2 classroom lifecycle: roster removal/restore and assignment archive/restore.
-- Apply after 20261122170000_v2_owner_reporting.sql (filename order). Additive and replay-safe:
-- new nullable columns, new history tables, and replacement definitions of
-- v2_classroom_request and v2_classroom_overview. Nothing is hard-deleted except
-- the live membership row, which is moved into v2_classroom_removals with its
-- original name and join time so a teacher can restore it exactly.
--
-- Defaults chosen for ambiguous history (see components/v2/classroom/README.md):
--   * Removal stops access immediately. Submitted receipts, grades, review flags
--     and drafts stay in v2_classroom_work unchanged.
--   * Unsubmitted work on a release still accepting work at removal time
--     (due_at > removal time, including scheduled releases) is detached
--     (detached_at set) and leaves eligible/expected denominators. Past-due
--     unsubmitted work stays attached and keeps counting as missing, because
--     the student was expected to submit it while enrolled.
--   * Restoring a student clears every detach from that removal, reattaches the
--     original membership (name and join time) and attaches active releases
--     published while they were removed, mirroring a late join.
--   * A removed student cannot rejoin with the class code; the teacher restores.
--   * Removal is refused (`pilot_enrolled`) while the student holds a
--     non-withdrawn enrollment in a pilot for this class whose delayed check has
--     not closed. Pilots of other periods never block. Consent and pilot data are
--     never changed here.
--   * Archiving a release takes it off students' To do and assignment list and
--     closes it to opening, saving and submitting unsubmitted work. Students who
--     submitted keep it in Completed; the teacher report stays open. The class
--     overview is active-only and leaves archived releases out. Joins during the
--     archive do not attach to it; restoring attaches current members who lack
--     an eligibility row.
--   * Owner reporting keeps historical due records: this migration replaces the
--     two helpers created by 20261122170000_v2_owner_reporting.sql so detached
--     rows never count as expected, a release archived at or after its deadline
--     keeps its due history, and a release archived before its deadline is
--     absent while archived. Receipt counts are unaffected.
--
-- Lock order. When a path locks a class, it does so first.
--   Roster paths (join, remove, restore-student): class -> removal -> membership -> work.
--   Release paths: [class (archive/restore only)] -> release -> assignment -> work.
--   Student writes: submit takes release -> membership -> assignment -> work;
--   save takes membership -> work.
-- No path holds a membership, assignment or work row while waiting for a class
-- or release, and none waits for a removal while holding a membership, so the
-- waits cannot form a cycle.

alter table public.v2_classroom_releases add column if not exists archived_at timestamptz;
alter table public.v2_classroom_work add column if not exists detached_at timestamptz;
alter table public.v2_classroom_work drop constraint if exists v2_classroom_work_detached_unsubmitted;
alter table public.v2_classroom_work add constraint v2_classroom_work_detached_unsubmitted
  check (detached_at is null or received_at is null);

create table if not exists public.v2_classroom_removals (
  id bigint generated always as identity primary key,
  class_id uuid not null references public.v2_classrooms(id),
  student_id uuid not null references auth.users(id),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  joined_at timestamptz not null,
  removed_at timestamptz not null default now(),
  removed_by uuid not null references auth.users(id),
  restored_at timestamptz,
  restored_by uuid references auth.users(id),
  check ((restored_at is null) = (restored_by is null))
);
-- At most one open removal per student and class.
create unique index if not exists v2_classroom_active_removals
  on public.v2_classroom_removals(class_id, student_id) where restored_at is null;
create index if not exists v2_classroom_removals_by_student
  on public.v2_classroom_removals(student_id, class_id);

-- Append-only audit of lifecycle changes.
create table if not exists public.v2_classroom_lifecycle_events (
  id bigint generated always as identity primary key,
  actor_id uuid not null references auth.users(id),
  class_id uuid not null references public.v2_classrooms(id),
  release_id uuid references public.v2_classroom_releases(id),
  student_id uuid references auth.users(id),
  action text not null check (action in ('remove-student', 'restore-student', 'archive-release', 'restore-release')),
  occurred_at timestamptz not null default now(),
  check ((action in ('remove-student', 'restore-student')) = (student_id is not null and release_id is null)),
  check ((action in ('archive-release', 'restore-release')) = (release_id is not null and student_id is null))
);
create index if not exists v2_classroom_lifecycle_by_class
  on public.v2_classroom_lifecycle_events(class_id, id desc);

alter table public.v2_classroom_removals enable row level security;
alter table public.v2_classroom_lifecycle_events enable row level security;
revoke all on public.v2_classroom_removals, public.v2_classroom_lifecycle_events
  from public, anon, authenticated, service_role;
grant select, insert, update on public.v2_classroom_removals to service_role;
grant select, insert on public.v2_classroom_lifecycle_events to service_role;
grant usage on sequence public.v2_classroom_removals_id_seq to service_role;
grant usage on sequence public.v2_classroom_lifecycle_events_id_seq to service_role;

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
  v_membership public.v2_classroom_memberships%rowtype;
  v_removal public.v2_classroom_removals%rowtype;
  v_member boolean;
  v_student uuid;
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
          'archivedAt', r.archived_at,
          'eligible', (select count(*) from public.v2_classroom_work w where w.release_id = r.id and w.detached_at is null),
          'submitted', (select count(*) from public.v2_classroom_work w where w.release_id = r.id and w.received_at is not null)
        ) order by r.due_at, r.id)
        from public.v2_classroom_releases r
        join public.v2_classroom_assignments a on a.id = r.assignment_id
        join public.v2_classrooms c on c.id = r.class_id
        where v_teacher and a.teacher_id = p_actor and c.teacher_id = p_actor
      ), '[]'::jsonb),
      -- Current members see released, unarchived work and their receipts.
      -- After removal or archiving, only submitted receipts remain listed.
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
        where w.student_id = p_actor and r.release_at <= v_now and w.detached_at is null
          and (w.received_at is not null or (r.archived_at is null and exists(
            select 1 from public.v2_classroom_memberships m where m.class_id = c.id and m.student_id = w.student_id
          )))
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
    -- Publish and roster changes take the same class lock before changing
    -- recipients. Late joins are attached to unarchived work that can still be
    -- submitted, even after the deadline.
    select * into v_class from public.v2_classrooms
    where join_code = p_data->>'code' and teacher_id <> p_actor for update;
    if not found then return jsonb_build_object('error', 'invalid_code'); end if;
    if exists(select 1 from public.v2_classroom_removals x
      where x.class_id = v_class.id and x.student_id = p_actor and x.restored_at is null) then
      return jsonb_build_object('error', 'removed_from_class');
    end if;
    insert into public.v2_classroom_memberships (class_id, student_id, display_name)
    values (v_class.id, p_actor, p_data->>'displayName')
    on conflict (class_id, student_id) do nothing;
    insert into public.v2_classroom_work (release_id, student_id)
    select r.id, p_actor from public.v2_classroom_releases r where r.class_id = v_class.id and r.archived_at is null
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
    ), '[]'::jsonb), 'removed', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.student_id, 'name', x.display_name, 'joinedAt', x.joined_at, 'removedAt', x.removed_at)
        order by x.display_name, x.student_id)
      from public.v2_classroom_removals x where x.class_id = v_class.id and x.restored_at is null
    ), '[]'::jsonb));
  elsif p_action in ('remove-student', 'restore-student') then
    if not v_teacher then return jsonb_build_object('error', 'teacher_required'); end if;
    -- The class lock serializes roster changes with join and publish.
    select * into v_class from public.v2_classrooms
    where id = (p_data->>'classId')::uuid and teacher_id = p_actor for update;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    v_student := (p_data->>'studentId')::uuid;
    select * into v_removal from public.v2_classroom_removals
    where class_id = v_class.id and student_id = v_student and restored_at is null for update;

    if p_action = 'remove-student' then
      -- A retry after a lost response returns the original removal.
      if found then
        return jsonb_build_object('studentId', v_student, 'removed', true, 'removedAt', v_removal.removed_at);
      end if;
      -- Locking the live row waits for any in-flight save or submit holding it.
      perform 1 from public.v2_classroom_memberships
      where class_id = v_class.id and student_id = v_student for update;
      if not found then return jsonb_build_object('error', 'unavailable'); end if;
      -- A learner in this class's pilot whose last check has not closed stays
      -- enrolled; removing them would cut access while their remaining phases
      -- count as missing. Consent, enrollment and pilot data are untouched.
      -- Pilots in other periods do not block this class.
      if exists(
        select 1 from public.v2_efficacy_enrollments e
        join public.v2_efficacy_pilots p on p.id = e.pilot_id
        where p.class_id = v_class.id and e.student_id = v_student
          and (e.withdrawn_at is null or e.withdrawn_at > v_now)
          and p.delayed_until > v_now
      ) then
        return jsonb_build_object('error', 'pilot_enrolled');
      end if;
      delete from public.v2_classroom_memberships
      where class_id = v_class.id and student_id = v_student
      returning * into v_membership;
      if not found then return jsonb_build_object('error', 'unavailable'); end if;
      insert into public.v2_classroom_removals (class_id, student_id, display_name, joined_at, removed_at, removed_by)
      values (v_class.id, v_student, v_membership.display_name, v_membership.joined_at, v_now, p_actor)
      returning * into v_removal;
      update public.v2_classroom_work w set detached_at = v_now
      from public.v2_classroom_releases r
      where r.id = w.release_id and r.class_id = v_class.id and w.student_id = v_student
        and w.received_at is null and w.detached_at is null and r.due_at > v_now;
      insert into public.v2_classroom_lifecycle_events (actor_id, class_id, student_id, action)
      values (p_actor, v_class.id, v_student, p_action);
      return jsonb_build_object('studentId', v_student, 'removed', true, 'removedAt', v_removal.removed_at);
    end if;

    if not found then
      -- Already restored (retry) or never a member.
      if exists(select 1 from public.v2_classroom_memberships where class_id = v_class.id and student_id = v_student) then
        return jsonb_build_object('studentId', v_student, 'removed', false);
      end if;
      return jsonb_build_object('error', 'unavailable');
    end if;
    insert into public.v2_classroom_memberships (class_id, student_id, display_name, joined_at)
    values (v_class.id, v_student, v_removal.display_name, v_removal.joined_at)
    on conflict (class_id, student_id) do nothing;
    update public.v2_classroom_removals set restored_at = v_now, restored_by = p_actor where id = v_removal.id;
    update public.v2_classroom_work w set detached_at = null
    from public.v2_classroom_releases r
    where r.id = w.release_id and r.class_id = v_class.id and w.student_id = v_student and w.detached_at is not null;
    insert into public.v2_classroom_work (release_id, student_id)
    select r.id, v_student from public.v2_classroom_releases r where r.class_id = v_class.id and r.archived_at is null
    on conflict (release_id, student_id) do nothing;
    insert into public.v2_classroom_lifecycle_events (actor_id, class_id, student_id, action)
    values (p_actor, v_class.id, v_student, p_action);
    return jsonb_build_object('studentId', v_student, 'removed', false);
  elsif p_action in ('archive-release', 'restore-release') then
    if not v_teacher then return jsonb_build_object('error', 'teacher_required'); end if;
    -- Lock the owning class first, then the release (see lock order above).
    -- The class lock serializes restore's member attachment with join, removal,
    -- restore-student and publish; a release never changes class.
    select c.* into v_class from public.v2_classrooms c
    join public.v2_classroom_releases r on r.class_id = c.id
    where r.id = (p_data->>'releaseId')::uuid and c.teacher_id = p_actor for update of c;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    select * into v_release from public.v2_classroom_releases
    where id = (p_data->>'releaseId')::uuid and class_id = v_class.id for update;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    perform 1 from public.v2_classroom_assignments where id = v_release.assignment_id and teacher_id = p_actor;
    if not found then return jsonb_build_object('error', 'unavailable'); end if;
    -- Both directions are idempotent, so a retry never adds history.
    if p_action = 'archive-release' and v_release.archived_at is null then
      update public.v2_classroom_releases set archived_at = clock_timestamp(), edit_revision = edit_revision + 1
      where id = v_release.id returning * into v_release;
      insert into public.v2_classroom_lifecycle_events (actor_id, class_id, release_id, action)
      values (p_actor, v_release.class_id, v_release.id, p_action);
    elsif p_action = 'restore-release' and v_release.archived_at is not null then
      update public.v2_classroom_releases set archived_at = null, edit_revision = edit_revision + 1
      where id = v_release.id returning * into v_release;
      insert into public.v2_classroom_work (release_id, student_id)
      select v_release.id, m.student_id from public.v2_classroom_memberships m where m.class_id = v_release.class_id
      on conflict (release_id, student_id) do nothing;
      insert into public.v2_classroom_lifecycle_events (actor_id, class_id, release_id, action)
      values (p_actor, v_release.class_id, v_release.id, p_action);
    end if;
    return jsonb_build_object('id', v_release.id, 'archivedAt', v_release.archived_at, 'releaseRevision', v_release.edit_revision);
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
        if v_release.archived_at is not null then
          return jsonb_build_object('error', 'archived_edit');
        end if;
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
      'archivedAt', v_release.archived_at,
      'canEditRelease', v_release.release_at > clock_timestamp() and v_release.archived_at is null,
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
    -- Detached rows left the denominator at removal. Former students keep the
    -- name they had when removed; rows without any record stay anonymous.
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', w.student_id, 'name', coalesce(m.display_name, x.display_name, 'Former student'),
      'current', m.student_id is not null, 'removedAt', x.removed_at, 'eligibleAt', w.eligible_at,
      'answers', case when w.received_at is null then '{}'::jsonb else w.answers end,
      'answered', public.v2_classroom_answered_count(v_assignment.questions, w.answers),
      'started', w.answers <> '{}'::jsonb, 'receivedAt', w.received_at, 'correct', w.correct,
      'reviewedShortParts', to_jsonb(w.reviewed_short_parts), 'receiptDueAt', w.receipt_due_at,
      'graded', w.graded
    ) order by coalesce(m.display_name, x.display_name), w.student_id), '[]'::jsonb) into v_roster
    from public.v2_classroom_work w
    left join public.v2_classroom_memberships m on m.student_id = w.student_id and m.class_id = v_release.class_id
    left join lateral (
      select display_name, removed_at from public.v2_classroom_removals
      where class_id = v_release.class_id and student_id = w.student_id and restored_at is null and m.student_id is null
      order by id desc limit 1
    ) x on true
    where w.release_id = v_release.id and w.detached_at is null;
    return jsonb_build_object(
      'title', v_assignment.title, 'classId', v_release.class_id,
      'className', (select name from public.v2_classrooms where id = v_release.class_id),
      'dueAt', v_release.due_at, 'releaseAt', v_release.release_at, 'archivedAt', v_release.archived_at,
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
    -- Only students with an eligibility row learn anything about a release.
    if not exists(select 1 from public.v2_classroom_work
      where release_id = (p_data->>'releaseId')::uuid and student_id = p_actor) then
      return jsonb_build_object('error', 'unavailable');
    end if;
    if p_action = 'submit' then
      -- Take the same release-then-assignment lock order as teacher edits and
      -- archiving. The shared membership lock makes removal wait for, or
      -- reject, an in-flight submission.
      select r.* into v_release from public.v2_classroom_releases r
      where r.id = (p_data->>'releaseId')::uuid and r.release_at <= v_now
      for share;
      if not found then return jsonb_build_object('error', 'unavailable'); end if;
      perform 1 from public.v2_classroom_memberships
      where class_id = v_release.class_id and student_id = p_actor for share;
      v_member := found;
    else
      select r.* into v_release from public.v2_classroom_releases r
      where r.id = (p_data->>'releaseId')::uuid and r.release_at <= v_now;
      if not found then return jsonb_build_object('error', 'unavailable'); end if;
      if p_action = 'save' then
        -- Same membership share lock as submit: a removal waits for this save,
        -- or this save sees the membership gone.
        perform 1 from public.v2_classroom_memberships
        where class_id = v_release.class_id and student_id = p_actor for share;
        v_member := found;
      else
        v_member := exists(select 1 from public.v2_classroom_memberships
          where class_id = v_release.class_id and student_id = p_actor);
      end if;
    end if;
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

    -- A receipt stays readable after removal or archiving, and a submit retry
    -- still returns it unchanged. Unsubmitted work needs a current membership
    -- and an unarchived release.
    if v_work.received_at is null then
      -- Rechecked after the work-row lock: a detached row is never writable.
      if not v_member or v_work.detached_at is not null then
        if exists(select 1 from public.v2_classroom_removals
          where class_id = v_release.class_id and student_id = p_actor and restored_at is null) then
          return jsonb_build_object('error', 'membership_ended');
        end if;
        return jsonb_build_object('error', 'unavailable');
      end if;
      if v_release.archived_at is not null then
        return jsonb_build_object('error', 'assignment_archived');
      end if;
    end if;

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

-- Owner-report due history (see 20261122170000_v2_owner_reporting.sql). Same
-- signatures, so the owner report picks these up without being replaced.
create or replace function public.v2_classroom_due_history_releases()
returns table (id uuid, class_id uuid, release_at timestamptz, due_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.id, r.class_id, r.release_at, r.due_at
  from public.v2_classroom_releases r
  where r.archived_at is null or r.archived_at >= r.due_at
$$;

create or replace function public.v2_classroom_due_history_work()
returns table (release_id uuid, student_id uuid, received_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select w.release_id, w.student_id, w.received_at
  from public.v2_classroom_work w
  where w.detached_at is null
$$;

revoke all on function public.v2_classroom_due_history_releases() from public, anon, authenticated;
revoke all on function public.v2_classroom_due_history_work() from public, anon, authenticated;
grant execute on function public.v2_classroom_due_history_releases() to service_role;
grant execute on function public.v2_classroom_due_history_work() to service_role;

-- Class overview with lifecycle rules. Definitions are unchanged from
-- 20261122150000_v2_classroom_overview.sql except that archived releases and
-- detached eligibility rows are excluded, `archived` reports how many releases
-- were left out, and former students carry the name recorded at removal with
-- `current` set to false.
create or replace function public.v2_classroom_overview(p_actor uuid, p_class_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_class public.v2_classrooms%rowtype;
begin
  if p_actor is null then return jsonb_build_object('error', 'unauthorized'); end if;
  if not exists(select 1 from public.v2_teacher_approvals where teacher_id = p_actor) then
    return jsonb_build_object('error', 'teacher_required');
  end if;
  select * into v_class from public.v2_classrooms where id = p_class_id and teacher_id = p_actor;
  if not found then return jsonb_build_object('error', 'unavailable'); end if;

  return (
    with released as (
      select r.id, a.title, r.release_at, r.due_at, r.due_at <= v_now as is_due, a.questions
      from public.v2_classroom_releases r
      join public.v2_classroom_assignments a on a.id = r.assignment_id
      where r.class_id = v_class.id and a.teacher_id = p_actor and r.release_at <= v_now and r.archived_at is null
    ),
    work as (
      select w.release_id, w.student_id, w.received_at, x.is_due, x.due_at, x.questions, w.graded, w.answers,
        w.received_at is not null and w.received_at > coalesce(w.receipt_due_at, x.due_at) as is_late
      from public.v2_classroom_work w
      join released x on x.id = w.release_id
      where w.detached_at is null
    ),
    -- One row per submitted MCQ response. The receipt's recorded outcome is
    -- authoritative; receipts that predate recorded outcomes use the frozen key.
    mcq as (
      select k.release_id, k.student_id, q->>'topic' as topic,
        case when jsonb_typeof(k.graded->(q->>'id')) = 'boolean' then (k.graded->>(q->>'id'))::boolean
          else (k.answers->>(q->>'id')) is not distinct from (q->>'correctChoiceId') end as is_correct
      from work k
      cross join lateral jsonb_array_elements(k.questions) as items(q)
      where k.received_at is not null and coalesce(q->>'activity', 'mcq') = 'mcq'
        and (jsonb_typeof(k.graded->(q->>'id')) = 'boolean' or jsonb_typeof(k.answers->(q->>'id')) = 'string')
    ),
    release_totals as (
      select release_id, count(*)::int as eligible, count(received_at)::int as submitted,
        count(*) filter (where is_late)::int as late
      from work group by release_id
    ),
    release_mcq as (
      select release_id, count(*)::int as answered, count(*) filter (where is_correct)::int as correct
      from mcq group by release_id
    ),
    student_totals as (
      select student_id,
        count(*) filter (where is_due)::int as due_expected,
        count(*) filter (where is_due and received_at is not null)::int as due_submitted,
        count(*) filter (where is_due and is_late)::int as due_late,
        count(*) filter (where not is_due)::int as open_expected,
        count(*) filter (where not is_due and received_at is not null)::int as open_submitted,
        -- A receipt stays late after a deadline extension reopens its release.
        count(*) filter (where not is_due and is_late)::int as open_late,
        coalesce(jsonb_agg(release_id order by due_at desc, release_id)
          filter (where is_due and received_at is null), '[]'::jsonb) as missing_ids,
        coalesce(jsonb_agg(release_id order by due_at desc, release_id)
          filter (where is_late), '[]'::jsonb) as late_ids
      from work group by student_id
    ),
    student_mcq as (
      select student_id, count(*)::int as answered, count(*) filter (where is_correct)::int as correct
      from mcq group by student_id
    ),
    topic_mcq as (
      select topic, count(*)::int as answered, count(*) filter (where is_correct)::int as correct,
        jsonb_agg(distinct release_id) as release_ids
      from mcq where topic is not null group by topic
    ),
    people as (
      select m.student_id, m.display_name, m.joined_at, true as is_current, null::timestamptz as removed_at
      from public.v2_classroom_memberships m where m.class_id = v_class.id
      union all
      select k.student_id, x.display_name, x.joined_at, false, x.removed_at
      from (select distinct student_id from work) k
      left join lateral (
        select display_name, joined_at, removed_at from public.v2_classroom_removals
        where class_id = v_class.id and student_id = k.student_id and restored_at is null
        order by id desc limit 1
      ) x on true
      where not exists(
        select 1 from public.v2_classroom_memberships m
        where m.class_id = v_class.id and m.student_id = k.student_id
      )
    )
    select jsonb_build_object(
      'class', jsonb_build_object('id', v_class.id, 'name', v_class.name, 'course', v_class.course),
      'generatedAt', v_now,
      'scheduled', (
        select count(*)::int from public.v2_classroom_releases r
        join public.v2_classroom_assignments a on a.id = r.assignment_id
        where r.class_id = v_class.id and a.teacher_id = p_actor and r.release_at > v_now and r.archived_at is null
      ),
      'archived', (
        select count(*)::int from public.v2_classroom_releases r
        join public.v2_classroom_assignments a on a.id = r.assignment_id
        where r.class_id = v_class.id and a.teacher_id = p_actor and r.archived_at is not null
      ),
      'releases', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', x.id, 'title', x.title, 'releaseAt', x.release_at, 'dueAt', x.due_at, 'due', x.is_due,
          'questionCount', jsonb_array_length(x.questions),
          'mcqCount', (select count(*)::int from jsonb_array_elements(x.questions) as items(q)
            where coalesce(q->>'activity', 'mcq') = 'mcq'),
          'eligible', coalesce(t.eligible, 0), 'submitted', coalesce(t.submitted, 0), 'late', coalesce(t.late, 0),
          'mcqCorrect', coalesce(s.correct, 0), 'mcqAnswered', coalesce(s.answered, 0)
        ) order by x.due_at desc, x.id)
        from released x
        left join release_totals t on t.release_id = x.id
        left join release_mcq s on s.release_id = x.id
      ), '[]'::jsonb),
      'students', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.student_id, 'name', p.display_name, 'current', p.is_current,
          'joinedAt', p.joined_at, 'removedAt', p.removed_at,
          'dueExpected', coalesce(t.due_expected, 0), 'dueSubmitted', coalesce(t.due_submitted, 0),
          'dueLate', coalesce(t.due_late, 0),
          'openExpected', coalesce(t.open_expected, 0), 'openSubmitted', coalesce(t.open_submitted, 0), 'openLate', coalesce(t.open_late, 0),
          'mcqCorrect', coalesce(s.correct, 0), 'mcqAnswered', coalesce(s.answered, 0),
          'missingReleaseIds', coalesce(t.missing_ids, '[]'::jsonb),
          'lateReleaseIds', coalesce(t.late_ids, '[]'::jsonb)
        ) order by p.is_current desc, p.display_name nulls last, p.student_id)
        from people p
        left join student_totals t on t.student_id = p.student_id
        left join student_mcq s on s.student_id = p.student_id
      ), '[]'::jsonb),
      'topics', coalesce((
        select jsonb_agg(jsonb_build_object(
          'topic', topic, 'correct', correct, 'answered', answered, 'releaseIds', release_ids
        ) order by topic)
        from topic_mcq
      ), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.v2_classroom_overview(uuid, uuid) from public, anon, authenticated;
grant execute on function public.v2_classroom_overview(uuid, uuid) to service_role;
