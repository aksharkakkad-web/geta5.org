-- V2 class overview. Apply after 20261119150000_v2_classroom.sql.
-- Additive and read-only: v2_classroom_request and its snapshot are unchanged.
--
-- One teacher-owned class at a time. Aggregates only released work, using the
-- frozen roster eligibility rows (v2_classroom_work) and submitted receipts.
-- Drafts, answers, answer keys and private practice attempts never leave this
-- function. Existing indexes cover every access path:
--   releases by class (v2_classroom_release_by_class), work by release (PK),
--   memberships by class (PK).
--
-- Numeric definitions (Stage 3 of the V2 site-integration plan):
--   expected  = eligibility rows for released work whose deadline has passed
--   submitted = those rows with a receipt; a late receipt still counts
--   missing   = expected - submitted (past-due work without a receipt)
--   late      = receipt received after the deadline it was submitted against
--               (receipt_due_at, else the current due time), matching reports
--   MCQ       = correct first (and only) submitted MCQ responses over submitted
--               MCQ responses, across every released receipt including open work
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
      where r.class_id = v_class.id and a.teacher_id = p_actor and r.release_at <= v_now
    ),
    work as (
      select w.release_id, w.student_id, w.received_at, x.is_due, x.due_at, x.questions, w.graded, w.answers,
        w.received_at is not null and w.received_at > coalesce(w.receipt_due_at, x.due_at) as is_late
      from public.v2_classroom_work w
      join released x on x.id = w.release_id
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
      select m.student_id, m.display_name, m.joined_at
      from public.v2_classroom_memberships m where m.class_id = v_class.id
      union all
      select distinct k.student_id, null::text, null::timestamptz
      from work k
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
        where r.class_id = v_class.id and a.teacher_id = p_actor and r.release_at > v_now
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
          'id', p.student_id, 'name', p.display_name, 'joinedAt', p.joined_at,
          'dueExpected', coalesce(t.due_expected, 0), 'dueSubmitted', coalesce(t.due_submitted, 0),
          'dueLate', coalesce(t.due_late, 0),
          'openExpected', coalesce(t.open_expected, 0), 'openSubmitted', coalesce(t.open_submitted, 0), 'openLate', coalesce(t.open_late, 0),
          'mcqCorrect', coalesce(s.correct, 0), 'mcqAnswered', coalesce(s.answered, 0),
          'missingReleaseIds', coalesce(t.missing_ids, '[]'::jsonb),
          'lateReleaseIds', coalesce(t.late_ids, '[]'::jsonb)
        ) order by p.display_name nulls last, p.student_id)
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
