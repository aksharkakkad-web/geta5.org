'use client'

import Link from 'next/link'
import { usesCleanV2Routes, v2Route } from '@/lib/v2/routes'
import { useEffect, useState } from 'react'
import { v2AccountHeaders } from '@/lib/v2/account-context-client'
import type { ClassroomSnapshot } from '@/lib/v2/classroom-model'
import { v2Art, v2CourseComingSoon, v2OrderedCourses, type v2Courses } from '@/lib/v2/shell'
import type { ChangelogEntry } from '@/utils/changelog'
import { V2DashboardFeedback } from './V2DashboardFeedback'
import { V2ReleaseUpdates } from './V2ReleaseUpdates'
import { V2Header } from './V2Chrome'
import { V2Loading } from './V2Loading'
import { useV2 } from './V2Provider'

const threeDays = 72 * 60 * 60 * 1000
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const yearFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const clockFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
function DashboardCourseCard({ course, unavailable }: { course: typeof v2Courses[number]; unavailable: boolean }) {
  const art = <img src={v2Art + course.art} alt="" decoding="async" draggable={false} />
  if (unavailable) return <article className="v2-panel v2-dashboard-course v2-course-unavailable">
    <div><h2>{course.name}</h2><p className="g5-caption g5-muted">Coming soon</p></div>
    {art}
  </article>

  return <Link className="v2-panel v2-dashboard-course" href={v2Route('/v2/course?course=' + course.id)}>
    <h2>{course.name}</h2>
    {art}
  </Link>
}

export function V2Dashboard({ worldOnly = false, updates = [] }: { worldOnly?: boolean; updates?: ChangelogEntry[] }) {
  const { courses, authenticated, configured, ready, accountError, openSignIn } = useV2()
  const [snapshot, setSnapshot] = useState<ClassroomSnapshot | null>(null)
  const [classFilter, setClassFilter] = useState('all')
  const [classError, setClassError] = useState(false)
  const [classLoaded, setClassLoaded] = useState(false)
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
    }).finally(() => {
      if (!controller.signal.aborted) setClassLoaded(true)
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
  const selected = v2OrderedCourses(worldOnly).filter(course => courses?.includes(course.id) || memberships.some(item => item.course === course.id))
  const courseLayout = selected.length >= 5 ? 'grid' : selected.length >= 3 ? 'list' : selected.length === 1 ? 'single' : 'pair'
  const pending = (snapshot?.studentReleases ?? []).filter(assignment => {
    const due = Date.parse(assignment.dueAt)
    const dashboardFrom = assignment.dashboardFrom ? Date.parse(assignment.dashboardFrom) : NaN
    const visibleBy = Number.isFinite(dashboardFrom) ? Math.min(due - threeDays, dashboardFrom) : due - threeDays
    return !assignment.receivedAt && (classFilter === 'all' || assignment.classId === classFilter) &&
      Date.parse(assignment.releaseAt) <= now && visibleBy <= now
  }).sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt) || a.id.localeCompare(b.id)).slice(0, 3)

  return <div className="v2-dashboard-page">
    <div className="v2-dashboard-scenery" aria-hidden="true" />
    <V2Header>
      <Link className="v2-dashboard-nav-action" href={v2Route('/v2/classroom?join=1')}>Join a class</Link>
      <V2DashboardFeedback />
      {usesCleanV2Routes() && ready && configured && !authenticated
        ? <button className="g5-button" type="button" aria-haspopup="dialog"
          onClick={event => openSignIn(v2Route('/v2/dashboard'), event.currentTarget)}>Log in</button>
        : <Link className="v2-dashboard-avatar" href={v2Route('/v2/account')} aria-label="Account">
          <img src="/icon.png" width={38} height={38} alt="" />
        </Link>}
    </V2Header>
    <main className="v2-main v2-dashboard">
      {accountError && <p className="v2-alert" role="alert">{accountError} <button className="g5-button g5-button--quiet" onClick={() => location.reload()}>Retry</button></p>}
      {classError && <p className="v2-alert" role="alert">Could not load classwork. <button className="g5-button g5-button--quiet" onClick={() => setLoad(load + 1)}>Retry</button></p>}
      <section aria-labelledby="v2-courses-title">
        <div className="v2-section-title">
          <h1 className="g5-title" id="v2-courses-title">My courses</h1>
          {ready && <Link className="g5-button v2-dashboard-manage" href={v2Route('/v2/onboarding?edit=1')}>Manage courses</Link>}
        </div>
        {!ready ? <V2Loading layout="courses" message="Loading your courses…" /> : selected.length > 0
          ? <div className="v2-dashboard-courses" data-layout={courseLayout}>
            {selected.map(course => <DashboardCourseCard key={course.id} course={course} unavailable={v2CourseComingSoon(course.id, worldOnly)} />)}
          </div>
          : <p className="v2-panel v2-dashboard-empty">Use Manage courses to add your first AP course.</p>}
      </section>
      {ready && authenticated && configured && !classLoaded && <div className="v2-panel v2-todo">
        <V2Loading layout="rows" message="Loading your assignments…" />
      </div>}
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
      {ready && updates.length > 0 && <div className="v2-dashboard-updates"><V2ReleaseUpdates entries={updates} /></div>}
    </main>
  </div>
}
