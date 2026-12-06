import Link from 'next/link'
import { v2Route } from '@/lib/v2/routes'
import { redirect } from 'next/navigation'
import { V2Header } from '@/components/v2/V2Chrome'
import { V2SceneBackdrop } from '@/components/v2/V2Interaction'
import { selectV2Topics, getV2CourseOutline } from '@/lib/v2/course-outline'
import { isFullSwitch } from '@/lib/v2/full-switch'
import { v2Art, v2CourseComingSoon, v2Courses } from '@/lib/v2/shell'
import { loadUnitWrittenPractice } from '@/lib/v2/unit-written'
import { unitWrittenHref } from '../study/written/paths'

const courseAssets = '/v2-assets/screens/course/assets/'
const activities = [
  { title: 'MCQs', description: 'Answer AP-style questions.', slug: 'mcq', art: courseAssets + 'panda-mcq-v1.png' },
  { title: 'FRQs', description: 'Write short answers and essays.', slug: 'written', art: courseAssets + 'panda-frq-v1.png' },
  { title: 'Study Guide', description: 'Review key ideas by topic.', slug: 'guide', art: v2Art + 'world-history-belly-down-v3-tucked-legs.png' },
  { title: 'Vocab', description: 'Use flashcards or recall terms.', slug: 'vocab', art: courseAssets + 'panda-vocab-v1.png' },
]
const visibleTopics = 4

export default async function ActivitiesPage({ searchParams }: {
  searchParams: Promise<{ course?: string; topics?: string; view?: string; preferredTopic?: string | string[] }>
}) {
  const { course = 'world', topics, view, preferredTopic } = await searchParams
  if (v2CourseComingSoon(course, !isFullSwitch())) redirect(v2Route('/v2/course?course=' + encodeURIComponent(course)))
  const [outline, writing] = await Promise.all([
    getV2CourseOutline(course),
    course === 'world' && view !== 'written' ? loadUnitWrittenPractice() : null,
  ])
  const selection = selectV2Topics(topics, outline)
  const selectedGroups = outline.map(unit => ({ ...unit, topics: unit.topics.filter(topic => selection.includes(topic.id)) })).filter(unit => unit.topics.length)
  const selectedTopics = selectedGroups.flatMap(unit => unit.topics)
  const activityScope = new URLSearchParams({ course, topics: selection.join(',') })
  if (typeof preferredTopic === 'string' && selection.includes(preferredTopic)) activityScope.set('preferredTopic', preferredTopic)
  const firstWrittenUnit = selectedGroups.find(unit => writing?.units.some(entry => entry.unit === String(unit.id)))
  const written = firstWrittenUnit
    ? unitWrittenHref(String(firstWrittenUnit.id), { topics: selection.join(','), from: 'activities', preferredTopic: activityScope.get('preferredTopic') ?? undefined })
    : v2Route('/v2/activities?' + activityScope + '&view=written')
  const options = view === 'written' ? ['saq', 'dbq', 'leq'].map(slug => ({
    title: slug.toUpperCase(), description: undefined, slug, art: courseAssets + 'panda-frq-v1.png',
  })) : activities
  const change = v2Route('/v2/course?' + activityScope + '&from=activities')
  const courseName = v2Courses.find(item => item.id === course)?.name
  return <>
    <V2SceneBackdrop variant="material" />
    <V2Header><Link className="g5-button" href={v2Route(view === 'written' ? '/v2/activities?' + activityScope : '/v2/dashboard')}>
      {view === 'written' ? 'Activities' : 'My courses'}</Link></V2Header>
    <main className="v2-main v2-activities">
      <div className="v2-activities-title">
        {courseName && <p className="g5-caption g5-muted">{courseName}</p>}
        <h1 className="g5-title">{view === 'written' ? 'Choose a free-response format' : 'Choose an activity'}</h1>
      </div>
      {selection.length === 0 ? <section className="v2-panel"><p>Choose topics to get started.</p><Link className="g5-button g5-button--primary" href={change}>Choose topics</Link></section> : <>
        <section className="v2-panel v2-material v2-topic-summary" aria-labelledby="v2-your-topics">
          <div>
            <h2 className="g5-caption g5-muted" id="v2-your-topics">Your topics</h2>
            <ul role="list">
              {selectedTopics.slice(0, visibleTopics).map(topic => <li key={topic.id}>
                <span className="v2-topic-code">{topic.id}</span> {topic.title}
              </li>)}
            </ul>
            {selectedTopics.length > visibleTopics && <p className="g5-caption g5-muted">+{selectedTopics.length - visibleTopics} more selected</p>}
          </div>
          <Link className="g5-button g5-button--quiet" href={change}>Edit topics</Link>
        </section>
        <nav className="v2-activity-grid" aria-label={view === 'written' ? 'Free-response formats' : 'Study activities'}>
          {options.map(option => <Link key={option.slug} className="v2-panel v2-activity" href={option.slug === 'written' ? written : v2Route('/v2/study/' + option.slug + '?' + activityScope)}>
            <div className="v2-activity-copy">
              <strong>{option.title}</strong>
              {option.description && <p>{option.description}</p>}
            </div>
            <img src={option.art} alt="" />
          </Link>)}
        </nav>
      </>}
    </main>
  </>
}
