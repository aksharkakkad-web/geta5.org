'use client'

import { useId, useState, type FormEvent } from 'react'
import { isWrittenQuestion, type AssignmentDraftQuestion, type ClassroomQuestion } from '@/lib/v2/classroom-model'
import { QuestionDialog } from './question-bank/QuestionDialog'

type EditingQuestion = { draft: AssignmentDraftQuestion; question: ClassroomQuestion; index: number }

export default function AssignmentQuestionEditor({ editing, topics, pending, error, onSave, onClose }: {
  editing?: EditingQuestion
  topics: { id: string; title: string }[]
  pending: boolean
  error: string
  onSave: (question: AssignmentDraftQuestion) => void
  onClose: () => void
}) {
  const form = useId()
  const question = editing?.question
  const bank = editing?.draft.kind === 'bank' ? editing.draft : undefined
  const custom = editing?.draft.kind === 'custom' ? editing.draft : undefined
  const written = question && isWrittenQuestion(question) ? question : undefined
  const vocab = question?.activity === 'vocab' ? question : undefined
  const mcq = question && 'choices' in question ? question : undefined
  const [format, setFormat] = useState<'mcq' | 'written'>(custom && !custom.choices ? 'written' : 'mcq')
  const [topic, setTopic] = useState(custom?.topic ?? topics[0]?.id ?? '')
  const [prompt, setPrompt] = useState(custom?.prompt ?? question?.prompt ?? '')
  const [stimulus, setStimulus] = useState(custom?.stimulus ?? '')
  const [choices, setChoices] = useState(mcq?.choices.map(choice => choice.text) ?? ['', '', '', ''])
  const [correctIndex, setCorrectIndex] = useState(mcq?.choices.findIndex(choice => choice.id === mcq.correctChoiceId) ?? -1)
  const [term, setTerm] = useState(vocab?.correctTerm ?? '')
  const [parts, setParts] = useState(written?.parts.map(part => part.prompt) ?? [])
  const showChoices = bank ? Boolean(mcq) : format === 'mcq'

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const cleanPrompt = prompt.trim()
    const multipleChoice = showChoices ? { choices: choices.map(choice => choice.trim()), correctIndex } : {}
    if (bank) {
      onSave({ ...bank, edit: {
        prompt: cleanPrompt,
        ...multipleChoice,
        ...(vocab ? { correctTerm: term.trim() } : {}),
        ...(written ? { parts: parts.map(part => part.trim()) } : {}),
      } })
      return
    }
    onSave({ kind: 'custom', id: custom?.id ?? crypto.randomUUID(), topic, prompt: cleanPrompt,
      ...(stimulus.trim() ? { stimulus: stimulus.trim() } : {}), ...multipleChoice })
  }

  return <QuestionDialog title={editing ? `Edit question ${editing.index + 1}` : 'Add a question'}
    subtitle={bank ? 'Edits apply to this assignment only.' : undefined}
    onClose={() => { if (!pending) onClose() }} footer={<>
      <button className="g5-button" type="button" disabled={pending} onClick={onClose}>Cancel</button>
      <button className="g5-button g5-button--primary" type="submit" form={form} disabled={pending}>
        {pending ? 'Updating…' : editing ? 'Save question' : 'Add question'}
      </button>
    </>}>
    <form id={form} onSubmit={save} className="v2-classroom-form">
      <fieldset className="v2-classroom-form" disabled={pending}>
        {!bank && <div className="v2-classroom-fields">
          <label>Question type<select className="g5-input" value={format} onChange={event => {
            setFormat(event.target.value === 'written' ? 'written' : 'mcq')
          }}>
            <option value="mcq">Multiple choice</option>
            <option value="written">Written response</option>
          </select></label>
          <label>Topic<select className="g5-input" value={topic} required onChange={event => setTopic(event.target.value)}>
            {topics.map(item => <option key={item.id} value={item.id}>
              {item.id.endsWith('.0') ? `Unit ${item.id.split('.')[0]} · ${item.title}` : `${item.id} ${item.title}`}
            </option>)}
          </select></label>
        </div>}
        <label>{bank && written ? 'Question heading' : 'Question prompt'}
          <textarea className="g5-input" rows={3} required maxLength={4000} value={prompt} onChange={event => setPrompt(event.target.value)} />
        </label>
        {!bank && <label>Passage (optional)
          <textarea className="g5-input" rows={2} maxLength={12000} value={stimulus} onChange={event => setStimulus(event.target.value)} />
        </label>}
        {showChoices && <>
          {choices.map((choice, index) => <label key={index}>Choice {index + 1}
            <textarea className="g5-input" rows={2} maxLength={1200} required value={choice}
              onChange={event => setChoices(current => current.map((value, choiceIndex) => choiceIndex === index ? event.target.value : value))} />
          </label>)}
          {!bank && <div className="v2-actions">
            <button className="g5-button g5-button--quiet" type="button" disabled={choices.length >= 6}
              onClick={() => setChoices(current => [...current, ''])}>Add answer choice</button>
            {choices.length > 2 && <button className="g5-button g5-button--quiet" type="button" onClick={() => {
              if (correctIndex === choices.length - 1) setCorrectIndex(-1)
              setChoices(current => current.slice(0, -1))
            }}>Remove last choice</button>}
          </div>}
          <label>Correct answer<select className="g5-input" value={correctIndex < 0 ? '' : correctIndex} required
            onChange={event => setCorrectIndex(event.target.value === '' ? -1 : Number(event.target.value))}>
            <option value="">Select an answer</option>
            {choices.map((_, index) => <option key={index} value={index}>Choice {index + 1}</option>)}
          </select></label>
        </>}
        {vocab && <label>Expected term<input className="g5-input" required maxLength={240} value={term}
          onChange={event => setTerm(event.target.value)} /></label>}
        {bank && written?.parts.map((part, index) => <label key={part.id}>
          {written.parts.length === 1 ? 'Response prompt' : `Part ${index + 1}`}
          <textarea className="g5-input" rows={2} required maxLength={8000} value={parts[index]}
            onChange={event => setParts(current => current.map((value, partIndex) => partIndex === index ? event.target.value : value))} />
        </label>)}
      </fieldset>
      {error && <p role="alert" className="v2-classroom-alert">{error}</p>}
    </form>
  </QuestionDialog>
}
