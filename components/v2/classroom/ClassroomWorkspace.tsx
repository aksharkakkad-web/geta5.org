'use client'

import { v2Route } from '@/lib/v2/routes'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useV2, V2AuthGate } from '@/components/v2/V2Provider'
import { useV2RejectionShake, V2ConfirmedMark } from '@/components/v2/V2Interaction'
import { classroomError, classroomRequest, ClassroomRequestError, localDate } from '@/lib/v2/classroom-client'
import type { ClassroomSnapshot, StudentRelease } from '@/lib/v2/classroom-model'
import AssignmentBuilder from './AssignmentBuilder'
import AssignmentEditor from './AssignmentEditor'
import StudentWork from './StudentWork'
import TeacherWorkspace from './TeacherWorkspace'

type Props = {
  teacherView: boolean
  join: boolean
  builder: boolean
  published?: boolean
  period?: string
  report?: string
  overview?: string
  edit?: string
  work?: string
}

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

function JoinClass({ onJoined }: { onJoined: (name: string) => void }) {
  const [code, setCode] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [error, setError] = useState('')
  const [codeRejection, setCodeRejection] = useState<{ message: string } | null>(null)
  const [pending, setPending] = useState(false)
  const codeField = useRef<HTMLInputElement>(null)
  const codeErrorId = useId()

  useV2RejectionShake(codeField, codeRejection)

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setError('')
    setCodeRejection(null)
    setPending(true)
    try {
      const result = await classroomRequest<{ name: string }>('', { action: 'join', code, displayName })
      onJoined(result.name)
    } catch (cause) {
      if (cause instanceof ClassroomRequestError && cause.code === 'invalid_code') {
        if (codeField.current?.value === code) setCodeRejection({ message: cause.message })
      } else {
        setError(classroomError(cause))
      }
    } finally {
      setPending(false)
    }
  }

  return <form onSubmit={join} className="v2-panel v2-classroom-form">
    <h2>Join a class</h2>
    <div className="v2-classroom-fields">
      <div className="v2-classroom-code-field">
        <label>Class code
          <input ref={codeField} autoComplete="off" autoCapitalize="characters" maxLength={32} required value={code}
            className={codeRejection ? 'g5-input v2-invalid-field' : 'g5-input'}
            aria-invalid={codeRejection ? true : undefined}
            aria-describedby={codeRejection ? codeErrorId : undefined}
            onChange={event => { setCode(event.target.value); setCodeRejection(null) }} />
        </label>
        {codeRejection && <p className="v2-classroom-code-error" id={codeErrorId} role="alert">{codeRejection.message}</p>}
      </div>
      <label>Name for your teacher<input autoComplete="name" className="g5-input" maxLength={60} required value={displayName} onChange={event => setDisplayName(event.target.value)} /></label>
    </div>
    {error && <p className="v2-classroom-alert" role="alert">{error}</p>}
    <div className="v2-actions"><button className="g5-button g5-button--primary" disabled={pending} type="submit">{pending ? 'Joining…' : 'Join class'}</button></div>
  </form>
}

export default function ClassroomWorkspace(props: Props) {
  const { authenticated, configured, ready } = useV2()
  const [snapshot, setSnapshot] = useState<ClassroomSnapshot | null>(null)
  const [loadError, setLoadError] = useState('')
  const [joined, setJoined] = useState<{ name: string; sequence: number } | null>(null)
  const joinReceipt = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (joined) joinReceipt.current?.focus({ preventScroll: true }) }, [joined])
  const [showJoin, setShowJoin] = useState(props.join)
  const [history, setHistory] = useState(false)
  const [classFilter, setClassFilter] = useState('')
  const teacherMode = props.teacherView || !!props.period || props.builder || !!props.report || !!props.edit || !!props.overview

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

  return <div className="v2-main v2-classroom">
    <nav className="v2-classroom-tabs" aria-label="Classroom">
      <a href={v2Route('/v2/classroom')} className="g5-link" aria-current={!teacherMode ? 'page' : undefined}>Assignments</a>
      <a href={v2Route('/v2/classroom?teacher=1')} className="g5-link" aria-current={teacherMode ? 'page' : undefined}>Teacher workspace</a>
      {ready && configured && authenticated && <a href={v2Route('/v2/efficacy')} className="g5-link">Pilot checks</a>}
    </nav>
    {!ready ? <p className="v2-panel" role="status">Loading classroom…</p>
    : !configured ? <section className="v2-panel"><h1>Classroom unavailable</h1><p>Account access is unavailable in this environment.</p><a className="g5-button" href={v2Route('/v2/dashboard')}>Back to dashboard</a></section>
    : !authenticated ? <V2AuthGate href={returnHref} />
    : loadError ? <div className="v2-panel"><p role="alert">{loadError}</p><button className="g5-button" type="button" onClick={() => void loadSnapshot()}>Try again</button></div>
    : !snapshot ? <p className="v2-panel" role="status">Loading classroom…</p>
    : teacherMode && !snapshot.teacher ? <section className="v2-panel"><h1>Teacher access required</h1><p>GetA5 classroom tools are available to approved teacher accounts.</p></section>
    : props.edit ? <AssignmentEditor key={props.edit} id={props.edit} />
    : props.report ? <TeacherWorkspace snapshot={snapshot} reportId={props.report} onRefresh={refreshSnapshot} />
    : props.work ? <StudentWork key={props.work} id={props.work} />
    : props.builder ? <AssignmentBuilder classes={snapshot.classes} />
    : teacherMode ? <TeacherWorkspace snapshot={snapshot} periodId={props.period} reportId={props.report} overviewId={props.overview} published={props.published} onRefresh={refreshSnapshot} />
    : <>
      <header className="v2-classroom-heading">
        <div><a className="g5-link" href={v2Route('/v2/dashboard')}>My courses</a><h1>Assignments</h1></div>
        <button className="g5-button" type="button" aria-expanded={showJoin} onClick={() => setShowJoin(value => !value)}>{showJoin ? 'Close' : 'Join a class'}</button>
      </header>
      {joined && <p ref={joinReceipt} role="status" tabIndex={-1} className="v2-panel v2-classroom-confirmation v2-classroom-success">
        <V2ConfirmedMark key={joined.sequence} /> <span>Joined {joined.name}.</span>
      </p>}
      {showJoin && <JoinClass onJoined={name => {
        setJoined(previous => ({ name, sequence: (previous?.sequence || 0) + 1 }))
        setShowJoin(false)
        void loadSnapshot()
      }} />}
      {snapshot.memberships.length > 1 && <label className="v2-classroom-field">Class
        <select className="g5-input" value={classFilter} onChange={event => setClassFilter(event.target.value)}>
          <option value="">All classes</option>{snapshot.memberships.map(period => <option key={period.id} value={period.id}>{period.name}</option>)}
        </select>
      </label>}
      <nav className="v2-classroom-tabs" aria-label="Assignment list">
        <button type="button" aria-pressed={!history} onClick={() => setHistory(false)}>To do</button>
        <button type="button" aria-pressed={history} onClick={() => setHistory(true)}>Completed</button>
      </nav>
      {!snapshot.memberships.length && !showJoin
        ? <p className="v2-panel g5-muted">Enter a class code from your teacher to see assigned work.</p>
        : <StudentAssignmentList complete={history} releases={snapshot.studentReleases.filter(item => !!item.receivedAt === history && (!classFilter || item.classId === classFilter))} />}
    </>}
  </div>
}
