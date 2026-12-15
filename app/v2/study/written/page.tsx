import { isHistoryReleaseCourse, usesCalcAbCourse, usesHistoryCourses, v2Route } from '@/lib/v2/routes'
import { ArrowRight, ChevronDown } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { V2Header } from '@/components/v2/V2Chrome'
import { V2SceneBackdrop } from '@/components/v2/V2Interaction'
import { getV2CourseOutline, selectV2Topics, worldOutline } from '@/lib/v2/course-outline'
import { STUDY_LABELS } from '@/lib/v2/study-types'
import { v2Courses } from '@/lib/v2/shell'
import { StudyBackLink } from '@/components/v2/study/StudyShared'
import { loadCalcReleasedPractice, loadUnitWrittenPractice, type ReleasedEntry, type UnitWrittenEntry } from '@/lib/v2/unit-written'
import { loadHistoryReleasedPractice, loadHistoryReleasedQuestion } from '@/lib/v2/course-release'
import { mayReadRestrictedMaterial } from '../access'
import { UnitWrittenGate } from './Gate'
import { unitWrittenHref, type UnitWrittenScope } from './paths'
import { ReleasedMark, ReleasedMarks, ReleasedStatus } from './ReleasedMarks'
import { ReleasedResponse } from './ReleasedResponse'
import { calcNativeQuestions } from '@/lib/v2/calc-released-bank'
import { getWorldReleasedQuestion } from '@/lib/v2/world-released-bank'
import './written.css'

export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, unknown>> }) {
  const { course } = await searchParams
  const name = isHistoryReleaseCourse(course) && usesHistoryCourses() ? v2Courses.find(entry => entry.id === course)?.name
    : course === 'calc-ab' ? 'AP Calculus AB' : 'AP World History'
  return { title: `${name ?? 'AP'} written practice | GetA5` }
}

function writingFormat(entry: UnitWrittenEntry) {
  if (entry.kind === 'released' && entry.formatLabel) return entry.formatLabel
  return entry.activity === 'frq' ? 'FRQ' : STUDY_LABELS[entry.activity]
}

function originalWritingHref(entry: Extract<UnitWrittenEntry, { kind: 'original' }>, scope: UnitWrittenScope) {
  const params = new URLSearchParams({
    course: scope.course ?? 'world', topics: entry.topic, topic: entry.topic, revision: entry.revision,
  })
  if (scope.course === 'apush') {
    params.set('writingFrom', scope.from ?? 'course')
    if (scope.topics) params.set('writingTopics', scope.topics)
    if (scope.preferredTopic) params.set('writingPreferredTopic', scope.preferredTopic)
  }
  return v2Route('/v2/study/' + entry.activity + '?' + params)
}

function WrittenList({ entries, unit, scope }: { entries: UnitWrittenEntry[]; unit: string; scope: UnitWrittenScope }) {
  return <ul className="v2-writing-tasks" aria-label="Questions" role="list">
    {entries.map(entry => {
      const href = entry.kind === 'released' ? unitWrittenHref(unit, scope, entry.id) : originalWritingHref(entry, scope)
      return <li key={entry.id}>
        <Link href={href} prefetch={false} className="calc-release-link">
          <span className="calc-release-name">
            <strong>{entry.label}</strong>
          </span>
          <span className="calc-release-meta">
            <span className="g5-caption g5-muted">{writingFormat(entry)}</span>
            {entry.kind === 'released' && <ReleasedStatus id={entry.id} maxPoints={entry.maxPoints} />}
          </span>
          <ArrowRight size={17} aria-hidden />
        </Link>
      </li>
    })}
  </ul>
}

function CalcReleasedList({ entries, unit, scope }: { entries: UnitWrittenEntry[]; unit: string; scope: UnitWrittenScope }) {
  const releases = new Map<string, UnitWrittenEntry[]>()
  for (const entry of entries) {
    const release = entry.label.split(' · ')[0]
    const group = releases.get(release)
    if (group) group.push(entry)
    else releases.set(release, [entry])
  }
  return <div className="calc-released-list">
    {[...releases].map(([release, questions]) => <section key={release} className="calc-release-group">
      <h3 className="g5-caption">{release}</h3>
      <ul role="list">
        {questions.map(entry => <li key={entry.id}>
          <Link href={unitWrittenHref(unit, scope, entry.id)} prefetch={false} className="calc-release-link">
            <span className="sr-only">{release} </span>
            <span className="calc-release-name">
              <strong>{entry.label.split(' · ')[1]}</strong>
              {calcNativeQuestions[entry.id] && <span className="g5-caption g5-muted">{calcNativeQuestions[entry.id]?.title}</span>}
            </span>
            <span className="calc-release-meta">
              {entry.kind === 'released' && entry.formatNote && <span className="g5-caption g5-muted">{entry.formatNote}</span>}
              {entry.kind === 'released' && <ReleasedStatus id={entry.id} maxPoints={entry.maxPoints} />}
            </span>
            <ArrowRight size={17} aria-hidden />
          </Link>
        </li>)}
      </ul>
    </section>)}
  </div>
}

export default async function UnitWrittenPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const search = await searchParams
  const calc = search.course === 'calc-ab'
  const history = isHistoryReleaseCourse(search.course) ? search.course : undefined
  if (calc && !usesCalcAbCourse()) notFound()
  if (history && !usesHistoryCourses()) notFound()
  const course = history ?? (calc ? 'calc-ab' : 'world')
  const [practice, outline] = await Promise.all([
    history ? loadHistoryReleasedPractice(history) : calc ? loadCalcReleasedPractice() : loadUnitWrittenPractice(),
    history || calc ? getV2CourseOutline(course) : worldOutline,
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
  const question = typeof search.question === 'string'
    ? current.entries.find((entry): entry is ReleasedEntry => entry.kind === 'released' && entry.id === search.question)
    : undefined
  if (search.question !== undefined && !question) notFound()
  const typeLabel = question && writingFormat(question)
  const courseTitle = v2Courses.find(entry => entry.id === course)?.name ?? 'AP'
  const returnQuery = new URLSearchParams({ course })
  if (scope.topics) returnQuery.set('topics', scope.topics)
  if (fromActivities && preferredTopic) returnQuery.set('preferredTopic', preferredTopic)
  const back = question ? unitWrittenHref(current.unit, scope) : v2Route((fromActivities ? '/v2/activities?' : '/v2/course?') + returnQuery)
  const href = unitWrittenHref(current.unit, scope, question?.id)
  const unitTitle = outline.find(unit => String(unit.id) === current.unit)?.title
  const canRead = await mayReadRestrictedMaterial()
  const nativeQuestion = question && canRead
    ? history ? await loadHistoryReleasedQuestion(history, question)
      : calc ? calcNativeQuestions[question.id] : getWorldReleasedQuestion(question)
    : undefined
  const releasedEntries = practice.allReleased ?? current.entries.filter(entry => entry.kind === 'released')
  const scoreLimits = Object.fromEntries(releasedEntries.map(entry => [entry.id, entry.maxPoints]))
  const tasks = canRead && current.entries.length ? calc
    ? <CalcReleasedList entries={current.entries} unit={current.unit} scope={scope} />
    : <WrittenList entries={current.entries} unit={current.unit} scope={scope} />
    : canRead ? <p className="g5-caption g5-muted">Choose All questions to browse the released bank.</p> : null

  return <>
    {(calc || question) && <link rel="stylesheet" href="/v2-assets/system/learning.css" />}
    <V2SceneBackdrop variant="material" />
    <V2Header><StudyBackLink href={back} label={question ? 'Back to questions' : fromActivities ? 'Back to activities' : 'Back to topics'} /></V2Header>
    <main className={'v2-main v2-unit-writing' + (question ? ' calc-released-study' : '')}>
      <header className="v2-writing-heading">
        <div>
          <p className="g5-caption g5-muted">{courseTitle}{calc && nativeQuestion && question && ' · ' + question.label}{!calc && question && ' · ' + typeLabel}</p>
          <h1 className="g5-title">{nativeQuestion?.title ?? question?.label ?? (calc ? 'Released FRQs' : 'Written practice')}</h1>
        </div>
        {!calc && !question && <img src="/v2-assets/screens/course/assets/panda-frq-v1.png" alt="" width={104} height={104} />}
      </header>
      <UnitWrittenGate href={href}>
        {canRead && question && typeLabel ? <ReleasedMarks course={course} unit={calc ? 'all' : current.unit} limits={scoreLimits}>
          <ReleasedResponse key={question.id} course={course} courseTitle={courseTitle} id={question.id} label={question.label}
            typeLabel={typeLabel} maxPoints={question.maxPoints} formatNote={question.formatNote} question={nativeQuestion}
            useOfficialSourceLinks={Boolean(history)}
            questionHref={question.questionPage ? new URL('#page=' + question.questionPage, question.questionUrl).href : question.questionUrl}
            rubricHref={question.rubricPage ? new URL('#page=' + question.rubricPage, question.rubricUrl).href : question.rubricUrl}>
            <ReleasedMark id={question.id} typeLabel={typeLabel} maxPoints={question.maxPoints} />
          </ReleasedResponse>
        </ReleasedMarks> : canRead ? <section className="v2-panel v2-writing-panel" aria-labelledby="writing-unit">
          <div className="calc-release-toolbar">
            <div className="v2-writing-unit-heading">
              <h2 className="g5-heading" id="writing-unit">{current.unit === 'all' ? 'All questions' : unitTitle ?? 'Written practice'}</h2>
              <p className="g5-caption g5-muted">{current.entries.length} {current.entries.length === 1 ? 'question' : 'questions'}</p>
            </div>
            {units.length > 1 && <details className="calc-release-filter" key={current.unit}>
              <summary className="g5-button">
                {current.unit === 'all' ? 'All units' : 'Unit ' + current.unit} <ChevronDown size={16} aria-hidden />
              </summary>
              <nav aria-label="Filter questions by unit">
                {(calc ? [...units.slice(-1), ...units.slice(0, -1)] : units).map(unit =>
                  <Link key={unit.unit} aria-current={unit === current ? 'page' : undefined}
                    href={unitWrittenHref(unit.unit, scope)} prefetch={false}>
                    {unit.unit === 'all' ? 'All units' : 'Unit ' + unit.unit}
                  </Link>
                )}
              </nav>
            </details>}
          </div>
          {releasedEntries.length ? <ReleasedMarks course={course} unit={calc ? 'all' : current.unit} limits={scoreLimits}>{tasks}</ReleasedMarks> : tasks}
        </section> : null}
      </UnitWrittenGate>
      {practice.staging && <p className="g5-caption g5-muted v2-writing-staging">Staging content</p>}
    </main>
  </>
}
