'use client'

import Link from 'next/link'
import { usesCleanV2Routes, v2Route } from '@/lib/v2/routes'
import { useEffect, useState } from 'react'
import worldOutline from '@/docs/design/screens/course/course-data.js'
import { v2AccountHeaders } from '@/lib/v2/account-context-client'
import type { ClassroomSnapshot } from '@/lib/v2/classroom-model'
import { v2Art, v2CourseComingSoon, v2Courses } from '@/lib/v2/shell'
import { V2Header } from './V2Chrome'
import { V2SceneBackdrop } from './V2Interaction'
import { useStudyDraft, useV2 } from './V2Provider'

const threeDays = 72 * 60 * 60 * 1000
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const yearFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const clockFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const worldTopics = worldOutline.flatMap(unit => unit.topics)

function WorldStudyCard({ name, art }: { name: string; art: string }) {
  const saved = useStudyDraft<unknown>({ activity: 'material', course: 'world', topics: 'selection' }, [])
  const savedIds = new Set(saved.ready && Array.isArray(saved.draft) ? saved.draft : [])
  const topics = worldTopics.filter(topic => savedIds.has(topic.id))
  const picker = v2Route('/v2/course?course=world')
  const continuation = topics.length ? v2Route('/v2/activities?' + new URLSearchParams({
    course: 'world', topics: topics.map(topic => topic.id).join(','),
  })) : null

  return <article className="v2-panel v2-world-study" aria-labelledby="v2-world-title">
    <div className="v2-world-study-copy">
      <h2 id="v2-world-title">{name}</h2>
      {topics.length === 1 && <p className="g5-muted">{topics[0].id} {topics[0].title}</p>}
      {topics.length > 1 && <p className="g5-muted">{topics.length} saved topics</p>}
      <div className="v2-actions">
        <Link className="g5-button g5-button--primary" href={continuation ?? picker}>
          {continuation ? 'Continue studying' : 'Start studying'} <span aria-hidden="true">→</span>
        </Link>
        {continuation && <Link className="g5-button g5-button--quiet" href={picker}>Browse topics</Link>}
      </div>
    </div>
    <img src={v2Art + art} alt="" />
  </article>
}

export function V2Dashboard({ worldOnly = false }: { worldOnly?: boolean }) {
  const { courses, authenticated, configured, ready, accountError, questionTotal, openSignIn } = useV2()
  const [snapshot, setSnapshot] = useState<ClassroomSnapshot | null>(null)
  const [classFilter, setClassFilter] = useState('all')
  const [classError, setClassError] = useState(false)
  const [now, setNow] = useState(0)
  const [load, setLoad] = useState(0)

  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!ready || !authenticated || !configured) return
    const controller = new AbortController()
    setClassError(false)
    fetch('/api/v2/classroom', { cache: 'no-store', headers: v2AccountHeaders(), signal: controller.signal }).then(async response => {
      if (response.status === 503 || response.status === 404) return
      if (!response.ok) throw new Error('Load failed')
      setSnapshot(await response.json())
    }).catch(() => {
      if (!controller.signal.aborted) setClassError(true)
    })
    return () => controller.abort()
  }, [ready, configured, authenticated, load])

  useEffect(() => {
    if (!ready || !authenticated || !configured) return
    const refresh = () => { if (!document.hidden) setLoad(value => value + 1) }
    const timer = setInterval(refresh, 60000)
    window.addEventListener('focus', refresh)
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [ready, authenticated, configured])

  const memberships = authenticated && configured ? snapshot?.memberships ?? [] : []
  const selected = v2Courses.filter(course => courses?.includes(course.id) || memberships.some(item => item.course === course.id))
  const world = selected.find(course => course.id === 'world')
  const otherCourses = selected.filter(course => course.id !== 'world')
  const pending = (snapshot?.studentReleases ?? []).filter(assignment => {
    const due = Date.parse(assignment.dueAt)
    const dashboardFrom = assignment.dashboardFrom ? Date.parse(assignment.dashboardFrom) : NaN
    const visibleBy = Number.isFinite(dashboardFrom) ? Math.min(due - threeDays, dashboardFrom) : due - threeDays
    return !assignment.receivedAt && (classFilter === 'all' || assignment.classId === classFilter) &&
      Date.parse(assignment.releaseAt) <= now && visibleBy <= now
  }).sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt) || a.id.localeCompare(b.id)).slice(0, 3)

  return <>
    <V2SceneBackdrop variant="dashboard" />
    <V2Header>
      <Link className="g5-button g5-button--quiet" href={v2Route('/v2/classroom?join=1')}>Join a class</Link>
      {usesCleanV2Routes() && ready && configured && !authenticated
        ? <button className="g5-button" type="button" aria-haspopup="dialog"
          onClick={event => openSignIn(v2Route('/v2/dashboard'), event.currentTarget)}>Sign in</button>
        : <Link className="g5-icon-button" href={v2Route('/v2/account')} aria-label="Account">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="12" cy="8" r="3.5" /><path d="M5 21v-2a7 7 0 0 1 14 0v2" />
          </svg>
        </Link>}
    </V2Header>
    <main className="v2-main v2-dashboard">
      {accountError && <p className="v2-alert" role="alert">{accountError} <button className="g5-button g5-button--quiet" onClick={() => location.reload()}>Retry</button></p>}
      {classError && <p className="v2-alert" role="alert">Could not load classwork. <button className="g5-button g5-button--quiet" onClick={() => setLoad(load + 1)}>Retry</button></p>}
      {memberships.length > 0 && <section className="v2-panel v2-todo" aria-labelledby="v2-todo-title">
        <h2 className="g5-heading" id="v2-todo-title">To do</h2>
        {memberships.length > 1 && <div className="v2-actions v2-todo-filters" role="group" aria-label="Filter assignments by class">
          <button className="g5-button" aria-pressed={classFilter === 'all'} onClick={() => setClassFilter('all')}>All classes</button>
          {memberships.map(item => <button className="g5-button" aria-pressed={classFilter === item.id} key={item.id} onClick={() => setClassFilter(item.id)}>{item.name}</button>)}
        </div>}
        {pending.length ? <ul>
          <li className="v2-todo-columns" aria-hidden="true"><span>Assignment</span><span>Due</span><span>Status</span><span /></li>
          {pending.map(assignment => {
            const due = new Date(assignment.dueAt)
            const overdue = due.getTime() < now
            const complete = assignment.answered >= assignment.questionCount
            const format = now && due.getFullYear() !== new Date(now).getFullYear() ? yearFormat : dateFormat
            return <li key={assignment.id}>
              <div><strong>{assignment.title}</strong><p className="g5-caption v2-todo-class">{assignment.className}</p></div>
              <div><span className="v2-todo-label">Due </span><div>{format.format(due)} {overdue && <span className="v2-alert">Overdue</span>}</div><div className="g5-caption g5-muted">{clockFormat.format(due)}</div></div>
              <div><span className="v2-todo-label">Status </span>{complete ? 'Ready to submit' : assignment.started ? 'In progress' : 'Not started'}</div>
              <Link className="g5-button g5-button--primary" href={v2Route('/v2/classroom?work=' + encodeURIComponent(assignment.id))}>{complete ? 'Review' : 'Start'}</Link>
            </li>
          })}
        </ul> : <p className="v2-status">Nothing due soon.</p>}
        <footer className="v2-todo-footer"><Link className="g5-button g5-button--quiet" href={v2Route('/v2/classroom')}>View all assignments <span aria-hidden="true">→</span></Link></footer>
      </section>}
      <section aria-labelledby="v2-courses-title">
        <div className="v2-section-title">
          <h1 className="g5-title" id="v2-courses-title">My courses</h1>
          {ready && selected.length > 0 && <Link className="g5-button g5-button--quiet" href={v2Route('/v2/onboarding?edit=1')}>Edit courses</Link>}
        </div>
        {!ready ? <p className="g5-skeleton" role="status">Loading your courses…</p> : selected.length ? <>
          {world && <WorldStudyCard name={world.name} art={world.art} />}
          {otherCourses.length > 0 && <div className="v2-course-grid">
            {otherCourses.map(course => v2CourseComingSoon(course.id, worldOnly)
              ? <div className="v2-panel v2-course-card v2-course-unavailable" key={course.id}>
                <div><strong className="g5-heading">{course.name}</strong><div className="g5-caption g5-muted">Coming soon</div></div>
                <img src={v2Art + course.art} alt="" />
              </div> : <Link className="v2-panel v2-course-card" key={course.id} href={v2Route('/v2/course?course=' + course.id)}>
                <strong className="g5-heading">{course.name}</strong><img src={v2Art + course.art} alt="" />
              </Link>)}
          </div>}
        </> : <section className="v2-panel"><h2 className="g5-heading">No courses selected</h2><Link href={v2Route('/v2/onboarding')} className="g5-button g5-button--primary">Choose my courses</Link></section>}
        {(usesCleanV2Routes() || questionTotal !== null) && <div className="v2-dashboard-meta">
          {usesCleanV2Routes() && <p><Link className="g5-link" href="/courses">Browse all AP courses</Link></p>}
          {questionTotal !== null && <p className="g5-caption g5-muted" aria-live="polite">{questionTotal.toLocaleString()} lifetime questions answered</p>}
        </div>}
      </section>
    </main>
  </>
}
