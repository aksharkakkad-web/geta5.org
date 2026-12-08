'use client'

import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useStudyDraft, useV2 } from '@/components/v2/V2Provider'
import type { NumericContent, StudyPackage } from '@/lib/v2/study-types'
import { checkNumericAnswer, isNumericAnswer } from '@/lib/v2/numeric-answers'
import { CalcBlocks, CalcFigure, CalcMath } from './CalcMath'
import { CalcMathField } from './CalcMathField'
import { handlePracticeEnter } from './practice-enter'
import { playStudySound, StudyCompletion, StudyLoading, StudyProgress, StudyStatus, type StudyWorkspaceProps } from './StudyShared'
import { shufflePracticeQuestions, usePracticeQuestions } from './practice-order'

type Attempt = { id: string; answer: string[]; correct?: boolean }
type Draft = { questionOrder?: string[] | null; sessionId: string | null; index: number; attempts: Record<string, Attempt> }
const emptyDraft: Draft = { questionOrder: null, sessionId: null, index: 0, attempts: {} }

export function CalcPractice({ course, topics, activities, version, content, localNumericKeys }: StudyWorkspaceProps & {
  content: NumericContent
  localNumericKeys?: StudyPackage['numericAnswers']
}) {
  const { demo, submitAttempt } = useV2()
  const studyDraft = useStudyDraft({ activity: 'numeric', course, topics, version }, emptyDraft)
  const { draft, setDraft, ready, saveError } = studyDraft
  const questions = usePracticeQuestions(content.questions, studyDraft)
  const [values, setValues] = useState<Record<string, Record<number, string>>>({})
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const pendingRequest = useRef(false)
  const questionTitle = useRef<HTMLHeadingElement>(null)
  const feedbackTitle = useRef<HTMLHeadingElement>(null)
  const primary = useRef<HTMLButtonElement>(null)
  const keyboardSubmit = useRef(false)
  const focusNextField = useRef(false)
  const focusFeedback = useRef(false)
  const answerId = useId()

  const index = Math.min(Math.max(0, draft.index), questions.length)
  const question = questions[index]
  const attempt = question && draft.attempts[question.id]
  const checked = typeof attempt?.correct === 'boolean'
  const showAnswer = Boolean(question && (checked || revealed[question.id]))

  useLayoutEffect(() => {
    if (!showAnswer || !focusFeedback.current) return
    focusFeedback.current = false
    feedbackTitle.current?.focus()
  }, [showAnswer])

  if (!ready || draft.questionOrder === null) return <StudyLoading layout="recall" message="Loading your practice…" error={saveError} />

  const attempts = Object.values(draft.attempts).filter(entry => entry.correct !== undefined)
  if (!question) return <StudyCompletion
    summary={attempts.length ? attempts.filter(entry => entry.correct).length + ' out of ' + attempts.length + ' checked answers correct' : 'You can review the questions or start again.'}
    activities={activities} onReview={questions.length ? () => goTo(0) : undefined} reviewLabel="Review questions"
    onRestart={() => {
      setDraft({ ...emptyDraft, questionOrder: shufflePracticeQuestions(content.questions) })
      setValues({})
      setRevealed({})
      setError(null)
    }} />

  const numeric = question.response === 'numeric'
  const fields = question.fields ?? []
  const response = attempt?.answer ?? fields.map((_, i) => values[question.id]?.[i] ?? '')
  const explanation = showAnswer && <section className="calc-study-feedback" id={answerId} aria-label="Worked solution">
    {checked && <p role="status" className="calc-study-result" data-correct={attempt.correct}>
      {attempt.correct ? 'Correct' : 'Incorrect'}
    </p>}
    <h3 className="g5-heading" ref={feedbackTitle} tabIndex={-1}>Worked solution</h3>
    <CalcMath>{question.answer}</CalcMath>
  </section>

  function goTo(nextIndex: number, focusField = false) {
    if (pendingRequest.current) return
    const next = questions[nextIndex]
    focusNextField.current = Boolean(focusField && next && (
      (next.response === 'numeric' && !draft.attempts[next.id]) || next.response === 'expression'
    ))
    setError(null)
    setDraft(previous => ({ ...previous, index: nextIndex }))
    if (next && !focusNextField.current) requestAnimationFrame(() => questionTitle.current?.focus())
  }

  function enterValue(value: string, i = 0) {
    setError(null)
    setValues(previous => ({ ...previous, [question.id]: { ...previous[question.id], [i]: value } }))
  }

  async function check() {
    if (pendingRequest.current || checked) return
    if (!response.length || response.some(value => !isNumericAnswer(value))) {
      setError('Enter a number, decimal, or fraction in each blank.')
      return
    }
    const sessionId = draft.sessionId ?? crypto.randomUUID()
    const submission = attempt ?? { id: crypto.randomUUID(), answer: response }
    pendingRequest.current = true
    setPending(true)
    setError(null)
    setDraft(previous => ({ ...previous, sessionId, attempts: { ...previous.attempts, [question.id]: submission } }))
    try {
      const localKeys = demo ? localNumericKeys?.[question.id] : undefined
      if (demo && !localKeys) throw new Error('Missing local practice answer')
      const receipt = await submitAttempt({
        id: submission.id, itemId: question.id, sessionId, itemVersion: version, answer: submission.answer,
        ...(localKeys ? { correct: checkNumericAnswer(submission.answer, localKeys) } : {}),
      })
      if (typeof receipt.correct !== 'boolean') throw new Error('Missing result')
      const correct = receipt.correct
      focusFeedback.current = true
      setDraft(previous => ({ ...previous, attempts: { ...previous.attempts, [question.id]: { ...submission, correct } } }))
      playStudySound(correct ? 'correct' : 'incorrect')
    } catch {
      setError('Your answer wasn’t recorded. Try checking it again.')
    } finally {
      pendingRequest.current = false
      setPending(false)
    }
  }

  const nextLabel = index === questions.length - 1 ? 'View results' : 'Next'
  const expression = question.response === 'expression'
  function submitPrimary() {
    keyboardSubmit.current = true
    try {
      primary.current?.click()
    } finally {
      keyboardSubmit.current = false
    }
  }

  return <section className="g5-card calc-study-practice g5-stack" aria-label="Calc practice" onKeyDownCapture={event => {
    const target = event.target
    if (target === questionTitle.current || target === feedbackTitle.current || target === primary.current ||
        (target instanceof HTMLElement && target.matches('math-field, .calc-study-math-entry input'))) {
      handlePracticeEnter(event, submitPrimary)
    }
  }}>
    <h2 className="g5-caption" ref={questionTitle} tabIndex={-1}>Question {index + 1} of {questions.length}</h2>
    <StudyProgress value={index + 1} total={questions.length} label="Question position" />
    <div className="calc-study-prompt">
      {question.promptBlocks ? <CalcBlocks blocks={question.promptBlocks} /> : <CalcMath>{question.prompt}</CalcMath>}
    </div>
    {question.figure && <CalcFigure figure={question.figure} />}
    <form className="g5-stack" key={question.id} onSubmit={event => {
      event.preventDefault()
      if (pendingRequest.current) return
      if (showAnswer) goTo(index + 1, keyboardSubmit.current)
      else if (numeric) void check()
      else {
        focusFeedback.current = true
        setRevealed(previous => ({ ...previous, [question.id]: true }))
      }
    }}>
      {numeric ? <div className="calc-study-fields">
        {fields.map(({ label }, i) => <CalcMathField key={i} label={label} value={response[i]} numeric
          readOnly={Boolean(attempt)} focusOnMount={i === 0 && focusNextField.current} onChange={value => enterValue(value, i)} onCommit={submitPrimary} />)}
      </div> : expression ? <>
        <CalcMathField label="Your expression" value={values[question.id]?.[0] ?? ''} focusOnMount={focusNextField.current} onChange={enterValue} onCommit={submitPrimary} />
        <p className="g5-caption g5-muted">Compare your expression with the worked solution.</p>
      </> : <p className="g5-caption g5-muted">Work it out on paper, then compare with the worked solution.</p>}
      <StudyStatus error={error ?? saveError} />
      {explanation}
      <footer className="calc-study-actions">
        {index > 0 && <button type="button" className="g5-button g5-button--quiet" disabled={pending}
          onClick={() => goTo(index - 1)}>Previous</button>}
        {!showAnswer && <button type="button" className="g5-button" disabled={pending}
          onClick={() => goTo(index + 1)}>Skip</button>}
        <button ref={primary} type="submit" className="g5-button g5-button--primary"
          disabled={pending || (numeric && !showAnswer && response.some(value => !value.trim()))} aria-busy={pending || undefined}>
          {pending ? 'Checking…' : showAnswer ? nextLabel : !numeric ? 'View worked solution' : error && attempt ? 'Check again' : 'Check answer'}
        </button>
      </footer>
    </form>
  </section>
}
