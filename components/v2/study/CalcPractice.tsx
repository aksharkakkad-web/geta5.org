'use client'

import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useStudyDraft, useV2 } from '@/components/v2/V2Provider'
import type { CalcSelfGrade, NumericContent, StudyPackage } from '@/lib/v2/study-types'
import { checkNumericAnswer, isNumericAnswer } from '@/lib/v2/numeric-answers'
import { CalcBlocks, CalcFigure, CalcMath } from './CalcMath'
import { CalcMathField } from './CalcMathField'
import { handlePracticeEnter } from './practice-enter'
import { playStudySound, StudyCompletion, StudyLoading, StudyProgress, StudyStatus, type StudyWorkspaceProps } from './StudyShared'
import { shufflePracticeQuestions, usePracticeQuestions } from './practice-order'

type Attempt = { id: string } & ({ answer: string[]; correct?: boolean } | { completed: boolean; selfGrade?: CalcSelfGrade })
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
  const retry = useRef<HTMLButtonElement>(null)
  const keyboardSubmit = useRef(false)
  const focusNextField = useRef(false)
  const focusResult = useRef(false)
  const answerId = useId()

  const index = Math.min(Math.max(0, draft.index), questions.length)
  const question = questions[index]
  const attempt = question && draft.attempts[question.id]
  const numericAttempt = attempt && 'answer' in attempt ? attempt : undefined
  const selfCheck = attempt && 'completed' in attempt ? attempt : undefined
  const checked = typeof numericAttempt?.correct === 'boolean'
  const completed = selfCheck?.completed === true
  const showAnswer = Boolean(question && (checked || selfCheck || revealed[question.id]))

  useLayoutEffect(() => {
    if (!showAnswer || !focusResult.current) return
    focusResult.current = false
    if (completed) primary.current?.focus()
    else if (error) retry.current?.focus()
    else feedbackTitle.current?.focus()
  }, [showAnswer, completed, error])

  if (!ready || draft.questionOrder === null) return <StudyLoading layout="recall" message="Loading your practice…" error={saveError} />

  if (!question) {
    const attempts = Object.values(draft.attempts)
    const graded = attempts.filter(entry => 'answer' in entry).filter(entry => entry.correct !== undefined)
    const correct = graded.filter(entry => entry.correct).length
    const selfChecked = attempts.filter(entry => 'completed' in entry).filter(entry => entry.completed)
    const right = selfChecked.filter(entry => entry.selfGrade === 'right').length
    const wrong = selfChecked.filter(entry => entry.selfGrade === 'wrong').length
    const ungraded = selfChecked.length - right - wrong
    const summary = [
      graded.length > 0 && `${correct} out of ${graded.length} checked answers correct`,
      right + wrong > 0 && `Self-graded (${right} right, ${wrong} wrong)`,
      ungraded > 0 && `${ungraded} ${ungraded === 1 ? 'self-check' : 'self-checks'} completed`,
    ].filter(Boolean).join(' · ')
    return <StudyCompletion
      summary={summary || 'You can review the questions or start again.'}
      activities={activities} onReview={questions.length ? () => goTo(0) : undefined} reviewLabel="Review questions"
      onRestart={() => {
        setDraft({ ...emptyDraft, questionOrder: shufflePracticeQuestions(content.questions) })
        setValues({})
        setRevealed({})
        setError(null)
      }} />
  }

  const numeric = question.response === 'numeric'
  const fields = question.fields ?? []
  const response = numericAttempt?.answer ?? fields.map((_, i) => values[question.id]?.[i] ?? '')
  const explanation = showAnswer && <section className="calc-study-feedback" id={answerId} aria-label="Worked solution">
    {checked && <p role="status" className="calc-study-result" data-correct={numericAttempt.correct}>
      {numericAttempt.correct ? 'Correct' : 'Incorrect'}
    </p>}
    {completed && <p role="status" className="g5-caption g5-muted">
      {selfCheck.selfGrade ? `Self-graded as ${selfCheck.selfGrade}` : 'Marked complete'}
    </p>}
    <h3 className="g5-heading" ref={feedbackTitle} tabIndex={-1}>Worked solution</h3>
    <CalcMath>{question.answer}</CalcMath>
  </section>

  function goTo(nextIndex: number, focusField = false) {
    if (pendingRequest.current) return
    const next = questions[nextIndex]
    focusNextField.current = Boolean(focusField && next && (
      (next.response === 'numeric' || next.response === 'expression') && !draft.attempts[next.id]
    ))
    setError(null)
    setDraft(previous => ({ ...previous, index: nextIndex }))
    if (next && !focusNextField.current) requestAnimationFrame(() => questionTitle.current?.focus())
  }

  function enterValue(value: string, i = 0) {
    setError(null)
    setValues(previous => ({ ...previous, [question.id]: { ...previous[question.id], [i]: value } }))
  }

  async function recordAttempt(selfGrade?: CalcSelfGrade) {
    if (pendingRequest.current || checked || completed || (!numeric && !selfCheck && !selfGrade)) return
    if (numeric && (!response.length || response.some(value => !isNumericAnswer(value)))) {
      setError('Enter a number, decimal, or fraction in each blank.')
      return
    }
    const sessionId = draft.sessionId ?? crypto.randomUUID()
    const submission = numeric
      ? numericAttempt ?? { id: crypto.randomUUID(), answer: response }
      : selfCheck ?? { id: crypto.randomUUID(), completed: false, selfGrade }
    pendingRequest.current = true
    setPending(true)
    setError(null)
    setDraft(previous => ({ ...previous, sessionId, attempts: { ...previous.attempts, [question.id]: submission } }))
    try {
      const localKeys = demo && numeric ? localNumericKeys?.[question.id] : undefined
      if (demo && numeric && !localKeys) throw new Error('Missing local practice answer')
      const receipt = await submitAttempt({
        id: submission.id, itemId: question.id, sessionId, itemVersion: version,
        ...('answer' in submission ? {
          answer: submission.answer,
          ...(localKeys ? { correct: checkNumericAnswer(submission.answer, localKeys) } : {}),
        } : { answer: { completed: true, ...(submission.selfGrade ? { selfGrade: submission.selfGrade } : {}) } }),
      })
      let recorded: Attempt
      if ('answer' in submission) {
        if (typeof receipt.correct !== 'boolean') throw new Error('Missing result')
        recorded = { ...submission, correct: receipt.correct }
      } else {
        if (receipt.correct !== null) throw new Error('Unexpected score for self-check')
        const savedGrade = receipt.selfGrade === undefined ? submission.selfGrade : receipt.selfGrade
        recorded = { id: submission.id, completed: true, ...(savedGrade ? { selfGrade: savedGrade } : {}) }
      }
      focusResult.current = true
      setDraft(previous => ({ ...previous, attempts: { ...previous.attempts, [question.id]: recorded } }))
      if (typeof receipt.correct === 'boolean') playStudySound(receipt.correct ? 'correct' : 'incorrect')
    } catch {
      if (!numeric) focusResult.current = true
      setError(numeric ? 'Your answer wasn’t recorded. Try checking it again.' : 'Your self-check wasn’t saved. Try again.')
    } finally {
      pendingRequest.current = false
      setPending(false)
    }
  }

  const nextLabel = index === questions.length - 1 ? 'View results' : 'Next'
  const expression = question.response === 'expression'
  const rating = !numeric && showAnswer && !completed
  const primaryLabel = pending ? 'Checking…'
    : checked || completed ? nextLabel
    : numeric ? (error && numericAttempt ? 'Check again' : 'Check answer')
    : 'View worked solution'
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
      if (checked || completed) goTo(index + 1, keyboardSubmit.current)
      else if (numeric) void recordAttempt()
      else if (!showAnswer) {
        focusResult.current = true
        setRevealed(previous => ({ ...previous, [question.id]: true }))
      }
    }}>
      {numeric ? <div className="calc-study-fields">
        {fields.map(({ label }, i) => <CalcMathField key={i} label={label} value={response[i]} numeric
          readOnly={Boolean(numericAttempt)} focusOnMount={i === 0 && focusNextField.current} onChange={value => enterValue(value, i)} onCommit={submitPrimary} />)}
      </div> : expression ? <>
        <CalcMathField label="Your expression" value={values[question.id]?.[0] ?? ''} focusOnMount={focusNextField.current} onChange={enterValue} onCommit={submitPrimary} />
        <p className="g5-caption g5-muted">Compare your expression with the worked solution.</p>
      </> : <p className="g5-caption g5-muted">Work it out on paper, then compare with the worked solution.</p>}
      <StudyStatus error={error ?? saveError} />
      {explanation}
      <footer className="calc-study-actions">
        {index > 0 && <button type="button" className="g5-button g5-button--quiet" disabled={pending}
          onClick={() => goTo(index - 1)}>Previous</button>}
        {!checked && !completed && <button type="button" className="g5-button" disabled={pending}
          onClick={() => goTo(index + 1)}>Skip</button>}
        {rating ? (selfCheck
          ? <button ref={retry} type="button" className="g5-button" disabled={pending} aria-busy={pending || undefined}
            onClick={() => void recordAttempt()}>{pending ? 'Saving…' : 'Retry saving'}</button>
          : <div className="g5-cluster" role="group" aria-label="Grade your answer">
            <button type="button" className="g5-button" onClick={() => void recordAttempt('wrong')}>I got it wrong</button>
            <button type="button" className="g5-button" onClick={() => void recordAttempt('right')}>I got it right</button>
          </div>
        ) : <button ref={primary} type="submit" className="g5-button g5-button--primary"
          disabled={pending || (numeric && !showAnswer && response.some(value => !value.trim()))} aria-busy={pending || undefined}>
          {primaryLabel}
        </button>}
      </footer>
    </form>
  </section>
}
