import { usesCalcAbCourse, v2Route } from '@/lib/v2/routes'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { V2Header } from '@/components/v2/V2Chrome'
import { V2SceneBackdrop } from '@/components/v2/V2Interaction'
import { getV2CourseOutline, selectV2Topics, worldOutline } from '@/lib/v2/course-outline'
import { STUDY_LABELS } from '@/lib/v2/study-types'
import { StudyBackLink } from '@/components/v2/study/StudyShared'
import { loadCalcReleasedPractice, loadUnitWrittenPractice, type UnitWrittenEntry } from '@/lib/v2/unit-written'
import { mayReadRestrictedMaterial } from '../access'
import { UnitWrittenGate } from './Gate'
import { unitWrittenHref, type UnitWrittenScope } from './paths'
import { ReleasedMark, ReleasedMarks } from './ReleasedMarks'
import './written.css'

export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, unknown>> }) {
  const calc = (await searchParams).course === 'calc-ab'
  return { title: `${calc ? 'AP Calculus AB' : 'AP World History'} written practice | GetA5` }
}

function OfficialPdf({ url, page, label, task }: { url: string; page?: number; label: string; task: string }) {
  const caption = page ? `${label} · p. ${page}` : label
  return <a className="g5-button" href={page ? new URL('#page=' + page, url).href : url}
    target="_blank" rel="noopener noreferrer"
    aria-label={`${label} for ${task}${page ? ', PDF page ' + page : ''} (opens in a new tab)`}>{caption}</a>
}

function WritingTask({ entry }: { entry: UnitWrittenEntry }) {
  return <li className="v2-writing-task">
    <div className="v2-writing-task-info">
      <p className="g5-caption g5-muted">{entry.activity === 'frq' ? 'FRQ' : STUDY_LABELS[entry.activity]} · {entry.kind === 'original' ? `Topic ${entry.topic}` : 'College Board'}</p>
      <h3>{entry.label}</h3>
      {entry.kind === 'released' && entry.formatNote && <p className="g5-caption g5-muted">{entry.formatNote}</p>}
    </div>
    <div className="v2-actions">
      {entry.kind === 'released' ? <>
        <OfficialPdf url={entry.questionUrl} page={entry.questionPage} label="Open question" task={entry.label} />
        <OfficialPdf url={entry.rubricUrl} page={entry.rubricPage} label="Scoring guidelines" task={entry.label} />
      </> : <Link className="g5-button g5-button--primary" href={v2Route('/v2/study/saq?' + new URLSearchParams({
        course: 'world', topics: entry.topic, topic: entry.topic, revision: entry.revision,
      }))}>Start SAQ</Link>}
    </div>
    {entry.kind === 'released' && <ReleasedMark id={entry.id} label={entry.label} />}
  </li>
}

export default async function UnitWrittenPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const search = await searchParams
  const calc = search.course === 'calc-ab'
  if (calc && !usesCalcAbCourse()) notFound()
  const course = calc ? 'calc-ab' : 'world'
  const [practice, outline] = await Promise.all([
    calc ? loadCalcReleasedPractice() : loadUnitWrittenPractice(),
    calc ? getV2CourseOutline(course) : worldOutline,
  ])
  if (!practice) notFound()

  const topics = selectV2Topics(search.topics, outline)
  const fromActivities = search.from === 'activities'
  const selectedUnits = new Set(topics.map(topic => topic.split('.')[0]))
  const scopedUnits = practice.units.filter(unit => !fromActivities || selectedUnits.has(unit.unit))
  const units = practice.allReleased ? [...scopedUnits, { unit: 'all', entries: practice.allReleased }] : scopedUnits
  const current = search.unit === undefined
    ? units.find(unit => selectedUnits.has(unit.unit)) ?? units[0]
    : units.find(unit => unit.unit === search.unit)
  if (!current) notFound()

  const preferredTopic = typeof search.preferredTopic === 'string' && topics.includes(search.preferredTopic)
    ? search.preferredTopic : undefined
  const scope: UnitWrittenScope = { course, topics: topics.join(','), from: fromActivities ? 'activities' : undefined, preferredTopic }
  const returnQuery = new URLSearchParams({ course })
  if (scope.topics) returnQuery.set('topics', scope.topics)
  if (fromActivities && preferredTopic) returnQuery.set('preferredTopic', preferredTopic)
  const back = v2Route((fromActivities ? '/v2/activities?' : '/v2/course?') + returnQuery)
  const href = unitWrittenHref(current.unit, scope)
  const unitTitle = outline.find(unit => String(unit.id) === current.unit)?.title
  const canRead = await mayReadRestrictedMaterial()
  const releasedIds = (practice.allReleased ?? current.entries.filter(entry => entry.kind === 'released')).map(entry => entry.id)
  const tasks = canRead && current.entries.length ? <ul className="v2-writing-tasks" aria-label="Questions">
    {current.entries.map(entry => <WritingTask entry={entry} key={entry.id} />)}
  </ul> : canRead ? <p className="g5-caption g5-muted">Choose All questions to browse the released bank.</p> : null

  return <>
    <V2SceneBackdrop variant="material" />
    <V2Header><StudyBackLink href={back} label={fromActivities ? 'Back to activities' : 'Back to topics'} /></V2Header>
    <main className="v2-main v2-unit-writing">
      <header className="v2-writing-heading">
        <div>
          <p className="g5-caption g5-muted">{calc ? 'AP Calculus AB' : 'AP World History: Modern'}</p>
          <h1 className="g5-title">Written practice</h1>
        </div>
        <img src="/v2-assets/screens/course/assets/panda-frq-v1.png" alt="" width={104} height={104} />
      </header>
      <UnitWrittenGate href={href}>
        {canRead ? <section className="v2-panel v2-writing-panel" aria-labelledby="writing-unit">
          {units.length > 1 && <nav className="v2-actions v2-writing-units" aria-label="Written practice units">
            {units.map(unit => <Link className="g5-button" key={unit.unit} aria-current={unit === current ? 'page' : undefined}
              href={unitWrittenHref(unit.unit, scope)}>{unit.unit === 'all' ? 'All questions' : 'Unit ' + unit.unit}</Link>)}
          </nav>}
          <div className="v2-writing-unit-heading">
            {current.unit !== 'all' && <p className="g5-caption g5-muted">Unit {current.unit}</p>}
            <h2 className="g5-heading" id="writing-unit">{current.unit === 'all' ? 'All released FRQs' : unitTitle ?? 'Written practice'}</h2>
            <p className="g5-caption g5-muted">{calc ? 'Solve on paper, then check the official scoring guidelines.' : 'College Board PDFs are unscored practice outside GetA5.'}</p>
          </div>
          {releasedIds.length ? <ReleasedMarks course={course} unit={calc ? 'all' : current.unit} ids={releasedIds}>{tasks}</ReleasedMarks> : tasks}
        </section> : null}
      </UnitWrittenGate>
      {practice.staging && <p className="g5-caption g5-muted v2-writing-staging">Staging content</p>}
    </main>
  </>
}
