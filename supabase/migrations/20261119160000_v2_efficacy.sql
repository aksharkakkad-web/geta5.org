-- Reserved assessment data is separate from practice and the lifetime question total.
-- An authorized database operator configures reviewed forms and explicitly approves a pilot.
create table public.v2_efficacy_forms (
  id uuid primary key default gen_random_uuid(),
  form_key text not null check (length(btrim(form_key)) between 1 and 100),
  version integer not null check (version > 0),
  skills text[] not null check (cardinality(skills) between 1 and 20),
  questions jsonb not null,
  synthetic boolean not null default false,
  reviewed_at timestamptz not null default now(),
  unique (form_key, version)
);

create table public.v2_efficacy_pilots (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.v2_classrooms(id),
  title text not null check (length(btrim(title)) between 1 and 120),
  protocol_version text not null check (length(btrim(protocol_version)) between 1 and 100),
  approved_at timestamptz not null,
  baseline_form_id uuid not null references public.v2_efficacy_forms(id),
  baseline_from timestamptz not null,
  baseline_until timestamptz not null,
  post_form_id uuid not null references public.v2_efficacy_forms(id),
  post_from timestamptz not null,
  post_until timestamptz not null,
  delayed_form_id uuid not null references public.v2_efficacy_forms(id),
  delayed_from timestamptz not null,
  delayed_until timestamptz not null,
  check (
    approved_at <= baseline_from and
    baseline_from < baseline_until and baseline_until <= post_from and
    post_from < post_until and post_until <= delayed_from and delayed_from < delayed_until
  ),
  check (
    baseline_form_id <> post_form_id and baseline_form_id <> delayed_form_id and post_form_id <> delayed_form_id
  )
);

create table public.v2_efficacy_enrollments (
  pilot_id uuid not null references public.v2_efficacy_pilots(id),
  student_id uuid not null references auth.users(id),
  participant_id uuid not null unique default gen_random_uuid(),
  consented_at timestamptz not null,
  withdrawn_at timestamptz check (withdrawn_at >= consented_at),
  primary key (pilot_id, student_id)
);

create table public.v2_efficacy_submissions (
  pilot_id uuid not null,
  student_id uuid not null,
  phase text not null check (phase in ('baseline', 'post', 'delayed')),
  form_id uuid not null references public.v2_efficacy_forms(id),
  answers jsonb not null check (jsonb_typeof(answers) = 'object'),
  correct integer not null check (correct >= 0),
  possible integer not null check (possible > 0 and correct <= possible),
  seen_before boolean not null,
  used_help boolean not null,
  received_at timestamptz not null default now(),
  primary key (pilot_id, student_id, phase),
  foreign key (pilot_id, student_id) references public.v2_efficacy_enrollments(pilot_id, student_id)
);

alter table public.v2_efficacy_forms enable row level security;
alter table public.v2_efficacy_pilots enable row level security;
alter table public.v2_efficacy_enrollments enable row level security;
alter table public.v2_efficacy_submissions enable row level security;
revoke all on public.v2_efficacy_forms, public.v2_efficacy_pilots,
  public.v2_efficacy_enrollments, public.v2_efficacy_submissions from public, anon, authenticated;
revoke insert, update, delete, truncate on public.v2_efficacy_forms, public.v2_efficacy_pilots,
  public.v2_efficacy_enrollments, public.v2_efficacy_submissions from service_role;
grant select on public.v2_efficacy_forms, public.v2_efficacy_pilots,
  public.v2_efficacy_enrollments, public.v2_efficacy_submissions to service_role;
grant insert on public.v2_efficacy_submissions to service_role;

create function public.v2_validate_efficacy_form()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  question jsonb;
  choice jsonb;
begin
  if tg_op = 'UPDATE' then
    raise exception 'Publish a new efficacy form version' using errcode = '22023';
  end if;
  if jsonb_typeof(new.questions) <> 'array' then
    raise exception 'A reserved form must contain a question list' using errcode = '22023';
  end if;
  if jsonb_array_length(new.questions) not between 1 and 100 then
    raise exception 'Use between 1 and 100 questions' using errcode = '22023';
  end if;
  for question in select value from jsonb_array_elements(new.questions) loop
    if coalesce(question->>'id','') !~ '^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$'
      or length(btrim(coalesce(question->>'prompt',''))) not between 1 and 8000
      or jsonb_typeof(question->'choices') is distinct from 'array' then
      raise exception 'Reserved questions require an ID, prompt and choices' using errcode = '22023';
    end if;
    if jsonb_array_length(question->'choices') not between 2 and 6 then
      raise exception 'Use between 2 and 6 choices' using errcode = '22023';
    end if;
    for choice in select value from jsonb_array_elements(question->'choices') loop
      if coalesce(choice->>'id','') !~ '^[a-zA-Z0-9_-]{1,20}$'
        or length(btrim(coalesce(choice->>'text',''))) not between 1 and 1600 then
        raise exception 'Choices require a stable ID and text' using errcode = '22023';
      end if;
    end loop;
    if (select count(distinct c.value->>'id') from jsonb_array_elements(question->'choices') c)
        <> jsonb_array_length(question->'choices')
      or not exists (
        select 1 from jsonb_array_elements(question->'choices') c
        where c.value->>'id' = question->>'correctChoiceId'
      ) then
      raise exception 'Choices must be unique and contain the answer key' using errcode = '22023';
    end if;
  end loop;
  if (select count(distinct q.value->>'id') from jsonb_array_elements(new.questions) q) <> jsonb_array_length(new.questions) then
    raise exception 'Reserved item IDs must be unique within a form' using errcode = '22023';
  end if;
  return new;
end
$$;

create trigger v2_efficacy_form_validation before insert or update on public.v2_efficacy_forms
for each row execute function public.v2_validate_efficacy_form();

create function public.v2_validate_efficacy_pilot()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  baseline public.v2_efficacy_forms%rowtype;
  followup public.v2_efficacy_forms%rowtype;
  delayed public.v2_efficacy_forms%rowtype;
begin
  if tg_op = 'UPDATE' then
    raise exception 'Publish a separate pilot protocol for changes' using errcode = '22023';
  end if;
  select * into strict baseline from public.v2_efficacy_forms where id = new.baseline_form_id;
  select * into strict followup from public.v2_efficacy_forms where id = new.post_form_id;
  select * into strict delayed from public.v2_efficacy_forms where id = new.delayed_form_id;
  if baseline.synthetic <> followup.synthetic or baseline.synthetic <> delayed.synthetic
    or not (baseline.skills @> followup.skills and baseline.skills <@ followup.skills
      and baseline.skills @> delayed.skills and baseline.skills <@ delayed.skills)
    or jsonb_array_length(baseline.questions) <> jsonb_array_length(followup.questions)
    or jsonb_array_length(baseline.questions) <> jsonb_array_length(delayed.questions) then
    raise exception 'Pilot forms must have matching skills, counts, and synthetic status' using errcode = '22023';
  end if;
  if (select count(distinct q.value->>'id') from
      jsonb_array_elements(baseline.questions || followup.questions || delayed.questions) q)
    <> 3 * jsonb_array_length(baseline.questions) then
    raise exception 'Item IDs cannot overlap across the three reserved phases' using errcode = '22023';
  end if;
  return new;
end
$$;

create trigger v2_efficacy_pilot_validation before insert or update on public.v2_efficacy_pilots
for each row execute function public.v2_validate_efficacy_pilot();

create function public.v2_efficacy_pair(p_pilot uuid, p_phase text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with pairs as (
    select b.correct * 100.0 / b.possible as baseline, f.correct * 100.0 / f.possible as followup
    from public.v2_efficacy_enrollments e
    join public.v2_efficacy_submissions b
      on b.pilot_id = e.pilot_id and b.student_id = e.student_id and b.phase = 'baseline'
    join public.v2_efficacy_submissions f
      on f.pilot_id = e.pilot_id and f.student_id = e.student_id and f.phase = p_phase
    where e.pilot_id = p_pilot and e.withdrawn_at is null
      and e.consented_at <= b.received_at
      and not (b.seen_before or b.used_help or f.seen_before or f.used_help)
  )
  select jsonb_build_object(
    'n', count(*),
    'baselineMean', round(avg(baseline), 2),
    'followupMean', round(avg(followup), 2),
    'meanChange', round(avg(followup - baseline), 2),
    'standardError', round(stddev_samp(followup - baseline) / nullif(sqrt(count(*)::numeric), 0), 2)
  )
  from pairs
$$;

create function public.v2_efficacy_request(p_actor uuid, p_action text, p_data jsonb default '{}')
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
  teacher_approved := exists (select 1 from public.v2_teacher_approvals where teacher_id = p_actor);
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

revoke all on function public.v2_validate_efficacy_form() from public, anon, authenticated;
revoke all on function public.v2_validate_efficacy_pilot() from public, anon, authenticated;
revoke all on function public.v2_efficacy_pair(uuid,text) from public, anon, authenticated;
revoke all on function public.v2_efficacy_request(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.v2_efficacy_pair(uuid,text) to service_role;
grant execute on function public.v2_efficacy_request(uuid,text,jsonb) to service_role;
