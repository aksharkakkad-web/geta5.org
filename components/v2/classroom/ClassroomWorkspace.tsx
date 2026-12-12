'use client'

import { v2Route } from '@/lib/v2/routes'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import { useV2, V2AuthGate } from '@/components/v2/V2Provider'
import { V2Loading } from '@/components/v2/V2Loading'
import { openV2Dialog, useV2RejectionShake, V2ConfirmedMark } from '@/components/v2/V2Interaction'
import { classroomError, classroomRequest, ClassroomRequestError, localDate } from '@/lib/v2/classroom-client'
import type { ClassroomSnapshot, StudentRelease } from '@/lib/v2/classroom-model'
import AssignmentBuilder from './AssignmentBuilder'
import StudentWork from './StudentWork'
import TeacherOnboarding from './TeacherOnboarding'
import TeacherWorkspace from './TeacherWorkspace'
import { readTeacherSetup, type TeacherSetupDraft } from './teacher-setup-draft'

type Props = {
  teacherView: boolean
  setup?: string
  join: boolean
  builder: boolean
  published?: boolean
  period?: string
  report?: string
  overview?: string
  edit?: string
  work?: string
}

type JoinResult = { name: string; pending: boolean }
type PendingJoin = { classId: string; name: string }

function studentStatus(item: StudentRelease) {
  if (item.receivedAt) return new Date(item.receivedAt) > new Date(item.dueAt) ? 'Submitted late' : 'Submitted'
  if (item.answered === item.questionCount) return 'Ready to submit'
  if (item.started) return 'In progress'
  return 'Not started'
}

function StudentAssignmentList({ releases, complete }: { releases: StudentRelease[]; complete: boolean }) {
  if (!releases.length) return <p className="v2-panel g5-muted">{complete ? 'Submitted assignments will appear here.' : 'There are no released assignments to do.'}</p>
  return <div className="v2-panel v2-classroom-list">
    {releases.map(item => <article className="v2-classroom-row" key={item.id}>
      <div>
        <h3>{item.title}</h3>
        <p className="g5-muted">{item.className}</p>
        <p>Due {localDate(item.dueAt)}
          {!item.receivedAt && new Date(item.dueAt).getTime() < Date.now() && ' (Overdue)'}
        </p>
      </div>
      <span className="v2-classroom-tag">{studentStatus(item)}</span>
      <a className={`g5-button${complete ? '' : ' g5-button--primary'}`} href={v2Route(`/v2/classroom?work=${item.id}`)}>
        {complete || item.answered === item.questionCount ? 'Review' : 'Start'}
      </a>
    </article>)}
  </div>
}

function JoinClass({ trigger, onClosed, onJoined }: {
  trigger: RefObject<HTMLButtonElement | null>
  onClosed: () => void
  onJoined: (result: JoinResult) => void
}) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [codeRejection, setCodeRejection] = useState<{ message: string } | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const codeField = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const codeErrorId = `${titleId}-error`

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (typeof element.showModal === 'function' && trigger.current) openV2Dialog(element, trigger.current)
    else if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    codeField.current?.focus()
  }, [trigger])

  useV2RejectionShake(codeField, codeRejection)

  function close() {
    if (typeof dialog.current?.close === 'function') dialog.current.close()
    else onClosed()
  }

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setError('')
    setCodeRejection(null)
    setSubmitting(true)
    try {
      onJoined(await classroomRequest<JoinResult>('', { action: 'join', code }))
    } catch (cause) {
      if (cause instanceof ClassroomRequestError && cause.code === 'invalid_code') {
        if (codeField.current?.value === code) setCodeRejection({ message: cause.message })
      } else {
        setError(classroomError(cause))
      }
    } finally {
      setSubmitting(false)
    }
  }

  return <dialog ref={dialog} className="g5-dialog v2-motion-dialog v2-join-dialog" aria-labelledby={titleId} onClose={onClosed}>
    <form className="g5-dialog-shell" onSubmit={join}>
      <header className="g5-dialog-header v2-teacher-dialog-header">
        <h2 className="g5-heading" id={titleId}>Join a class</h2>
        <button className="g5-icon-button" type="button" aria-label="Close join dialog" onClick={close}>×</button>
      </header>
      <div className="g5-dialog-body">
        <div className="v2-classroom-code-field">
          <label>Class code
            <input ref={codeField} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={32} required value={code}
              className={codeRejection ? 'g5-input v2-invalid-field' : 'g5-input'}
              aria-invalid={codeRejection ? true : undefined}
              aria-describedby={codeRejection ? codeErrorId : undefined}
              onChange={event => { setCode(event.target.value); setCodeRejection(null) }} />
          </label>
          {codeRejection && <p className="v2-classroom-code-error" id={codeErrorId} role="alert">{codeRejection.message}</p>}
        </div>
        {error && <p className="v2-classroom-alert" role="alert">{error}</p>}
      </div>
      <footer className="g5-dialog-footer">
        <button className="g5-button g5-button--primary" disabled={submitting} type="submit">{submitting ? 'Sending request…' : 'Request to join'}</button>
      </footer>
    </form>
  </dialog>
}

export default function ClassroomWorkspace(props: Props) {
  const [builderNavigation, setBuilderNavigation] = useState({ active: props.builder, returning: false })
  if (builderNavigation.active !== props.builder) {
    setBuilderNavigation({ active: props.builder, returning: builderNavigation.active })
  }
  const { authenticated, configured, ready, accountContext } = useV2()
  const [savedSetup, setSavedSetup] = useState<{ id: string; draft: TeacherSetupDraft | null } | null>(null)
  const [snapshot, setSnapshot] = useState<ClassroomSnapshot | null>(null)
  const [loadError, setLoadError] = useState('')
  const [enablingTeacher, setEnablingTeacher] = useState(false)
  const [teacherError, setTeacherError] = useState('')
  const teacherEnabled = useRef<{ account: typeof accountContext } | null>(null)
  const onboardingSnapshot = useRef<Promise<ClassroomSnapshot> | null>(null)
  const [joined, setJoined] = useState<(JoinResult & { sequence: number }) | null>(null)
  const [pendingJoins, setPendingJoins] = useState<PendingJoin[]>([])
  const [refreshingJoins, setRefreshingJoins] = useState(false)
  const [pendingJoinError, setPendingJoinError] = useState('')
  const joinRefreshInFlight = useRef(false)
  const joinReceipt = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (joined) joinReceipt.current?.focus({ preventScroll: true }) }, [joined])
  const joinButton = useRef<HTMLButtonElement>(null)
  const studentHeading = useRef<HTMLHeadingElement>(null)
  const [showJoin, setShowJoin] = useState(props.join)
  const [history, setHistory] = useState(false)
  const [classFilter, setClassFilter] = useState('')
  const teacherMode = props.teacherView || !!props.period || props.builder || !!props.report || !!props.edit || !!props.overview
  const studentAssignments = !teacherMode && !props.work
  const teacherHome = props.teacherView && !props.period && !props.builder && !props.report && !props.edit && !props.overview && !props.work

  const checkingSetup = teacherHome && !!props.setup && savedSetup?.id !== props.setup
  const setupDraft = teacherHome && props.setup && savedSetup?.id === props.setup ? savedSetup.draft : null

  useEffect(() => {
    if (teacherHome && props.setup) setSavedSetup({ id: props.setup, draft: readTeacherSetup(props.setup) })
  }, [teacherHome, props.setup])

  const loadSnapshot = useCallback(async () => {
    setLoadError('')
    try { setSnapshot(await classroomRequest<ClassroomSnapshot>()) }
    catch (cause) { setLoadError(classroomError(cause)) }
  }, [])

  // After a roster or archive change, keep the current view on screen; a failed
  // refresh leaves the last snapshot rather than replacing the workspace.
  const refreshSnapshot = useCallback(() => {
    classroomRequest<ClassroomSnapshot>().then(setSnapshot).catch(() => {})
  }, [])

  useEffect(() => {
    if (ready && configured && authenticated) void loadSnapshot()
    else setSnapshot(null)
  }, [ready, configured, authenticated, loadSnapshot])

  useEffect(() => {
    if (!ready || !configured || !authenticated || !studentAssignments) {
      setPendingJoins([])
      return
    }
    let ignore = false
    classroomRequest<{ requests: PendingJoin[] }>('?view=pending-joins')
      .then(({ requests }) => { if (!ignore) setPendingJoins(requests) })
      .catch(cause => { if (!ignore) setPendingJoinError(classroomError(cause)) })
    return () => { ignore = true }
  }, [ready, configured, authenticated, studentAssignments])

  useEffect(() => {
    if (studentAssignments && props.join) setShowJoin(true)
  }, [studentAssignments, props.join])

  const refreshPendingJoins = useCallback(async (reason: 'joined' | 'focus' | 'button') => {
    if (joinRefreshInFlight.current) return
    joinRefreshInFlight.current = true
    setRefreshingJoins(true)
    setPendingJoinError('')
    try {
      const { requests } = await classroomRequest<{ requests: PendingJoin[] }>('?view=pending-joins')
      const current = await classroomRequest<ClassroomSnapshot>()
      const waiting = requests.filter(request => !current.memberships.some(period => period.id === request.classId))
      if (reason === 'button' && !waiting.length) studentHeading.current?.focus({ preventScroll: true })
      setPendingJoins(waiting)
      setSnapshot(current)
      if (reason !== 'joined' && !waiting.length) setJoined(current => current?.pending ? null : current)
    } catch (cause) {
      setPendingJoinError(classroomError(cause))
    } finally {
      joinRefreshInFlight.current = false
      setRefreshingJoins(false)
    }
  }, [])

  const hasPendingJoin = pendingJoins.length > 0 || joined?.pending
  useEffect(() => {
    if (!authenticated || !studentAssignments || !hasPendingJoin) return
    const onFocus = () => { void refreshPendingJoins('focus') }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [authenticated, studentAssignments, hasPendingJoin, refreshPendingJoins])

  async function enableTeacherWorkspace() {
    if (enablingTeacher) return
    setTeacherError('')
    setEnablingTeacher(true)
    try {
      await classroomRequest('', { action: 'enable-teacher' })
      await loadSnapshot()
    } catch (cause) {
      setTeacherError(classroomError(cause))
    } finally {
      setEnablingTeacher(false)
    }
  }

  async function createFirstClass(course: string, name: string) {
    const enabledHere = teacherEnabled.current && teacherEnabled.current.account === accountContext
    if (!snapshot?.teacher && !enabledHere) {
      await classroomRequest('', { action: 'enable-teacher' })
      teacherEnabled.current = { account: accountContext }
    }
    try {
      const created = await classroomRequest<{ id: string }>('', { action: 'create-class', course, name })
      return created.id
    } catch (cause) {
      // A retry after a lost response can recover the class without creating another.
      if (!(cause instanceof ClassroomRequestError) || cause.code !== 'duplicate_class') throw cause
      const current = await classroomRequest<ClassroomSnapshot>()
      const existing = current.classes.find(period => period.course === course && period.name.toLowerCase() === name.toLowerCase())
      if (!existing) throw cause
      return existing.id
    }
  }

  async function loadFirstClass(classId: string) {
    const request = onboardingSnapshot.current ??= classroomRequest<ClassroomSnapshot>()
    try {
      const current = await request
      const period = current.classes.find(item => item.id === classId)
      if (!period?.code) throw new ClassroomRequestError('Could not load the class code. Try again or open your class.', 'class_code_unavailable')
      return period
    } finally {
      if (onboardingSnapshot.current === request) onboardingSnapshot.current = null
    }
  }

  const returnQuery = new URLSearchParams()
  if (teacherMode) returnQuery.set('teacher', '1')
  if (props.builder) returnQuery.set('new', '1')
  if (props.join) returnQuery.set('join', '1')
  if (props.period) returnQuery.set('period', props.period)
  if (props.report) returnQuery.set('report', props.report)
  if (props.overview) returnQuery.set('overview', props.overview)
  if (props.edit) returnQuery.set('edit', props.edit)
  if (props.work) returnQuery.set('work', props.work)
  const returnHref = v2Route('/v2/classroom' + (returnQuery.size ? '?' + returnQuery : ''))

  const showTeacherOnboarding = teacherHome && (!authenticated || (snapshot && (setupDraft || !snapshot.teacher || !snapshot.classes.length)))
  const loadingClassroom = teacherMode
    ? <p className="v2-teacher-dashboard-loading" role="status">Loading classes…</p>
    : <V2Loading message="Loading classroom…" />

  return <div className="v2-main v2-classroom">
    {teacherMode && (!ready || !showTeacherOnboarding) &&
      <div className="v2-teacher-dashboard-backdrop" aria-hidden="true" />}
    {!ready ? loadingClassroom
    : !configured ? <section className="v2-panel"><h1>Classroom unavailable</h1><p>Account access is unavailable in this environment.</p><a className="g5-button" href={v2Route('/v2/dashboard')}>Back to dashboard</a></section>
    : checkingSetup ? <V2Loading message="Loading class setup…" />
    : showTeacherOnboarding
      ? <TeacherOnboarding key={setupDraft?.id} authenticated={authenticated} initialDraft={setupDraft}
        onCreate={createFirstClass} onLoadClass={loadFirstClass} />
    : !authenticated ? teacherMode
      ? <V2AuthGate href={returnHref} heading="My classes" description="Sign in or create an account to manage your classes and assignments." />
      : <V2AuthGate href={returnHref} />
    : loadError ? <div className="v2-panel"><p role="alert">{loadError}</p><button className="g5-button" type="button" onClick={() => void loadSnapshot()}>Try again</button></div>
    : !snapshot ? loadingClassroom
    : teacherMode && !snapshot.teacher ? <section className="v2-panel v2-classroom-form">
      <h1>Set up your classes</h1>
      <p>Create a class, share its join code, and assign practice to your students.</p>
      {teacherError && <p className="v2-classroom-alert" role="alert">{teacherError}</p>}
      <div className="v2-actions"><button className="g5-button g5-button--primary" type="button" disabled={enablingTeacher}
        onClick={() => void enableTeacherWorkspace()}>{enablingTeacher ? 'Getting things ready…' : 'Continue'}</button></div>
    </section>
    : props.work ? <StudentWork key={props.work} id={props.work} />
    : props.builder ? <AssignmentBuilder key={props.period} classes={snapshot.classes} periodId={props.period} />
    : teacherMode ? <TeacherWorkspace snapshot={snapshot} periodId={props.period} reportId={props.report} editId={props.edit} overviewId={props.overview} published={props.published} returningFromBuilder={builderNavigation.returning} onRefresh={refreshSnapshot} />
    : <>
      <header className="v2-classroom-heading">
        <div><a className="g5-link" href={v2Route('/v2/dashboard')}>My courses</a><h1 ref={studentHeading} tabIndex={-1}>Assignments</h1></div>
        <div className="v2-actions">
          {snapshot.teacher && <a className="g5-button g5-button--quiet" href={v2Route('/v2/classroom?teacher=1')}>My classes</a>}
          <button ref={joinButton} className="g5-button" type="button" aria-haspopup="dialog" onClick={() => setShowJoin(true)}>Join a class</button>
        </div>
      </header>
      {joined && !joined.pending && <p ref={joinReceipt} role="status" tabIndex={-1} className="v2-panel v2-classroom-confirmation v2-classroom-success">
        <V2ConfirmedMark key={joined.sequence} /> <span>Joined {joined.name}.</span>
      </p>}
      {showJoin && <JoinClass trigger={joinButton} onClosed={() => {
        setShowJoin(false)
        joinButton.current?.focus()
      }} onJoined={result => {
        setJoined(previous => ({ ...result, sequence: (previous?.sequence || 0) + 1 }))
        setShowJoin(false)
        if (result.pending) void refreshPendingJoins('joined')
        else refreshSnapshot()
      }} />}
      {(hasPendingJoin || pendingJoinError) && <div className="v2-panel v2-classroom-join-pending">
        {hasPendingJoin && <p ref={joined?.pending ? joinReceipt : undefined}
          role={joined?.pending ? 'status' : undefined} tabIndex={joined?.pending ? -1 : undefined}>
          {joined?.pending
            ? <strong>Join request sent for {joined.name}. </strong>
            : <strong>Waiting for approval for {pendingJoins.map(request => request.name).join(', ')}. </strong>}
          Assignments will appear after teacher approval.
        </p>}
        {pendingJoinError && <p className="v2-classroom-alert" role="alert">{pendingJoinError}</p>}
        <button className="g5-button" type="button" disabled={refreshingJoins} onClick={() => void refreshPendingJoins('button')}>
          {refreshingJoins ? 'Checking…' : 'Check approval'}
        </button>
      </div>}
      {snapshot.memberships.length > 1 && <label className="v2-classroom-field">Class
        <select className="g5-input" value={classFilter} onChange={event => setClassFilter(event.target.value)}>
          <option value="">All classes</option>{snapshot.memberships.map(period => <option key={period.id} value={period.id}>{period.name}</option>)}
        </select>
      </label>}
      <nav className="v2-classroom-tabs" aria-label="Assignment list">
        <button type="button" aria-pressed={!history} onClick={() => setHistory(false)}>To do</button>
        <button type="button" aria-pressed={history} onClick={() => setHistory(true)}>Completed</button>
      </nav>
      {!snapshot.memberships.length && !showJoin && !hasPendingJoin
        ? <p className="v2-panel g5-muted">Enter a class code from your teacher to see assigned work.</p>
        : <StudentAssignmentList complete={history} releases={snapshot.studentReleases.filter(item => !!item.receivedAt === history && (!classFilter || item.classId === classFilter))} />}
    </>}
  </div>
}
