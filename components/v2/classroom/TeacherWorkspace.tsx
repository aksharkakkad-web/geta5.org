'use client'

import Link from 'next/link'
import { ArrowDown, ArrowLeft, ArrowUp, CalendarDays, ChartNoAxesColumn, Check, ChevronDown, Copy, Ellipsis, LayoutGrid, Link2, Plus, Search, UserRound, UsersRound } from 'lucide-react'
import { v2Route } from '@/lib/v2/routes'
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { classroomError, classroomRequest, courseName, localDate } from '@/lib/v2/classroom-client'
import { v2Art, v2TeacherCourseAvailable, v2TeacherCourses } from '@/lib/v2/shell'
import { courseUnitTitle } from '@/lib/v2/course-unit-titles'
import { V2Loading } from '@/components/v2/V2Loading'
import type {
  ClassPeriod, ClassRoster, ClassroomSnapshot, RosterStudent, TeacherRelease,
} from '@/lib/v2/classroom-model'
import AssignmentEditor from './AssignmentEditor'
import ClassroomReport from './ClassroomReport'
import ClassroomOverview from './ClassroomOverview'
import ClassOverviewIndex, { overviewHref } from './ClassOverviewIndex'
import {
  assignmentPage, assignmentStatus, defaultListState, groupAssignmentRows, groupByCourse, rememberListState,
  takeListState, type ListState,
} from './teacher-list'
import './teacher-dashboard.css'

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

function ClassDisclosure({ className, label, summaryLabel, icon, iconOnly, children }: {
  className: string; label: string; summaryLabel?: string; icon?: ReactNode; iconOnly?: boolean; children: ReactNode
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
    <summary className={iconOnly ? 'g5-icon-button' : 'g5-button'} aria-label={iconOnly ? label : summaryLabel}>
      {icon}{!iconOnly && <><span>{label}</span><ChevronDown className="v2-teacher-disclosure-arrow" size={16} aria-hidden /></>}
    </summary>
    {children}
  </details>
}

function AssignmentFilter<Value extends string | number>({ name, value, options, onChange }: {
  name: string
  value: Value
  options: { value: Value; label: string; shortLabel?: string }[]
  onChange: (value: Value) => void
}) {
  const selected = options.find(option => option.value === value) ?? options[0]
  const label = selected.shortLabel ?? selected.label
  return <ClassDisclosure className="v2-teacher-filter" label={label} summaryLabel={`${name}, ${label}`}>
    <div className="v2-teacher-filter-options" role="group" aria-label={name}>
      {options.map(option => <button key={option.value} type="button" aria-pressed={option.value === selected.value}
        onClick={event => {
          const menu = event.currentTarget.closest('details')
          if (menu) {
            menu.open = false
            menu.querySelector('summary')?.focus()
          }
          onChange(option.value)
        }}>
        <span>{option.label}</span>
        {option.value === selected.value && <Check size={16} aria-hidden />}
      </button>)}
    </div>
  </ClassDisclosure>
}

const assignmentStatusOptions: { value: ListState['status']; label: string }[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'Open', label: 'Open' },
  { value: 'Scheduled', label: 'Scheduled' },
  { value: 'Past due', label: 'Past due' },
]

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
    <h2 className="g5-caption" id={titleId}><Link2 size={18} aria-hidden />Class code</h2>
    {code ? <>
      <div className="v2-teacher-code-line">
        <code ref={codeRef}>{code}</code>
        <button className="g5-button" type="button" aria-label="Copy class code" onClick={() => void copy()}><Copy size={18} aria-hidden /></button>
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
  defaultCourse?: string
  onClosed: () => void
}) {
  const available = v2TeacherCourses.filter(item => v2TeacherCourseAvailable(item.id))
  const [course, setCourse] = useState<string>(available.find(item => item.id === defaultCourse)?.id ?? available[0].id)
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
          {v2TeacherCourses.map(item => <label className="v2-teacher-course-option" key={item.id}>
            <input type="radio" name="course" value={item.id} disabled={!v2TeacherCourseAvailable(item.id)} checked={course === item.id} onChange={() => setCourse(item.id)} />
            <span>{item.name}{!v2TeacherCourseAvailable(item.id)
              && <span className="g5-caption v2-teacher-course-status">Coming soon</span>}</span>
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

function AssignmentList({ period, releases }: { period: ClassPeriod; releases: TeacherRelease[] }) {
  const [restored] = useState(() => typeof window === 'undefined' ? null : takeListState(period.id))
  const [state, setState] = useState<ListState>(restored?.state ?? defaultListState)
  const [now] = useState(() => Date.now())
  const list = useRef<HTMLDivElement>(null)
  const previous = useRef<HTMLButtonElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef<HTMLButtonElement | null>(null)
  const previousRows = useRef<Map<string, number> | null>(null)
  const rowAnimations = useRef<Animation[]>([])
  const result = assignmentPage(releases, period.id, state, now)
  const [collapsed, setCollapsed] = useState<Set<string | number>>(new Set())
  const unitLabel = (unit: number) => {
    const title = courseUnitTitle(period.course, unit)
    return title ? `Unit ${unit}: ${title}` : `Unit ${unit}`
  }
  const assignmentGroups = groupAssignmentRows(result.visible)

  function toggleUnit(unit: string | number) {
    if (list.current && typeof list.current.animate === 'function'
      && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      previousRows.current = new Map(Array.from(list.current.querySelectorAll<HTMLElement>('[data-teacher-layout-row]'),
        row => [row.dataset.teacherLayoutRow!, row.getBoundingClientRect().top]))
    }
    setCollapsed(current => {
      const next = new Set(current)
      if (next.has(unit)) next.delete(unit)
      else next.add(unit)
      return next
    })
  }

  useLayoutEffect(() => {
    const before = previousRows.current
    previousRows.current = null
    rowAnimations.current.forEach(animation => animation.cancel())
    rowAnimations.current = []
    if (!before || !list.current) return

    // Measure after React lays out the native table, then ease rows from their previous visual positions.
    const rows = Array.from(list.current.querySelectorAll<HTMLElement>('[data-teacher-layout-row]'), row => ({
      row, previousTop: before.get(row.dataset.teacherLayoutRow!), top: row.getBoundingClientRect().top,
    }))
    for (const { row, previousTop, top } of rows) {
      const offset = (previousTop ?? top - 6) - top
      if (!offset && previousTop !== undefined) continue
      rowAnimations.current.push(row.animate([
        { transform: `translateY(${offset}px)`, opacity: previousTop === undefined ? 0 : 1 },
        { transform: 'translateY(0)', opacity: 1 },
      ], { duration: 220, easing: 'cubic-bezier(.2, .65, .25, 1)' }))
    }
  }, [collapsed])

  useEffect(() => () => rowAnimations.current.forEach(animation => animation.cancel()), [])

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
      <h2 id="v2-teacher-assignments-title">{result.showingArchive ? 'Archived assignments' : 'Assignments'}</h2>
      <div className="v2-teacher-filters">
        {result.scopedCount > 0 && <>
          <label className="v2-teacher-search">
            <Search size={19} aria-hidden />
            <span className="sr-only">Search assignments</span>
            <input className="g5-input" type="search" placeholder="Search assignments…" value={state.query}
              onChange={event => update({ query: event.target.value })} />
          </label>
          {!!result.units.length && <AssignmentFilter name="Filter by unit" value={state.unit ?? 'all'}
            options={[{ value: 'all', label: 'All units' }, ...result.units.map(unit => ({
              value: unit, label: unitLabel(unit), shortLabel: `Unit ${unit}`,
            }))]}
            onChange={unit => update({ unit: unit === 'all' ? undefined : unit })} />}
          <AssignmentFilter name="Filter by status" value={state.status}
            options={result.archivedCount ? [...assignmentStatusOptions, { value: 'Archived', label: 'Archived' }] : assignmentStatusOptions}
            onChange={status => update({ status, unit: status === 'Archived' || result.showingArchive ? undefined : state.unit })} />
        </>}
        <Link className="g5-button g5-button--primary v2-teacher-green-button" scroll={false}
          href={v2Route(`/v2/classroom?teacher=1&new=1&period=${encodeURIComponent(period.id)}`)}>
          <Plus size={18} aria-hidden />New assignment
        </Link>
      </div>
    </div>
    {!result.visible.length
      ? <p className="g5-muted v2-teacher-empty">{!result.scopedCount ? 'No assignments yet for this class.'
        : !result.showingArchive && result.archivedCount === result.scopedCount ? 'No active assignments.'
          : 'No assignments match your filters.'}</p>
      : <div className="v2-teacher-table-wrap" role="region" aria-label="Assignment table" tabIndex={0}>
        <table className="v2-teacher-table v2-teacher-assignment-table">
          <thead><tr>
            <th scope="col">Assignment</th>
            <th scope="col" aria-sort={state.descending ? 'descending' : 'ascending'}>
              <button className="v2-teacher-sort" type="button" onClick={() => update({ descending: !state.descending })}>
                Due date {state.descending ? <ArrowDown size={14} aria-hidden /> : <ArrowUp size={14} aria-hidden />}
              </button>
            </th>
            <th scope="col">Status</th>
            <th scope="col">Submissions</th>
            <th scope="col"><span className="sr-only">Actions</span></th>
          </tr></thead>
          {assignmentGroups.map(([unit, assignments]) => <tbody key={unit}>
            <tr className="v2-teacher-unit-row" data-teacher-layout-row={`unit:${unit}`}><th scope="rowgroup" colSpan={5}>
              <button type="button" aria-expanded={!collapsed.has(unit)} onClick={() => toggleUnit(unit)}>
                <ChevronDown size={18} aria-hidden />
                <span>{typeof unit === 'number' ? unitLabel(unit) : unit === 'multiple' ? 'Multiple units' : 'Other assignments'}</span>
                <span>{plural(assignments.length, 'assignment')}</span>
              </button>
            </th></tr>
            {!collapsed.has(unit) && assignments.map(item => {
              const status = assignmentStatus(item, now)
              return <tr key={item.id} className="v2-teacher-assignment-row" data-teacher-layout-row={`assignment:${item.id}`}>
                <td className="v2-teacher-assignment-name">
                  <Link className="v2-teacher-title-link" href={reportHref(item.id)} data-release={item.id}
                    aria-label={`Open results for ${item.title}`} onClick={() => rememberListState(period.id, state, item.id)}>{item.title}</Link>
                </td>
                <td className="v2-teacher-numeric"><span className="v2-teacher-mobile-label" aria-hidden="true">Due date</span>
                  <span className="v2-teacher-day"><CalendarDays size={17} aria-hidden />
                    <time dateTime={new Date(item.dueAt).toISOString()} title={localDate(item.dueAt)}>
                      {dayLabel(item.dueAt)}<span className="sr-only"> at {timeLabel(item.dueAt)}</span>
                    </time>
                  </span>
                </td>
                <td><span className="v2-teacher-mobile-label" aria-hidden="true">Status</span>
                  <span className="v2-teacher-status" data-status={status}>{status}</span>
                </td>
                <td className="v2-teacher-numeric"><span className="v2-teacher-mobile-label" aria-hidden="true">Submissions</span>
                  <span className="v2-teacher-submitted">{item.submitted} of {item.eligible}</span>
                </td>
                <td className="v2-teacher-row-actions">
                  <ClassDisclosure className="v2-teacher-row-menu" label={`Actions for ${item.title}`}
                    icon={<Ellipsis size={20} aria-hidden />} iconOnly>
                    <div className="v2-teacher-row-menu-options">
                      <Link href={reportHref(item.id)} scroll={false} onClick={() => rememberListState(period.id, state, item.id)}>View results</Link>
                      {!item.archivedAt && <Link scroll={false}
                        href={v2Route(`/v2/classroom?teacher=1&edit=${encodeURIComponent(item.id)}`)}>Edit assignment</Link>}
                    </div>
                  </ClassDisclosure>
                </td>
              </tr>
            })}
          </tbody>)}
        </table>
      </div>}
    {result.total > 0 && <footer className="v2-teacher-pagination" data-teacher-layout-row="pagination">
      <span className="g5-caption g5-muted" role="status">{result.offset + 1}–{result.offset + result.visible.length} of {plural(result.total, 'assignment')}</span>
      {result.pages > 1 && <div className="v2-teacher-page-actions">
        <button ref={previous} className="g5-button" type="button" disabled={result.page === 0} onClick={() => turn(-1)}>Previous</button>
        <button ref={next} className="g5-button" type="button" disabled={result.page >= result.pages - 1} onClick={() => turn(1)}>Next</button>
      </div>}
    </footer>}
  </section>
}

export default function TeacherWorkspace({ snapshot, periodId, reportId, editId, overviewId, published, returningFromBuilder, onRefresh }: {
  snapshot: ClassroomSnapshot
  periodId?: string
  reportId?: string
  editId?: string
  /** A class ID for one class overview, or `all` for the all-classes index. */
  overviewId?: string
  published?: boolean
  returningFromBuilder?: boolean
  /** Reloads the snapshot quietly after a roster or archive change. */
  onRefresh?: () => void
}) {
  const [codes, setCodes] = useState<Record<string, string>>({})
  const [adding, setAdding] = useState(false)
  const addDialog = useRef<HTMLDialogElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const groups = useMemo(() => groupByCourse(snapshot.classes), [snapshot.classes])
  const activeRelease = editId ?? reportId
  const release = activeRelease ? snapshot.teacherReleases.find(item => item.id === activeRelease) : undefined
  const allClasses = overviewId === 'all'
  const overviewClass = overviewId && !allClasses ? overviewId : undefined
  const selectedId = activeRelease ? release?.classId
    : allClasses ? undefined
    : overviewClass ?? periodId ?? groups[0]?.[1][0]?.id
  const selected = snapshot.classes.find(item => item.id === selectedId)
  const courseArt = v2TeacherCourses.find(course => course.id === selected?.course)?.art

  useEffect(() => { if (adding) openDialog(addDialog.current) }, [adding])

  const unavailable = <section className="v2-panel v2-teacher-unavailable">
    <h1 className="g5-title">Class unavailable</h1>
    <p className="g5-muted" role="alert">This class is no longer in your classroom list.</p>
    <Link className="g5-button" href={teacherHome()}><ArrowLeft size={16} aria-hidden />Back to my classes</Link>
  </section>

  const main = editId ? <AssignmentEditor key={editId} id={editId} onSaved={onRefresh} />
    : reportId ? <ClassroomReport key={reportId} id={reportId} release={release} onArchiveChange={onRefresh}
      backHref={release ? periodHref(release.classId) : teacherHome()} />
    : allClasses ? <ClassOverviewIndex classes={snapshot.classes} releases={snapshot.teacherReleases} />
    : selected ? <Fragment key={selected.id}>
      <header className="v2-panel v2-teacher-class-card">
        <div className="v2-teacher-class-header">
          {courseArt && <img className="v2-teacher-course-art" src={v2Art + courseArt} alt="" width={112} height={84} />}
          <div>
            <h1>{selected.name}</h1>
            <p>{courseName(selected.course)}</p>
          </div>
        </div>
        <ClassCode key={selected.id} period={selected} code={codes[selected.id] ?? selected.code ?? ''}
          onCode={code => setCodes(current => ({ ...current, [selected.id]: code }))} />
        <div className="v2-teacher-class-actions"><RosterControl period={selected} onChanged={onRefresh} /></div>
      </header>
      <nav className="v2-teacher-dashboard-tabs" aria-label="Class sections">
        <div className="v2-teacher-tab-rail" data-active-tab={overviewClass ? 'progress' : 'assignments'}>
          <Link href={periodHref(selected.id)} scroll={false} aria-current={!overviewClass ? 'page' : undefined}>
            <LayoutGrid size={20} aria-hidden />Assignments
          </Link>
          <Link href={overviewHref(selected.id)} scroll={false} aria-current={overviewClass ? 'page' : undefined}>
            <ChartNoAxesColumn size={20} aria-hidden />Class progress
          </Link>
        </div>
      </nav>
      <div key={overviewClass ? 'progress' : 'assignments'} className="v2-teacher-tab-content">
        {overviewClass ? <ClassroomOverview classId={overviewClass} embedded /> : <>
          {published && <p role="status" className="v2-classroom-confirmation">Assignment published.</p>}
          <AssignmentList period={selected} releases={snapshot.teacherReleases} />
        </>}
      </div>
    </Fragment>
    : periodId || overviewClass ? unavailable
    : <p className="v2-panel g5-muted">Add a class to get a class code students can join with.</p>

  return <div className="v2-teacher" data-teacher-motion={returningFromBuilder ? 'back' : undefined}>
    <header className="v2-teacher-classbar">
      <div className="v2-teacher-classbar-brand">
        <Link className="v2-teacher-dashboard-brand" href={teacherHome()} aria-label="GetA5 teacher home">
          <img src="/v2-assets/screens/teacher/assets/onboarding-ollie-head.webp" alt="" width={46} height={36} />
          <span>GetA<span>5</span></span>
        </Link>
        {snapshot.classes.length > 1 ? <ClassDisclosure label="My classes"
          className="v2-teacher-switcher" key={JSON.stringify([selectedId, activeRelease, overviewId])}>
          <nav className="v2-teacher-class-options" aria-label="Classes">
            {groups.map(([course, periods]) => <section className="v2-teacher-group" key={course}>
              <h3 className="g5-caption g5-muted">{courseName(course)}</h3>
              {periods.map(period => <Link key={period.id} href={periodHref(period.id)} className="v2-teacher-class" scroll={false}
                onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}
                aria-label={`${courseName(course)}, ${period.name}`} aria-current={period.id === selectedId ? 'true' : undefined}>{period.name}</Link>)}
            </section>)}
          </nav>
        </ClassDisclosure> : <Link className="g5-button v2-teacher-my-classes" href={teacherHome()}>My classes</Link>}
      </div>
      <div className="v2-teacher-classbar-actions">
        <button ref={addButton} className="g5-button" type="button" aria-haspopup="dialog" onClick={() => setAdding(true)}>
          <Plus size={17} aria-hidden />Add class
        </button>
        <Link className="g5-button v2-teacher-account-icon" href={v2Route('/v2/account')} aria-label="Account">
          <UserRound size={20} aria-hidden />
        </Link>
      </div>
    </header>
    <section className="v2-teacher-main" aria-label="Class workspace">{main}</section>
    {adding && <AddClassDialog dialog={addDialog} classes={snapshot.classes} defaultCourse={selected?.course}
      onClosed={() => { setAdding(false); addButton.current?.focus() }} />}
  </div>
}
