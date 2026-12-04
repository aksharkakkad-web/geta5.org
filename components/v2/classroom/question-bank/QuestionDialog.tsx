'use client'

import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { choiceLetters, type QuestionBody } from './model'

export function QuestionDialog({ title, subtitle, illustration, onClose, children, footer }: {
  title: string
  subtitle?: string
  illustration?: string
  onClose: () => void
  children: ReactNode
  footer: ReactNode
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    const element = dialog.current
    const trigger = document.activeElement
    if (!element) return
    element.showModal()
    heading.current?.focus()
    return () => {
      if (element.open) element.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])

  return <dialog ref={dialog} className={illustration ? 'g5-dialog v2-question-dialog v2-question-dialog--illustrated' : 'g5-dialog v2-question-dialog'} aria-labelledby={id} onCancel={event => {
    event.preventDefault()
    onClose()
  }}>
    <div className="g5-dialog-shell">
      <header className="g5-dialog-header v2-question-dialog-header">
        <div>
          <h2 id={id} className="g5-heading" ref={heading} tabIndex={-1}>{title}</h2>
          {subtitle && <p className="g5-caption g5-muted">{subtitle}</p>}
        </div>
        {illustration && <img className="v2-question-dialog-art" src={illustration} alt="" width={128} height={128} />}
        <button className="g5-icon-button" type="button" aria-label="Close dialog" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="g5-dialog-body v2-question-dialog-body">{children}</div>
      {footer && <footer className="g5-dialog-footer v2-question-dialog-footer">{footer}</footer>}
    </div>
  </dialog>
}

export function QuestionContent({ question, student = false, number }: {
  question: QuestionBody
  student?: boolean
  number?: number
}) {
  const groupName = useId()
  return <div className="v2-question-content">
    {question.stimulus && <section className="v2-question-stimulus" aria-label="Source material">
      <strong className="g5-caption">Source material</strong>
      <p>{question.stimulus}</p>
    </section>}
    {student && question.kind === 'mcq' ? <fieldset className="v2-question-student-options">
      <legend className="v2-question-prompt">{question.prompt}</legend>
      {question.choices.map((choice, index) => <label className="v2-question-option" key={index}>
        <input type="radio" name={groupName} value={choiceLetters[index]} />
        <span>{choiceLetters[index]}.</span> <span>{choice}</span>
      </label>)}
    </fieldset> : <p className="v2-question-prompt">{question.prompt}</p>}
    {!student && question.kind === 'mcq' && <ul className="v2-question-options">
      {question.choices.map((choice, index) => {
        const correct = choiceLetters[index] === question.answer
        return <li key={index} className="v2-question-option" data-correct={correct}>
          <strong>{choiceLetters[index]}.</strong>
          <div>{choice}{correct && <div className="v2-question-correct g5-caption">Correct answer</div>}</div>
        </li>
      })}
    </ul>}
    {student && question.kind === 'frq' && <label className="g5-field">
      <span className="g5-label">Your response{number ? <span className="v2-classroom-sr"> for question {number}</span> : ''}</span>
      <textarea className="g5-input" rows={4} />
    </label>}
  </div>
}
