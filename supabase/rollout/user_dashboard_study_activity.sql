-- Refresh the owner CSV after applying 20261207140000_v2_study_activity.sql.
-- The existing view must be present. No student record is updated.
begin;
set local lock_timeout = '5s';

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_class as c
    join pg_catalog.pg_namespace as n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'user_dashboard'
      and c.relkind = 'v' and pg_catalog.pg_get_userbyid(c.relowner) = 'postgres'
  ) then
    raise exception 'Expected the postgres-owned legacy public.user_dashboard view';
  end if;
end;
$$;

revoke all on public.user_dashboard from public, anon, authenticated, service_role;
grant select on public.user_dashboard to service_role;

create or replace view public.user_dashboard
with (security_invoker = false)
as
with v2_activity as (
  select user_id,
    count(*) filter (where activity = 'vocab') as vocab_count,
    count(*) filter (where activity = 'vocab' and is_correct) as vocab_correct,
    count(*) filter (where activity = 'mcq') as mcq_count,
    count(*) filter (where activity = 'mcq' and is_correct) as mcq_correct,
    count(*) filter (where activity in ('saq', 'dbq', 'leq')) as frq_count,
    max(accepted_at) as last_answer_at
  from public.v2_practice_attempts
  group by user_id
)
select
  u.email,
  u.raw_user_meta_data ->> 'display_name' as display_name,
  u.created_at as signed_up,
  (greatest(p.legacy_question_base, s.total_questions, 0)
    + coalesce(p.v2_question_count, 0))::integer as total_questions,
  study.streak_count as streak_count,
  greatest(s.updated_at, a.last_answer_at, study.last_study_at) as last_active,
  tally.drill_count::integer as drill_total_cards,
  round(tally.drill_correct::numeric / nullif(tally.drill_count, 0), 4) as drill_avg_accuracy,
  tally.mcq_count::integer as mcq_total_questions,
  round(tally.mcq_correct::numeric / nullif(tally.mcq_count, 0), 4) as mcq_avg_accuracy,
  (coalesce(s.frq_count, 0) + coalesce(a.frq_count, 0))::integer as frq_total,
  round(study.active_seconds::numeric / 60.0, 2) as total_minutes
from auth.users as u
left join public.user_stats as s on s.user_id = u.id
left join public.v2_study_progress as p on p.user_id = u.id
left join v2_activity as a on a.user_id = u.id
cross join lateral public.v2_study_activity_summary(u.id) as study
cross join lateral (
  select
    coalesce(s.drill_count, 0) + coalesce(a.vocab_count, 0) as drill_count,
    case when coalesce(s.drill_count, 0) > 0 then s.drill_correct else 0 end
      + coalesce(a.vocab_correct, 0) as drill_correct,
    coalesce(s.mcq_count, 0) + coalesce(a.mcq_count, 0) as mcq_count,
    case when coalesce(s.mcq_count, 0) > 0 then s.mcq_correct else 0 end
      + coalesce(a.mcq_correct, 0) as mcq_correct
) as tally
order by u.created_at desc;

do $$
begin
  if pg_catalog.has_any_column_privilege('anon', 'public.user_dashboard', 'SELECT')
    or pg_catalog.has_any_column_privilege('authenticated', 'public.user_dashboard', 'SELECT')
    or not pg_catalog.has_table_privilege('service_role', 'public.user_dashboard', 'SELECT')
  then
    raise exception 'Unexpected read permissions on public.user_dashboard';
  end if;
end;
$$;

commit;
