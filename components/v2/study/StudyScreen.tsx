'use client'

import Link from 'next/link'
import { v2Route } from '@/lib/v2/routes'
import Script from 'next/script'
import { useRef, useState } from 'react'
import { Check, ChevronDown, Shuffle, Volume2, VolumeX } from 'lucide-react'
import { useV2, V2AuthGate } from '@/components/v2/V2Provider'
import { useStudyTopicProgress } from '@/components/v2/useStudyTopicProgress'
import { v2Courses } from '@/lib/v2/shell'
import type { GuideResources } from '@/lib/v2/guide-resources'
import type { UnitGuide } from '@/lib/v2/unit-guide'
import type { AlgebraicAnswerKey } from '@/lib/v2/algebraic-answers'
import { STAGING_FIXTURE_VERSION as STAGING_VERSION, STUDY_LABELS, type MixedVocab, type StudyActivities, type StudyActivity, type StudyPackage, type StudyScope, type StudyTopic } from '@/lib/v2/study-types'
import { McqStudy } from './McqStudy'
import { VocabStudy } from './VocabStudy'
import { GuideStudy } from './GuideStudy'
import { UnitGuideStudy, type CalcUnitGuide, type HistoryUnitGuide } from './UnitGuideStudy'
import { WrittenStudy } from './WrittenStudy'
import { CalcPractice } from './CalcPractice'

import { asset, StudyBackLink, StudyLoading, type StudyWindow } from './StudyShared'

const sharedStyles = ['system/patterns.css', 'system/experience.css', 'system/learning.css', 'screens/course/course.css', 'screens/completion/completion.css']
const writingStyles = ['screens/frq/frq.css', 'screens/frq/external-grading.css', 'screens/frq/frq-timer.css']
const workspaceStyles: Record<StudyActivity, string[]> = {
  guide: ['screens/study-guide/guide.css'],
  vocab: ['screens/vocab/vocab.css', 'screens/mcq/mcq.css'],
  mcq: ['screens/mcq/mcq.css'],
  numeric: ['screens/mcq/mcq.css'],
  saq: [...writingStyles, 'screens/mcq/mcq.css'],
  dbq: [...writingStyles, 'screens/frq/dbq.css', 'screens/mcq/mcq.css'],
  leq: [...writingStyles, 'screens/frq/leq.css', 'screens/mcq/mcq.css'],
}

export type StudyScreenProps = {
  activity: StudyActivity
  scope: StudyScope | null
  currentTopic?: StudyTopic
  preferredTopic?: string
  archived: boolean
  revisionUnavailable: boolean
  availableTopics: StudyTopic[]
  unavailableTopics: string[]
  content: Partial<StudyActivities>
  expressionQuestionIds?: string[]
  localNumericKeys?: StudyPackage['numericAnswers']
  localExpressionKeys?: Record<string, AlgebraicAnswerKey>
  guideResources?: GuideResources
  unitGuide?: UnitGuide | CalcUnitGuide | HistoryUnitGuide
  unitGuideStart?: string
  guideReturnHref?: string
  initialVocabMode?: 'recall' | 'flashcards' | 'bank'
  mixedVocab?: MixedVocab
  writingReturnHref?: string
}

function studyTopicTitle({ topic, title }: StudyTopic) {
  const titleNumber = /^(?:Topic\s+)?(\d+\.\d+)\b/i.exec(title)?.[1]
  return titleNumber === topic ? title : topic + ' · ' + title
}

export function StudyScreen({ activity, scope, currentTopic, preferredTopic, archived, revisionUnavailable, availableTopics, unavailableTopics, content, expressionQuestionIds, localNumericKeys, localExpressionKeys, guideResources, unitGuide, unitGuideStart, guideReturnHref, initialVocabMode = 'recall', mixedVocab, writingReturnHref }: StudyScreenProps) {
  const { ready, authenticated } = useV2()
  const backdrop = useRef<HTMLDivElement>(null)
  const [sound, setSound] = useState(true)
  const [vocabMode, setVocabMode] = useState(initialVocabMode)
  const vocab = activity === 'vocab'
  const course = scope?.course ?? 'world'
  const calc = course === 'calc-ab'
  const historyGuide = unitGuide && 'course' in unitGuide && unitGuide.course !== 'calc-ab'
  const courseName = course === 'world' ? 'AP World History' : v2Courses.find(entry => entry.id === course)?.name
  const topics = scope?.topics.join(',') ?? ''
  const query = new URLSearchParams({ course, topics }).toString()
  const activityQuery = new URLSearchParams(query)
  const activityTopic = mixedVocab ? undefined : currentTopic?.topic ?? preferredTopic
  if (activityTopic) activityQuery.set('preferredTopic', activityTopic)
  const activities = v2Route('/v2/activities?' + activityQuery)
  const changeQuery = new URLSearchParams(query)
  changeQuery.set('from', 'activities')
  if (currentTopic && !mixedVocab) changeQuery.set('preferredTopic', currentTopic.topic)
  const change = v2Route('/v2/course?' + changeQuery)
  function studyLink(topic?: string, revision?: string, mixed = false, keepMode = true) {
    const params = new URLSearchParams(query)
    if (topic) params.set('topic', topic)
    if (revision) params.set('revision', revision)
    if (mixed) params.set('order', 'mixed')
    if (vocab && keepMode && vocabMode !== 'recall') params.set('mode', vocabMode)
    return v2Route('/v2/study/' + activity + '?' + params)
  }
  const guideUnits = unitGuide ? availableTopics.filter((entry, index) =>
    index === 0 || availableTopics[index - 1].topic.split('.')[0] !== entry.topic.split('.')[0]) : []
  const href = mixedVocab ? studyLink(undefined, undefined, true, false)
    : studyLink(currentTopic?.topic, currentTopic?.version, false, false)
  const activityTitle = vocab && calc ? 'Formulas & Concepts' : activity === 'mcq' ? 'Multiple-choice questions' : STUDY_LABELS[activity]
  const written = activity === 'saq' || activity === 'dbq' || activity === 'leq'
  const progress = useStudyTopicProgress(course, activity === 'mcq' || written ? currentTopic?.topic.split('.')[0] : null)
  const authOnly = activity !== 'mcq' && (activity !== 'vocab' || calc)
  const topicIndex = availableTopics.findIndex(entry => entry.topic === currentTopic?.topic)
  const nextTopic = topicIndex >= 0 ? availableTopics[topicIndex + 1] : undefined
  const milestone = currentTopic && !mixedVocab && !archived ? {
    topic: currentTopic.topic,
    next: nextTopic ? {
      topic: nextTopic.topic,
      title: nextTopic.title.replace(/^(?:Topic\s+)?\d+\.\d+\s*[:·–—-]?\s+/i, ''),
      href: studyLink(nextTopic.topic),
    } : undefined,
  } : undefined
  const props = { course, topics: currentTopic?.topic ?? topics, href, activities, version: currentTopic?.version ?? '', milestone }
  const vocabTopicMenu = vocab && currentTopic && <details className="study-vocab-topic-menu"
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
    }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || !event.currentTarget.open) return
      event.preventDefault()
      event.currentTarget.open = false
      event.currentTarget.querySelector('summary')?.focus()
    }}>
    <summary className="g5-button">Topics <ChevronDown size={15} aria-hidden /></summary>
    <nav className="study-vocab-topic-panel g5-card" aria-label={calc ? 'Formula and concept topics' : 'Vocabulary topics'}>
      {availableTopics.length > 1 && <ul className="study-vocab-topic-options">
        {!calc && <li>{mixedVocab
          ? <span className="study-vocab-topic-option" aria-current="page"><Shuffle size={16} aria-hidden /> All topics shuffled</span>
          : <Link className="study-vocab-topic-option" href={studyLink(undefined, undefined, true)}><Shuffle size={16} aria-hidden /> Shuffle all topics</Link>}</li>}
        {availableTopics.map(entry => {
          const title = studyTopicTitle(entry)
          return <li key={entry.topic}>{!(mixedVocab || archived) && entry.topic === currentTopic.topic
            ? <span className="study-vocab-topic-option" aria-current="page">{title}</span>
            : <Link className="study-vocab-topic-option" href={studyLink(entry.topic)}>{title}</Link>}</li>
        })}
      </ul>}
      <Link className="g5-button g5-button--quiet study-vocab-edit" href={change}>Edit topics</Link>
    </nav>
  </details>

  return <div className={'course-screen g5-learning study-screen ' + (activity === 'guide' ? 'guide-screen' : activity + '-screen') + (unitGuide ? ' unit-guide-screen' : '') + (calc ? ' calc-study' : '') + (historyGuide ? ' history-unit-guide' : '')}>
    {[...sharedStyles, ...workspaceStyles[activity]].map((path) =>
      <link key={path} rel="stylesheet" href={asset(path)} />)}
    <Script src={asset('screens/dashboard/dashboard-breeze.js')} strategy="afterInteractive"
      onReady={() => (window as StudyWindow).GetA5BambooBreeze?.refresh(backdrop.current)} />
    <Script src={asset('system/learning-sounds.js')} strategy="afterInteractive"
      onReady={() => setSound((window as StudyWindow).GetA5LearningSounds?.isEnabled() ?? true)} />
    <div className="course-backdrop" aria-hidden inert ref={backdrop}>
      <svg className="course-clouds" viewBox="0 0 1440 900" preserveAspectRatio="none" focusable="false"><path d="M0 125C220 145 290 20 470 58S740 135 920 30S1240-50 1440 70V0H0Z"/><path d="M0 435C140 350 220 590 480 550S800 540 1070 465S1310 300 1440 325V510C1250 540 1195 600 1010 595S560 610 375 595S135 430 0 520Z"/><path d="M0 790C230 800 320 960 580 885S950 815 1120 855S1320 860 1440 790V900H0Z"/></svg>
      {['upper', 'lower'].map((edge) => <div className="course-bamboo-cluster dashboard-bamboo" key={edge}><span className={'course-bamboo course-bamboo--' + edge + ' dashboard-bamboo-stem'}><img src={asset('screens/dashboard/assets/bamboo-edge.png')} alt="" decoding="async" draggable={false} /><canvas className="course-bamboo-canvas" hidden /></span></div>)}
    </div>
    <a className="g5-button course-skip" href="#study-main">Skip to {calc ? activityTitle : STUDY_LABELS[activity]}</a>
    <header className="g5-app-header"><div className="g5-page g5-page--wide g5-app-header-inner course-header">
      <Link className="g5-wordmark" href={v2Route('/v2/dashboard')} aria-label="GetA5 dashboard">GetA<span className="g5-wordmark-five">5</span></Link>
      <div className="g5-cluster">
        <StudyBackLink href={writingReturnHref ?? activities} label={writingReturnHref ? 'Back to questions' : undefined} />
        {activity !== 'guide' && <button type="button" className="g5-icon-button study-sound-toggle" aria-label="Sound effects" aria-pressed={sound} onClick={() => {
          const controller = (window as StudyWindow).GetA5LearningSounds
          controller?.setEnabled(!sound)
          setSound(!sound)
        }}>{sound ? <Volume2 size={20} aria-hidden /> : <VolumeX size={20} aria-hidden />}</button>}
      </div>
    </div></header>
    <main id="study-main" tabIndex={-1} className={'g5-page g5-page--wide study-main ' + (activity === 'guide' ? 'guide-main' : activity === 'vocab' ? 'vocab-main' : activity === 'mcq' || activity === 'numeric' ? 'mcq-main' : activity === 'leq' ? 'frq-main leq-main' : 'frq-main')}>
      {currentTopic && <header className={activity === 'guide' ? 'guide-hero' : vocab ? 'study-vocab-heading' : 'study-scope'}>
        {unitGuide ? <div className="unit-guide-hero">
          <p className="g5-caption g5-muted">{courseName} <span aria-hidden>·</span> Unit {unitGuide.unit}</p>
          <h1 className="g5-title">{unitGuide.title}</h1>
          {'period' in unitGuide && <p className="g5-muted">{unitGuide.period}</p>}
        </div> : activity === 'guide' ? <h1 className="g5-title">{studyTopicTitle(currentTopic)}</h1> : <div className="study-scope-copy">
          <p className="g5-caption g5-muted">{activityTitle}</p>
          <h1 className="g5-title">{mixedVocab ? 'Mixed topics' : activity === 'dbq' || activity === 'leq' ? content[activity]?.label ?? studyTopicTitle(currentTopic) : studyTopicTitle(currentTopic)}</h1>
        </div>}
        {!vocab && <Link className="g5-button g5-button--quiet" href={change}>Edit topics</Link>}
      </header>}
      {archived && <p className="study-preview-note">You’re resuming an earlier version of this material. {availableTopics.some(({ topic }) => topic === currentTopic?.topic) && <Link href={studyLink(currentTopic?.topic)}>Open current material</Link>}</p>}
      {guideUnits.length > 1 && <nav className="study-topic-list g5-cluster" aria-label="Selected units">
        {guideUnits.map(({ topic }) => {
          const unit = topic.split('.')[0]
          return <Link key={unit} className="g5-button" href={studyLink(topic) + '&view=overview'}
            aria-current={unit === String(unitGuide?.unit) ? 'page' : undefined}>Unit {unit}</Link>
        })}
      </nav>}
      {!unitGuide && ((!vocab && availableTopics.length > 1) || (!currentTopic && availableTopics.length > 0)) && <nav className="study-topic-list g5-cluster" aria-label="Topics available for this activity">
        {availableTopics.map((entry) => {
          const state = progress[entry.topic]
          const mcqsDone = state?.mcq && state.mcq.total > 0 && state.mcq.answered === state.mcq.total
          const completion = activity === 'mcq' && mcqsDone ? 'MCQs done'
            : written && state?.written === 'completed' ? 'FRQ done' : null
          const title = studyTopicTitle(entry)
          return <Link key={entry.topic} className="g5-button" aria-current={!archived && entry.topic === currentTopic?.topic ? 'page' : undefined}
            aria-label={completion ? title + ', ' + completion : title} href={studyLink(entry.topic)}>
            {entry.topic}{completion && <span className="study-topic-complete"><Check size={14} aria-hidden />{completion}</span>}
          </Link>
        })}
      </nav>}
      {!currentTopic ? <section className="g5-card g5-stack study-message">
        <h1 className="g5-heading">{revisionUnavailable ? 'Saved material unavailable' : scope ? 'Material unavailable' : 'Choose your material'}</h1>
        <p className="g5-body g5-muted">{revisionUnavailable ? 'The original version of this material isn’t available.' : scope ? 'There is no practice for this selection yet.' : 'Select units and topics before starting an activity.'}</p>
        <Link className="g5-button g5-button--primary" href={change}>Choose material</Link>
      </section> : !ready ? <StudyLoading message="Loading your study session…"
        layout={activity === 'guide' ? 'guide' : written ? 'writing' : vocab || activity === 'numeric' ? 'recall' : 'study'} />
      : authOnly && !authenticated ? <V2AuthGate href={guideReturnHref ?? href} />
      : activity === 'mcq' && content.mcq ? <McqStudy {...props} content={content.mcq} />
      : activity === 'numeric' && content.numeric ? <CalcPractice {...props} content={content.numeric}
        expressionQuestionIds={expressionQuestionIds} localNumericKeys={localNumericKeys} localExpressionKeys={localExpressionKeys} />
      : vocab && content.vocab ? <VocabStudy {...props} content={content.vocab} initialMode={initialVocabMode}
        mixed={mixedVocab} onModeChange={setVocabMode} topicMenu={vocabTopicMenu} />
      : activity === 'guide' && unitGuide ? <UnitGuideStudy guide={unitGuide} startTopic={unitGuideStart} />
      : activity === 'guide' && content.guide ? <GuideStudy content={content.guide} resources={guideResources} calc={calc} />
      : written && content[activity]
        ? <WrittenStudy {...props} activity={activity} content={content[activity]} />
        : <section className="g5-card study-message" role="alert">Could not load this material. Return to Activities and try again.</section>}
    </main>
    {(currentTopic?.staging || unavailableTopics.length > 0) && <footer className="g5-page g5-page--wide study-preview-note">
      {currentTopic?.staging && <p>{currentTopic.version === STAGING_VERSION
        ? activity === 'dbq' || activity === 'leq' ? 'Staging layout sample · Topic alignment is under review.' : 'Staging content · AP World Topic 1.1'
        : 'Staging candidate · Not approved for publication · ' + currentTopic.title}</p>}
      {unavailableTopics.length > 0 && <p>Unavailable for this activity: {unavailableTopics.join(', ')}.</p>}
    </footer>}
  </div>
}
