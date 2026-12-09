'use client'

import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import styles from './V2DashboardFeedback.module.css'

const feedbackTypes = ['bug', 'feature', 'content', 'other'] as const
type FeedbackType = typeof feedbackTypes[number]

const prompts: Record<FeedbackType, { label: string; details: string; context?: string }> = {
  bug: {
    label: 'Bug report',
    context: 'Page or activity',
    details: 'What did you expect, and what happened instead? Include any steps that help us reproduce it.',
  },
  feature: {
    label: 'Feature idea',
    details: 'What would you like to do in GetA5? Tell us how this change would help.',
  },
  content: {
    label: 'Content issue',
    context: 'Course, topic, or question',
    details: 'What looks incorrect or unclear? Tell us what you think needs to change.',
  },
  other: {
    label: 'Other',
    details: 'Tell us what you’d like us to know.',
  },
}

export function V2DashboardFeedback() {
  const titleId = useId()
  const hintId = useId()
  const contactId = useId()
  const contactHintId = `${contactId}-hint`
  const trigger = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [category, setCategory] = useState<FeedbackType | ''>('')
  const [pending, setPending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const prompt = category ? prompts[category] : prompts.other

  useLayoutEffect(() => {
    if (sent) heading.current?.focus({ preventScroll: true })
  }, [sent])

  function open() {
    const element = dialog.current
    if (!element || element.open) return
    setSent(false)
    setError('')
    element.showModal()
    heading.current?.focus({ preventScroll: true })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !category) return

    const form = new FormData(event.currentTarget)
    const details = String(form.get('details') ?? '').trim()
    const context = String(form.get('context') ?? '').trim()
    const contactEmail = String(form.get('contact_email') ?? '').trim()
    if (details.length < 10) {
      setError('Please enter at least 10 characters in Details.')
      return
    }
    const message = context && prompt.context ? prompt.context + ': ' + context + '\n\n' + details : details
    if (message.length > 5000) {
      setError('Please shorten your feedback to 5,000 characters or fewer.')
      return
    }

    setPending(true)
    setError('')
    try {
      const response = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          message,
          contact_email: contactEmail || undefined,
          page_url: window.location.origin + window.location.pathname,
        }),
      })
      if (response.status === 429) {
        setError('Please wait a few minutes before sending more feedback.')
      } else if (response.ok && (await response.json()).ok === true) {
        setCategory('')
        setSent(true)
      } else {
        setError('Could not send your feedback. Try again.')
      }
    } catch {
      setError('Could not send your feedback. Try again.')
    } finally {
      setPending(false)
    }
  }

  return <>
    <button type="button" className={styles.trigger} ref={trigger} aria-haspopup="dialog" aria-label="Send feedback" onClick={open}>
      <span className={styles.verb}>Send </span><span className={styles.label}>feedback</span>
    </button>
    <dialog ref={dialog} aria-labelledby={titleId} className={'g5-dialog ' + styles.dialog}
      onCancel={event => { if (pending) event.preventDefault() }}
      onClose={() => trigger.current?.focus({ preventScroll: true })}>
      <form className="g5-dialog-shell" onSubmit={submit}>
        <header className="g5-dialog-header">
          <h2 className="g5-heading" id={titleId} ref={heading} tabIndex={-1}>{sent ? 'Feedback sent' : 'Send feedback'}</h2>
        </header>
        {sent ? <div className="g5-dialog-body"><p className="g5-body">Thanks for helping improve GetA5.</p></div> :
          <div className={'g5-dialog-body ' + styles.fields}>
            <label className="g5-field">
              <span className="g5-label">Feedback type</span>
              <select className="g5-input" name="category" required disabled={pending} value={category}
                onChange={event => setCategory(event.currentTarget.value as FeedbackType | '')}>
                <option value="" disabled>Choose a type</option>
                {feedbackTypes.map(type => <option key={type} value={type}>{prompts[type].label}</option>)}
              </select>
            </label>
            {prompt.context && <label className="g5-field" key={category}>
              <span className="g5-label">{prompt.context} (optional)</span>
              <input className="g5-input" name="context" maxLength={180} readOnly={pending} />
            </label>}
            <label className="g5-field">
              <span className="g5-label">Details</span>
              <textarea className={'g5-input ' + styles.details} name="details" rows={4} minLength={10} maxLength={5000}
                required readOnly={pending} aria-describedby={hintId} />
              <span className="g5-help" id={hintId}>{prompt.details}</span>
            </label>
            <div className="g5-field">
              <label className="g5-label" htmlFor={contactId}>Contact email (optional)</label>
              <input className="g5-input" id={contactId} name="contact_email" type="email" autoComplete="email" maxLength={254}
                pattern="[^\s@]+@[^\s@]+\.[^\s@]+" title="Enter a full email address, like you@example.com."
                readOnly={pending} aria-describedby={contactHintId} />
              <span className="g5-help" id={contactHintId}>Leave your email if you’d like a reply.</span>
            </div>
            {error && <p className="v2-alert g5-body" role="alert">{error}</p>}
          </div>}
        <footer className={'g5-dialog-footer ' + styles.actions}>
          <button type="button" className="g5-button" disabled={pending} onClick={() => dialog.current?.close()}>
            {sent ? 'Done' : 'Cancel'}
          </button>
          {!sent && <button type="submit" className="g5-button g5-button--primary" disabled={pending}>
            {pending ? 'Sending…' : 'Send feedback'}
          </button>}
        </footer>
      </form>
    </dialog>
  </>
}
