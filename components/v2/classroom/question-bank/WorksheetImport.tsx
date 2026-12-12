'use client'

import { Clipboard } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { QuestionContent, QuestionDialog } from './QuestionDialog'
import { choiceLetters, type ChoiceLetter, type QuestionBody } from './model'
import { extractionPrompt, maxWorksheetLength, parseWorksheet, passagePrompt } from './worksheet'

export type WorksheetSource = 'worksheet' | 'passage'

export function WorksheetImport({ remaining, initialSource, course, reviewFields, pending, importError, onWrite, onClose, onImport }: {
  remaining: number
  initialSource?: WorksheetSource
  course?: string
  reviewFields?: ReactNode
  pending?: boolean
  importError?: string
  onWrite?: () => void
  onClose: () => void
  onImport: (title: string, questions: QuestionBody[]) => void
}) {
  const [source, setSource] = useState<WorksheetSource>(initialSource ?? 'worksheet')
  const [replies, setReplies] = useState({ worksheet: '', passage: '' })
  const [preview, setPreview] = useState<NonNullable<ReturnType<typeof parseWorksheet>['worksheet']> | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle')
  const [error, setError] = useState('')
  const inputId = useId()
  const promptDisclosure = useRef<HTMLDetailsElement>(null)
  const prompt = useRef<HTMLTextAreaElement>(null)
  const inputField = useRef<HTMLTextAreaElement>(null)
  const previewHeading = useRef<HTMLHeadingElement>(null)
  const missing = preview?.questions.filter(question => question.kind === 'mcq' && question.answer === null).length ?? 0
  const fromPassage = source === 'passage'
  const instructions = fromPassage ? passagePrompt(remaining, course) : extractionPrompt
  const input = replies[source]
  const copyMessage = copyState === 'copied' ? 'Copied'
    : copyState === 'manual' ? 'Use your device’s Copy command.' : ''

  function setInput(value: string) {
    setReplies(current => ({ ...current, [source]: value }))
    setError('')
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(instructions)
      setCopyState('copied')
    } catch {
      if (promptDisclosure.current) promptDisclosure.current.open = true
      prompt.current?.focus()
      prompt.current?.select()
      setCopyState('manual')
    }
  }

  function validate() {
    const result = parseWorksheet(input, source)
    if (result.error !== undefined) {
      setError(result.error)
      inputField.current?.focus()
      return
    }
    setError('')
    setPreview(result.worksheet)
    requestAnimationFrame(() => previewHeading.current?.focus())
  }

  function setAnswer(index: number, answer: ChoiceLetter | null) {
    setPreview(current => current && {
      ...current,
      questions: current.questions.map((question, i) => i === index && question.kind === 'mcq' ? { ...question, answer } : question),
    })
  }

  return <QuestionDialog title={preview ? (fromPassage ? 'Check the new questions' : 'Check imported questions')
    : initialSource ? (fromPassage ? 'Generate from a passage' : 'Import your own questions') : 'Use a quiz or reading'}
    illustration={preview || initialSource ? undefined : '/v2-assets/system/panda-scenes/static-states/images/tutor-invite-v1.png'}
    onClose={() => { if (!pending) onClose() }} footer={preview ? <>
      <button className="g5-button" type="button" disabled={pending} onClick={() => {
        setPreview(null)
        requestAnimationFrame(() => inputField.current?.focus())
      }}>Back to paste</button>
      <button className="g5-button g5-button--primary" type="button" disabled={pending || missing > 0 || preview.questions.length > remaining}
        onClick={() => onImport(preview.title, preview.questions)}>{pending ? 'Adding questions…' : `Add ${preview.questions.length} ${preview.questions.length === 1 ? 'question' : 'questions'} to draft`}</button>
    </> : <>
      <button className="g5-button" type="button" onClick={onClose}>{initialSource ? 'Back' : 'Cancel'}</button>
      <button className="g5-button g5-button--primary" type="button" onClick={validate} disabled={!input.trim()}>Preview questions</button>
    </>}>
    {!preview ? <>
      {!initialSource && <label className="g5-field">
        <span className="g5-label">Source material</span>
        <select className="g5-input" value={source} onChange={event => {
          setSource(event.target.value as WorksheetSource)
          setCopyState('idle')
          setError('')
          if (promptDisclosure.current) promptDisclosure.current.open = false
        }}>
          <option value="worksheet">Quiz or worksheet</option>
          <option value="passage">Reading passage</option>
        </select>
      </label>}
      <ol className="v2-question-import-steps" role="list">
        <li className="v2-question-import-step">
          <span className="v2-question-step-number" aria-hidden="true">1</span>
          <div className="v2-question-step-content">
            <h3>{fromPassage ? 'Open the reading' : 'Upload the quiz or worksheet'}</h3>
            <p>{fromPassage
              ? <>In <strong>ChatGPT, Claude, or Gemini</strong>, attach the file or paste the passage.</>
              : <>Attach your worksheet or quiz PDF in <strong>ChatGPT, Claude, or Gemini</strong>.</>}</p>
          </div>
        </li>
        <li className="v2-question-import-step">
          <span className="v2-question-step-number" aria-hidden="true">2</span>
          <div className="v2-question-step-content">
            <h3>Send the instructions</h3>
            <p>Paste the instructions into the same chat and send.</p>
            <div className="v2-question-step-actions">
              <button className="g5-button" type="button" onClick={() => void copy()}>
                <Clipboard size={16} aria-hidden="true" /> Copy instructions
              </button>
              <span className="g5-caption g5-muted v2-question-copy-status" role="status">{copyMessage}</span>
              <details className="v2-question-prompt-details" ref={promptDisclosure}>
                <summary>View instructions</summary>
                <textarea className="g5-input v2-question-json" aria-label="Instructions for your AI chat" rows={4} ref={prompt}
                  readOnly value={instructions} />
              </details>
            </div>
          </div>
        </li>
        <li className="v2-question-import-step">
          <span className="v2-question-step-number" aria-hidden="true">3</span>
          <div className="v2-question-step-content">
            <h3><label htmlFor={inputId}>Paste the reply</label></h3>
            <p id={`${inputId}-hint`}>Copy the entire question block from the chat.</p>
            <textarea className="g5-input v2-question-json" id={inputId} ref={inputField} rows={2}
              aria-invalid={Boolean(error)} aria-describedby={error ? `${inputId}-hint ${inputId}-error` : `${inputId}-hint`}
              spellCheck={false} maxLength={maxWorksheetLength + 1} placeholder="Paste the question block here"
              value={input} onChange={event => setInput(event.target.value)} />
            {error && <p id={`${inputId}-error`} className="g5-notice g5-notice--error" role="alert">{error}</p>}
          </div>
        </li>
      </ol>
      {!fromPassage && onWrite && <button className="g5-button g5-button--quiet" type="button" onClick={onWrite}>Type a question instead</button>}
    </> : <>
      {importError && <p className="g5-notice g5-notice--error" role="alert">{importError}</p>}
      {reviewFields}
      <div>
        <h3 tabIndex={-1} ref={previewHeading}>{preview.title}</h3>
        <p className="g5-caption g5-muted">{preview.questions.length} {preview.questions.length === 1 ? 'question' : 'questions'}</p>
      </div>
      {preview.notes.length > 0 && <div className="g5-notice g5-notice--info">
        <strong>Items to check</strong>
        <ul>{preview.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
      </div>}
      {preview.questions.length > remaining && <p className="g5-notice g5-notice--error" role="alert">
        This draft has room for {remaining} more questions. Paste a smaller batch or remove questions from the draft.
      </p>}
      <p role="status" className={missing ? 'g5-notice g5-notice--warning' : 'g5-caption g5-muted'}>
        {missing ? `${missing} missing ${missing === 1 ? 'answer key. Choose the correct answer below.' : 'answer keys. Choose the correct answers below.'}`
          : fromPassage ? 'Check the excerpt and answer keys.' : 'Check the questions against your original.'}
      </p>
      {preview.questions.map((question, index) => <section className="v2-question-preview-card" key={index}>
        <h4>Question {index + 1} <span className="g5-caption g5-muted">({question.kind === 'mcq' ? 'Multiple choice' : 'Written response'})</span></h4>
        <QuestionContent question={question} />
        {question.kind === 'mcq' && <label className="g5-field">
          <span className="g5-label">Answer key for question {index + 1}</span>
          <select className="g5-input" disabled={pending} value={question.answer ?? ''}
            onChange={event => setAnswer(index, (event.target.value || null) as ChoiceLetter | null)}>
            <option value="">Missing answer key</option>
            {question.choices.map((_, i) => <option key={i} value={choiceLetters[i]}>{choiceLetters[i]}</option>)}
          </select>
        </label>}
      </section>)}
    </>}
  </QuestionDialog>
}
