'use client'

import Link from 'next/link'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { classroomError, courseName } from '@/lib/v2/classroom-client'
import type { ClassPeriod } from '@/lib/v2/classroom-model'
import { v2Route } from '@/lib/v2/routes'
import { v2Courses } from '@/lib/v2/shell'
import './teacher-onboarding.css'

type TeacherOnboardingProps = {
  onCreate: (course: string, name: string) => Promise<string>
  onLoadClass: (classId: string) => Promise<ClassPeriod>
}

export default function TeacherOnboarding({ onCreate, onLoadClass }: TeacherOnboardingProps) {
  const [step, setStep] = useState(1)
  const [course, setCourse] = useState('')
  const [name, setName] = useState('')
  const [classId, setClassId] = useState('')
  const [period, setPeriod] = useState<ClassPeriod | null>(null)
  const [creating, setCreating] = useState(false)
  const [loadingCode, setLoadingCode] = useState(false)
  const [error, setError] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  const submitting = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const code = useRef<HTMLElement>(null)
  const headingId = useId()
  const progressId = useId()

  useEffect(() => { heading.current?.focus() }, [step])

  async function loadCode(id: string) {
    setLoadingCode(true)
    setError('')
    try {
      const next = await onLoadClass(id)
      setPeriod(next)
      if (!next.code) setError('The join code is unavailable right now.')
    } catch {
      setError('The join code couldn’t load. You can retry or open your class.')
    } finally {
      setLoadingCode(false)
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedName = name.trim()
    if (submitting.current || !course || !trimmedName) return
    submitting.current = true
    setCreating(true)
    setError('')
    try {
      const id = await onCreate(course, trimmedName)
      setClassId(id)
      setStep(3)
      void loadCode(id)
    } catch (cause) {
      setError(classroomError(cause))
    } finally {
      submitting.current = false
      setCreating(false)
    }
  }

  async function copyCode() {
    if (!period?.code) return
    try {
      await navigator.clipboard.writeText(period.code)
      setCopyStatus('Join code copied.')
    } catch {
      const node = code.current
      const selection = window.getSelection()
      if (node && selection) {
        const range = document.createRange()
        range.selectNodeContents(node)
        selection.removeAllRanges()
        selection.addRange(range)
        setCopyStatus('Join code selected. Copy it to share.')
      } else {
        setCopyStatus('Select the join code to copy it.')
      }
    }
  }

  return <section className="v2-panel v2-teacher-onboarding" aria-labelledby={headingId}>
    <header className="v2-teacher-onboarding-heading">
      <p className="g5-caption g5-muted" id={progressId}>Step {step} of 3</p>
      <h1 className="g5-title" id={headingId} ref={heading} tabIndex={-1} aria-describedby={progressId}>
        {step === 1 ? 'Choose a course' : step === 2 ? 'Name your class' : 'Share your join code'}
      </h1>
      {step === 2 && <p className="g5-muted">{courseName(course)}</p>}
      {step === 3 && <p className="g5-muted">{period?.name ?? name.trim()} · {courseName(period?.course ?? course)}</p>}
    </header>
    {step === 1 && <form className="v2-teacher-onboarding-form" onSubmit={event => {
      event.preventDefault()
      if (course) setStep(2)
    }}>
      <label className="g5-field">
        <span className="g5-label">Course</span>
        <select className="g5-input" value={course} onChange={event => setCourse(event.target.value)} required>
          <option value="" disabled>Select a course</option>
          {v2Courses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <div className="v2-teacher-onboarding-actions">
        <Link className="g5-button g5-button--quiet" href={v2Route('/v2/dashboard')}>Back to my courses</Link>
        <button className="g5-button g5-button--primary" type="submit" disabled={!course}>Continue</button>
      </div>
    </form>}
    {step === 2 && <form className="v2-teacher-onboarding-form" onSubmit={create}>
      <label className="g5-field">
        <span className="g5-label">Class name</span>
        <input className="g5-input" name="className" value={name} required maxLength={60}
          placeholder="e.g. Period 2" autoComplete="off" readOnly={creating} onChange={event => {
            setName(event.target.value)
            setError('')
          }} />
      </label>
      {error && <p className="v2-classroom-alert" role="alert">{error}</p>}
      <div className="v2-teacher-onboarding-actions">
        <button className="g5-button g5-button--quiet" type="button" disabled={creating} onClick={() => {
          setError('')
          setStep(1)
        }}>Back</button>
        <button className="g5-button g5-button--primary" type="submit" disabled={creating || !name.trim()}>
          {creating ? 'Creating class…' : 'Create class'}
        </button>
      </div>
    </form>}
    {step === 3 && <>
      <p>Ask students to enter this code under <strong>Join a class</strong>. Approve their requests from your roster.</p>
      {loadingCode && <p className="g5-muted" role="status">Loading join code…</p>}
      {error && <p className="v2-classroom-alert" role="alert">{error}</p>}
      {period?.code && <>
        <div className="v2-teacher-onboarding-code">
          <code ref={code}>{period.code}</code>
          <button className="g5-button" type="button" onClick={() => void copyCode()}>Copy join code</button>
        </div>
        <p className="g5-caption g5-muted v2-teacher-onboarding-copy-status" role="status">{copyStatus}</p>
      </>}
      <div className="v2-teacher-onboarding-actions">
        {error && <button className="g5-button" type="button" onClick={() => void loadCode(classId)}>Retry join code</button>}
        {/* Reload the classroom snapshot now that the account has its first class. */}
        <a className="g5-button g5-button--primary"
          href={v2Route('/v2/classroom?teacher=1&period=' + encodeURIComponent(classId))}>Continue to class</a>
      </div>
    </>}
  </section>
}
