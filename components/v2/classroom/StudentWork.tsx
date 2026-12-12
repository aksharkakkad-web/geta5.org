'use client'

import { v2Route } from '@/lib/v2/routes'
import { useCallback, useEffect, useRef, useState } from 'react'
import { V2ConfirmedMark } from '@/components/v2/V2Interaction'
import { V2Loading } from '@/components/v2/V2Loading'
import { handlePracticeEnter } from '@/components/v2/study/practice-enter'
import { classroomError, classroomRequest, ClassroomRequestError, localDate } from '@/lib/v2/classroom-client'
import { answerComplete, isWrittenQuestion, type Answers, type AssignmentWork, type WrittenAnswer } from '@/lib/v2/classroom-model'
import { ClassroomChoiceContent, ClassroomMathContext, ClassroomMathText } from './ClassroomMath'
import ClassroomDocuments from './ClassroomDocuments'
import ClassroomPassage from './ClassroomPassage'
import ClassroomQuestionSource from './ClassroomQuestionSource'
import StimulusTable from '@/components/v2/study/StimulusTable'
import StimulusImage from '@/components/v2/study/StimulusImage'

function responsesMatch(a: Answers[string], b: Answers[string] | undefined) {
  if (typeof a === 'string' || !b || typeof b === 'string') return a === b
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => a[key] === b[key])
}

export default function StudentWork({ id }: { id: string }) {
  const [work, setWork] = useState<AssignmentWork | null>(null)
  const [loadError, setLoadError] = useState('')
  const calc = work?.course === 'calc-ab'
  const [answers, setAnswers] = useState<Answers>({})
  const [current, setCurrent] = useState(0)
  const [pending, setPending] = useState(false)
  const [review, setReview] = useState(false)
  const [error, setError] = useState('')
  const [refreshRequired, setRefreshRequired] = useState(false)
  // Set when the teacher removed this student or archived the assignment mid-session.
  const [closed, setClosed] = useState(false)
  const [recoveryText, setRecoveryText] = useState('')
  const [freshReceipt, setFreshReceipt] = useState(false)
  const receiptHeading = useRef<HTMLHeadingElement>(null)
  const questionHeading = useRef<HTMLLegendElement>(null)
  const answerInput = useRef<HTMLInputElement>(null)
  const focusNext = useRef(false)

  useEffect(() => { if (freshReceipt) receiptHeading.current?.focus({ preventScroll: true }) }, [freshReceipt])
  useEffect(() => {
    if (!focusNext.current) return
    focusNext.current = false
    const target = answerInput.current ?? questionHeading.current
    target?.focus()
  }, [current])

  const reload = useCallback(async () => {
    setLoadError('')
    try {
      const saved = await classroomRequest<AssignmentWork>(`?view=work&id=${encodeURIComponent(id)}`)
      setWork(saved)
      setAnswers(saved.answers)
      setError('')
      setRefreshRequired(false)
    } catch (cause) {
      setLoadError(classroomError(cause))
    }
  }, [id])

  useEffect(() => { void reload() }, [reload])

  const selectedCount = work?.questions.filter(item => answerComplete(item, answers[item.id])).length || 0
  const dirty = !!work && (Object.keys(answers).length !== Object.keys(work.answers).length
    || Object.entries(answers).some(([key, value]) => !responsesMatch(value, work.answers[key])))

  const save = useCallback(async (action: 'save' | 'submit') => {
    if (!work || pending || work.receivedAt || refreshRequired || closed) return
    setPending(true)
    setError('')
    try {
      const result = await classroomRequest<AssignmentWork>('', {
        action, releaseId: id, revision: work.revision, answers,
      })
      setWork(result)
      if (action === 'submit') {
        setFreshReceipt(Boolean(result.receivedAt))
        setAnswers(result.answers)
        setReview(false)
      }
    } catch (cause) {
      setError(classroomError(cause))
      const code = cause instanceof ClassroomRequestError ? cause.code : ''
      setRefreshRequired(['stale_revision', 'already_submitted'].includes(code))
      if (['membership_ended', 'assignment_archived'].includes(code)) {
        // The server kept the last saved draft. Offer any unsaved writing to copy.
        setClosed(true)
        setReview(false)
        const text = Object.values(answers).filter(answer => typeof answer !== 'string')
          .flatMap(answer => Object.entries(answer).map(([part, value]) => part.toUpperCase() + '. ' + value))
          .join('\n\n')
        if (text) setRecoveryText(text)
      }
    } finally {
      setPending(false)
    }
  }, [answers, id, pending, refreshRequired, work])

  useEffect(() => {
    if (!dirty || pending || error || review || closed || work?.receivedAt) return
    const timer = window.setTimeout(() => void save('save'), 600)
    return () => window.clearTimeout(timer)
  }, [dirty, error, pending, review, save, work?.receivedAt])

  useEffect(() => {
    if (!dirty || work?.receivedAt) return
    function keepUnsaved(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', keepUnsaved)
    return () => window.removeEventListener('beforeunload', keepUnsaved)
  }, [dirty, work?.receivedAt])

  if (!work) return loadError ? <section className="v2-panel">
    <p role="alert">{loadError}</p>
    <button className="g5-button" onClick={() => void reload()}>Try again</button>
  </section> : <V2Loading layout="study" message="Loading assignment…" />

  const question = work.questions[current]
  const late = !!work.receivedAt && new Date(work.receivedAt) > new Date(work.dueAt)
  const pastDue = new Date(work.dueAt).getTime() < Date.now()

  return <>
    <header className="v2-classroom-heading">
      <div><a className="g5-link" href={v2Route('/v2/classroom')}>Assignments</a><h1>{work.title}</h1><p>{work.className} · Due {localDate(work.dueAt)}{pastDue && !work.receivedAt ? ' (Overdue)' : ''}</p></div>
    </header>
    {work.receivedAt && <section className="v2-panel v2-classroom-receipt">
      <h2 className="v2-classroom-success" ref={receiptHeading} tabIndex={-1}>
        <V2ConfirmedMark animate={freshReceipt} /> <span>{late ? 'Submitted late' : 'Assignment submitted'}</span>
      </h2>
      <p>Received {localDate(work.receivedAt)}{work.scoredCount > 0 && ` · ${work.correct} of ${work.scoredCount} auto-scored answers correct`}</p>
      <details className="v2-classroom-detail"><summary>Review answers</summary>
        <ol>{work.questions.map(item => <li key={item.id}>
          <strong><ClassroomMathText calc={calc} text={isWrittenQuestion(item) && item.mathPractice?.blocks ? 'Solve the problem' : item.prompt} /></strong>
          {isWrittenQuestion(item)
            ? <>{item.passage ? <div className="v2-classroom-stimulus"><ClassroomPassage passage={item.passage} /></div>
              : item.stimulus && <p className="v2-classroom-stimulus">{item.stimulus}</p>}
              <ClassroomMathContext practice={item.mathPractice} />
              <ClassroomQuestionSource source={item.source} />
              <ClassroomDocuments documents={item.documents} />{item.parts.map(part => <div key={part.id} className="v2-classroom-written-part">
                {item.activity === 'saq' || item.parts.length !== 1 || part.prompt !== item.prompt
                  ? <strong>{item.activity === 'saq' ? part.id.toUpperCase() + '. ' : ''}<ClassroomMathText text={part.prompt} calc={calc} /></strong> : null}
                <p>{(work.answers[item.id] as WrittenAnswer)?.[part.id] || 'No answer'}</p>
              </div>)}</>
            : item.activity === 'vocab' ? <>
              <p>Your answer: {String(work.answers[item.id] || 'No answer')}</p>
              <p>Expected term: {item.correctTerm}</p>
              <p>{work.graded[item.id] ? 'Correct' : 'Needs review'}</p>
            </> : <>
              {item.stimulusImage && <div className="v2-classroom-stimulus"><StimulusImage image={item.stimulusImage} /></div>}
              <p>Your answer: {item.choices.find(option => option.id === work.answers[item.id])?.text || 'No answer'}</p>
              <p>Correct answer: {item.choices.find(option => option.id === item.correctChoiceId)?.text || 'Unavailable'}</p>
            </>}
        </li>)}</ol>
      </details>
      <a className="g5-button g5-button--primary" href={v2Route('/v2/classroom')}>Back to assignments</a>
    </section>}
    {!work.receivedAt && <section className="v2-panel v2-classroom-form" aria-label="Assignment work">
      {work.instructions && <p className="v2-classroom-instructions">{work.instructions}</p>}
      <div className="v2-classroom-work-status">
        <strong>{selectedCount} of {work.questions.length} answered</strong>
        <span role="status" className="g5-muted">{pending ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved'}</span>
      </div>
      <progress max={work.questions.length} value={selectedCount} aria-label="Assignment progress" />
      {error && <div className="v2-classroom-alert" role="alert">
        <p>{error}</p>
        {closed ? <a className="g5-button" href={v2Route('/v2/classroom')}>Back to assignments</a>
          : refreshRequired
          ? <button className="g5-button" type="button" disabled={pending} onClick={() => {
            const text = Object.values(answers).filter(answer => typeof answer !== 'string')
              .flatMap(answer => Object.entries(answer).map(([part, value]) => part.toUpperCase() + '. ' + value))
              .join('\n\n')
            if (text) setRecoveryText(text)
            void reload()
          }}>Load latest saved work</button>
          : <button className="g5-button" type="button" disabled={pending} onClick={() => void save(review ? 'submit' : 'save')}>Try again</button>}
      </div>}
      {loadError && <p role="alert" className="v2-classroom-alert">{loadError}</p>}
      {recoveryText && <details className="v2-classroom-detail"><summary>Copy your previous writing</summary>
        <label className="v2-classroom-field"><span>Previous draft</span>
          <textarea className="g5-input" readOnly rows={5} value={recoveryText} />
        </label>
      </details>}
      {review ? <section aria-label="Submission confirmation">
        <h2>Submit this assignment?</h2>
        <p>All {work.questions.length} answers are ready. Your teacher will receive these responses.</p>
        {pastDue && <p>This submission will be marked late.</p>}
        <div className="v2-actions">
          <button className="g5-button" disabled={pending} type="button" onClick={() => setReview(false)}>Keep editing</button>
          <button className="g5-button g5-button--primary" disabled={pending || refreshRequired || closed} type="button" onClick={() => void save('submit')}>{pending ? 'Submitting…' : 'Submit assignment'}</button>
        </div>
      </section> : question && <>
        <div className="v2-classroom-item-index" aria-label="Assignment questions">
          {work.questions.map((item, index) => <button
            key={item.id}
            className="g5-button"
            type="button"
            aria-current={index === current ? 'step' : undefined}
            aria-label={`Question ${index + 1}${answerComplete(item, answers[item.id]) ? ', answered' : ''}`}
            onClick={() => setCurrent(index)}
          >{index + 1}</button>)}
        </div>
        <div className="v2-classroom-question" data-with-source={('stimulus' in question && !!question.stimulus) || ('stimulusImage' in question && !!question.stimulusImage) || (isWrittenQuestion(question) && (!!question.documents?.length || !!question.source))}>
          {(('stimulus' in question && question.stimulus) || ('stimulusImage' in question && question.stimulusImage)) && <div className="v2-classroom-stimulus">
            {'stimulusImage' in question && question.stimulusImage && <StimulusImage key={question.id} image={question.stimulusImage} />}
            {'stimulusTable' in question && question.stimulusTable
              ? <StimulusTable key={question.id} table={question.stimulusTable} />
              : isWrittenQuestion(question) && question.passage ? <ClassroomPassage key={question.id} passage={question.passage} />
                : 'stimulus' in question && question.stimulus && <p><ClassroomMathText text={question.stimulus} calc={calc} /></p>}</div>}
          {isWrittenQuestion(question) && <>
            <ClassroomMathContext practice={question.mathPractice} />
            <ClassroomQuestionSource source={question.source} />
            <ClassroomDocuments documents={question.documents} />
          </>}
          <fieldset onKeyDown={event => {
            const target = event.target
            if (!(target instanceof HTMLInputElement) && target !== questionHeading.current) return
            handlePracticeEnter(event, () => {
              if (!answerComplete(question, answers[question.id]) || refreshRequired || closed) return
              if (current < work.questions.length - 1) {
                focusNext.current = true
                setCurrent(current + 1)
              } else if (selectedCount === work.questions.length && !pending) setReview(true)
            })
          }}>
            <legend ref={questionHeading} tabIndex={-1}><ClassroomMathText calc={calc} text={isWrittenQuestion(question) && question.mathPractice?.blocks ? 'Solve the problem' : question.prompt} /></legend>
            {isWrittenQuestion(question)
              ? question.parts.map(part => <label className="v2-classroom-written-part" key={part.id}>
                <span><ClassroomMathText calc={calc} text={question.activity === 'saq' ? `${part.id.toUpperCase()}. ${part.prompt}`
                  : question.parts.length === 1 && part.prompt === question.prompt ? 'Your response' : part.prompt} /></span>
                <textarea className="g5-input" rows={question.activity === 'saq' ? 5 : 12} maxLength={question.activity === 'saq' ? 12000 : 20000}
                  value={(answers[question.id] as WrittenAnswer | undefined)?.[part.id] || ''}
                  onChange={event => {
                    const value = event.target.value
                    setAnswers(existing => {
                      const next = { ...existing }
                      const parts = { ...(existing[question.id] as WrittenAnswer | undefined), [part.id]: value }
                      if (!value.trim()) delete parts[part.id]
                      if (Object.keys(parts).length) next[question.id] = parts
                      else delete next[question.id]
                      return next
                    })
                  }} />
              </label>)
              : question.activity === 'vocab' ? <label className="v2-classroom-field">Your answer
                <input ref={answerInput} className="g5-input" autoComplete="off" maxLength={240} enterKeyHint="next"
                  value={typeof answers[question.id] === 'string' ? answers[question.id] as string : ''}
                  onChange={event => setAnswers(existing => {
                    const next = { ...existing }
                    if (event.target.value.trim()) next[question.id] = event.target.value
                    else delete next[question.id]
                    return next
                  })} />
              </label>
              : question.choices.map(choice => <label className="v2-classroom-choice" key={choice.id}>
                <input type="radio" name={question.id} checked={answers[question.id] === choice.id}
                  onChange={() => setAnswers(existing => ({ ...existing, [question.id]: choice.id }))} />
                <span>{choice.id}</span><ClassroomChoiceContent choice={choice} calc={calc} />
              </label>)}
          </fieldset>
        </div>
        <div className="v2-actions v2-classroom-navigation">
          <button className="g5-button" type="button" disabled={current === 0} onClick={() => setCurrent(current - 1)}>Previous</button>
          {current < work.questions.length - 1
            ? <button className="g5-button g5-button--primary" type="button" onClick={() => setCurrent(current + 1)}>Next question</button>
            : <button className="g5-button g5-button--primary" disabled={selectedCount < work.questions.length || pending || refreshRequired || closed} type="button" onClick={() => setReview(true)}>Review submission</button>}
        </div>
      </>}
    </section>}
  </>
}
