'use client'

import { v2Route } from '@/lib/v2/routes'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { courseName } from '@/lib/v2/classroom-client'
import type { ClassPeriod, TeacherRelease } from '@/lib/v2/classroom-model'
import { assignmentStatus, groupByCourse } from './teacher-list'
import '@/app/v2/classroom/class-overview.css'

/** Proposed route for one class overview; the workspace must parse `overview` when this is integrated. */
export const overviewHref = (id: string) => v2Route(`/v2/classroom?teacher=1&overview=${encodeURIComponent(id)}`)

const plural = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`

export type ClassIndexRow = {
  id: string
  dueReleases: number
  dueExpected: number
  dueSubmitted: number
  open: number
  scheduled: number
}

/**
 * Per-class figures from snapshot release rows. Each class is summed on its own; periods never mix.
 * Archived releases are left out, matching the class overview.
 */
export function classIndexRows(classes: ClassPeriod[], releases: TeacherRelease[], now: number): ClassIndexRow[] {
  return classes.map(period => {
    const row: ClassIndexRow = { id: period.id, dueReleases: 0, dueExpected: 0, dueSubmitted: 0, open: 0, scheduled: 0 }
    for (const release of releases) {
      if (release.classId !== period.id) continue
      const status = assignmentStatus(release, now)
      if (status === 'Archived') continue
      if (status === 'Scheduled') row.scheduled += 1
      else if (status === 'Open') row.open += 1
      else {
        row.dueReleases += 1
        row.dueExpected += release.eligible
        row.dueSubmitted += Math.min(release.submitted, release.eligible)
      }
    }
    return row
  })
}

export default function ClassOverviewIndex({ classes, releases, selectedId }: {
  classes: ClassPeriod[]
  releases: TeacherRelease[]
  selectedId?: string
}) {
  const [now] = useState(() => Date.now())
  const groups = useMemo(() => groupByCourse(classes), [classes])
  const rows = useMemo(() => new Map(classIndexRows(classes, releases, now).map(row => [row.id, row])), [classes, releases, now])

  return <section className="v2-overview-index" aria-labelledby="v2-overview-index-title">
    <header className="v2-teacher-heading">
      <div>
        <h1 className="g5-title" id="v2-overview-index-title">Class overview</h1>
        <p className="g5-muted">Open a class to see its due work, missing work and MCQ accuracy. Each class is reported on its own.</p>
      </div>
    </header>
    {!groups.length && <p className="g5-muted v2-teacher-empty">Add a class to see its overview.</p>}
    {groups.map(([course, periods]) => <section className="v2-overview-index-group" key={course} aria-labelledby={`v2-overview-course-${course}`}>
      <h2 className="g5-caption v2-overview-index-course" id={`v2-overview-course-${course}`}>{courseName(course)}</h2>
      <ul className="v2-overview-index-list">
        {periods.map(period => {
          const row = rows.get(period.id)!
          const percent = row.dueExpected ? Math.round(row.dueSubmitted * 100 / row.dueExpected) : null
          return <li key={period.id} className="v2-overview-index-row">
            <div className="v2-overview-index-name">
              <Link className="v2-teacher-title-link" href={overviewHref(period.id)}
                aria-label={`Open overview for ${courseName(course)}, ${period.name}`}
                aria-current={period.id === selectedId ? 'page' : undefined}>{period.name}</Link>
              <span className="g5-caption g5-muted">{plural(period.studentCount || 0, 'student')}</span>
            </div>
            <div className="v2-overview-index-figure">
              <span className="g5-caption g5-muted">Due work submitted</span>
              {row.dueReleases
                ? <span><strong>{row.dueSubmitted} / {row.dueExpected}</strong>{percent !== null && <span className="g5-muted"> · {percent}%</span>}</span>
                : <span className="g5-muted">Nothing past due</span>}
            </div>
            <div className="v2-overview-index-figure">
              <span className="g5-caption g5-muted">Assignments</span>
              <span>{row.dueReleases + row.open + row.scheduled
                ? [row.dueReleases && `${row.dueReleases} past due`, row.open && `${row.open} open`, row.scheduled && `${row.scheduled} scheduled`].filter(Boolean).join(' · ')
                : <span className="g5-muted">None yet</span>}</span>
            </div>
          </li>
        })}
      </ul>
    </section>)}
  </section>
}
