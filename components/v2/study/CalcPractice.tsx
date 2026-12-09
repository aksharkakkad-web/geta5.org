'use client'

import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useStudyDraft, useV2 } from '@/components/v2/V2Provider'
import type { CalcSelfGrade, NumericContent, StudyPackage } from '@/lib/v2/study-types'
import { checkAlgebraicAnswer, type AlgebraicAnswerKey } from '@/lib/v2/algebraic-answers'
import { checkNumericAnswer, isNumericAnswer } from '@/lib/v2/numeric-answers'
import { CalcBlocks, CalcFigure, CalcMath } from './CalcMath'
import { CalcMathField } from './CalcMathField'
import { handlePracticeEnter } from './practice-enter'
import { playStudySound, StudyCompletion, StudyLoading, StudyProgress, StudyStatus, type StudyWorkspaceProps } from './StudyShared'
import { shufflePracticeQuestions, usePracticeQuestions } from './practice-order'

type Attempt = { id: string } & (
  { answer: string[]; correct?: boolean } |
  { expression: string; correct?: boolean } |
  { completed: boolean; selfGrade?: CalcSelfGrade }
)
type Draft = { questionOrder?: string[] | null; sessionId: string | null; index: number; attempts: Record<string, Attempt> }
const emptyDraft: Draft = { questionOrder: null, sessionId: null, index: 0, attempts: {} }

export function CalcPractice({ course, topics, activities, version, content, expressionQuestionIds, localNumericKeys, localExpressionKeys }: StudyWorkspaceProps & {
  content: NumericContent
  expressionQuestionIds?: string[]
  localNumericKeys?: StudyPackage['numericAnswers']
  localExpressionKeys?: Record<string, AlgebraicAnswerKey>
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
  const expressionAttempt = attempt && 'expression' in attempt ? attempt : undefined
  const selfCheck = attempt && 'completed' in attempt ? attempt : undefined
  const gradedAttempt = numericAttempt ?? expressionAttempt
  const checked = typeof gradedAttempt?.correct === 'boolean'
  const completed = selfCheck?.completed === true
  const showAnswer = Boolean(question && (checked || selfCheck || revealed[question.id]))

  useLayoutEffect(() => {
    if (!showAnswer || !focusResult.current) return
    focusResult.current = false
    if (completed) primary.current?.focus()
    else if (error) retry.current?.focus()
    else feedbackTitle.current?.focus()
  }, [showAnswer, checked, completed, error])

  if (!ready || draft.questionOrder === null) return <StudyLoading layout="recall" message="Loading your practice…" error={saveError} />

  if (!question) {
    const attempts = Object.values(draft.attempts)
    const graded = attempts.flatMap(entry => 'correct' in entry && typeof entry.correct === 'boolean' ? [entry.correct] : [])
    const correct = graded.filter(Boolean).length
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
  const expression = question.response === 'expression'
  const keyedExpression = expression && expressionQuestionIds?.includes(question.id)
  const checkingExpression = Boolean(keyedExpression && !showAnswer)
  const fields = question.fields ?? []
  const response = numericAttempt?.answer ?? fields.map((_, i) => values[question.id]?.[i] ?? '')
  const expressionValue = expressionAttempt?.expression ?? values[question.id]?.[0] ?? ''
  const explanation = showAnswer && <section className="calc-study-feedback" id={answerId} aria-label="Worked solution">
    {checked && <p role="status" className="calc-study-result" data-correct={gradedAttempt.correct}>
      {gradedAttempt.correct ? 'Correct' : 'Incorrect'}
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

  function revealSolution() {
    setError(null)
    focusResult.current = true
    setRevealed(previous => ({ ...previous, [question.id]: true }))
  }

  async function recordAttempt(selfGrade?: CalcSelfGrade) {
    if (pendingRequest.current || checked || completed || (!numeric && !checkingExpression && !selfCheck && !selfGrade)) return
    if (numeric && (!response.length || response.some(value => !isNumericAnswer(value)))) {
      setError('Enter a number, decimal, or fraction in each blank.')
      return
    }
    if (checkingExpression && !expressionValue.trim()) return
    const sessionId = draft.sessionId ?? crypto.randomUUID()
    const submission = attempt ?? {
      id: crypto.randomUUID(),
      ...(numeric ? { answer: response } : checkingExpression ? { expression: expressionValue } : { completed: false, selfGrade }),
    }
    pendingRequest.current = true
    setPending(true)
    setError(null)
    setDraft(previous => ({ ...previous, sessionId, attempts: { ...previous.attempts, [question.id]: submission } }))
    try {
      let localCorrect: boolean | undefined
      if (demo && 'answer' in submission) {
        const key = localNumericKeys?.[question.id]
        if (!key) throw new Error('Missing local practice answer')
        localCorrect = checkNumericAnswer(submission.answer, key)
      } else if (demo && 'expression' in submission) {
        const key = localExpressionKeys?.[question.id]
        if (!key) throw new Error('Missing local expression key')
        const result = checkAlgebraicAnswer(submission.expression, key)
        if (result === null) throw Object.assign(new Error('Unsupported expression'), { code: 'expression_not_supported' })
        localCorrect = result
      }
      const answer = 'answer' in submission ? submission.answer
        : 'expression' in submission ? { expression: submission.expression }
        : { completed: true, ...(submission.selfGrade ? { selfGrade: submission.selfGrade } : {}) }
      const receipt = await submitAttempt({
        id: submission.id, itemId: question.id, sessionId, itemVersion: version, answer,
        ...(localCorrect === undefined ? {} : { correct: localCorrect }),
      })
      let recorded: Attempt
      if (typeof receipt.correct === 'boolean') {
        // Another tab can have submitted this answer using the other mode first.
        if ('completed' in submission && !keyedExpression) throw new Error('Unexpected score for self-check')
        recorded = 'completed' in submission
          ? { id: submission.id, expression: '', correct: receipt.correct }
          : { ...submission, correct: receipt.correct }
      } else {
        if ('answer' in submission || receipt.correct !== null) throw new Error('Missing result')
        const savedGrade = receipt.selfGrade === undefined && 'completed' in submission ? submission.selfGrade : receipt.selfGrade
        recorded = { id: submission.id, completed: true, ...(savedGrade ? { selfGrade: savedGrade } : {}) }
      }
      focusResult.current = true
      setDraft(previous => ({ ...previous, attempts: { ...previous.attempts, [question.id]: recorded } }))
      if (typeof receipt.correct === 'boolean') playStudySound(receipt.correct ? 'correct' : 'incorrect')
    } catch (cause) {
      if ('expression' in submission && cause instanceof Error && 'code' in cause && cause.code === 'expression_not_supported') {
        // This response confirms that no attempt was recorded. Keep the text editable.
        enterValue(submission.expression)
        setDraft(previous => {
          const attempts = { ...previous.attempts }
          delete attempts[question.id]
          return { ...previous, attempts }
        })
        setError('This expression couldn’t be checked. Try rewriting it, or view the worked solution and grade it yourself.')
      } else {
        if ('completed' in submission) focusResult.current = true
        setError('completed' in submission ? 'Your self-check wasn’t saved. Try again.' : 'Your answer wasn’t recorded. Try checking it again.')
      }
    } finally {
      pendingRequest.current = false
      setPending(false)
    }
  }

  const nextLabel = index === questions.length - 1 ? 'View results' : 'Next'
  const rating = !numeric && showAnswer && !checked && !completed
  const blank = (numeric && response.some(value => !value.trim())) || (checkingExpression && !expressionValue.trim())
  const primaryLabel = pending ? 'Checking…'
    : checked || completed ? nextLabel
    : numeric || checkingExpression ? (expressionAttempt || error && numericAttempt ? 'Check again' : 'Check answer')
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
      else if (numeric || checkingExpression) void recordAttempt()
      else if (!showAnswer) revealSolution()
    }}>
      {numeric ? <div className="calc-study-fields">
        {fields.map(({ label }, i) => <CalcMathField key={i} label={label} value={response[i]} numeric
          readOnly={Boolean(numericAttempt)} focusOnMount={i === 0 && focusNextField.current} onChange={value => enterValue(value, i)} onCommit={submitPrimary} />)}
      </div> : expression ? <>
        {(!checked || expressionValue) && <CalcMathField label="Your expression" value={expressionValue} readOnly={Boolean(expressionAttempt)}
          focusOnMount={focusNextField.current} onChange={enterValue} onCommit={submitPrimary} />}
        {!keyedExpression && <p className="g5-caption g5-muted">Compare your expression with the worked solution.</p>}
      </> : <p className="g5-caption g5-muted">Work it out on paper, then compare with the worked solution.</p>}
      <StudyStatus error={error ?? saveError} />
      {explanation}
      <footer className="calc-study-actions">
        {index > 0 && <button type="button" className="g5-button g5-button--quiet" disabled={pending}
          onClick={() => goTo(index - 1)}>Previous</button>}
        {!checked && !completed && <button type="button" className="g5-button" disabled={pending}
          onClick={() => goTo(index + 1)}>Skip</button>}
        {checkingExpression && !expressionAttempt && <button type="button" className="g5-button" disabled={pending}
          onClick={revealSolution}>View worked solution</button>}
        {rating ? (selfCheck
          ? <button ref={retry} type="button" className="g5-button" disabled={pending} aria-busy={pending || undefined}
            onClick={() => void recordAttempt()}>{pending ? 'Saving…' : 'Retry saving'}</button>
          : <div className="g5-cluster" role="group" aria-label="Grade your answer">
            <button type="button" className="g5-button" onClick={() => void recordAttempt('wrong')}>I got it wrong</button>
            <button type="button" className="g5-button" onClick={() => void recordAttempt('right')}>I got it right</button>
          </div>
        ) : <button ref={primary} type="submit" className="g5-button g5-button--primary"
          disabled={pending || (!showAnswer && blank)} aria-busy={pending || undefined}>
          {primaryLabel}
        </button>}
      </footer>
    </form>
  </section>
}
