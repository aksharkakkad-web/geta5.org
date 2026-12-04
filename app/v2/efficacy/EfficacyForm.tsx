'use client'

import { v2AccountHeaders } from '@/lib/v2/account-context-client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { EfficacyOpenForm, EfficacyPhase, EfficacyReceipt } from '@/lib/v2/efficacy-types'

export function EfficacyDate({ value }: { value: string }) {
  const [local, setLocal] = useState(false)
  useEffect(() => setLocal(true), [])
  const text = local
    ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : value.replace('T', ' ').replace(/(?:Z|\+00:00)$/, ' UTC')
  return <time dateTime={value}>{text}</time>
}

export function EfficacyConfirmation({ receipt }: { receipt: EfficacyReceipt }) {
  return <section className="g5-card g5-stack efficacy-panel" role="status">
    <h2>Check submitted</h2>
    <p>Received <EfficacyDate value={receipt.receivedAt} />.</p>
  </section>
}

export default function EfficacyForm({
  form, pilotId, phase,
}: { form: EfficacyOpenForm; pilotId: string; phase: EfficacyPhase }) {
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [seenBefore, setSeenBefore] = useState<boolean | null>(null)
  const [usedHelp, setUsedHelp] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [receipt, setReceipt] = useState<EfficacyReceipt | null>(null)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const ready = form.questions.every((question) => Boolean(answers[question.id]))
    && seenBefore !== null && usedHelp !== null

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy.current || !ready) return
    busy.current = true
    setSaving(true)
    setError('')
    try {
      const response = await fetch('/api/v2/efficacy', {
        method: 'POST',
        headers: v2AccountHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ pilotId, phase, answers, seenBefore, usedHelp }),
      })
      const result = await response.json()
      if (!response.ok || result.status !== 'submitted') {
        setError(result.error === 'outside_window'
          ? 'The check has closed. Contact your teacher if you need help.'
          : 'Your check could not be submitted. Your choices are still here. Try again.')
        return
      }
      setReceipt(result)
    } catch {
      setError('Your check could not be submitted. Your choices are still here. Try again.')
    } finally {
      setSaving(false)
      busy.current = false
    }
  }

  if (receipt) return <EfficacyConfirmation receipt={receipt} />
  return <form className="g5-stack" onSubmit={submit}>
    <p>Submit this check by <EfficacyDate value={form.closesAt} />.</p>
    {form.questions.map((question, index) =>
      <section key={question.id} className="g5-card efficacy-panel">
        {question.stimulus && <p className="efficacy-stimulus">{question.stimulus}</p>}
        <fieldset disabled={saving}>
          <legend><span className="efficacy-number">{index + 1}.</span> {question.prompt}</legend>
          {question.choices.map((choice) =>
            <label className="efficacy-choice" key={choice.id}>
              <input type="radio" name={'item-' + index} value={choice.id}
                checked={answers[question.id] === choice.id}
                onChange={() => setAnswers((previous) => ({ ...previous, [question.id]: choice.id }))} />
              {choice.text}
            </label>
          )}
        </fieldset>
      </section>
    )}
    <section className="g5-card g5-stack efficacy-panel">
      <fieldset disabled={saving}>
        <legend>Had you seen any of these exact questions before?</legend>
        <BinaryChoice name="seen" value={seenBefore} change={setSeenBefore} />
      </fieldset>
      <fieldset disabled={saving}>
        <legend>Did you use any notes or help on this check?</legend>
        <BinaryChoice name="help" value={usedHelp} change={setUsedHelp} />
      </fieldset>
      {error && <p className="efficacy-error" role="alert">{error}</p>}
      <button className="g5-button g5-button--primary" disabled={!ready || saving}>
        {saving ? 'Submitting…' : 'Submit check'}
      </button>
    </section>
  </form>
}

function BinaryChoice({ name, value, change }: { name: string; value: boolean | null; change: (next: boolean) => void }) {
  return <div className="efficacy-binary">
    <label className="efficacy-choice"><input type="radio" name={name} checked={value === true} onChange={() => change(true)} /> Yes</label>
    <label className="efficacy-choice"><input type="radio" name={name} checked={value === false} onChange={() => change(false)} /> No</label>
  </div>
}
