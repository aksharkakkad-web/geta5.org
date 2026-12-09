'use client'

import Link from 'next/link'
import { ArrowLeft, ChevronDown, Plus, Settings2, UsersRound } from 'lucide-react'
import { v2Route } from '@/lib/v2/routes'
import { Fragment, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { classroomError, classroomRequest, courseName, localDate } from '@/lib/v2/classroom-client'
import { v2Courses } from '@/lib/v2/shell'
import { V2Backdrop, Wordmark } from '@/components/v2/V2Chrome'
import { V2Loading, V2LoadingLine } from '@/components/v2/V2Loading'
import type {
  ClassPeriod, ClassRoster, ClassroomOverview as ClassOverviewData, ClassroomSnapshot, OverviewRelease, RosterStudent, TeacherRelease,
} from '@/lib/v2/classroom-model'
import ClassroomReport from './ClassroomReport'
import ClassroomOverview from './ClassroomOverview'
import ClassOverviewIndex, { overviewHref } from './ClassOverviewIndex'
import {
  assignmentPage, assignmentStatus, defaultListState, groupByCourse, rememberListState,
  statusFilters, takeListState, type ListState,
} from './teacher-list'

const teacherHome = () => v2Route('/v2/classroom?teacher=1')
const periodHref = (id: string) => v2Route(`/v2/classroom?teacher=1&period=${encodeURIComponent(id)}`)
const reportHref = (id: string) => v2Route(`/v2/classroom?teacher=1&report=${encodeURIComponent(id)}`)
const dayLabel = (instant: string) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(instant))
const timeLabel = (instant: string) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(instant))
const plural = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`

function openDialog(dialog: HTMLDialogElement | null) {
  if (!dialog || dialog.open) return
  if (typeof dialog.showModal === 'function') dialog.showModal()
  else dialog.setAttribute('open', '')
}

function closeDialog(dialog: HTMLDialogElement | null) {
  if (!dialog) return
  if (typeof dialog.close === 'function') dialog.close()
  else dialog.removeAttribute('open')
}

function ClassDisclosure({ className, label, icon, children }: {
  className: string; label: string; icon?: ReactNode; children: ReactNode
}) {
  const details = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const element = details.current
      if (element?.open && event.target instanceof Node && !element.contains(event.target)) element.open = false
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [])

  return <details className={className} ref={details} onKeyDown={event => {
    if (event.key !== 'Escape' || !event.currentTarget.open) return
    event.preventDefault()
    event.currentTarget.open = false
    event.currentTarget.querySelector('summary')?.focus()
  }}>
    <summary className="g5-button">{icon}{label}<ChevronDown size={16} aria-hidden /></summary>
    {children}
  </details>
}

function ClassCode({ period, code, onCode }: { period: ClassPeriod; code: string; onCode: (code: string) => void }) {
  const [status, setStatus] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [rotating, setRotating] = useState(false)
  const [error, setError] = useState('')
  const codeRef = useRef<HTMLElement>(null)
  const titleId = useId()

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setStatus('Code copied.')
    } catch {
      const node = codeRef.current
      const selection = window.getSelection()
      if (node && selection) {
        const range = document.createRange()
        range.selectNodeContents(node)
        selection.removeAllRanges()
        selection.addRange(range)
      }
      setStatus('Code selected. Copy it to share.')
    }
  }

  async function rotate() {
    if (rotating) return
    setRotating(true)
    setError('')
    try {
      const result = await classroomRequest<{ code: string }>('', { action: 'rotate-code', classId: period.id, currentCode: code })
      onCode(result.code)
      setConfirming(false)
      setStatus('Class code updated.')
    } catch (cause) {
      setError(classroomError(cause))
    } finally {
      setRotating(false)
    }
  }

  return <section className="v2-teacher-code" aria-labelledby={titleId}>
    <h2 className="g5-caption" id={titleId}>Class code</h2>
    {code ? <>
      <div className="v2-teacher-code-line">
        <code ref={codeRef}>{code}</code>
        <button className="g5-button g5-button--quiet" type="button" aria-label="Copy class code" onClick={() => void copy()}>Copy</button>
      </div>
      {!confirming && <button className="g5-button g5-button--quiet v2-teacher-code-change" type="button" onClick={() => { setConfirming(true); setStatus('') }}>Change code</button>}
      {confirming && <div className="v2-teacher-code-confirm">
        <p className="g5-caption">Students already in this class stay enrolled. New students will need the new code.</p>
        {error && <p className="v2-classroom-alert g5-caption" role="alert">{error}</p>}
        <div className="v2-teacher-code-actions">
          <button className="g5-button" type="button" disabled={rotating} onClick={() => { setConfirming(false); setError('') }}>Cancel</button>
          <button className="g5-button g5-button--primary" type="button" disabled={rotating} onClick={() => void rotate()}>{rotating ? 'Changing…' : 'Change class code'}</button>
        </div>
      </div>}
    </> : <p className="g5-caption g5-muted">Unavailable for this class.</p>}
    <p className="g5-caption g5-muted" role="status">{status}</p>
  </section>
}

function AddClassDialog({ dialog, classes, defaultCourse, onClosed }: {
  dialog: RefObject<HTMLDialogElement | null>
  classes: ClassPeriod[]
  defaultCourse: string
  onClosed: () => void
}) {
  const [course, setCourse] = useState(defaultCourse)
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const nameField = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const errorId = useId()

  useEffect(() => { nameField.current?.focus() }, [])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const trimmed = name.trim()
    if (!trimmed) { setError('Enter a class name.'); nameField.current?.focus(); return }
    if (classes.some(item => item.course === course && item.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      setError('A class with this name already exists for this course.')
      nameField.current?.focus()
      return
    }
    setPending(true)
    setError('')
    try {
      const { id } = await classroomRequest<{ id: string }>('', { action: 'create-class', course, name: trimmed })
      window.location.assign(periodHref(id))
    } catch (cause) {
      setError(classroomError(cause))
      setPending(false)
    }
  }

  return <dialog ref={dialog} className="g5-dialog v2-teacher-dialog" aria-labelledby={titleId} onClose={onClosed}>
    <form className="g5-dialog-shell" onSubmit={create} noValidate>
      <header className="g5-dialog-header v2-teacher-dialog-header">
        <h2 className="g5-heading" id={titleId}>Add class</h2>
        <button className="g5-icon-button" type="button" aria-label="Close add class" onClick={() => closeDialog(dialog.current)}>×</button>
      </header>
      <div className="g5-dialog-body v2-teacher-form">
        <fieldset className="v2-teacher-course-options">
          <legend className="g5-label">Course</legend>
          {v2Courses.map(item => <label className="v2-teacher-course-option" key={item.id}>
            <input type="radio" name="course" value={item.id} checked={course === item.id} onChange={() => setCourse(item.id)} />
            {item.name}
          </label>)}
        </fieldset>
        <label className="g5-field"><span className="g5-label">Class name</span>
          <input ref={nameField} className="g5-input" required maxLength={60} placeholder="e.g. Period 6" autoComplete="off"
            value={name} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
            onChange={event => { setName(event.target.value); setError('') }} />
        </label>
        {error && <p className="v2-classroom-alert" id={errorId} role="alert">{error}</p>}
      </div>
      <footer className="g5-dialog-footer">
        <button className="g5-button" type="button" onClick={() => closeDialog(dialog.current)}>Cancel</button>
        <button className="g5-button g5-button--primary" type="submit" disabled={pending}>{pending ? 'Creating…' : 'Create class'}</button>
      </footer>
    </form>
  </dialog>
}

type RosterChange = { studentId: string; action: 'remove-student' | 'restore-student' }

/**
 * Current students can be removed after an inline confirmation; removed students stay
 * listed with Restore. Both requests are idempotent on the server, so Try again after a
 * lost response cannot remove or restore twice.
 */
type JoinRequest = { id: string; name: string; requestedAt: string }

function RosterDialog({ dialog, period, requests, requestError, onReloadRequests, onDecided, onClosed, onChanged }: {
  dialog: RefObject<HTMLDialogElement | null>
  period: ClassPeriod
  requests: JoinRequest[] | null
  requestError: string
  onReloadRequests: () => void
  onDecided: (id: string) => void
  onClosed: () => void
  onChanged?: () => void
}) {
  const [roster, setRoster] = useState<ClassRoster | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [confirming, setConfirming] = useState('')
  const [pending, setPending] = useState<RosterChange | null>(null)
  const [failed, setFailed] = useState<(RosterChange & { message: string }) | null>(null)
  const [status, setStatus] = useState('')
  const [deciding, setDeciding] = useState<{ id: string; approve: boolean } | null>(null)
  const [decisionError, setDecisionError] = useState('')
  const requestHeading = useRef<HTMLHeadingElement>(null)
  const focusAfter = useRef('')
  const list = useRef<HTMLDivElement>(null)
  const titleId = useId()

  useEffect(() => {
    let ignore = false
    classroomRequest<ClassRoster>(`?view=roster&id=${encodeURIComponent(period.id)}`)
      .then(data => {
        if (!Array.isArray(data.students)) throw new Error('Missing class roster')
        if (!ignore) setRoster({ ...data, removed: data.removed ?? [] })
      })
      .catch(() => { if (!ignore) setError('Couldn’t load enrolled students.') })
    return () => { ignore = true }
  }, [period.id, retry])

  useEffect(() => {
    if (!focusAfter.current) return
    list.current?.querySelector<HTMLElement>(`[data-roster-focus="${focusAfter.current}"]`)?.focus()
    focusAfter.current = ''
  }, [roster, confirming])

  async function change(next: RosterChange) {
    if (pending || deciding || !roster) return
    setPending(next)
    setFailed(null)
    setStatus('')
    try {
      const result = await classroomRequest<{ removedAt?: string }>('', { action: next.action, classId: period.id, studentId: next.studentId })
      const byName = (a: RosterStudent, b: RosterStudent) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
      const removed = roster.removed ?? []
      if (next.action === 'remove-student') {
        const student = roster.students.find(item => item.id === next.studentId)
        if (student) {
          setRoster({
            ...roster,
            students: roster.students.filter(item => item.id !== next.studentId),
            removed: [...removed, { ...student, removedAt: result.removedAt ?? new Date().toISOString() }].sort(byName),
          })
          setStatus(`${student.name} was removed. Their submitted work stays in your reports.`)
        }
      } else {
        const student = removed.find(item => item.id === next.studentId)
        if (student) {
          setRoster({
            ...roster,
            removed: removed.filter(item => item.id !== next.studentId),
            students: [...roster.students, { id: student.id, name: student.name, joinedAt: student.joinedAt }].sort(byName),
          })
          setStatus(`${student.name} was restored to ${period.name}.`)
        }
      }
      focusAfter.current = `${next.action === 'remove-student' ? 'restore' : 'remove'}-${next.studentId}`
      setConfirming('')
      onChanged?.()
    } catch (cause) {
      setFailed({ ...next, message: classroomError(cause) })
    } finally {
      setPending(null)
    }
  }

  async function decide(request: JoinRequest, approve: boolean) {
    if (pending || deciding) return
    setDeciding({ id: request.id, approve })
    setDecisionError('')
    setStatus('')
    try {
      await classroomRequest('', { action: 'decide-join', classId: period.id, requestId: request.id, approve })
      requestHeading.current?.focus({ preventScroll: true })
      setStatus(approve ? `${request.name} can now see this class’s assignments.` : `Declined the join request from ${request.name}.`)
      onDecided(request.id)
      if (approve) {
        setError('')
        setRetry(value => value + 1)
        onChanged?.()
      }
    } catch (cause) {
      setDecisionError(classroomError(cause))
      onReloadRequests()
    } finally {
      setDeciding(null)
    }
  }

  const failure = (studentId: string, action: RosterChange['action']) => failed?.studentId === studentId && failed.action === action
    ? <div className="v2-teacher-roster-error"><p className="v2-classroom-alert g5-caption" role="alert">{failed.message}</p>
      <button className="g5-button" type="button" disabled={!!pending || !!deciding} onClick={() => void change({ studentId, action })}>Try again</button></div>
    : null

  return <dialog ref={dialog} className="g5-dialog v2-teacher-dialog" aria-labelledby={titleId} onClose={onClosed}>
    <div className="g5-dialog-shell">
      <header className="g5-dialog-header v2-teacher-dialog-header">
        <div><h2 className="g5-heading" id={titleId}>Students</h2><p className="g5-caption g5-muted">{period.name} · {courseName(period.course)}</p></div>
        <button className="g5-icon-button" type="button" aria-label="Close student roster" onClick={() => closeDialog(dialog.current)}>×</button>
      </header>
      <div className="g5-dialog-body" ref={list}>
        <p className="g5-caption g5-muted" role="status">{status}</p>
        <section className="v2-teacher-join-requests" aria-labelledby={`${titleId}-requests`}>
          <h3 ref={requestHeading} tabIndex={-1} id={`${titleId}-requests`}>Join requests</h3>
          {requestError && <div className="v2-teacher-roster-error">
            <p className="v2-classroom-alert g5-caption" role="alert">{requestError}</p>
            <button className="g5-button" type="button" onClick={onReloadRequests}>Retry requests</button>
          </div>}
          {decisionError && <p className="v2-classroom-alert g5-caption" role="alert">{decisionError}</p>}
          {!requestError && !requests && <V2Loading layout="rows" message="Loading join requests…" />}
          {!requestError && requests?.length === 0 && <p className="g5-caption g5-muted">No pending join requests.</p>}
          {!!requests?.length && <ul className="v2-teacher-roster">
            {requests.map(request => <li key={request.id}>
              <div className="v2-teacher-roster-person">
                <strong>{request.name}</strong><span className="g5-caption g5-muted">Requested {localDate(request.requestedAt)}</span>
              </div>
              <div className="v2-teacher-code-actions">
                <button className="g5-button g5-button--quiet" type="button" aria-label={`Decline ${request.name}`} disabled={!!pending || !!deciding}
                  onClick={() => void decide(request, false)}>{deciding?.id === request.id && !deciding.approve ? 'Declining…' : 'Decline'}</button>
                <button className="g5-button" type="button" aria-label={`Approve ${request.name}`} disabled={!!pending || !!deciding}
                  onClick={() => void decide(request, true)}>{deciding?.id === request.id && deciding.approve ? 'Approving…' : 'Approve'}</button>
              </div>
            </li>)}
          </ul>}
        </section>
        <section className="v2-teacher-enrolled" aria-labelledby={`${titleId}-enrolled`}>
          <h3 id={`${titleId}-enrolled`}>Enrolled students</h3>
          {error && <div className="v2-teacher-roster-error">
            <p className="v2-classroom-alert g5-caption" role="alert">{error}</p>
            <button className="g5-button" type="button" onClick={() => { setError(''); setRetry(value => value + 1) }}>Retry roster</button>
          </div>}
          {!roster && !error && <V2Loading layout="rows" message="Loading enrolled students…" />}
          {roster && !roster.students.length && <p className="g5-caption g5-muted">Students appear here after you approve their request.</p>}
          {!!roster?.students.length && <ul className="v2-teacher-roster">
            {roster.students.map(student => <li key={student.id}>
              <div className="v2-teacher-roster-person">
                <strong>{student.name}</strong><span className="g5-caption g5-muted">Joined {localDate(student.joinedAt)}</span>
              </div>
              {confirming === student.id
                ? <div className="v2-teacher-roster-confirm">
                  <p className="g5-caption">Remove {student.name} from {period.name}? They lose access to this class’s open work and can’t rejoin with the code. Submitted work and grades stay in your reports, and you can restore them.</p>
                  <div className="v2-teacher-code-actions">
                    <button className="g5-button" type="button" disabled={!!pending || !!deciding} data-roster-focus={`cancel-${student.id}`}
                      onClick={() => { focusAfter.current = `remove-${student.id}`; setConfirming(''); setFailed(null) }}>Cancel</button>
                    <button className="g5-button g5-button--danger" type="button" disabled={!!pending || !!deciding}
                      onClick={() => void change({ studentId: student.id, action: 'remove-student' })}>
                      {pending?.studentId === student.id ? 'Removing…' : 'Remove student'}</button>
                  </div>
                  {failure(student.id, 'remove-student')}
                </div>
                : <button className="g5-button g5-button--quiet" type="button" data-roster-focus={`remove-${student.id}`}
                  aria-label={`Remove ${student.name}`} disabled={!!pending || !!deciding}
                  onClick={() => { focusAfter.current = `cancel-${student.id}`; setConfirming(student.id); setFailed(null) }}>Remove</button>}
            </li>)}
          </ul>}
        </section>
        {!!roster?.removed?.length && <section className="v2-teacher-roster-removed" aria-labelledby={`${titleId}-removed`}>
          <h3 className="g5-caption" id={`${titleId}-removed`}>Removed students</h3>
          <ul className="v2-teacher-roster">
            {roster.removed.map(student => <li key={student.id}>
              <div className="v2-teacher-roster-person">
                <strong>{student.name}</strong><span className="g5-caption g5-muted">Removed {localDate(student.removedAt)}</span>
              </div>
              <button className="g5-button g5-button--quiet" type="button" data-roster-focus={`restore-${student.id}`}
                aria-label={`Restore ${student.name}`} disabled={!!pending || !!deciding}
                onClick={() => void change({ studentId: student.id, action: 'restore-student' })}>
                {pending?.studentId === student.id ? 'Restoring…' : 'Restore'}</button>
              {failure(student.id, 'restore-student')}
            </li>)}
          </ul>
        </section>}
      </div>
    </div>
  </dialog>
}

function RosterControl({ period, onChanged }: { period: ClassPeriod; onChanged?: () => void }) {
  const [showRoster, setShowRoster] = useState(false)
  const [requests, setRequests] = useState<JoinRequest[] | null>(null)
  const [requestError, setRequestError] = useState('')
  const [retry, setRetry] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let ignore = false
    classroomRequest<{ requests: JoinRequest[] }>(`?view=join-requests&classId=${encodeURIComponent(period.id)}`)
      .then(data => {
        if (!Array.isArray(data.requests)) throw new Error('Missing join requests')
        if (!ignore) setRequests(data.requests)
      })
      .catch(() => { if (!ignore) setRequestError('Couldn’t load join requests.') })
    return () => { ignore = true }
  }, [period.id, retry])

  useEffect(() => { if (showRoster) openDialog(dialog.current) }, [showRoster])

  function reloadRequests() {
    setRequestError('')
    setRetry(value => value + 1)
  }
  const requestCount = requests?.length ?? 0

  return <>
    <button ref={button} className="g5-button" type="button" aria-haspopup="dialog" onClick={() => {
      reloadRequests()
      setShowRoster(true)
    }}><UsersRound size={16} aria-hidden />Students{requestCount > 0 && <span className="v2-teacher-request-count"> · {plural(requestCount, 'request')}</span>}</button>
    {showRoster && <RosterDialog dialog={dialog} period={period} requests={requests} requestError={requestError}
      onReloadRequests={reloadRequests} onDecided={id => {
        setRequests(current => current?.filter(request => request.id !== id) ?? null)
        reloadRequests()
      }} onChanged={onChanged} onClosed={() => { setShowRoster(false); button.current?.focus() }} />}
  </>
}

type AccuracyState = { status: 'loading' | 'error' } | { status: 'ready'; byRelease: Map<string, OverviewRelease> }

/** Per-assignment MCQ accuracy comes from the authorized class overview, never the snapshot. */
function useReleaseAccuracy(classId: string, hasOpenRelease: boolean): AccuracyState {
  const [state, setState] = useState<AccuracyState>({ status: 'loading' })
  useEffect(() => {
    if (!hasOpenRelease) return
    let ignore = false
    setState({ status: 'loading' })
    classroomRequest<ClassOverviewData>(`?view=overview&id=${encodeURIComponent(classId)}`)
      .then(data => { if (!ignore) setState({ status: 'ready', byRelease: new Map(data.releases.map(item => [item.id, item])) }) })
      .catch(() => { if (!ignore) setState({ status: 'error' }) })
    return () => { ignore = true }
  }, [classId, hasOpenRelease])
  return state
}

/** The fresh overview record for a released row of this class; undefined means use snapshot counts. */
function freshRelease(accuracy: AccuracyState, item: TeacherRelease, classId: string) {
  return accuracy.status === 'ready' && item.classId === classId ? accuracy.byRelease.get(item.id) : undefined
}

function AccuracyCell({ accuracy, row, status }: { accuracy: AccuracyState; row: OverviewRelease | undefined; status: string }) {
  if (accuracy.status === 'loading' && status !== 'Scheduled' && status !== 'Archived') {
    return <td className="v2-teacher-numeric">
      <span className="v2-teacher-mobile-label" aria-hidden="true">MCQ accuracy</span>
      <span className="sr-only">Loading accuracy…</span>
      <V2LoadingLine />
    </td>
  }
  let value = '–'
  let caption: string
  if (status === 'Scheduled') caption = 'Not open yet'
  else if (status === 'Archived') caption = 'Not counted while archived'
  else if (accuracy.status !== 'ready') caption = 'Unavailable'
  else {
    if (!row) caption = 'Unavailable'
    else if (!row.mcqCount) caption = 'No MCQs'
    else if (!row.mcq.answered) caption = 'No submissions yet'
    else {
      value = `${Math.round(row.mcq.correct * 100 / row.mcq.answered)}%`
      caption = `${row.mcq.correct} of ${row.mcq.answered} correct`
    }
  }
  return <td className="v2-teacher-numeric"><span className="v2-teacher-mobile-label" aria-hidden="true">MCQ accuracy</span>
    <strong className="v2-teacher-accuracy">{value}</strong>
    <span className="g5-caption g5-muted">{caption}</span>
  </td>
}

function AssignmentList({ period, releases }: { period: ClassPeriod; releases: TeacherRelease[] }) {
  const [restored] = useState(() => typeof window === 'undefined' ? null : takeListState(period.id))
  const [state, setState] = useState<ListState>(restored?.state ?? defaultListState)
  const [now] = useState(() => Date.now())
  const hasOpenRelease = releases.some(item => item.classId === period.id && !item.archivedAt && Date.parse(item.releaseAt) <= now)
  const accuracy = useReleaseAccuracy(period.id, hasOpenRelease)
  const list = useRef<HTMLDivElement>(null)
  const previous = useRef<HTMLButtonElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef<HTMLButtonElement | null>(null)
  const result = assignmentPage(releases, period.id, state, now)

  useEffect(() => {
    if (!restored) return
    const openers = list.current?.querySelectorAll<HTMLElement>('[data-release]') ?? []
    for (const opener of openers) if (opener.dataset.release === restored.releaseId) opener.focus()
  }, [restored])

  const update = (change: Partial<ListState>) => setState(current => ({ ...current, page: 0, ...change }))
  function turn(delta: number) {
    const page = result.page + delta
    setState(current => ({ ...current, page }))
    // The pressed button becomes disabled at either end; move focus once the other is enabled.
    if (delta > 0 && page >= result.pages - 1) pendingFocus.current = previous.current
    if (delta < 0 && page === 0) pendingFocus.current = next.current
  }
  useEffect(() => {
    pendingFocus.current?.focus()
    pendingFocus.current = null
  }, [result.page])

  return <section className="v2-panel v2-teacher-assignments" aria-labelledby="v2-teacher-assignments-title" ref={list}>
    <div className="v2-teacher-toolbar">
      <div className="v2-teacher-assignment-heading">
        <h2 id="v2-teacher-assignments-title">Assignments</h2>
        <Link className="g5-button g5-button--primary"
          href={v2Route(`/v2/classroom?teacher=1&new=1&period=${encodeURIComponent(period.id)}`)}>
          <Plus size={18} aria-hidden />New assignment
        </Link>
      </div>
      {result.scopedCount > 0 && <div className="v2-teacher-filters">
        <div className="v2-teacher-tabs" role="group" aria-label="Filter assignments by status">
          {statusFilters.map(status => <button key={status} className="g5-button" type="button" aria-pressed={state.status === status}
            onClick={() => update({ status })}>{status === 'all' ? 'All' : status}</button>)}
        </div>
        <label className="v2-teacher-search"><span className="v2-classroom-sr">Search assignments</span>
          <input className="g5-input" type="search" placeholder="Search assignments" value={state.query} onChange={event => update({ query: event.target.value })} />
        </label>
      </div>}
    </div>
    {!result.visible.length
      ? <p className="g5-muted v2-teacher-empty">{!result.scopedCount ? 'No assignments yet for this class.'
        : state.status === 'all' && !state.query.trim() && result.archivedCount === result.scopedCount
          ? `No active assignments. ${plural(result.archivedCount, 'archived assignment')} ${result.archivedCount === 1 ? 'is' : 'are'} under Archived.`
          : 'No assignments match these filters.'}</p>
      : <div className="v2-teacher-table-wrap" role="region" aria-label="Assignment table" tabIndex={0}>
        <table className="v2-teacher-table v2-teacher-assignment-table">
          <thead><tr>
            <th scope="col">Assignment</th>
            <th scope="col" aria-sort={state.descending ? 'descending' : 'ascending'}>
              <button className="v2-teacher-sort" type="button" onClick={() => update({ descending: !state.descending })}>
                Due date <span aria-hidden="true">{state.descending ? '↓' : '↑'}</span>
              </button>
            </th>
            <th scope="col">Status</th>
            <th scope="col">Submitted</th>
            <th scope="col">MCQ accuracy</th>
          </tr></thead>
          <tbody>{result.visible.map(item => {
            const status = assignmentStatus(item, now)
            // Counts and accuracy come from the same fresh record; the mount-time snapshot is only a fallback.
            const fresh = freshRelease(accuracy, item, period.id)
            return <tr key={item.id}>
              <td className="v2-teacher-assignment-name">
                <Link className="v2-teacher-title-link" href={reportHref(item.id)} data-release={item.id}
                  aria-label={`Open results for ${item.title}`} onClick={() => rememberListState(period.id, state, item.id)}>{item.title}</Link>
                <span className="g5-caption g5-muted">{plural(item.questionCount, 'question')}</span>
              </td>
              <td className="v2-teacher-numeric"><span className="v2-teacher-mobile-label" aria-hidden="true">Due date</span>
                <time dateTime={new Date(item.dueAt).toISOString()}>{dayLabel(item.dueAt)}</time>
                <span className="g5-caption g5-muted">{timeLabel(item.dueAt)}</span>
              </td>
              <td><span className="v2-teacher-mobile-label" aria-hidden="true">Status</span>
                <span className="v2-teacher-status" data-status={status}>{status}</span>
              </td>
              <td className="v2-teacher-numeric"><span className="v2-teacher-mobile-label" aria-hidden="true">Submitted</span>
                <span>{fresh ? fresh.submitted : item.submitted} / {fresh ? fresh.eligible : item.eligible}</span>
              </td>
              <AccuracyCell accuracy={accuracy} row={fresh} status={status} />
            </tr>
          })}</tbody>
        </table>
      </div>}
    {result.total > 0 && <footer className="v2-teacher-pagination">
      <span className="g5-caption g5-muted" role="status">{result.offset + 1}–{result.offset + result.visible.length} of {plural(result.total, 'assignment')}</span>
      {result.pages > 1 && <div className="v2-teacher-page-actions">
        <button ref={previous} className="g5-button" type="button" disabled={result.page === 0} onClick={() => turn(-1)}>Previous</button>
        <button ref={next} className="g5-button" type="button" disabled={result.page >= result.pages - 1} onClick={() => turn(1)}>Next</button>
      </div>}
    </footer>}
  </section>
}

export default function TeacherWorkspace({ snapshot, periodId, reportId, overviewId, published, onRefresh }: {
  snapshot: ClassroomSnapshot
  periodId?: string
  reportId?: string
  /** A class ID for one class overview, or `all` for the all-classes index. */
  overviewId?: string
  published?: boolean
  /** Reloads the snapshot quietly after a roster or archive change. */
  onRefresh?: () => void
}) {
  const [codes, setCodes] = useState<Record<string, string>>({})
  const [adding, setAdding] = useState(false)
  const addDialog = useRef<HTMLDialogElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const groups = useMemo(() => groupByCourse(snapshot.classes), [snapshot.classes])
  const release = reportId ? snapshot.teacherReleases.find(item => item.id === reportId) : undefined
  const allClasses = overviewId === 'all'
  const overviewClass = overviewId && !allClasses ? overviewId : undefined
  const selectedId = reportId ? release?.classId
    : allClasses ? undefined
    : overviewClass ?? periodId ?? groups[0]?.[1][0]?.id
  const selected = snapshot.classes.find(item => item.id === selectedId)

  useEffect(() => { if (adding) openDialog(addDialog.current) }, [adding])

  const unavailable = <section className="v2-panel v2-teacher-unavailable">
    <h1 className="g5-title">Class unavailable</h1>
    <p className="g5-muted" role="alert">This class is no longer in your classroom list.</p>
    <Link className="g5-button" href={teacherHome()}><ArrowLeft size={16} aria-hidden />Back to my classes</Link>
  </section>

  const main = reportId
    ? <ClassroomReport key={reportId} id={reportId} release={release} onArchiveChange={onRefresh}
      backHref={release ? periodHref(release.classId) : teacherHome()} />
    : allClasses ? <ClassOverviewIndex classes={snapshot.classes} releases={snapshot.teacherReleases} />
    : overviewClass ? selected
      ? <ClassroomOverview key={overviewClass} classId={overviewClass} backHref={overviewHref('all')} />
      : unavailable
    : periodId && !selected ? unavailable
    : !selected ? <p className="v2-panel g5-muted">Add a class to get a class code students can join with.</p>
    : <Fragment key={selected.id}>
      <header className="v2-panel v2-teacher-class-card">
        <div className="v2-teacher-class-header">
          <p className="g5-caption g5-muted">{courseName(selected.course)}</p>
          <h1 className="g5-title">{selected.name}</h1>
          <p className="g5-caption g5-muted">{plural(selected.studentCount || 0, 'student')} enrolled</p>
        </div>
        <div className="v2-teacher-class-actions">
          <RosterControl period={selected} onChanged={onRefresh} />
          <ClassDisclosure className="v2-teacher-class-tools" label="Class tools" icon={<Settings2 size={16} aria-hidden />}>
            <div className="v2-teacher-tools-panel">
              <ClassCode period={selected} code={codes[selected.id] ?? selected.code ?? ''}
                onCode={code => setCodes(current => ({ ...current, [selected.id]: code }))} />
              <nav className="v2-teacher-overview-links" aria-label="Class reports">
                <Link className="g5-button g5-button--quiet" href={overviewHref(selected.id)}>Class overview</Link>
                {snapshot.classes.length > 1 && <Link className="g5-button g5-button--quiet" href={overviewHref('all')}>All classes overview</Link>}
              </nav>
            </div>
          </ClassDisclosure>
        </div>
      </header>
      {published && <p role="status" className="v2-classroom-confirmation">Assignment published.</p>}
      <AssignmentList period={selected} releases={snapshot.teacherReleases} />
    </Fragment>

  return <div className="v2-teacher">
    <V2Backdrop />
    <header className="v2-teacher-classbar">
      <div className="v2-teacher-classbar-brand">
        <Wordmark href="/v2/classroom?teacher=1" />
        <span>My classes</span>
      </div>
      <div className="v2-teacher-classbar-actions">
        {snapshot.classes.length > 1 && <ClassDisclosure label="Switch class"
          className="v2-teacher-switcher" key={JSON.stringify([selectedId, reportId, overviewId])}>
          <nav className="v2-teacher-class-options" aria-label="Classes">
            {groups.map(([course, periods]) => <section className="v2-teacher-group" key={course}>
              <h3 className="g5-caption g5-muted">{courseName(course)}</h3>
              {periods.map(period => <Link key={period.id} href={periodHref(period.id)} className="v2-teacher-class"
                onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}
                aria-label={`${courseName(course)}, ${period.name}`} aria-current={period.id === selectedId ? 'true' : undefined}>{period.name}</Link>)}
            </section>)}
          </nav>
        </ClassDisclosure>}
        <button ref={addButton} className="g5-button" type="button" aria-haspopup="dialog" onClick={() => setAdding(true)}>
          <Plus size={16} aria-hidden />Add class
        </button>
      </div>
    </header>
    <section className="v2-teacher-main" aria-label="Class workspace">{main}</section>
    {adding && <AddClassDialog dialog={addDialog} classes={snapshot.classes} defaultCourse={selected?.course ?? v2Courses[0].id}
      onClosed={() => { setAdding(false); addButton.current?.focus() }} />}
  </div>
}
