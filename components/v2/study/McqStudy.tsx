'use client'

import Link from 'next/link'
import { useEffect, useId, useRef, useState } from 'react'
import { useStudyDraft, useV2, V2AuthGate } from '@/components/v2/V2Provider'
import { refreshStudyTopicProgress, supportsStudyTopicProgress } from '@/components/v2/useStudyTopicProgress'
import { V2ChangingCount, V2Reveal } from '@/components/v2/V2Interaction'
import { usesCleanV2Routes } from '@/lib/v2/routes'
import type { McqContent } from '@/lib/v2/study-types'
import { playStudySound, StudyCompletion, StudyProgress, StudyStatus, StudyLoading, type StudyWorkspaceProps } from './StudyShared'
import StimulusTable from './StimulusTable'
import StimulusImage from './StimulusImage'
import { SourcePassage } from './PassageParts'
import { choiceResult, mcqPrimaryAction, moveFocusIndex, questionStatus, type McqQuestionStatus } from './mcq-state'
import { CalcBlocks, CalcMath } from './CalcMath'
import { shufflePracticeQuestions, usePracticeQuestions } from './practice-order'
import { handlePracticeEnter } from './practice-enter'

type Draft = {
  questionOrder?: string[] | null
  sessionId: string | null
  index: number
  choices: Record<string, string>
  checked: Record<string, boolean>
  attemptIds: Record<string, string>
  finished: boolean
}

const emptyDraft: Draft = { questionOrder: null, sessionId: null, index: 0, choices: {}, checked: {}, attemptIds: {}, finished: false }

function shuffledChoices(question: McqContent['questions'][number], version: string) {
  const sorted = [...question.choices]
  let seed = 2166136261
  for (const character of question.id + ':' + version) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619)
  seed ||= 1
  for (let index = sorted.length - 1; index > 0; index--) {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    const target = (seed >>> 0) % (index + 1)
    ;[sorted[index], sorted[target]] = [sorted[target], sorted[index]]
  }
  return sorted
}

export function McqStudy({ course, topics, href, activities, version, milestone, content }: StudyWorkspaceProps & { content: McqContent }) {
  const calc = course === 'calc-ab'
  const sourceId = useId()
  const { authenticated, remaining, submitAttempt } = useV2()
  const studyDraft = useStudyDraft({ activity: 'mcq', course, topics, version }, emptyDraft)
  const { draft, setDraft, ready, saveError } = studyDraft
  const questions = usePracticeQuestions(content.questions, studyDraft)
  const [error, setError] = useState<string | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const [gate, setGate] = useState(false)
  const [pending, setPending] = useState(false)
  const [revealResults, setRevealResults] = useState(false)
  const pendingRequest = useRef(false)
  const questionRef = useRef<HTMLLegendElement>(null)
  const feedbackRef = useRef<HTMLHeadingElement>(null)
  const primaryRef = useRef<HTMLButtonElement>(null)
  const focusTarget = useRef<'question' | 'feedback' | 'retry' | null>(null)
  const index = Math.min(Math.max(0, draft.index), questions.length - 1)
  const question = questions[index]
  const chosen = draft.choices[question.id]
  const checked = Object.hasOwn(draft.checked, question.id)
  const submitted = Object.keys(draft.checked).length
  const complete = questions.every(item => Object.hasOwn(draft.checked, item.id))
  const result = Object.values(draft.checked).filter(Boolean).length
  const isGuestBlocked = !authenticated && remaining <= 0
  const currentChoice = question.choices.find((option) => option.id === chosen)
  const shuffle = course === 'world' && usesCleanV2Routes()
  const displayChoices = (shuffle ? shuffledChoices(question, version) : question.choices).map((choice, index) => ({
    ...choice, label: shuffle ? String.fromCharCode(65 + index) : choice.id,
  }))
  const stimulus = question.stimulus
  const hasSource = Boolean(stimulus?.content || stimulus?.image || stimulus?.table)
  const afterPrompt = calc && question.stimulusAfterPrompt
  const stimulusBody = stimulus?.table ? (calc ? <CalcBlocks blocks={stimulus.table.blocks} /> : <StimulusTable table={stimulus.table} />)
    : stimulus?.content && (calc ? <CalcMath>{stimulus.content}</CalcMath> : <SourcePassage text={stimulus.content} />)

  useEffect(() => {
    const node = focusTarget.current === 'feedback' ? feedbackRef.current :
      focusTarget.current === 'question' ? questionRef.current :
        focusTarget.current === 'retry' && !pending ? primaryRef.current : null
    if (node) {
      focusTarget.current = null
      node.focus()
    }
  }, [draft.index, checked, reviewing, pending])

  async function check() {
    if (!currentChoice || checked || pendingRequest.current || draft.finished) return
    if (isGuestBlocked) { setGate(true); return }
    const sessionId = draft.sessionId ?? crypto.randomUUID()
    const id = draft.attemptIds[question.id] ?? crypto.randomUUID()
    setDraft((previous) => ({ ...previous, sessionId, attemptIds: { ...previous.attemptIds, [question.id]: id } }))
    pendingRequest.current = true
    setPending(true)
    setError(null)
    try {
      const receipt = await submitAttempt({ id, itemId: question.id, sessionId, itemVersion: version, answer: chosen, correct: currentChoice.is_correct })
      if (typeof receipt.correct !== 'boolean') throw new Error('No answer result')
      const correct = receipt.correct
      focusTarget.current = 'feedback'
      setDraft((previous) => ({ ...previous, checked: { ...previous.checked, [question.id]: correct } }))
      if (supportsStudyTopicProgress(course) && authenticated && submitted === questions.length - 1) refreshStudyTopicProgress()
      playStudySound(correct ? 'correct' : 'incorrect')
    } catch {
      focusTarget.current = 'retry'
      setError('Your answer wasn’t recorded. Try checking it again.')
    } finally {
      setPending(false)
      pendingRequest.current = false
    }
  }

  function openQuestion(index: number) {
    if (pendingRequest.current) return
    if (isGuestBlocked && !Object.hasOwn(draft.checked, questions[index]?.id)) { setGate(true); return }
    setError(null)
    if (index !== draft.index) focusTarget.current = 'question'
    setDraft((previous) => ({ ...previous, index }))
  }

  function next() {
    if (index === questions.length - 1) {
      finishPractice()
    } else {
      openQuestion(index + 1)
      if (!isGuestBlocked) playStudySound('next')
    }
  }

  function finishPractice() {
    setRevealResults(true)
    setDraft((previous) => ({ ...previous, finished: true }))
  }

  if (!ready || draft.questionOrder === null) return <StudyLoading message="Loading your practice…" error={saveError} />
  if ((gate || (isGuestBlocked && !checked && !reviewing && !pending)) && !authenticated && !draft.finished) return <section className="g5-stack">
    <V2AuthGate href={href} />
    {submitted > 0 && <button className="g5-button study-back-to-answer" onClick={() => {
      const previous = questions.findIndex((item) => Object.hasOwn(draft.checked, item.id))
      if (previous >= 0) setDraft((current) => ({ ...current, index: previous }))
      setGate(false)
    }}>Back to my answers</button>}
  </section>
  if (draft.finished && !reviewing) return <StudyCompletion summary={submitted ? result + ' out of ' + submitted + ' correct' : 'You can start a new practice session.'} empty={!submitted} activities={activities} animate={revealResults}
    title={complete ? undefined : 'Practice results'} milestone={complete ? milestone : undefined}
    onReview={submitted ? () => {
      const index = questions.findIndex((item) => Object.hasOwn(draft.checked, item.id))
      setDraft((previous) => ({ ...previous, index }))
      setRevealResults(false)
      focusTarget.current = 'question'
      setReviewing(true)
    } : undefined}
    onRestart={isGuestBlocked ? undefined : () => {
      setRevealResults(false)
      setDraft({ ...emptyDraft, questionOrder: shufflePracticeQuestions(content.questions) })
    }} />

  const statuses = questions.map((item) => questionStatus(draft.checked, draft.choices, item.id))
  const last = index === questions.length - 1
  const reviewPrevious = statuses.slice(0, index).findLastIndex((status) => status === 'correct' || status === 'incorrect')
  const reviewNext = statuses.findIndex((status, position) => position > index && (status === 'correct' || status === 'incorrect'))
  const primary = mcqPrimaryAction({ reviewing, checked, chosen: !!chosen, pending, last, failed: !!error })
  const previousIndex = reviewing ? reviewPrevious : index - 1

  function runPrimary() {
    if (primary.disabled) return
    if (primary.kind === 'back') { setRevealResults(false); setReviewing(false) }
    else if (primary.kind === 'check') void check()
    else if (primary.kind === 'continue') next()
    else finishPractice()
  }

  return <section className="g5-card mcq-workspace" aria-label="Question workspace" onKeyDown={event => {
    const target = event.target
    if (target === questionRef.current || target === feedbackRef.current || target === primaryRef.current ||
        (target instanceof HTMLInputElement && target.type === 'radio')) {
      handlePracticeEnter(event, runPrimary)
    }
  }}>
    <header className="mcq-toolbar study-mcq-toolbar">
      <StudyProgress className="study-mcq-progress" value={submitted} total={questions.length} label="Questions submitted" />
      <QuestionMenu index={index} statuses={statuses} submitted={submitted} reviewing={reviewing} pending={pending}
        canSkip={!checked && !last} onOpen={openQuestion} onSkip={next} onResults={finishPractice} />
    </header>
    <div className="mcq-question-content" data-source={hasSource && !afterPrompt}>
      {stimulus && hasSource && !afterPrompt && <aside className="mcq-stimulus g5-learning-stimulus" aria-labelledby={sourceId} key={'source-' + question.id}>
        {stimulus.image ? <StimulusImage image={stimulus.image} sourceHeadingId={sourceId} />
          : <h2 className="study-source-heading" id={sourceId}>Source</h2>}
        {stimulusBody}
      </aside>}
      {/* Keyed per question: rows mount in their final state, so only a confirmed Check animates the outcome. */}
      <fieldset className="g5-learning-fieldset mcq-fieldset" key={question.id}>
        <legend tabIndex={-1} ref={questionRef}>{calc ? <CalcMath inline>{question.question}</CalcMath> : question.question}</legend>
        {afterPrompt && <div className="g5-learning-stimulus">
          {stimulus?.image && <StimulusImage image={stimulus.image} />}
          {stimulusBody}
        </div>}
        {displayChoices.map((option) => {
          const selected = chosen === option.id
          const state = choiceResult(checked, selected, option.is_correct)
          return <label className="g5-choice mcq-choice" key={option.id} data-result={state}>
            <input type="radio" name={'question-' + question.id} value={option.id} checked={selected}
              disabled={pending || checked || reviewing || !!draft.attemptIds[question.id]}
              onChange={() => setDraft((previous) => ({ ...previous, choices: { ...previous.choices, [question.id]: option.id } }))} />
            <span className="mcq-choice-letter" aria-hidden>{option.label}</span>
            <span className="mcq-choice-copy">{calc ? <CalcMath inline>{option.text}</CalcMath> : option.text}
              {calc && option.image && <span className="calc-study-choice-image"><img src={option.image.src} alt={option.image.alt} loading="lazy" /></span>}
              {state && <span className="mcq-choice-result">{state === 'correct' ? 'Correct answer' : 'Your incorrect answer'}</span>}
            </span>
          </label>
        })}
        <V2Reveal open={checked}>{checked && <section className="mcq-feedback" aria-label="Answer feedback" key={question.id}>
          <h2 className="mcq-feedback-heading" tabIndex={-1} ref={feedbackRef}>Explanation</h2>
          {calc ? <CalcMath>{question.reviewedExplanation ?? currentChoice?.explanation ?? question.choices.find((option) => option.is_correct)?.explanation ?? ''}</CalcMath>
            : <p>{currentChoice?.explanation ?? question.choices.find((option) => option.is_correct)?.explanation}</p>}
          {!question.reviewedExplanation && <details className="v2-motion-details"><summary>All answer explanations</summary><div className="v2-details-clip"><div className="study-explanation-list">
            {displayChoices.map((option) => <div className="mcq-explanation" key={option.id}><strong>{option.label}</strong>
              {calc ? <CalcMath>{option.explanation}</CalcMath> : <p>{option.explanation}</p>}</div>)}
          </div></div></details>}
          <div className="mcq-feedback-links"><Link className="g5-button" href={href.replace('/mcq?', '/guide?')}>Review in Study Guide</Link></div>
        </section>}</V2Reveal>
      </fieldset>
    </div>
    <StudyStatus error={error ?? saveError} />
    <footer className="mcq-actions">
      {previousIndex >= 0 && <button className="g5-button g5-button--quiet" disabled={pending} onClick={() => openQuestion(previousIndex)}>Previous</button>}
      <div className="g5-cluster">
        {reviewing && reviewNext >= 0 && <button className="g5-button g5-button--quiet" onClick={() => openQuestion(reviewNext)}>Next answer</button>}
        <button ref={primaryRef} className="g5-button g5-button--primary" disabled={primary.disabled} aria-busy={pending || undefined} onClick={runPrimary}>{primary.label}</button>
      </div>
    </footer>
  </section>
}

const statusText: Record<McqQuestionStatus, string> = {
  correct: 'correct', incorrect: 'incorrect', draft: 'answer selected, not checked', unanswered: 'not answered',
}

/** Native details/summary question switcher: grid, submitted count, Skip and early results. */
function QuestionMenu({ index, statuses, submitted, reviewing, pending, canSkip, onOpen, onSkip, onResults }: {
  index: number
  statuses: McqQuestionStatus[]
  submitted: number
  reviewing: boolean
  pending: boolean
  canSkip: boolean
  onOpen: (index: number) => void
  onSkip: () => void
  onResults: () => void
}) {
  const menu = useRef<HTMLDetailsElement>(null)
  const trigger = useRef<HTMLElement>(null)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const [open, setOpen] = useState(false)
  const enabled = statuses.map((status) => !pending && (!reviewing || status === 'correct' || status === 'incorrect'))

  function close(returnFocus: boolean) {
    if (menu.current) menu.current.open = false
    setOpen(false)
    if (returnFocus) trigger.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    // Outside contact dismisses without stealing the clicked target's focus.
    const dismiss = (event: PointerEvent) => {
      if (menu.current?.contains(event.target as Node)) return
      if (menu.current) menu.current.open = false
      setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  return <details className="study-question-menu" ref={menu} onToggle={(event) => setOpen(event.currentTarget.open)}
    onKeyDown={(event) => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(true) } }}>
    <summary className="study-question-trigger" ref={trigger}>
      Question {index + 1} of {statuses.length}<span className="study-disclosure-arrow" aria-hidden>⌄</span>
    </summary>
    <div className="study-question-popover">
      <nav aria-label="Questions"><div className="mcq-navigator study-question-grid">
        {statuses.map((status, position) => <button type="button" key={position} ref={(node) => { buttons.current[position] = node }}
          className="g5-button mcq-nav-button" data-state={status === 'unanswered' ? undefined : status}
          aria-current={position === index ? 'step' : undefined} aria-label={'Question ' + (position + 1) + ', ' + statusText[status]}
          disabled={!enabled[position]}
          onKeyDown={(event) => {
            const target = moveFocusIndex(position, event.key, enabled)
            if (target !== position && target >= 0) { event.preventDefault(); buttons.current[target]?.focus() }
          }}
          onClick={() => { if (position === index) { close(true); return } close(false); onOpen(position) }}>{position + 1}</button>)}
      </div></nav>
      <p className="study-question-count"><V2ChangingCount value={submitted} /> of {statuses.length} submitted</p>
      {!reviewing && <div className="study-question-actions">
        {canSkip && <button type="button" className="g5-button g5-button--quiet" disabled={pending} onClick={() => { close(false); onSkip() }}>Skip current question</button>}
        <button type="button" className="g5-button g5-button--quiet" disabled={pending} onClick={() => { close(false); onResults() }}>View results</button>
      </div>}
    </div>
  </details>
}
