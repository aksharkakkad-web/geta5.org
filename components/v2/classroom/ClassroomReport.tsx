'use client'

import Link from 'next/link'
import { v2Route } from '@/lib/v2/routes'
import { useEffect, useMemo, useRef, useState } from 'react'
import { V2Loading } from '@/components/v2/V2Loading'
import { classroomError, classroomRequest, courseName, localDate } from '@/lib/v2/classroom-client'
import { csvCell, datedSlug } from './ClassroomOverview'
import type { Answers, TeacherRelease, WrittenAnswer, classroomReport } from '@/lib/v2/classroom-model'
import { ClassroomChoiceContent, ClassroomMathContext, ClassroomMathText } from './ClassroomMath'
import ClassroomDocuments from './ClassroomDocuments'
import ClassroomPassage from './ClassroomPassage'
import ClassroomQuestionSource from './ClassroomQuestionSource'
import StimulusTable from '@/components/v2/study/StimulusTable'
import StimulusImage from '@/components/v2/study/StimulusImage'
import { submissionLabels, submissionState } from './teacher-list'

type Report = ReturnType<typeof classroomReport> & {
  title: string
  releaseAt: string
  dueAt: string
  className: string
  archivedAt?: string | null
  roster: {
    id: string
    name: string
    /** False once the student was removed from the class; their receipt stays. */
    current?: boolean
    removedAt?: string | null
    eligibleAt: string
    receivedAt: string | null
    receiptDueAt: string | null
    correct: number | null
    answered: number
    started: boolean
    reviewedShortParts: string[]
    graded: Record<string, boolean>
    answers: Answers
  }[]
}

function percentage(numerator: number, denominator: number) {
  return denominator ? `${Math.round(numerator * 100 / denominator)}%` : '—'
}

function exportSummary(report: Report) {
  const rows: (string | number)[][] = [
    ['Assignment', report.title], ['Class', report.className],
    ['Released at (UTC)', new Date(report.releaseAt).toISOString()],
    ['Due at (UTC)', new Date(report.dueAt).toISOString()],
    ['Exported at (UTC)', new Date().toISOString()],
    ['Eligible students', report.eligible], ['Submitted', report.submitted],
    ['In progress', report.inProgress], ['Not started', report.pending],
    ['Included students no longer enrolled', report.roster.filter(person => person.current === false).length],
    ['Archived at (UTC)', report.archivedAt ? new Date(report.archivedAt).toISOString() : ''],
    [],
    ['Activity', 'Question', 'Topic', 'Correct first responses', 'Submitted responses'],
    ...report.questions.map((question, index) => ['MCQ', index + 1, question.topic, question.correct, question.answered]),
    ...report.vocab.map((question, index) => ['Vocab', index + 1, question.topic, question.correct, question.answered]),
  ]
  const csv = rows.map(row => row.map(cell => csvCell(cell)).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv; charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `geta5-assignment-${datedSlug(`${report.title} ${report.className}`, new Date(), 'assignment')}.csv`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

type StudentFilter = 'all' | 'submitted' | 'missing' | 'review'

function workload(report: Report) {
  const parts = [
    [report.questions.length, 'multiple-choice question'],
    [report.vocab.length, 'Vocab term'],
    [report.writing.length, 'written response'],
  ] as const
  return parts.filter(([count]) => count > 0).map(([count, label]) => `${count} ${label}${count === 1 ? '' : 's'}`).join(', ')
}

const dueDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const dueTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

/**
 * Archive hides this period's release from students and active teacher views. Results stay
 * here. Both directions are idempotent on the server, so Try again is safe after a lost response.
 */
function ArchiveControl({ id, className, archivedAt, onChanged }: {
  id: string
  className: string
  archivedAt: string | null
  onChanged: (archivedAt: string | null) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const opener = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const restore = useRef<HTMLButtonElement>(null)
  // The pressed control unmounts after each step; move focus to its replacement.
  const focusNext = useRef<'opener' | 'cancel' | 'restore' | ''>('')

  useEffect(() => {
    const target = { opener, cancel, restore }[focusNext.current || 'opener']
    if (focusNext.current) target.current?.focus()
    focusNext.current = ''
  })

  async function run(action: 'archive-release' | 'restore-release') {
    if (pending) return
    setPending(true)
    setError('')
    try {
      const result = await classroomRequest<{ archivedAt: string | null }>('', { action, releaseId: id })
      setConfirming(false)
      focusNext.current = action === 'archive-release' ? 'restore' : 'opener'
      onChanged(result.archivedAt ?? null)
    } catch (cause) {
      setError(classroomError(cause))
    } finally {
      setPending(false)
    }
  }

  const alert = error && <p className="v2-classroom-alert g5-caption" role="alert">{error}</p>
  if (archivedAt) return <div className="v2-teacher-archive">
    <button ref={restore} className="g5-button" type="button" disabled={pending} onClick={() => void run('restore-release')}>
      {pending ? 'Restoring…' : error ? 'Try again' : 'Restore assignment'}</button>
    {alert}
  </div>
  if (!confirming) return <button ref={opener} className="g5-button g5-button--quiet" type="button"
    onClick={() => { focusNext.current = 'cancel'; setConfirming(true); setError('') }}>Archive</button>
  return <div className="v2-teacher-archive v2-teacher-archive-confirm" role="group" aria-label="Confirm archive">
    <p className="g5-caption">Archive this assignment for {className}? It leaves To do and the assignment list for students who haven’t submitted, and they can’t open, save or submit it. Students who submitted keep it in their Completed list. Grades and these results stay available under Archived.</p>
    <div className="v2-teacher-code-actions">
      <button ref={cancel} className="g5-button" type="button" disabled={pending}
        onClick={() => { focusNext.current = 'opener'; setConfirming(false); setError('') }}>Cancel</button>
      <button className="g5-button g5-button--danger" type="button" disabled={pending} onClick={() => void run('archive-release')}>
        {pending ? 'Archiving…' : error ? 'Try again' : 'Archive assignment'}</button>
    </div>
    {alert}
  </div>
}

export default function ClassroomReport({ id, release, backHref = v2Route('/v2/classroom?teacher=1'), onArchiveChange }: {
  id: string
  release?: TeacherRelease
  backHref?: string
  onArchiveChange?: () => void
}) {
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState('')
  const [request, setRequest] = useState(0)
  const [now] = useState(() => Date.now())
  const [tab, setTab] = useState<'students' | 'questions'>('students')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<StudentFilter>('all')
  const [activeQuestion, setActiveQuestion] = useState('')
  const [activeStudent, setActiveStudent] = useState('')
  const [reviewing, setReviewing] = useState('')
  const [reviewError, setReviewError] = useState('')
  const [archiveStatus, setArchiveStatus] = useState('')
  const title = useRef<HTMLHeadingElement>(null)
  const loaded = !!report

  useEffect(() => {
    let ignore = false
    classroomRequest<Report>(`?view=report&id=${encodeURIComponent(id)}`).then(data => {
      if (ignore) return
      setReport(data)
      const leastAccurate = [...data.questions].filter(question => question.answered)
        .sort((a, b) => a.correct / a.answered - b.correct / b.answered)[0]
      setActiveQuestion(leastAccurate?.id || data.questions[0]?.id)
    }).catch(cause => { if (!ignore) setError(classroomError(cause)) })
    return () => { ignore = true }
  }, [id, request])

  useEffect(() => { if (loaded) title.current?.focus({ preventScroll: true }) }, [loaded])

  const topicRows = useMemo(() => {
    const totals = new Map<string, { answered: number; correct: number }>()
    for (const question of [...(report?.questions || []), ...(report?.vocab || [])]) {
      const row = totals.get(question.topic) || { answered: 0, correct: 0 }
      row.answered += question.answered
      row.correct += question.correct
      totals.set(question.topic, row)
    }
    return [...totals]
  }, [report])

  const back = <Link className="g5-button g5-button--quiet v2-teacher-back" href={backHref}>← All assignments</Link>

  if (!report) return <section className="v2-teacher-results">
    {back}
    {error ? <>
      <p role="alert">{error}</p>
      <button className="g5-button" type="button" onClick={() => { setError(''); setRequest(value => value + 1) }}>Try again</button>
    </> : <V2Loading message="Loading results…" />}
  </section>

  const questions = report.questions
  const question = questions.find(item => item.id === activeQuestion)
  const student = report.roster.find(person => person.id === activeStudent)
  const pastDue = Date.parse(report.dueAt) < now
  const states = new Map(report.roster.map(person => [person.id, submissionState(person, report.dueAt, now)]))
  const notSubmitted = report.roster.filter(person => !person.receivedAt).length
  const late = report.roster.filter(person => states.get(person.id) === 'late').length
  function needsReview(person: Report['roster'][number]) {
    if (!person.receivedAt) return false
    return report!.writing.some(item => item.parts.some(part => {
      const text = (person.answers[item.id] as WrittenAnswer | undefined)?.[part.id]
      return !!text && part.reviewIfShort && text.trim().split(/\s+/).length <= 2
        && !person.reviewedShortParts.includes(item.id + ':' + part.id)
    }))
  }
  const reviewCount = report.roster.filter(needsReview).length
  const roster = report.roster.filter(person =>
    person.name.toLowerCase().includes(query.trim().toLowerCase()) &&
    (filter === 'all' || (filter === 'review' ? needsReview(person) : filter === 'submitted' ? !!person.receivedAt : !person.receivedAt)))

  async function reviewFlag(studentId: string, questionId: string, partId: string) {
    const key = questionId + ':' + partId
    setReviewing(key)
    setReviewError('')
    try {
      await classroomRequest('', { action: 'review-flag', releaseId: id, studentId, questionId, partId })
      setReport(previous => previous && {
        ...previous,
        roster: previous.roster.map(person => person.id === studentId
          ? { ...person, reviewedShortParts: [...new Set([...person.reviewedShortParts, key])] }
          : person),
      })
    } catch (cause) {
      setReviewError(classroomError(cause))
    } finally {
      setReviewing('')
    }
  }

  const scoredQuestions = [...questions, ...report.vocab]
  const mcqAnswered = questions.reduce((total, item) => total + item.answered, 0)
  const mcqCorrect = questions.reduce((total, item) => total + item.correct, 0)
  const vocabAnswered = report.vocab.reduce((total, item) => total + item.answered, 0)
  const vocabCorrect = report.vocab.reduce((total, item) => total + item.correct, 0)
  const studentFilters: [StudentFilter, string][] = [['all', 'All students']]
  if (report.submitted) studentFilters.push(['submitted', `Submitted (${report.submitted})`])
  if (notSubmitted) studentFilters.push(['missing', `${pastDue ? 'Missing' : 'Not submitted'} (${notSubmitted})`])
  if (reviewCount) studentFilters.push(['review', `Needs review (${reviewCount})`])
  const due = new Date(report.dueAt)
  const load = workload(report)
  const archivedAt = report.archivedAt ?? null
  const removed = report.roster.filter(person => person.current === false).length

  return <section className="v2-teacher-results" aria-labelledby="v2-teacher-result-title">
    {back}
    <header className="v2-teacher-result-heading">
      <div>
        <p className="g5-caption g5-muted v2-teacher-meta">
          {release && <span>{courseName(release.course)}</span>}
          <span>{report.className}</span>
        </p>
        <h1 className="g5-title" id="v2-teacher-result-title" ref={title} tabIndex={-1}>{report.title}</h1>
        <p className="g5-caption g5-muted v2-teacher-meta">
          <span>Due {dueDay.format(due)} at {dueTime.format(due)}</span>
          {load && <span>{load}</span>}
          {archivedAt && <span className="v2-teacher-status" data-status="Archived">Archived {localDate(archivedAt)}</span>}
        </p>
      </div>
      <div className="v2-actions">
        {!archivedAt && <Link className="g5-button" scroll={false} href={v2Route(`/v2/classroom?teacher=1&edit=${encodeURIComponent(id)}`)}>Edit assignment</Link>}
        <button className="g5-button" type="button" onClick={() => exportSummary(report)}>Export summary</button>
        <ArchiveControl id={id} className={report.className} archivedAt={archivedAt} onChanged={value => {
          setReport(previous => previous && { ...previous, archivedAt: value })
          setArchiveStatus(value
            ? 'Assignment archived. It’s out of To do and closed to new work. Students who submitted keep it in Completed. Find it under Archived in the assignment list.'
            : 'Assignment restored. Current students who haven’t submitted can open and submit it again.')
          onArchiveChange?.()
        }} />
      </div>
    </header>
    <p className="g5-caption g5-muted" role="status">{archiveStatus}</p>
    {archivedAt && !archiveStatus && <p className="g5-caption g5-muted">Archived. It isn’t in To do, and students who haven’t submitted can’t open, save or submit it. Students who submitted still see it in Completed. Results stay here.</p>}

    <section className="v2-teacher-metrics" aria-label="Assignment metrics">
      <div>
        <span className="g5-caption v2-teacher-metric-name">Submitted</span>
        <strong className="v2-teacher-metric-value">{report.submitted} / {report.eligible}</strong>
        <span className="g5-caption g5-muted">
          {pastDue
            ? <span className={notSubmitted ? 'v2-teacher-missing' : undefined}>{notSubmitted} missing</span>
            : <span>{notSubmitted} awaiting submission{report.inProgress ? `, ${report.inProgress} in progress` : ''}</span>}
          {late > 0 && `, ${late} submitted late`}
          {removed > 0 && `, ${removed} no longer enrolled`}
        </span>
      </div>
      <div>
        <span className="g5-caption v2-teacher-metric-name">MCQ accuracy</span>
        <strong className="v2-teacher-metric-value">{percentage(mcqCorrect, mcqAnswered)}</strong>
        <span className="g5-caption g5-muted">{!questions.length ? 'No multiple-choice questions'
          : mcqAnswered ? `${mcqCorrect} of ${mcqAnswered} submitted answers correct` : 'No submissions yet'}</span>
      </div>
      {!!report.vocab.length && <div>
        <span className="g5-caption v2-teacher-metric-name">Vocab accuracy</span>
        <strong className="v2-teacher-metric-value">{percentage(vocabCorrect, vocabAnswered)}</strong>
        <span className="g5-caption g5-muted">{vocabAnswered ? `${vocabCorrect} of ${vocabAnswered} submitted terms correct` : 'No submissions yet'}</span>
      </div>}
    </section>

    <div className="v2-teacher-tabs v2-teacher-result-tabs" role="group" aria-label="Assignment results">
      <button className="g5-button" type="button" aria-pressed={tab === 'students'} onClick={() => setTab('students')}>Students</button>
      <button className="g5-button" type="button" aria-pressed={tab === 'questions'} onClick={() => setTab('questions')}>Questions</button>
    </div>

    {tab === 'students' ? <>
      <div className="v2-teacher-student-tools">
        {studentFilters.length > 1 && <div className="v2-teacher-student-filters" role="group" aria-label="Filter student submissions">
          {studentFilters.map(([value, label]) => <button key={value} className="g5-button" type="button" aria-pressed={filter === value}
            onClick={() => setFilter(value)}>{label}</button>)}
        </div>}
        {report.roster.length > 0 && <label className="v2-teacher-search"><span className="v2-classroom-sr">Search students</span>
          <input className="g5-input" type="search" placeholder="Search students" value={query} onChange={event => setQuery(event.target.value)} />
        </label>}
      </div>
      {!roster.length ? <p className="g5-muted v2-teacher-empty">{report.roster.length ? 'No students match this view.' : 'No students are assigned yet.'}</p>
        : <div className="v2-teacher-table-wrap" role="region" aria-label="Student results" tabIndex={0}><table className="v2-teacher-table">
          <thead><tr><th scope="col">Student</th><th scope="col">Submission</th><th scope="col">Auto-scored</th><th scope="col"><span className="v2-classroom-sr">View submission</span></th></tr></thead>
          <tbody>{roster.map(person => {
            const state = states.get(person.id)!
            return <tr key={person.id}>
              <th scope="row">{person.name}{person.current === false && <span className="v2-classroom-tag">Removed</span>}</th>
              <td><span className={state === 'missing' ? 'v2-teacher-missing' : undefined}>{submissionLabels[state]}</span>
                {needsReview(person) && <span className="v2-classroom-tag">Needs review</span>}</td>
              <td className="v2-teacher-numeric">{person.correct === null || !scoredQuestions.length ? '—' : `${person.correct} of ${scoredQuestions.length} correct`}</td>
              <td>{person.receivedAt && <button className="g5-button" type="button" aria-expanded={activeStudent === person.id}
                onClick={() => setActiveStudent(activeStudent === person.id ? '' : person.id)}>Review</button>}</td>
            </tr>
          })}</tbody>
        </table></div>}
      {student?.receivedAt && <section className="v2-teacher-submission" aria-label={`Submission by ${student.name}`}>
        <div className="v2-classroom-heading"><div><h2>{student.name}</h2><p>Received {localDate(student.receivedAt)}</p></div><button className="g5-button" type="button" onClick={() => setActiveStudent('')}>Close</button></div>
        {!!questions.length && <ol>{questions.map(item => <li key={item.id}>
          <strong>{item.prompt}</strong>
          <p>Selected: {item.options.find(choice => choice.id === student.answers[item.id])?.text || 'No answer'}</p>
        </li>)}</ol>}
        {!!report.vocab.length && <><h3>Vocab responses</h3><ol>{report.vocab.map(item => <li key={item.id}>
          <strong>{item.prompt}</strong>
          <p>Response: {String(student.answers[item.id] || 'No answer')}</p>
          <p>Expected term: {item.correctTerm} · {student.graded[item.id] ? 'Correct' : 'Incorrect'}</p>
        </li>)}</ol></>}
        {!!report.writing.length && <h3>Written responses</h3>}
        {reviewError && <p role="alert" className="v2-classroom-alert">{reviewError}</p>}
        {report.writing.map(item => <div key={item.id}>
          <h3><ClassroomMathText text={item.mathPractice?.blocks ? 'Solve the problem' : item.prompt} calc={release?.course === 'calc-ab'} /></h3>
          <ClassroomMathContext practice={item.mathPractice} />
          {item.passage
            ? <div className="v2-classroom-stimulus"><ClassroomPassage passage={item.passage} /></div>
            : item.stimulus && <p className="v2-classroom-stimulus">{item.stimulus}</p>}
          <ClassroomQuestionSource source={item.source} />
          <ClassroomDocuments documents={item.documents} />
          {item.parts.map(part => {
            const text = (student.answers[item.id] as WrittenAnswer | undefined)?.[part.id]
            const words = text?.trim().split(/\s+/).length || 0
            const key = item.id + ':' + part.id
            const reviewed = student.reviewedShortParts.includes(key)
            const short = !!words && words <= 2 && part.reviewIfShort
            return <div key={part.id} className="v2-classroom-written-part">
              <strong>{item.activity === 'saq' ? part.id.toUpperCase() + '. ' : ''}<ClassroomMathText text={part.prompt} calc={release?.course === 'calc-ab'} /></strong>
              <p>{text || 'No answer'}</p>
              {short && <div className="v2-actions">
                <span className="v2-classroom-tag">{reviewed ? 'Reviewed' : `Very short response · ${words} ${words === 1 ? 'word' : 'words'}`}</span>
                {!reviewed && <button type="button" className="g5-button" disabled={!!reviewing} onClick={() => void reviewFlag(student.id, item.id, part.id)}>Mark reviewed</button>}
              </div>}
            </div>
          })}
        </div>)}
      </section>}
    </> : <>
      <section className="v2-classroom-columns">
        <article>
          <h2>MCQ breakdown</h2>
          <p className="g5-muted">{!questions.length ? 'This assignment has no multiple-choice questions.'
            : report.submitted ? 'Select a question to see answer choices.' : 'Question results will appear after the first submission.'}</p>
          <div className="v2-classroom-plot">
            {questions.map((item, index) => <button className="v2-classroom-bar" key={item.id} type="button"
              aria-pressed={activeQuestion === item.id} onClick={() => setActiveQuestion(item.id)}>
              <span>Q{index + 1}</span><progress aria-label={`Question ${index + 1} accuracy`} max={item.answered || 1} value={item.correct} />
              <span>{percentage(item.correct, item.answered)}</span>
            </button>)}
          </div>
        </article>
        <article>
          <h2>Topic breakdown</h2>
          <p className="g5-muted">Accuracy on submitted questions in this assignment.</p>
          {topicRows.map(([topic, totals]) => <div className="v2-classroom-row" key={topic}><strong>Topic {topic}</strong><span>{totals.correct} of {totals.answered} correct</span></div>)}
        </article>
      </section>
      {question && <section className="v2-teacher-question">
        <h2>Question {questions.indexOf(question) + 1}</h2>
        {(question.stimulus || question.stimulusImage) && <details className="v2-classroom-detail"><summary>View stimulus</summary>
          {question.stimulusImage && <StimulusImage key={question.id} image={question.stimulusImage} />}
          {question.stimulusTable
            ? <StimulusTable key={question.id} table={question.stimulusTable} />
            : question.stimulus && <p><ClassroomMathText text={question.stimulus} calc={release?.course === 'calc-ab'} /></p>}</details>}
        <p><ClassroomMathText text={question.prompt} calc={release?.course === 'calc-ab'} /></p>
        <div className="v2-classroom-list">
          {question.options.map(option => <div className="v2-classroom-row" key={option.id}>
            <span><strong>{option.id}. </strong><ClassroomChoiceContent choice={option} calc={release?.course === 'calc-ab'} />{option.id === question.correctChoiceId && <span className="v2-classroom-tag">Correct answer</span>}</span>
            <span>{question.choices[option.id]} {question.choices[option.id] === 1 ? 'response' : 'responses'}</span>
          </div>)}
        </div>
      </section>}
      {!!report.vocab.length && <section className="v2-teacher-question v2-classroom-list">
        <h2>Vocab breakdown</h2>
        {report.vocab.map(item => <div className="v2-classroom-row" key={item.id}>
          <div><strong>{item.correctTerm}</strong><p className="g5-muted">{item.prompt}</p></div>
          <span>{item.correct} of {item.answered} correct</span>
        </div>)}
      </section>}
    </>}
  </section>
}
