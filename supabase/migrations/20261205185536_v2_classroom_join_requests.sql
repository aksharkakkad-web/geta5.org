-- Class codes request membership. The classroom owner admits the student.
create table v2_private.classroom_join_requests (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.v2_classrooms(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  requested_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  unique (class_id, student_id)
);

create index classroom_join_requests_for_student
  on v2_private.classroom_join_requests (student_id, class_id);
create index classroom_join_requests_pending
  on v2_private.classroom_join_requests (class_id, requested_at, id) where status = 'pending';

alter table v2_private.classroom_join_requests enable row level security;
revoke all on v2_private.classroom_join_requests from public, anon, authenticated, service_role;
grant select, insert, update on v2_private.classroom_join_requests to service_role;

-- The display label is profile data only. It does not grant access and never
-- falls back to a school email address. Keep Auth table permissions unchanged.
create function v2_private.classroom_student_name(p_student uuid)
returns text
language sql
stable
security definer
set search_path = ''
set row_security = off
as $$
  select coalesce(
    (
      select left(candidate.name, 60)
      from (values
        (1, u.raw_user_meta_data->'full_name'),
        (2, u.raw_user_meta_data->'name')
      ) as metadata(priority, value)
      cross join lateral (
        values (btrim(regexp_replace(metadata.value #>> '{}', '[[:space:][:cntrl:]]+', ' ', 'g')))
      ) as candidate(name)
      where jsonb_typeof(metadata.value) = 'string' and candidate.name <> '' and candidate.name not like '%@%'
      order by metadata.priority
      limit 1
    ),
    'Student ' || upper(right(p_student::text, 8))
  )
  from auth.users u
  where u.id = p_student and u.is_anonymous is false and u.deleted_at is null
$$;

revoke all on function v2_private.classroom_student_name(uuid) from public, anon, authenticated;
grant execute on function v2_private.classroom_student_name(uuid) to service_role;

create function public.v2_classroom_join_requests(p_actor uuid, p_action text, p_data jsonb default '{}')
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_class public.v2_classrooms%rowtype;
  v_request v2_private.classroom_join_requests%rowtype;
  v_attempts integer;
  v_name text;
  v_approve boolean;
  v_decision text;
begin
  if not v2_private.classroom_eligible_actor(p_actor) then
    return jsonb_build_object('error', 'unauthorized');
  end if;

  if p_action = 'request' then
    -- Use the same account-based window as the existing classroom join.
    insert into public.v2_classroom_join_limits as limits (student_id, window_start, attempts)
    values (p_actor, v_now, 1)
    on conflict (student_id) do update
    set window_start = case when limits.window_start < v_now - interval '15 minutes'
          then v_now else limits.window_start end,
        attempts = case when limits.window_start < v_now - interval '15 minutes'
          then 1 else least(limits.attempts + 1, 11) end
    returning attempts into v_attempts;
    if v_attempts > 10 then return jsonb_build_object('error', 'join_rate_limited'); end if;

    select * into v_class from public.v2_classrooms
    where join_code = p_data->>'code' and teacher_id <> p_actor for update;
    if not found then return jsonb_build_object('error', 'invalid_code'); end if;
    if exists(select 1 from public.v2_classroom_removals
      where class_id = v_class.id and student_id = p_actor and restored_at is null) then
      return jsonb_build_object('error', 'removed_from_class');
    end if;
    if exists(select 1 from public.v2_classroom_memberships where class_id = v_class.id and student_id = p_actor) then
      return jsonb_build_object('name', v_class.name, 'pending', false);
    end if;

    -- A retried pending request keeps its original ID. Reapplying after a
    -- decision creates a new ID so a stale teacher action cannot admit it.
    insert into v2_private.classroom_join_requests as requests (class_id, student_id)
    values (v_class.id, p_actor)
    on conflict (class_id, student_id) do update
    set id = excluded.id, requested_at = excluded.requested_at, status = excluded.status
    where requests.status <> 'pending';
    return jsonb_build_object('name', v_class.name, 'pending', true);
  end if;

  if p_action = 'pending' then
    return jsonb_build_object('requests', coalesce((
      select jsonb_agg(jsonb_build_object('classId', c.id, 'name', c.name) order by r.requested_at, r.id)
      from v2_private.classroom_join_requests r
      join public.v2_classrooms c on c.id = r.class_id
      where r.student_id = p_actor and r.status = 'pending'
    ), '[]'::jsonb));
  end if;

  if p_action is null or p_action not in ('list', 'decide') then
    return jsonb_build_object('error', 'invalid_action');
  end if;

  if not exists(select 1 from public.v2_teacher_approvals where teacher_id = p_actor) then
    return jsonb_build_object('error', 'teacher_required');
  end if;

  if p_action = 'list' then
    perform 1 from public.v2_classrooms where id = (p_data->>'classId')::uuid and teacher_id = p_actor;
    if not found then return jsonb_build_object('error', 'not_found'); end if;

    return jsonb_build_object('requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', student.name, 'requestedAt', r.requested_at
      ) order by r.requested_at, r.id)
      from v2_private.classroom_join_requests r
      cross join lateral (values (v2_private.classroom_student_name(r.student_id))) as student(name)
      where r.class_id = (p_data->>'classId')::uuid and r.status = 'pending' and student.name is not null
    ), '[]'::jsonb));
  end if;

  if jsonb_typeof(p_data->'approve') is distinct from 'boolean' then
    return jsonb_build_object('error', 'invalid_request');
  end if;
  v_approve := (p_data->>'approve')::boolean;
  v_decision := case when v_approve then 'approved' else 'declined' end;

  -- Serialize admission with code changes, roster changes and assignment
  -- publication. Match the saved class ID even if its code has been rotated.
  select * into v_class from public.v2_classrooms
  where id = (p_data->>'classId')::uuid and teacher_id = p_actor for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  select * into v_request from v2_private.classroom_join_requests
  where id = (p_data->>'requestId')::uuid and class_id = v_class.id for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;

  if v_request.status <> 'pending' then
    if v_request.status = v_decision then
      return jsonb_build_object('ok', true);
    end if;
    return jsonb_build_object('error', 'not_found');
  end if;

  if v_approve then
    v_name := v2_private.classroom_student_name(v_request.student_id);
    if v_name is null then return jsonb_build_object('error', 'not_found'); end if;
    if exists(select 1 from public.v2_classroom_removals
      where class_id = v_class.id and student_id = v_request.student_id and restored_at is null) then
      return jsonb_build_object('error', 'removed_from_class');
    end if;

    insert into public.v2_classroom_memberships (class_id, student_id, display_name)
    values (v_class.id, v_request.student_id, v_name)
    on conflict (class_id, student_id) do nothing;
    insert into public.v2_classroom_work (release_id, student_id)
    select r.id, v_request.student_id from public.v2_classroom_releases r
    where r.class_id = v_class.id and r.archived_at is null
    on conflict (release_id, student_id) do nothing;
  end if;

  update v2_private.classroom_join_requests
  set status = v_decision
  where id = v_request.id;
  return jsonb_build_object('ok', true);
end
$$;

revoke all on function public.v2_classroom_join_requests(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.v2_classroom_join_requests(uuid, text, jsonb) to service_role;
