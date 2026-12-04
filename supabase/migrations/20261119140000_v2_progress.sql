-- V2 keeps the existing Auth identity and preserves the legacy lifetime count.
-- The first accepted V2 response fixes the legacy baseline for that account.
-- Reconcile legacy work before moving an account's write traffic to V2.
create table public.v2_study_progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  courses text[] check (cardinality(courses) <= 8),
  legacy_question_base bigint check (legacy_question_base >= 0),
  v2_question_count bigint not null default 0 check (v2_question_count >= 0)
);

create table public.v2_practice_attempts (
  user_id uuid not null references public.v2_study_progress(user_id) on delete cascade,
  attempt_id uuid not null,
  session_id uuid not null,
  source text not null check (source in ('practice', 'assignment')),
  item_id text not null check (length(item_id) between 1 and 120),
  item_version text not null check (length(item_version) between 1 and 120),
  activity text not null check (activity in ('mcq', 'vocab', 'saq', 'dbq', 'leq')),
  answer jsonb not null check (octet_length(answer::text) <= 70000),
  is_correct boolean,
  accepted_at timestamptz not null default now(),
  check ((activity in ('mcq', 'vocab')) = (is_correct is not null)),
  primary key (user_id, attempt_id),
  unique (user_id, source, session_id, item_id)
);

create table public.v2_study_drafts (
  user_id uuid not null references auth.users(id) on delete cascade,
  activity text not null check (activity in ('mcq', 'vocab', 'saq', 'dbq', 'leq', 'guide', 'material')),
  course text not null check (length(course) between 1 and 30),
  topics text not null check (length(topics) between 1 and 750),
  draft jsonb not null check (octet_length(draft::text) <= 70000),
  revision integer not null check (revision > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, activity, course, topics)
);

alter table public.v2_study_progress enable row level security;
alter table public.v2_practice_attempts enable row level security;
alter table public.v2_study_drafts enable row level security;
revoke all on public.v2_study_progress, public.v2_practice_attempts, public.v2_study_drafts from public, anon, authenticated;
grant select, insert, update on public.v2_study_progress, public.v2_study_drafts to service_role;
grant select, insert on public.v2_practice_attempts to service_role;

create function public.v2_get_progress(p_user_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'questionTotal',
      coalesce(progress.legacy_question_base, greatest(legacy.total_questions, 0), 0)
      + coalesce(progress.v2_question_count, 0),
    'courses', progress.courses
  )
  from (select p_user_id as user_id) as learner
  left join public.v2_study_progress as progress on progress.user_id = learner.user_id
  left join public.user_stats as legacy on legacy.user_id = learner.user_id
$$;

create function public.v2_save_courses(p_user_id uuid, p_courses text[])
returns void
language sql
set search_path = ''
as $$
  insert into public.v2_study_progress (user_id, courses)
    values (p_user_id, p_courses)
    on conflict (user_id) do update set courses = excluded.courses
$$;

create function public.v2_record_attempt(
  p_user_id uuid,
  p_attempt_id uuid,
  p_session_id uuid,
  p_item_id text,
  p_item_version text,
  p_activity text,
  p_answer jsonb,
  p_correct boolean,
  p_source text default 'practice'
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  progress public.v2_study_progress%rowtype;
  receipt public.v2_practice_attempts%rowtype;
  legacy_total bigint;
begin
  insert into public.v2_study_progress (user_id)
    values (p_user_id) on conflict (user_id) do nothing;

  -- Serialize all receipts for one learner. The receipt and count commit together.
  select p.* into strict progress
    from public.v2_study_progress p where p.user_id = p_user_id for update;

  select a.* into receipt from public.v2_practice_attempts a
    where a.user_id = p_user_id and a.attempt_id = p_attempt_id;
  if found and (receipt.session_id, receipt.item_id, receipt.source)
      is distinct from (p_session_id, p_item_id, p_source) then
    return jsonb_build_object('status', 'attempt_conflict');
  end if;

  select a.* into receipt from public.v2_practice_attempts a
    where a.user_id = p_user_id
      and a.session_id = p_session_id and a.item_id = p_item_id and a.source = p_source;
  if found then
    return jsonb_build_object(
      'status', 'replayed',
      'questionTotal', progress.legacy_question_base + progress.v2_question_count,
      'correct', receipt.is_correct
    );
  end if;

  legacy_total := progress.legacy_question_base;
  if legacy_total is null then
    select greatest(s.total_questions, 0) into legacy_total
      from public.user_stats s where s.user_id = p_user_id;
    legacy_total := coalesce(legacy_total, 0);
  end if;

  insert into public.v2_practice_attempts
    (user_id, attempt_id, session_id, source, item_id, item_version, activity, answer, is_correct)
    values (p_user_id, p_attempt_id, p_session_id, p_source, p_item_id, p_item_version, p_activity, p_answer, p_correct);

  update public.v2_study_progress
    set legacy_question_base = legacy_total, v2_question_count = progress.v2_question_count + 1
    where user_id = p_user_id;

  return jsonb_build_object(
    'status', 'accepted',
    'questionTotal', legacy_total + progress.v2_question_count + 1,
    'correct', p_correct
  );
end
$$;

create function public.v2_save_draft(
  p_user_id uuid,
  p_activity text,
  p_course text,
  p_topics text,
  p_draft jsonb,
  p_revision integer
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  saved public.v2_study_drafts%rowtype;
begin
  if p_revision = 0 then
    insert into public.v2_study_drafts (user_id, activity, course, topics, draft, revision)
      values (p_user_id, p_activity, p_course, p_topics, p_draft, 1)
      on conflict (user_id, activity, course, topics) do nothing
      returning * into saved;
  else
    update public.v2_study_drafts
      set draft = p_draft, revision = p_revision + 1, updated_at = now()
      where user_id = p_user_id and activity = p_activity and course = p_course
        and topics = p_topics and revision = p_revision
      returning * into saved;
  end if;

  if found then
    return jsonb_build_object('status', 'saved', 'draft', saved.draft, 'revision', saved.revision);
  end if;

  select d.* into saved from public.v2_study_drafts d
    where d.user_id = p_user_id and d.activity = p_activity and d.course = p_course and d.topics = p_topics;
  return jsonb_build_object('status', 'draft_conflict', 'draft', saved.draft, 'revision', coalesce(saved.revision, 0));
end
$$;

revoke all on function public.v2_get_progress(uuid) from public, anon, authenticated;
revoke all on function public.v2_save_courses(uuid, text[]) from public, anon, authenticated;
revoke all on function public.v2_record_attempt(uuid, uuid, uuid, text, text, text, jsonb, boolean, text) from public, anon, authenticated;
revoke all on function public.v2_save_draft(uuid, text, text, text, jsonb, integer) from public, anon, authenticated;
grant execute on function public.v2_get_progress(uuid) to service_role;
grant execute on function public.v2_save_courses(uuid, text[]) to service_role;
grant execute on function public.v2_record_attempt(uuid, uuid, uuid, text, text, text, jsonb, boolean, text) to service_role;
grant execute on function public.v2_save_draft(uuid, text, text, text, jsonb, integer) to service_role;

-- Signed browser sessions store only eligible guest practice receipts.
create table public.v2_guest_trials (
  guest_id uuid primary key,
  expires_at timestamptz not null,
  claimed_by uuid unique references auth.users(id) on delete cascade
);

create table public.v2_guest_attempts (
  guest_id uuid not null references public.v2_guest_trials(guest_id) on delete cascade,
  attempt_id uuid not null,
  session_id uuid not null,
  item_id text not null check (length(item_id) between 1 and 120),
  item_version text not null check (length(item_version) between 1 and 120),
  activity text not null check (activity in ('mcq', 'vocab')),
  answer jsonb not null check (octet_length(answer::text) <= 70000),
  is_correct boolean not null,
  accepted_at timestamptz not null default now(),
  primary key (guest_id, attempt_id),
  unique (guest_id, item_id)
);

alter table public.v2_guest_trials enable row level security;
alter table public.v2_guest_attempts enable row level security;
revoke all on public.v2_guest_trials, public.v2_guest_attempts from public, anon, authenticated;
grant select, insert, update on public.v2_guest_trials to service_role;
grant select, insert on public.v2_guest_attempts to service_role;

create function public.v2_guest_remaining(p_guest_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select case
      when t.claimed_by is not null or t.expires_at <= now() then 0
      else greatest(3 - (select count(*) from public.v2_guest_attempts a where a.guest_id = t.guest_id), 0)::integer
    end
    from public.v2_guest_trials t where t.guest_id = p_guest_id
  ), 3)
$$;

create function public.v2_record_guest_attempt(
  p_guest_id uuid,
  p_expires_at timestamptz,
  p_attempt_id uuid,
  p_session_id uuid,
  p_item_id text,
  p_item_version text,
  p_activity text,
  p_answer jsonb,
  p_correct boolean
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  trial public.v2_guest_trials%rowtype;
  receipt public.v2_guest_attempts%rowtype;
  remaining integer;
begin
  insert into public.v2_guest_trials (guest_id, expires_at)
    values (p_guest_id, p_expires_at) on conflict (guest_id) do nothing;
  select t.* into strict trial from public.v2_guest_trials t where t.guest_id = p_guest_id for update;
  if trial.claimed_by is not null or trial.expires_at <= now() then
    return jsonb_build_object('status', 'guest_limit', 'guestRemaining', 0);
  end if;

  remaining := public.v2_guest_remaining(p_guest_id);
  select a.* into receipt from public.v2_guest_attempts a
    where a.guest_id = p_guest_id and a.attempt_id = p_attempt_id;
  if found and (receipt.session_id, receipt.item_id) is distinct from (p_session_id, p_item_id) then
    return jsonb_build_object('status', 'attempt_conflict');
  end if;

  select a.* into receipt from public.v2_guest_attempts a
    where a.guest_id = p_guest_id and a.item_id = p_item_id;
  if found then
    return jsonb_build_object('status', 'replayed', 'guestRemaining', remaining, 'correct', receipt.is_correct);
  end if;
  if remaining = 0 then
    return jsonb_build_object('status', 'guest_limit', 'guestRemaining', 0);
  end if;

  insert into public.v2_guest_attempts
    (guest_id, attempt_id, session_id, item_id, item_version, activity, answer, is_correct)
    values (p_guest_id, p_attempt_id, p_session_id, p_item_id, p_item_version, p_activity, p_answer, p_correct);
  return jsonb_build_object('status', 'accepted', 'guestRemaining', remaining - 1, 'correct', p_correct);
end
$$;

create function public.v2_claim_guest(p_user_id uuid, p_guest_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  trial public.v2_guest_trials%rowtype;
  receipt public.v2_guest_attempts%rowtype;
  result jsonb;
  ids jsonb;
begin
  select t.* into trial from public.v2_guest_trials t where t.guest_id = p_guest_id for update;
  if not found or trial.expires_at <= now() then
    return jsonb_build_object(
      'status', 'claimed', 'questionTotal', public.v2_get_progress(p_user_id)->'questionTotal', 'claimedIds', '[]'::jsonb
    );
  end if;
  if trial.claimed_by is not null and trial.claimed_by <> p_user_id then
    return jsonb_build_object('status', 'guest_already_claimed');
  end if;

  if trial.claimed_by is null then
    -- Use the same learner lock as regular writes. It serializes distinct guest claims.
    insert into public.v2_study_progress (user_id) values (p_user_id) on conflict (user_id) do nothing;
    perform p.user_id from public.v2_study_progress p where p.user_id = p_user_id for update;
    if exists (select 1 from public.v2_guest_trials t where t.claimed_by = p_user_id) then
      return jsonb_build_object('status', 'guest_already_claimed');
    end if;

    for receipt in select a.* from public.v2_guest_attempts a where a.guest_id = p_guest_id
        order by a.accepted_at, a.attempt_id loop
      result := public.v2_record_attempt(
        p_user_id, receipt.attempt_id, receipt.session_id, receipt.item_id,
        receipt.item_version, receipt.activity, receipt.answer, receipt.is_correct
      );
      if result->>'status' = 'attempt_conflict' then
        -- The enclosing RPC transaction rolls back even if an earlier receipt succeeded.
        raise exception using errcode = '22023', message = 'guest_receipt_conflict';
      end if;
    end loop;
    update public.v2_guest_trials set claimed_by = p_user_id where guest_id = p_guest_id;
  end if;

  select coalesce(jsonb_agg(a.attempt_id order by a.accepted_at, a.attempt_id), '[]'::jsonb) into ids
    from public.v2_guest_attempts a where a.guest_id = p_guest_id;
  return jsonb_build_object(
    'status', 'claimed', 'questionTotal', public.v2_get_progress(p_user_id)->'questionTotal', 'claimedIds', ids
  );
end
$$;

revoke all on function public.v2_guest_remaining(uuid) from public, anon, authenticated;
revoke all on function public.v2_record_guest_attempt(uuid, timestamptz, uuid, uuid, text, text, text, jsonb, boolean)
  from public, anon, authenticated;
revoke all on function public.v2_claim_guest(uuid, uuid) from public, anon, authenticated;
grant execute on function public.v2_guest_remaining(uuid) to service_role;
grant execute on function public.v2_record_guest_attempt(uuid, timestamptz, uuid, uuid, text, text, text, jsonb, boolean)
  to service_role;
grant execute on function public.v2_claim_guest(uuid, uuid) to service_role;
