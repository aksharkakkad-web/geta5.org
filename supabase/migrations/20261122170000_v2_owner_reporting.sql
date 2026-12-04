-- V2 owner overview. Apply after 20261119160000_v2_efficacy.sql.
-- Additive and read-only: no table or existing function changes. It adds two
-- service-role-only classroom due-history helpers and one aggregate registration
-- helper in the non-exposed v2_private schema (below).
--
-- The server calls this only after it has verified the Supabase session and
-- matched the user ID against server-only GETA5_V2_OWNER_USER_IDS. It passes
-- that decision as p_owner_authorized. EXECUTE is limited to service_role, so
-- browsers, anon and authenticated clients cannot call it directly.
--
-- Output is aggregate counts only. No account, class, pilot, item or participant
-- identifiers, names, emails, answers or titles leave this function.
--
-- Window: [now() - p_days * 24 hours, now()), exact elapsed UTC time. Fixed-length
-- hours, not calendar days, so the PostgreSQL session TimeZone and DST changes
-- inside the window never stretch or shrink it. Definitions (metric version owner-v1):
--   registrations.total     = non-anonymous, non-deleted Supabase Auth accounts
--   registrations.inWindow  = those created inside the window
--     Read only through v2_private.owner_registration_counts, a SECURITY DEFINER
--     helper: no role is granted any access to auth.users here. Both are null when
--     the helper's owner cannot read every auth.users row or the columns are absent.
--   practice.firstInWindow  = accounts whose earliest accepted V2 self-practice
--                             answer (source 'practice') falls inside the window
--   practice.returningInWindow = accounts with a self-practice answer inside the
--                             window whose earliest one is before the window
--   attempts                = accepted V2 answer receipts inside the window, by
--                             activity and source; retries of the same session item
--                             are rejected at write time and are never counted twice
--   attempts.firstAnswers   = receipts that are the account's earliest for that item
--   classroom.submissions   = classroom receipts received inside the window; a late
--                             receipt counts and is also counted as late
--   classroom.due*          = eligibility rows for released work due inside the window,
--                             read through v2_classroom_due_history_releases/work.
--                             With 20261123130000_v2_classroom_lifecycle.sql applied,
--                             rows detached by a roster removal are not expected,
--                             a release archived at or after its deadline keeps its
--                             due history, and one archived before its deadline is
--                             absent while archived. This is historical: the teacher
--                             class overview is active-only and leaves every archived
--                             release out. submissions/lateSubmissions still count
--                             every receipt, and attempts every accepted answer.
--                             Before any lifecycle state exists the figures equal the
--                             original owner-v1 definition, so the version is unchanged.
--   pilots                  = reserved efficacy records, split by synthetic forms;
--                             counts only, never scores

-- Due-history helpers, defined against the pre-lifecycle schema: every release
-- and every eligibility row. The lifecycle migration replaces both with the same
-- signatures. They are created only when absent, so replaying this file after
-- the lifecycle migration never restores the pre-lifecycle definitions.
do $helpers$
begin
  if to_regprocedure('public.v2_classroom_due_history_releases()') is null then
    execute $def$
      create function public.v2_classroom_due_history_releases()
      returns table (id uuid, class_id uuid, release_at timestamptz, due_at timestamptz)
      language sql stable security invoker set search_path = ''
      as $body$ select r.id, r.class_id, r.release_at, r.due_at from public.v2_classroom_releases r $body$
    $def$;
  end if;
  if to_regprocedure('public.v2_classroom_due_history_work()') is null then
    execute $def$
      create function public.v2_classroom_due_history_work()
      returns table (release_id uuid, student_id uuid, received_at timestamptz)
      language sql stable security invoker set search_path = ''
      as $body$ select w.release_id, w.student_id, w.received_at from public.v2_classroom_work w $body$
    $def$;
  end if;
end
$helpers$;
revoke all on function public.v2_classroom_due_history_releases() from public, anon, authenticated;
revoke all on function public.v2_classroom_due_history_work() from public, anon, authenticated;
grant execute on function public.v2_classroom_due_history_releases() to service_role;
grant execute on function public.v2_classroom_due_history_work() to service_role;

-- Registration counts need the hosted Auth table, which service_role cannot read.
-- This definer helper is the only elevated path: it runs as the migration role,
-- returns two counts for the same fixed windows as the report, and lives in a
-- schema that is not exposed through the API (never add v2_private to the exposed
-- schemas). row_security = off makes a row-level policy that would filter the
-- definer raise an error, reported as unavailable, instead of undercounting.
create schema if not exists v2_private;
revoke all on schema v2_private from public, anon, authenticated;
grant usage on schema v2_private to service_role;

create or replace function v2_private.owner_registration_counts(p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set row_security = off
as $$
declare
  v_until timestamptz := pg_catalog.now();
  v_total bigint;
  v_window bigint;
begin
  if p_days is null or p_days not in (7, 28, 90) then
    return pg_catalog.jsonb_build_object('total', null, 'inWindow', null);
  end if;
  -- Dynamic so that a schema without these columns still accepts the migration.
  begin
    execute $q$
      select pg_catalog.count(*),
        pg_catalog.count(*) filter (where u.created_at >= $1 and u.created_at < $2)
      from auth.users u
      where coalesce(u.is_anonymous, false) = false and u.deleted_at is null
    $q$ into v_total, v_window using v_until - pg_catalog.make_interval(hours => 24 * p_days), v_until;
  exception when undefined_column or undefined_table or insufficient_privilege or invalid_schema_name then
    return pg_catalog.jsonb_build_object('total', null, 'inWindow', null);
  end;
  return pg_catalog.jsonb_build_object('total', v_total, 'inWindow', v_window);
end
$$;
revoke all on function v2_private.owner_registration_counts(integer) from public, anon, authenticated;
grant execute on function v2_private.owner_registration_counts(integer) to service_role;

create or replace function public.v2_owner_report(p_actor uuid, p_owner_authorized boolean, p_days integer)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_until timestamptz := now();
  v_since timestamptz;
  v_registrations jsonb;
begin
  if p_actor is null or p_owner_authorized is not true then
    return jsonb_build_object('error', 'not_authorized');
  end if;
  if p_days is null or p_days not in (7, 28, 90) then
    return jsonb_build_object('error', 'invalid_window');
  end if;
  -- timestamptz minus a days interval follows the session time zone's calendar
  -- (28 days across a DST change is 28 days +/- 1 hour); hours are absolute.
  v_since := v_until - make_interval(hours => 24 * p_days);

  -- Unavailable (null) rather than zero when Auth cannot be read; see the helper.
  v_registrations := v2_private.owner_registration_counts(p_days);

  return (
    with practice_first as (
      select a.user_id, min(a.accepted_at) as first_at,
        bool_or(a.accepted_at >= v_since and a.accepted_at < v_until) as in_window
      from public.v2_practice_attempts a
      where a.source = 'practice' and a.accepted_at < v_until
      group by a.user_id
    ),
    windowed as (
      select a.user_id, a.item_id, a.activity, a.source, a.accepted_at, a.attempt_id
      from public.v2_practice_attempts a
      where a.accepted_at >= v_since and a.accepted_at < v_until
    ),
    item_first as (
      select a.user_id, a.item_id, min(a.accepted_at) as first_at
      from public.v2_practice_attempts a
      where (a.user_id, a.item_id) in (select w.user_id, w.item_id from windowed w)
      group by a.user_id, a.item_id
    ),
    first_receipts as (
      -- Ties on the same timestamp count once per account and item.
      select count(*) as n from (
        select distinct w.user_id, w.item_id
        from windowed w
        join item_first f on f.user_id = w.user_id and f.item_id = w.item_id and f.first_at = w.accepted_at
      ) x
    ),
    activities(activity, position) as (
      values ('mcq', 1), ('vocab', 2), ('saq', 3), ('dbq', 4), ('leq', 5)
    ),
    by_activity as (
      select v.activity, v.position,
        count(w.attempt_id) filter (where w.source = 'practice') as practice,
        count(w.attempt_id) filter (where w.source = 'assignment') as assignment
      from activities v
      left join windowed w on w.activity = v.activity
      group by v.activity, v.position
    ),
    class_work as (
      select r.class_id, w.received_at, r.due_at, r.release_at,
        w.received_at is not null and w.received_at > coalesce(w.receipt_due_at, r.due_at) as is_late
      from public.v2_classroom_work w
      join public.v2_classroom_releases r on r.id = w.release_id
    ),
    due_releases as (
      select r.id from public.v2_classroom_due_history_releases() r
      where r.release_at <= v_until and r.due_at >= v_since and r.due_at < v_until
    ),
    due_work as (
      select w.received_at from public.v2_classroom_due_history_work() w
      where w.release_id in (select id from due_releases)
    ),
    pilot_kind as (
      select p.*, f.synthetic
      from public.v2_efficacy_pilots p
      join public.v2_efficacy_forms f on f.id = p.baseline_form_id
    ),
    pilot_groups(kind, synthetic) as (values ('approved', false), ('fixture', true))
    select jsonb_build_object(
      'metricVersion', 'owner-v1',
      'capturedAt', v_until,
      'windowStart', v_since,
      'windowEnd', v_until,
      'windowDays', p_days,
      'registrations', v_registrations,
      'practice', (
        select jsonb_build_object(
          'firstInWindow', count(*) filter (where f.first_at >= v_since),
          'returningInWindow', count(*) filter (where f.first_at < v_since and f.in_window)
        ) from practice_first f
      ),
      'attempts', jsonb_build_object(
        'byActivity', (
          select jsonb_agg(jsonb_build_object('activity', b.activity, 'practice', b.practice, 'assignment', b.assignment)
            order by b.position)
          from by_activity b
        ),
        'distinctItems', (select count(distinct w.item_id) from windowed w),
        'firstAnswers', (select n from first_receipts)
      ),
      'classroom', jsonb_build_object(
        'classes', (select count(*) from public.v2_classrooms c where c.created_at <= v_until),
        'classesWithSubmissions', (
          select count(distinct k.class_id) from class_work k
          where k.received_at >= v_since and k.received_at < v_until
        ),
        'submissions', (
          select count(*) from class_work k where k.received_at >= v_since and k.received_at < v_until
        ),
        'lateSubmissions', (
          select count(*) from class_work k
          where k.received_at >= v_since and k.received_at < v_until and k.is_late
        ),
        'releasesDue', (select count(*) from due_releases),
        'dueEligible', (select count(*) from due_work),
        'dueSubmitted', (select count(*) from due_work where received_at is not null)
      ),
      'pilots', (
        select jsonb_agg(jsonb_build_object(
          'kind', g.kind,
          'pilots', (select count(*) from pilot_kind p where p.synthetic = g.synthetic and p.approved_at <= v_until),
          'openInWindow', (
            select count(*) from pilot_kind p
            where p.synthetic = g.synthetic and p.approved_at < v_until and (
              (p.baseline_from < v_until and p.baseline_until > v_since) or
              (p.post_from < v_until and p.post_until > v_since) or
              (p.delayed_from < v_until and p.delayed_until > v_since))
          ),
          'activeEnrolled', (
            select count(*) from public.v2_efficacy_enrollments e
            join pilot_kind p on p.id = e.pilot_id
            where p.synthetic = g.synthetic and e.consented_at <= v_until
              and (e.withdrawn_at is null or e.withdrawn_at >= v_until)
          ),
          'withdrawnInWindow', (
            select count(*) from public.v2_efficacy_enrollments e
            join pilot_kind p on p.id = e.pilot_id
            where p.synthetic = g.synthetic and e.withdrawn_at >= v_since and e.withdrawn_at < v_until
          ),
          'baseline', (
            select count(*) from public.v2_efficacy_submissions s join pilot_kind p on p.id = s.pilot_id
            where p.synthetic = g.synthetic and s.phase = 'baseline' and s.received_at >= v_since and s.received_at < v_until
          ),
          'post', (
            select count(*) from public.v2_efficacy_submissions s join pilot_kind p on p.id = s.pilot_id
            where p.synthetic = g.synthetic and s.phase = 'post' and s.received_at >= v_since and s.received_at < v_until
          ),
          'delayed', (
            select count(*) from public.v2_efficacy_submissions s join pilot_kind p on p.id = s.pilot_id
            where p.synthetic = g.synthetic and s.phase = 'delayed' and s.received_at >= v_since and s.received_at < v_until
          )
        ) order by g.synthetic)
        from pilot_groups g
      )
    )
  );
end
$$;

revoke all on function public.v2_owner_report(uuid, boolean, integer) from public, anon, authenticated;
grant execute on function public.v2_owner_report(uuid, boolean, integer) to service_role;
