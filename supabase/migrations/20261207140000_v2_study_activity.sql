-- UTC matches the existing account streak dates. Store each day's union of
-- bounded active intervals so retries and simultaneous devices cannot add time twice.
create table public.v2_study_activity_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  study_day date not null,
  active_windows tstzmultirange not null,
  primary key (user_id, study_day)
);

alter table public.v2_study_activity_days enable row level security;
revoke all on public.v2_study_activity_days from public, anon, authenticated;
grant select, insert, update on public.v2_study_activity_days to service_role;

create index v2_practice_attempts_user_accepted_at
  on public.v2_practice_attempts (user_id, accepted_at desc);

create function public.v2_legacy_streak_day(p_day text)
returns date
language plpgsql
immutable strict
set search_path = ''
as $$
begin
  if p_day !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null; end if;
  return make_date(substr(p_day, 1, 4)::integer, substr(p_day, 6, 2)::integer, substr(p_day, 9, 2)::integer);
exception when datetime_field_overflow then
  return null;
end
$$;

revoke all on function public.v2_legacy_streak_day(text) from public, anon, authenticated;
grant execute on function public.v2_legacy_streak_day(text) to service_role, authenticated;

create function public.v2_study_activity_summary(p_user_id uuid)
returns table(active_seconds bigint, streak_count integer, last_study_at timestamptz)
language sql
stable
set search_path = ''
as $$
  with recursive
  day_clock as (
    select (statement_timestamp() at time zone 'UTC')::date as today
  ),
  legacy as (
    select greatest(s.total_seconds, 0) as total_seconds, greatest(s.streak_count, 0) as streak_count,
      public.v2_legacy_streak_day(s.streak_last_date::text) as last_day
    from public.user_stats s where s.user_id = p_user_id
  ),
  study_days as materialized (
    select d.study_day,
      sum(extract(epoch from upper(w.span) - lower(w.span))) as seconds,
      max(upper(w.span)) as last_study_at
    from public.v2_study_activity_days d
    cross join lateral unnest(d.active_windows) as w(span)
    where d.user_id = p_user_id
    group by d.study_day
  ),
  qualifying_days as (
    select d.study_day from study_days d where d.seconds >= 60
  ),
  streak_days(study_day) as (
    -- Start one day ahead and allow today to be empty so yesterday's streak stays active.
    select today + 1 from day_clock
    union all
    select s.study_day - 1
    from streak_days s cross join day_clock c
    where s.study_day = c.today + 1
      or exists (select 1 from qualifying_days d where d.study_day = s.study_day - 1)
      or exists (
        select 1 from public.v2_practice_attempts a
        where a.user_id = p_user_id
          and a.accepted_at >= ((s.study_day - 1)::timestamp at time zone 'UTC')
          and a.accepted_at < (s.study_day::timestamp at time zone 'UTC')
      )
      or exists (
        select 1 from legacy l
        where l.last_day <= c.today and l.streak_count > 0
          and (s.study_day - 1) <= l.last_day
          and l.last_day - (s.study_day - 1) < l.streak_count
      )
  ),
  current_streak as (
    select greatest(0, (select today from day_clock) - min(study_day)) +
      case when exists (select 1 from qualifying_days where study_day = c.today)
        or exists (
          select 1 from public.v2_practice_attempts a
          where a.user_id = p_user_id
            and a.accepted_at >= (c.today::timestamp at time zone 'UTC')
            and a.accepted_at < ((c.today + 1)::timestamp at time zone 'UTC')
        )
        or exists (select 1 from legacy where last_day = c.today and streak_count > 0)
      then 1 else 0 end as days
    from day_clock c cross join streak_days
    group by c.today
  )
  select coalesce((select total_seconds from legacy), 0)::bigint +
      coalesce((select floor(sum(seconds))::bigint from study_days), 0),
    (select days from current_streak),
    (select max(d.last_study_at) from study_days d)
$$;

create function public.v2_record_study_window(p_user_id uuid, p_start timestamptz, p_end timestamptz)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  received_at timestamptz := statement_timestamp();
  first_day date;
  last_day date;
  bounded_end timestamptz;
begin
  if not isfinite(p_start) or not isfinite(p_end) or p_start is null or p_end is null
    or p_start >= p_end or p_end - p_start > interval '25 seconds'
    or p_end < received_at - interval '60 seconds' or p_end > received_at + interval '5 seconds'
    or p_start >= received_at then
    return false;
  end if;

  bounded_end := least(p_end, received_at);
  first_day := (p_start at time zone 'UTC')::date;
  last_day := (bounded_end at time zone 'UTC')::date;

  insert into public.v2_study_activity_days as saved (user_id, study_day, active_windows)
  select p_user_id, day.study_day,
    tstzmultirange(tstzrange(greatest(p_start, day.study_day::timestamp at time zone 'UTC'),
      least(bounded_end, (day.study_day + 1)::timestamp at time zone 'UTC'), '[)'))
  from (values (first_day), (first_day + 1)) as day(study_day)
  where day.study_day <= last_day and (day.study_day::timestamp at time zone 'UTC') < bounded_end
  order by day.study_day -- same lock order for both sides of midnight
  on conflict (user_id, study_day) do update
    set active_windows = saved.active_windows + excluded.active_windows
    where not (saved.active_windows @> excluded.active_windows);
  return true;
end
$$;

revoke all on function public.v2_study_activity_summary(uuid) from public, anon, authenticated;
revoke all on function public.v2_record_study_window(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.v2_study_activity_summary(uuid) to service_role;
grant execute on function public.v2_record_study_window(uuid, timestamptz, timestamptz) to service_role;

-- The mixed rollout still receives legacy snapshots. A stale browser cannot
-- lower lifetime totals or roll back the last recorded legacy streak day.
create or replace function public.v2_keep_legacy_total_high_water()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  old_day date := public.v2_legacy_streak_day(old.streak_last_date::text);
  new_day date := public.v2_legacy_streak_day(new.streak_last_date::text);
begin
  if new.user_id is distinct from old.user_id then
    return new;
  end if;
  new.total_questions := greatest(old.total_questions, new.total_questions);
  new.total_seconds := greatest(old.total_seconds, new.total_seconds);
  if old_day is not null and new_day = old_day then
    new.streak_count := greatest(old.streak_count, new.streak_count);
  elsif old_day is not null and (new_day is null or new_day < old_day) then
    new.streak_last_date := old.streak_last_date;
    new.streak_count := old.streak_count;
  end if;
  return new;
end
$$;
