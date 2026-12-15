import type { Metadata } from 'next'
import Link from 'next/link'
import { V2Backdrop, V2Header } from '@/components/v2/V2Chrome'
import { isFullSwitch } from '@/lib/v2/full-switch'
import { usesCleanV2Routes, v2Route } from '@/lib/v2/routes'
import { v2Art, v2CourseComingSoon, v2OrderedCourses } from '@/lib/v2/shell'

export function generateMetadata(): Metadata {
  return {
    title: 'Browse AP courses | GetA5',
    description: 'See which AP courses are available to study on GetA5.',
    ...(usesCleanV2Routes() ? { alternates: { canonical: '/courses' }, robots: { index: true, follow: true } } : {}),
  }
}

export default function CoursesPage() {
  const worldOnly = !isFullSwitch()

  return <>
    <V2Backdrop />
    <V2Header href="/v2">
      <Link className="g5-button g5-button--quiet" href={v2Route('/v2/dashboard')}>My courses</Link>
    </V2Header>
    <main className="v2-main">
      <div className="v2-section-title">
        <h1 className="g5-title">Browse all AP courses</h1>
      </div>
      <div className="v2-course-grid">
        {v2OrderedCourses(worldOnly).map(course => {
          const comingSoon = v2CourseComingSoon(course.id, worldOnly)
          const artwork = <img src={v2Art + course.art} width={102} height={102} alt="" loading={comingSoon ? 'lazy' : 'eager'} />
          return comingSoon
            ? <article className="v2-panel v2-course-card v2-course-unavailable" key={course.id}>
                <div>
                  <h2 className="g5-heading">{course.name}</h2>
                  <span className="g5-caption g5-muted">Coming soon</span>
                </div>
                {artwork}
              </article>
            : <Link className="v2-panel v2-course-card" key={course.id} href={v2Route('/v2/course?course=' + course.id)}>
                <h2 className="g5-heading">{course.name}</h2>
                {artwork}
              </Link>
        })}
      </div>
    </main>
  </>
}
