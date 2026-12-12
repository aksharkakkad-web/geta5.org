'use client'

import { v2Route } from '@/lib/v2/routes'
import Link from 'next/link'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { V2Loading } from '@/components/v2/V2Loading'
import { classroomError, classroomRequest, courseName, localDate } from '@/lib/v2/classroom-client'
import type { ClassroomOverview as ClassOverviewData, OverviewMcq, OverviewRelease, OverviewStudent } from '@/lib/v2/classroom-model'
import '@/app/v2/classroom/class-overview.css'

const reportHref = (id: string) => v2Route(`/v2/classroom?teacher=1&report=${encodeURIComponent(id)}`)
const periodHref = (id: string) => v2Route(`/v2/classroom?teacher=1&period=${encodeURIComponent(id)}`)
const plural = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`
const dayLabel = (instant: string) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(instant))

function percent(correct: number, total: number): string {
  return total ? `${Math.round(correct * 100 / total)}%` : '—'
}
const mcqPercent = (mcq: OverviewMcq) => percent(mcq.correct, mcq.answered)
const topicLabel = (topic: { topic: string; title: string | null }) => topic.title ? `${topic.topic} ${topic.title}` : `Topic ${topic.topic}`

// ── CSV export ────────────────────────────────────────────────────────────────

/** Quotes every cell and neutralises spreadsheet formulas in text cells. */
export function csvCell(cell: string | number): string {
  if (typeof cell === 'number') return String(cell)
  // Includes full-width variants, which some spreadsheets also evaluate.
  const safe = /^\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r\n]/.test(cell) ? "'" + cell : cell
  return '"' + safe.replace(/"/g, '""') + '"'
}

export function datedSlug(name: string, exportedAt: Date, fallback: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || fallback
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${slug}-${exportedAt.getFullYear()}-${pad(exportedAt.getMonth() + 1)}-${pad(exportedAt.getDate())}`
}

export function overviewFileName(data: ClassOverviewData, exportedAt: Date): string {
  const slug = data.class.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'class'
  const pad = (value: number) => String(value).padStart(2, '0')
  const date = `${exportedAt.getFullYear()}-${pad(exportedAt.getMonth() + 1)}-${pad(exportedAt.getDate())}`
  return `geta5-class-overview-${slug}-${date}.csv`
}

/** Summary-only export built from the same overview record the screen shows. */
export function overviewCsv(data: ClassOverviewData, exportedAt: Date): string {
  const titles = new Map(data.releases.map(release => [release.id, release.title]))
  const names = (ids: string[]) => ids.map(id => titles.get(id) ?? '').filter(Boolean).join('; ')
  const rows: (string | number)[][] = [
    ['Class', data.class.name], ['Course', courseName(data.class.course)],
    ['Figures as of (UTC)', new Date(data.generatedAt).toISOString()],
    ['Exported at (UTC)', exportedAt.toISOString()],
    ['Current students', data.class.studentCount],
    ['Scheduled assignments not yet open (excluded)', data.scheduled],
    ['Archived assignments (excluded)', data.archived],
    [],
    ['Summary', 'Assignments', 'Expected', 'Submitted', 'Missing', 'Submitted late'],
    ['Past due', data.due.releases, data.due.expected, data.due.submitted, data.due.missing, data.due.late],
    ['Open', data.open.releases, data.open.expected, data.open.submitted, '', data.open.late],
    [],
    ['First-attempt MCQ', 'Correct', 'Submitted answers', 'Accuracy'],
    ['All released work', data.mcq.correct, data.mcq.answered, mcqPercent(data.mcq)],
    [],
    ['Assignment', 'Released at (UTC)', 'Due at (UTC)', 'Status', 'Eligible', 'Submitted', 'Submitted late', 'Missing', 'MCQ questions', 'MCQ correct', 'MCQ submitted answers', 'MCQ accuracy'],
    ...data.releases.map(release => [
      release.title, new Date(release.releaseAt).toISOString(), new Date(release.dueAt).toISOString(),
      release.status === 'due' ? 'Past due' : 'Open', release.eligible, release.submitted, release.late, release.missing,
      release.mcqCount, release.mcq.correct, release.mcq.answered, mcqPercent(release.mcq),
    ]),
    [],
    ['Topic', 'Title', 'MCQ correct', 'MCQ submitted answers', 'Accuracy', 'Assignments'],
    ...data.weakestTopics.map(topic => [topic.topic, topic.title ?? '', topic.correct, topic.answered, percent(topic.correct, topic.answered), names(topic.releaseIds)]),
    [],
    ['Student', 'Enrolled', 'Due expected', 'Due submitted', 'Missing', 'Submitted late', 'Open expected', 'Open submitted', 'Open submitted late', 'MCQ correct', 'MCQ submitted answers', 'MCQ accuracy', 'Missing assignments'],
    ...data.students.map(student => [
      student.name, student.current ? 'Yes' : 'No', student.due.expected, student.due.submitted, student.due.missing, student.due.late,
      student.open.expected, student.open.submitted, student.open.late, student.mcq.correct, student.mcq.answered, mcqPercent(student.mcq), names(student.missingReleaseIds),
    ]),
  ]
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n')
}

function download(data: ClassOverviewData) {
  const exportedAt = new Date()
  const url = URL.createObjectURL(new Blob([overviewCsv(data, exportedAt)], { type: 'text/csv; charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = overviewFileName(data, exportedAt)
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ── Detail panels ─────────────────────────────────────────────────────────────

type Panel = 'submissions' | 'missing' | 'accuracy'

function ReleaseTable({ data }: { data: ClassOverviewData }) {
  if (!data.releases.length) return <p className="g5-muted">No assignments have opened yet.</p>
  return <div className="v2-teacher-table-wrap" role="region" aria-label="Released assignments table" tabIndex={0}>
    <table className="v2-teacher-table v2-overview-table v2-overview-release-table">
      <thead><tr>
        <th scope="col">Assignment</th><th scope="col">Due date</th><th scope="col">Status</th>
        <th scope="col">Submitted</th><th scope="col">MCQ accuracy</th>
      </tr></thead>
      <tbody>{data.releases.map(release => <ReleaseRow key={release.id} release={release} />)}</tbody>
    </table>
  </div>
}

function ReleaseRow({ release }: { release: OverviewRelease }) {
  const status = release.status === 'due' ? 'Past due' : 'Open'
  return <tr data-release={release.id}>
    <td className="v2-overview-primary">
      <Link className="v2-teacher-title-link" href={reportHref(release.id)} aria-label={`Open results for ${release.title}`}>{release.title}</Link>
      <span className="g5-caption g5-muted">{plural(release.questionCount, 'question')}</span>
    </td>
    <td className="v2-teacher-numeric"><span className="v2-teacher-mobile-label" aria-hidden="true">Due date</span>
      <time dateTime={new Date(release.dueAt).toISOString()}>{dayLabel(release.dueAt)}</time>
    </td>
    <td><span className="v2-teacher-mobile-label" aria-hidden="true">Status</span>
      <span className="v2-teacher-status" data-status={status}>{status}</span>
    </td>
    <td className="v2-teacher-numeric"><span className="v2-teacher-mobile-label" aria-hidden="true">Submitted</span>
      <span>{release.submitted} / {release.eligible}</span>
      {release.late > 0 && <span className="g5-caption g5-muted">incl. {release.late} late</span>}
    </td>
    <td className="v2-teacher-numeric"><span className="v2-teacher-mobile-label" aria-hidden="true">MCQ accuracy</span>
      {release.mcqCount
        ? <><span>{mcqPercent(release.mcq)}</span>{release.mcq.answered > 0 && <span className="g5-caption g5-muted">{release.mcq.correct} of {release.mcq.answered}</span>}</>
        : <span className="g5-muted">No MCQs</span>}
    </td>
  </tr>
}

function MissingList({ data }: { data: ClassOverviewData }) {
  if (!data.due.releases) return <p className="g5-muted">Nothing is past due yet. Missing work appears after a deadline passes.</p>
  if (!data.missingByStudent.length) return <p className="g5-muted">No missing work. Every past-due assignment has been submitted.</p>
  const current = new Map(data.students.map(student => [student.id, student.current]))
  return <ul className="v2-overview-missing">
    {data.missingByStudent.map(group => <li key={group.studentId}>
      <div className="v2-overview-missing-name">
        <strong>{group.name}</strong>
        <span className="g5-caption g5-muted">{plural(group.releases.length, 'missing assignment')}{current.get(group.studentId) === false ? ' · No longer enrolled' : ''}</span>
      </div>
      <ul className="v2-overview-links">
        {group.releases.map(release => <li key={release.id}>
          <Link href={reportHref(release.id)}>{release.title}</Link>
          <span className="g5-caption g5-muted"> · Due {dayLabel(release.dueAt)}</span>
        </li>)}
      </ul>
    </li>)}
  </ul>
}

function TopicTable({ data }: { data: ClassOverviewData }) {
  if (!data.weakestTopics.length) return <p className="g5-muted">No submitted multiple-choice answers yet.</p>
  const titles = new Map(data.releases.map(release => [release.id, release.title]))
  return <>
    <p className="g5-caption g5-muted">Lowest accuracy first. Each figure counts submitted first-attempt answers.</p>
    <div className="v2-teacher-table-wrap" role="region" aria-label="Topic accuracy table" tabIndex={0}>
      <table className="v2-teacher-table v2-overview-table v2-overview-topic-table">
        <thead><tr><th scope="col">Topic</th><th scope="col">Accuracy</th><th scope="col">Answers</th><th scope="col">Assignments</th></tr></thead>
        <tbody>{data.weakestTopics.map(topic => <tr key={topic.topic}>
          <td className="v2-overview-primary"><strong>{topicLabel(topic)}</strong></td>
          <td className="v2-teacher-numeric"><span className="v2-teacher-mobile-label" aria-hidden="true">Accuracy</span>{percent(topic.correct, topic.answered)}</td>
          <td className="v2-teacher-numeric"><span className="v2-teacher-mobile-label" aria-hidden="true">Answers</span>{topic.correct} of {topic.answered} correct</td>
          <td><span className="v2-teacher-mobile-label" aria-hidden="true">Assignments</span>
            <ul className="v2-overview-links">{topic.releaseIds.map(id => <li key={id}><Link href={reportHref(id)}>{titles.get(id)}</Link></li>)}</ul>
          </td>
        </tr>)}</tbody>
      </table>
    </div>
  </>
}

// ── Students ──────────────────────────────────────────────────────────────────

function StudentWorkLinks({ student, titles }: { student: OverviewStudent; titles: Map<string, string> }) {
  const groups = [['Missing', student.missingReleaseIds], ['Submitted late', student.lateReleaseIds]] as const
  if (!student.missingReleaseIds.length && !student.lateReleaseIds.length) return <span className="g5-muted">—</span>
  const summary = [
    student.missingReleaseIds.length && `${student.missingReleaseIds.length} missing`,
    student.lateReleaseIds.length && `${student.lateReleaseIds.length} late`,
  ].filter(Boolean).join(', ')
  return <details className="v2-overview-student-work">
    <summary>{summary}</summary>
    {groups.filter(([, ids]) => ids.length).map(([label, ids]) => <div key={label}>
      <span className="g5-caption g5-muted">{label}</span>
      <ul className="v2-overview-links">{ids.map(id => <li key={id}><Link href={reportHref(id)}>{titles.get(id)}</Link></li>)}</ul>
    </div>)}
  </details>
}

function StudentSummary({ data }: { data: ClassOverviewData }) {
  const [query, setQuery] = useState('')
  const titles = useMemo(() => new Map(data.releases.map(release => [release.id, release.title])), [data.releases])
  const sorted = useMemo(() => [...data.students].sort((a, b) =>
    Number(b.current) - Number(a.current) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)), [data.students])
  const needle = query.trim().toLowerCase()
  const visible = needle ? sorted.filter(student => student.name.toLowerCase().includes(needle)) : sorted

  return <section className="v2-overview-students" aria-labelledby="v2-overview-students-title">
    <div className="v2-teacher-toolbar v2-overview-toolbar">
      <h2 id="v2-overview-students-title">Students</h2>
      {data.students.length > 0 && <label className="v2-teacher-search"><span className="v2-classroom-sr">Search students</span>
        <input className="g5-input" type="search" placeholder="Search students" value={query} onChange={event => setQuery(event.target.value)} />
      </label>}
    </div>
    {!data.students.length
      ? <p className="g5-muted v2-teacher-empty">No students have joined this class yet.</p>
      : !visible.length ? <p className="g5-muted v2-teacher-empty">No students match this search.</p>
      : <div className="v2-teacher-table-wrap" role="region" aria-label="Student summary table" tabIndex={0}>
        <table className="v2-teacher-table v2-overview-table v2-overview-student-table">
          <thead><tr>
            <th scope="col">Student</th><th scope="col">Due work</th><th scope="col">Open work</th>
            <th scope="col">MCQ accuracy</th><th scope="col">Assignments</th>
          </tr></thead>
          <tbody>{visible.map(student => <tr key={student.id} data-student={student.id}>
            <td className="v2-overview-primary"><strong>{student.name}</strong>
              {!student.current && <span className="g5-caption g5-muted">No longer enrolled</span>}
            </td>
            <td className="v2-teacher-numeric"><span className="v2-teacher-mobile-label" aria-hidden="true">Due work</span>
              {student.due.expected
                ? <><span>{student.due.submitted} / {student.due.expected}</span>
                  {student.due.missing > 0 && <span className="g5-caption v2-teacher-missing">{student.due.missing} missing</span>}</>
                : <span className="g5-muted">—</span>}
            </td>
            <td className="v2-teacher-numeric"><span className="v2-teacher-mobile-label" aria-hidden="true">Open work</span>
              {student.open.expected ? <span>{student.open.submitted} / {student.open.expected}</span> : <span className="g5-muted">—</span>}
            </td>
            <td className="v2-teacher-numeric"><span className="v2-teacher-mobile-label" aria-hidden="true">MCQ accuracy</span>
              <span>{mcqPercent(student.mcq)}</span>
              {student.mcq.answered > 0 && <span className="g5-caption g5-muted">{student.mcq.correct} of {student.mcq.answered}</span>}
            </td>
            <td><span className="v2-teacher-mobile-label" aria-hidden="true">Assignments</span>
              <StudentWorkLinks student={student} titles={titles} />
            </td>
          </tr>)}</tbody>
        </table>
      </div>}
    {data.students.length > 0 && <p className="g5-caption g5-muted" role="status">
      {needle ? `${plural(visible.length, 'student')} of ${data.students.length}` : plural(data.students.length, 'student')}
    </p>}
  </section>
}

// ── Overview ──────────────────────────────────────────────────────────────────

export default function ClassroomOverview({ classId, backHref, backLabel = 'All classes', embedded = false }: {
  classId: string
  /** Optional link back to the all-classes index. */
  backHref?: string
  backLabel?: string
  embedded?: boolean
}) {
  const [data, setData] = useState<ClassOverviewData | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [panel, setPanel] = useState<Panel | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const panelId = useId()
  const loaded = !!data

  useEffect(() => {
    let ignore = false
    setData(null)
    setError('')
    setPanel(null)
    classroomRequest<ClassOverviewData>(`?view=overview&id=${encodeURIComponent(classId)}`)
      .then(result => { if (!ignore) setData(result) })
      .catch(cause => { if (!ignore) setError(classroomError(cause)) })
    return () => { ignore = true }
  }, [classId, attempt])

  useEffect(() => { if (loaded) title.current?.focus({ preventScroll: true }) }, [loaded])

  const back = backHref ? <Link className="g5-button g5-button--quiet v2-teacher-back" href={backHref}>← {backLabel}</Link> : null

  if (!data) return <section className="v2-overview" aria-label="Class overview">
    {back}
    {error ? <>
      <p role="alert">{error}</p>
      <button className="g5-button" type="button" onClick={() => { setError(''); setAttempt(value => value + 1) }}>Try again</button>
    </> : embedded ? <p className="v2-teacher-dashboard-loading" role="status">Loading class progress…</p>
      : <V2Loading message="Loading class overview…" />}
  </section>

  const { due, mcq } = data
  const duePercent = due.expected ? Math.round(due.submitted * 100 / due.expected) : null
  const figures: { id: Panel; name: string; value: string; caption: string; tone?: 'missing' }[] = [
    {
      id: 'submissions', name: 'Due work submitted',
      value: due.expected ? `${due.submitted} / ${due.expected}` : '—',
      caption: due.releases
        ? `${duePercent}% across ${plural(due.releases, 'past-due assignment')}${due.late ? `, ${due.late} late` : ''}`
        : 'Nothing past due yet',
    },
    {
      id: 'missing', name: 'Missing',
      value: due.releases ? String(due.missing) : '—',
      caption: !due.releases ? 'Nothing past due yet'
        : due.missing ? `Across ${plural(data.missingByStudent.length, 'student')}` : 'No missing work',
      tone: due.missing ? 'missing' : undefined,
    },
    {
      id: 'accuracy', name: 'First-attempt MCQ accuracy',
      value: mcqPercent(mcq),
      caption: mcq.answered ? `${mcq.correct} of ${mcq.answered} submitted answers correct` : 'No submitted MCQ answers yet',
    },
  ]
  const panelTitles: Record<Panel, string> = {
    submissions: 'Released assignments', missing: 'Missing work by student', accuracy: 'MCQ accuracy by topic',
  }

  return <section className="v2-overview" aria-labelledby="v2-overview-title">
    {back}
    <header className="v2-teacher-result-heading">
      <div>
        {embedded ? <h2 className="g5-title" id="v2-overview-title" ref={title} tabIndex={-1}>Class progress</h2> : <>
          <p className="g5-caption g5-muted">{courseName(data.class.course)}</p>
          <h1 className="g5-title" id="v2-overview-title" ref={title} tabIndex={-1}>{data.class.name}</h1>
        </>}
        <p className="g5-caption g5-muted v2-teacher-meta">
          <span>{plural(data.class.studentCount, 'student')}</span>
          <span>As of {localDate(data.generatedAt)}</span>
          {data.open.releases > 0 && <span>{plural(data.open.releases, 'open assignment')} not yet counted as due</span>}
          {data.scheduled > 0 && <span>{data.scheduled} scheduled not yet open</span>}
          {data.archived > 0 && <span>{data.archived} archived not counted</span>}
        </p>
      </div>
      <div className="v2-actions">
        {!embedded && <Link className="g5-button" href={periodHref(data.class.id)}>View assignments</Link>}
        <button className="g5-button" type="button" onClick={() => download(data)}>Export CSV</button>
      </div>
    </header>

    <section className="v2-overview-figures" aria-label="Class summary">
      {figures.map(figure => <button key={figure.id} type="button" className="v2-overview-figure"
        aria-expanded={panel === figure.id} aria-controls={panelId}
        onClick={() => setPanel(current => current === figure.id ? null : figure.id)}>
        <span className="g5-caption v2-teacher-metric-name">{figure.name}</span>
        <strong className="v2-teacher-metric-value" data-tone={figure.tone}>{figure.value}</strong>
        <span className="g5-caption g5-muted">{figure.caption}</span>
        <span className="g5-caption v2-overview-figure-hint" aria-hidden="true">{panel === figure.id ? 'Hide details' : 'Show details'}</span>
      </button>)}
    </section>

    <div id={panelId} className="v2-overview-panel" role="region" aria-label={panel ? panelTitles[panel] : 'Summary details'} hidden={!panel}>
      {panel && <>
        <h2>{panelTitles[panel]}</h2>
        {panel === 'submissions' && <ReleaseTable data={data} />}
        {panel === 'missing' && <MissingList data={data} />}
        {panel === 'accuracy' && <TopicTable data={data} />}
      </>}
    </div>

    {!data.releases.length && <p className="g5-muted v2-teacher-empty">No assignments have opened for this class yet. Figures appear once the first assignment is released.</p>}

    <StudentSummary key={data.class.id} data={data} />
  </section>
}
