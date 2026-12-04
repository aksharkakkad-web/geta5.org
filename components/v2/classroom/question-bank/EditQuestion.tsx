'use client'

import { useId, useState, type FormEvent } from 'react'
import { QuestionDialog } from './QuestionDialog'
import { choiceLetters, questionCopy, questionError, type ChoiceLetter, type DraftQuestion, type QuestionBody } from './model'

export function EditQuestion({ edit, onClose, onSave }: {
  edit?: { item: DraftQuestion; number: number }
  onClose: () => void
  onSave: (question: QuestionBody) => void
}) {
  const form = useId()
  const [question, setQuestion] = useState<QuestionBody>(() => edit
    ? questionCopy(edit.item.question)
    : { kind: 'frq', prompt: '', stimulus: null })
  const [error, setError] = useState('')

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const issue = questionError(question, true)
    if (issue) { setError(issue); return }
    const prompt = question.prompt.trim()
    const stimulus = question.stimulus?.trim() || null
    onSave(question.kind === 'mcq'
      ? { ...question, prompt, stimulus, choices: question.choices.map(choice => choice.trim()) }
      : { ...question, prompt, stimulus })
  }

  return <QuestionDialog title={edit ? `Edit question ${edit.number}` : "Write a question"} subtitle={edit ? "Changes apply to this assignment only." : undefined}
    onClose={onClose} footer={<>
      <button className="g5-button" type="button" onClick={onClose}>Cancel</button>
      <button className="g5-button g5-button--primary" form={form}>{edit ? "Save assignment copy" : "Add question"}</button>
    </>}>
    <form id={form} className="v2-question-edit" onSubmit={save}>
      {!edit && <label className="g5-field"><span className="g5-label">Question type</span>
        <select className="g5-input" value={question.kind} onChange={event => {
          const { prompt, stimulus } = question
          setQuestion(event.target.value === 'mcq'
            ? { kind: 'mcq', prompt, stimulus, choices: ['', ''], answer: null }
            : { kind: 'frq', prompt, stimulus })
          setError('')
        }}>
          <option value="frq">Written response</option>
          <option value="mcq">Multiple choice</option>
        </select>
      </label>}
      <label className="g5-field"><span className="g5-label">Question prompt</span>
        <textarea className="g5-input" rows={3} required maxLength={4000} value={question.prompt}
          onChange={event => setQuestion({ ...question, prompt: event.target.value })} />
      </label>
      {!edit && <label className="g5-field"><span className="g5-label">Passage or directions (optional)</span>
        <textarea className="g5-input" rows={2} maxLength={12000} value={question.stimulus ?? ''}
          onChange={event => setQuestion({ ...question, stimulus: event.target.value })} />
      </label>}
      {question.kind === 'mcq' && <>
        {question.choices.map((choice, i) => <label className="g5-field" key={i}>
          <span className="g5-label">Choice {choiceLetters[i]}</span>
          <textarea className="g5-input" rows={2} required maxLength={1200} value={choice}
            onChange={event => setQuestion({ ...question, choices: question.choices.map((value, index) => index === i ? event.target.value : value) })} />
        </label>)}
        {!edit && <div className="v2-actions">
          <button className="g5-button g5-button--quiet" type="button" disabled={question.choices.length >= choiceLetters.length}
            onClick={() => setQuestion({ ...question, choices: [...question.choices, ''] })}>Add answer choice</button>
          {question.choices.length > 2 && <button className="g5-button g5-button--quiet" type="button" onClick={() => {
            const choices = question.choices.slice(0, -1)
            const answer = question.answer === choiceLetters[choices.length] ? null : question.answer
            setQuestion({ ...question, choices, answer })
          }}>Remove last choice</button>}
        </div>}
        <label className="g5-field"><span className="g5-label">Correct answer</span>
          <select className="g5-input" value={question.answer ?? ''} required
            onChange={event => setQuestion({ ...question, answer: (event.target.value || null) as ChoiceLetter | null })}>
            <option value="">Select an answer</option>
            {question.choices.map((_, index) => <option key={index} value={choiceLetters[index]}>{choiceLetters[index]}</option>)}
          </select>
        </label>
      </>}
      {error && <p className="g5-notice g5-notice--error" role="alert">{error}</p>}
    </form>
  </QuestionDialog>
}
