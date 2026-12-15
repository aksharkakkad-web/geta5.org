import Link from 'next/link'
import { ChevronDown } from 'lucide-react'
import { isHistoryReleaseCourse, usesHistoryCourses, v2Route } from '@/lib/v2/routes'
import { redirect } from 'next/navigation'
import { V2Header } from '@/components/v2/V2Chrome'
import { V2SceneBackdrop } from '@/components/v2/V2Interaction'
import { selectV2Topics, getV2CourseOutline } from '@/lib/v2/course-outline'
import { isFullSwitch } from '@/lib/v2/full-switch'
import { v2Art, v2CourseComingSoon, v2Courses } from '@/lib/v2/shell'
import { loadCalcReleasedPractice, loadUnitWrittenPractice } from '@/lib/v2/unit-written'
import { getServerStudyPackages } from '@/lib/v2/study-server'
import { loadHistoryReleasedPractice } from '@/lib/v2/course-release'
import { unitWrittenHref } from '../study/written/paths'

const courseAssets = '/v2-assets/screens/course/assets/'
const activities = [
  { title: 'Vocab', slug: 'vocab', art: courseAssets + 'panda-vocab-v1.png' },
  { title: 'MCQs', slug: 'mcq', art: courseAssets + 'panda-mcq-v1.png' },
  { title: 'FRQs', slug: 'written', art: courseAssets + 'panda-frq-v1.png' },
  { title: 'Study Guide', slug: 'guide', art: v2Art + 'world-history-belly-down-v3-tucked-legs.png' },
]
const calcActivities = [
  { title: 'Study Guide', slug: 'guide', art: v2Art + 'calculus-ab-straightedge-v1.png' },
  { title: 'Formulas & Concepts', slug: 'vocab', art: courseAssets + 'panda-vocab-v1.png' },
  { title: 'Practice Questions', slug: 'numeric', art: courseAssets + 'panda-mcq-v1.png' },
  { title: 'MCQs', slug: 'mcq', art: courseAssets + 'panda-mcq-v1.png' },
  { title: 'Released FRQs', slug: 'written', art: courseAssets + 'panda-frq-v1.png' },
]
export default async function ActivitiesPage({ searchParams }: {
  searchParams: Promise<{ course?: string; topics?: string; view?: string; preferredTopic?: string | string[] }>
}) {
  const { course = 'world', topics, view, preferredTopic } = await searchParams
  if (v2CourseComingSoon(course, !isFullSwitch())) redirect(v2Route('/v2/course?course=' + encodeURIComponent(course)))
  const calc = course === 'calc-ab'
  const history = isHistoryReleaseCourse(course) && usesHistoryCourses() ? course : undefined
  const [outline, writing, packets] = await Promise.all([
    getV2CourseOutline(course),
    history ? loadHistoryReleasedPractice(history) : calc ? loadCalcReleasedPractice()
      : course === 'world' && view !== 'written' ? loadUnitWrittenPractice() : null,
    calc ? getServerStudyPackages() : [],
  ])
  const selection = selectV2Topics(topics, outline)
  const selectedGroups = outline.map(unit => ({ ...unit, topics: unit.topics.filter(topic => selection.includes(topic.id)) })).filter(unit => unit.topics.length)
  const singleTopic = selection.length === 1 ? selectedGroups[0]?.topics[0] : undefined
  const scopeLabel = selectedGroups.length === 1 ? 'in Unit ' + selectedGroups[0].id : 'across ' + selectedGroups.length + ' units'
  const activityScope = new URLSearchParams({ course, topics: selection.join(',') })
  if (typeof preferredTopic === 'string' && selection.includes(preferredTopic)) activityScope.set('preferredTopic', preferredTopic)
  const firstWrittenUnit = selectedGroups.find(unit => writing?.units.some(entry => entry.unit === String(unit.id) && entry.entries.length > 0))
  const writtenScope = { topics: selection.join(','), from: 'activities' as const, preferredTopic: activityScope.get('preferredTopic') ?? undefined }
  const written = firstWrittenUnit
    ? unitWrittenHref(String(firstWrittenUnit.id), { ...writtenScope, course: history ?? (calc ? 'calc-ab' : undefined) })
    : calc ? unitWrittenHref('all', { ...writtenScope, course: 'calc-ab' }) : v2Route('/v2/activities?' + activityScope + '&view=written')
  const writtenFormats = !history && !calc && view === 'written'
  const hasCalcMcqs = calc && packets.some(packet => packet.course === course && selection.includes(packet.topic) && packet.activities.mcq)
  const options = calc ? calcActivities.filter(option => option.slug !== 'mcq' || hasCalcMcqs)
    : writtenFormats ? ['saq', 'dbq', 'leq'].map(slug => ({
    title: slug.toUpperCase(), slug, art: courseAssets + 'panda-frq-v1.png',
  })) : activities.filter(option => option.slug !== 'written' || !history || Boolean(firstWrittenUnit))
  const change = v2Route('/v2/course?' + activityScope + '&from=activities')
  const courseName = v2Courses.find(item => item.id === course)?.name
  return <>
    <V2SceneBackdrop variant="material" />
    <V2Header><Link className="g5-button" href={v2Route(writtenFormats ? '/v2/activities?' + activityScope : '/v2/dashboard')}>
      {writtenFormats ? 'Activities' : 'My courses'}</Link></V2Header>
    <main className="v2-main v2-activities">
      <div className="v2-activities-title">
        {courseName && <p className="g5-caption g5-muted">{courseName}</p>}
        <h1 className="g5-title">{writtenFormats ? 'Choose a free-response format' : 'Choose an activity'}</h1>
      </div>
      {selection.length === 0 ? <section className="v2-panel"><p>Choose topics to get started.</p><Link className="g5-button g5-button--primary" href={change}>Choose topics</Link></section> : <>
        <details className="v2-topic-summary">
          <summary className="g5-button v2-topic-summary-trigger">
            {singleTopic
              ? <span><span className="v2-topic-code">{singleTopic.id}</span> {singleTopic.title}</span>
              : <span>{selection.length} topics {scopeLabel}</span>}
            <ChevronDown size={16} aria-hidden />
          </summary>
          <div className="v2-topic-summary-content">
            <Link className="g5-button g5-button--quiet" href={change}>Change topics</Link>
            {!singleTopic && <ul className="v2-topic-summary-groups" role="list" aria-label="Selected topics by unit">
              {selectedGroups.map(unit => <li key={unit.id}>
                <p className="g5-caption"><strong>Unit {unit.id}</strong></p>
                <ul role="list">
                  {unit.topics.map(topic => <li key={topic.id}>
                    <span className="v2-topic-code">{topic.id}</span> {topic.title}
                  </li>)}
                </ul>
              </li>)}
            </ul>}
          </div>
        </details>
        <nav className="v2-activity-grid" aria-label={writtenFormats ? 'Free-response formats' : 'Study activities'}>
          {options.map(option => <Link key={option.slug} className="v2-panel v2-activity" href={option.slug === 'written' ? written : v2Route('/v2/study/' + option.slug + '?' + activityScope)}>
            <strong>{option.title}</strong>
            <img src={option.art} alt="" />
          </Link>)}
        </nav>
      </>}
    </main>
  </>
}
