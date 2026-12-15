import Link from 'next/link'
import type { Metadata } from 'next'
import { isHistoryReleaseCourse, usesCleanV2Routes, v2Route } from '@/lib/v2/routes'
import { V2Course } from '@/components/v2/V2Course'
import { V2Header } from '@/components/v2/V2Chrome'
import { selectV2Topics, getV2CourseOutline } from '@/lib/v2/course-outline'
import { isFullSwitch } from '@/lib/v2/full-switch'
import { v2CourseComingSoon, v2Courses } from '@/lib/v2/shell'

type CoursePageProps = { searchParams: Promise<{ course?: string; topics?: string; from?: string; preferredTopic?: string }> }

export async function generateMetadata({ searchParams }: CoursePageProps): Promise<Metadata> {
  const { course = 'world' } = await searchParams
  if (!usesCleanV2Routes() || v2CourseComingSoon(course, true)) return {}
  if (isHistoryReleaseCourse(course)) {
    const name = v2Courses.find(item => item.id === course)?.name
    if (!name) return {}
    return {
      title: name + ' | GetA5',
      description: 'Study ' + name + ' with topic guides, vocabulary, and practice questions.',
      alternates: { canonical: v2Route('/v2/course?course=' + course) },
      robots: { index: true, follow: true },
    }
  }
  if (course !== 'world' && course !== 'calc-ab') return {}
  if (course === 'calc-ab') return {
    title: 'AP Calculus AB | GetA5',
    description: 'Study AP Calculus AB with unit guides, formulas, and practice questions.',
    alternates: { canonical: v2Route('/v2/course?course=calc-ab') },
    robots: { index: true, follow: true },
  }
  return {
    title: 'AP World History: Modern | GetA5',
    description: 'Study AP World History with topic guides, vocabulary, and practice questions.',
    alternates: { canonical: v2Route('/v2/course?course=world') },
    robots: { index: true, follow: true },
  }
}

export default async function CoursePage({ searchParams }: CoursePageProps) {
  const { course = 'world', topics, from, preferredTopic } = await searchParams
  const fullSwitch = isFullSwitch()
  if (v2CourseComingSoon(course, !fullSwitch)) {
    return <>
      <V2Header />
      <main className="v2-main">
        <section className="v2-panel">
          <h1 className="g5-title">{v2Courses.find(item => item.id === course)?.name}</h1>
          <p>Coming soon</p>
          <Link className="g5-button g5-button--primary" href={v2Route('/v2/dashboard')}>Back to dashboard</Link>
        </section>
      </main>
    </>
  }
  const outline = await getV2CourseOutline(course)
  const initial = selectV2Topics(topics, outline)
  const current = typeof preferredTopic === 'string' && initial.includes(preferredTopic) ? preferredTopic : undefined
  return <V2Course key={course + ':' + (topics ?? '')} courseId={course} units={outline}
    initial={initial} preferredTopic={current} fromActivity={from === 'activities'}
    fullSwitch={fullSwitch} />
}
