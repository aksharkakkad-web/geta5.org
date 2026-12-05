-- Preserve existing manual grants for learning-pilot reports. Self-service
-- grants give access to ordinary classrooms. A manual pilot grant can promote
-- a self-service account by setting self_service = false administratively.
alter table public.v2_teacher_approvals
  add column self_service boolean not null default false;

-- The request route resolves the actor from a verified session. The private
-- helper rechecks account eligibility without granting Auth table access.
create function v2_private.classroom_eligible_actor(p_actor uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
set row_security = off
as $$
  select exists (
    select 1 from auth.users u
    where u.id = p_actor
      and u.is_anonymous is false
      and u.deleted_at is null
  )
$$;

revoke all on function v2_private.classroom_eligible_actor(uuid) from public, anon, authenticated;
grant execute on function v2_private.classroom_eligible_actor(uuid) to service_role;

create function public.v2_enable_classroom_tools(p_actor uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not v2_private.classroom_eligible_actor(p_actor) then
    return pg_catalog.jsonb_build_object('error', 'unauthorized');
  end if;

  insert into public.v2_teacher_approvals (teacher_id, self_service)
  values (p_actor, true)
  on conflict (teacher_id) do nothing;

  return pg_catalog.jsonb_build_object('enabled', true);
end
$$;

revoke all on function public.v2_enable_classroom_tools(uuid) from public, anon, authenticated;
grant execute on function public.v2_enable_classroom_tools(uuid) to service_role;

-- Keep consented pilot reports restricted to manually approved accounts.
-- Student eligibility and form handling match the original efficacy function.
create or replace function public.v2_efficacy_request(p_actor uuid, p_action text, p_data jsonb default '{}')
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  pilot public.v2_efficacy_pilots%rowtype;
  form public.v2_efficacy_forms%rowtype;
  receipt public.v2_efficacy_submissions%rowtype;
  phase_name text := p_data->>'phase';
  phase_form uuid;
  phase_from timestamptz;
  phase_until timestamptz;
  captured_at timestamptz := now();
  teacher_approved boolean;
  enrolled integer;
  answers jsonb;
  total_correct integer;
  item_count integer;
begin
  if p_actor is null then return jsonb_build_object('error', 'not_found'); end if;
  teacher_approved := exists (
    select 1 from public.v2_teacher_approvals
    where teacher_id = p_actor and self_service is false
  );
  if p_action = 'list' then
    return jsonb_build_object(
      'checks', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'title', p.title, 'className', c.name, 'synthetic', f.synthetic,
          'phases', (
            select jsonb_agg(jsonb_build_object(
              'phase', w.phase, 'opensAt', w.opens_at, 'closesAt', w.closes_at,
              'receivedAt', s.received_at
            ) order by w.opens_at)
            from (values
              ('baseline', p.baseline_from, p.baseline_until), ('post', p.post_from, p.post_until),
              ('delayed', p.delayed_from, p.delayed_until)
            ) w(phase, opens_at, closes_at)
            left join public.v2_efficacy_submissions s on s.pilot_id = p.id
              and s.phase = w.phase and s.student_id = p_actor
          )
        ) order by p.title, p.id)
        from public.v2_efficacy_enrollments e
        join public.v2_efficacy_pilots p on p.id = e.pilot_id
        join public.v2_classrooms c on c.id = p.class_id
        join public.v2_classroom_memberships m on m.class_id = c.id and m.student_id = e.student_id
        join public.v2_efficacy_forms f on f.id = p.baseline_form_id
        where e.student_id = p_actor and e.withdrawn_at is null
          and e.consented_at <= captured_at and p.approved_at <= captured_at
      ), '[]'::jsonb),
      'reports', coalesce((
        select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'className', c.name, 'synthetic', f.synthetic)
          order by p.title, p.id)
        from public.v2_efficacy_pilots p
        join public.v2_classrooms c on c.id = p.class_id
        join public.v2_efficacy_forms f on f.id = p.baseline_form_id
        where c.teacher_id = p_actor and teacher_approved and p.approved_at <= captured_at
      ), '[]'::jsonb)
    );
  end if;

  select p.* into pilot from public.v2_efficacy_pilots p
    where p.id = (p_data->>'pilotId')::uuid and p.approved_at <= captured_at;
  if not found then return jsonb_build_object('error', 'not_found'); end if;

  if p_action = 'report' then
    if not teacher_approved or not exists (
      select 1 from public.v2_classrooms c where c.id = pilot.class_id and c.teacher_id = p_actor
    ) then return jsonb_build_object('error', 'not_found'); end if;
    select count(*) into enrolled from public.v2_efficacy_enrollments e
      where e.pilot_id = pilot.id and e.withdrawn_at is null and e.consented_at <= captured_at;
    return jsonb_build_object(
      'title', pilot.title, 'protocolVersion', pilot.protocol_version, 'capturedAt', captured_at,
      'design', 'uncontrolled_pairs',
      'synthetic', (select f.synthetic from public.v2_efficacy_forms f where f.id = pilot.baseline_form_id),
      'enrolled', enrolled,
      'withdrawn', (select count(*) from public.v2_efficacy_enrollments e where e.pilot_id = pilot.id and e.withdrawn_at is not null),
      'phases', (
        select jsonb_agg(jsonb_build_object(
          'phase', w.phase, 'formKey', f.form_key, 'formVersion', f.version,
          'opensAt', w.opens_at, 'closesAt', w.closes_at,
          'submitted', totals.submitted, 'missing', enrolled - totals.submitted, 'excluded', totals.excluded
        ) order by w.opens_at)
        from (values
          ('baseline', pilot.baseline_form_id, pilot.baseline_from, pilot.baseline_until),
          ('post', pilot.post_form_id, pilot.post_from, pilot.post_until),
          ('delayed', pilot.delayed_form_id, pilot.delayed_from, pilot.delayed_until)
        ) w(phase, form_id, opens_at, closes_at)
        join public.v2_efficacy_forms f on f.id = w.form_id
        cross join lateral (
          select count(*) as submitted, count(*) filter (where s.seen_before or s.used_help) as excluded
          from public.v2_efficacy_submissions s join public.v2_efficacy_enrollments e
            on e.pilot_id = s.pilot_id and e.student_id = s.student_id
          where s.pilot_id = pilot.id and s.phase = w.phase and e.withdrawn_at is null
             and e.consented_at <= captured_at
        ) totals
      ),
      'postPaired', public.v2_efficacy_pair(pilot.id, 'post'),
      'delayedPaired', public.v2_efficacy_pair(pilot.id, 'delayed')
    );
  end if;

  if p_action not in ('form', 'submit') or not exists (
    select 1 from public.v2_efficacy_enrollments e
    join public.v2_classroom_memberships m on m.class_id = pilot.class_id and m.student_id = e.student_id
    where e.pilot_id = pilot.id and e.student_id = p_actor
      and e.consented_at <= captured_at and e.withdrawn_at is null
  ) then return jsonb_build_object('error', 'not_found'); end if;

  select w.form_id, w.opens_at, w.closes_at into phase_form, phase_from, phase_until
    from (values
      ('baseline', pilot.baseline_form_id, pilot.baseline_from, pilot.baseline_until),
      ('post', pilot.post_form_id, pilot.post_from, pilot.post_until),
      ('delayed', pilot.delayed_form_id, pilot.delayed_from, pilot.delayed_until)
    ) w(phase, form_id, opens_at, closes_at) where w.phase = phase_name;
  if not found then return jsonb_build_object('error', 'invalid_phase'); end if;

  select s.* into receipt from public.v2_efficacy_submissions s
    where s.pilot_id = pilot.id and s.student_id = p_actor and s.phase = phase_name;
  if found then
    return jsonb_build_object('status', 'submitted', 'receivedAt', receipt.received_at);
  end if;
  if captured_at < phase_from or captured_at >= phase_until then
    return jsonb_build_object('error', 'outside_window');
  end if;

  select * into strict form from public.v2_efficacy_forms where id = phase_form;
  if p_action = 'form' then
    return jsonb_build_object(
      'status', 'open', 'title', pilot.title, 'synthetic', form.synthetic, 'closesAt', phase_until,
      'questions', (
        select jsonb_agg(jsonb_build_object(
          'id', q.value->>'id', 'prompt', q.value->>'prompt', 'stimulus', q.value->>'stimulus',
          'choices', (
            select jsonb_agg(jsonb_build_object('id', c.value->>'id', 'text', c.value->>'text') order by c.ordinality)
            from jsonb_array_elements(q.value->'choices') with ordinality c
          )
        ) order by q.ordinality)
        from jsonb_array_elements(form.questions) with ordinality q
      )
    );
  end if;

  answers := p_data->'answers';
  if jsonb_typeof(answers) is distinct from 'object'
    or jsonb_typeof(p_data->'seenBefore') is distinct from 'boolean'
    or jsonb_typeof(p_data->'usedHelp') is distinct from 'boolean' then
    return jsonb_build_object('error', 'invalid_answers');
  end if;
  item_count := jsonb_array_length(form.questions);
  if (select count(*) from jsonb_object_keys(answers)) <> item_count then
    return jsonb_build_object('error', 'incomplete');
  end if;
  if exists (
    select 1 from jsonb_array_elements(form.questions) q
    where jsonb_typeof(answers->(q.value->>'id')) is distinct from 'string'
      or not exists (
        select 1 from jsonb_array_elements(q.value->'choices') c
        where c.value->>'id' = answers->>(q.value->>'id')
      )
  ) then return jsonb_build_object('error', 'invalid_answers'); end if;
  select count(*) into total_correct from jsonb_array_elements(form.questions) q
    where q.value->>'correctChoiceId' = answers->>(q.value->>'id');

  insert into public.v2_efficacy_submissions (
    pilot_id, student_id, phase, form_id, answers, correct, possible, seen_before, used_help
  ) values (
    pilot.id, p_actor, phase_name, form.id, answers, total_correct, item_count,
    (p_data->>'seenBefore')::boolean, (p_data->>'usedHelp')::boolean
  ) on conflict (pilot_id, student_id, phase) do nothing;

  select s.* into strict receipt from public.v2_efficacy_submissions s
    where s.pilot_id = pilot.id and s.student_id = p_actor and s.phase = phase_name;
  return jsonb_build_object('status', 'submitted', 'receivedAt', receipt.received_at);
end
$$;
