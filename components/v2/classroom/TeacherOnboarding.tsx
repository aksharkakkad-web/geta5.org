'use client'

import Link from 'next/link'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { V2Backdrop } from '@/components/v2/V2Chrome'
import { V2ConfirmedMark } from '@/components/v2/V2Interaction'
import { classroomError, courseName } from '@/lib/v2/classroom-client'
import type { ClassPeriod } from '@/lib/v2/classroom-model'
import { v2Route } from '@/lib/v2/routes'
import { v2Courses } from '@/lib/v2/shell'
import './teacher-onboarding.css'

type TeacherOnboardingProps = {
  onCreate: (course: string, name: string) => Promise<string>
  onLoadClass: (classId: string) => Promise<ClassPeriod>
}

type CreatedClasses = Record<string, string>
type Codes = Record<string, { code: string } | 'loading' | 'unavailable'>

function JoinCodeCard({ id, name, course, result, onRetry }: {
  id: string
  name: string
  course: string
  result?: Codes[string]
  onRetry: (id: string) => void
}) {
  const [copy, setCopy] = useState({ status: '', count: 0 })
  const code = useRef<HTMLElement>(null)
  const value = typeof result === 'object' ? result.code : ''

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(value)
      setCopy(previous => ({ status: 'Join code copied.', count: previous.count + 1 }))
    } catch {
      const node = code.current
      const selection = window.getSelection()
      if (node && selection) {
        const range = document.createRange()
        range.selectNodeContents(node)
        selection.removeAllRanges()
        selection.addRange(range)
        setCopy({ status: 'Join code selected. Copy it to share.', count: 0 })
      } else {
        setCopy({ status: 'Select the join code to copy it.', count: 0 })
      }
    }
  }

  return <li className="v2-teacher-onboarding-code-card">
    <div>
      <h2>{name}</h2>
      <p className="g5-caption g5-muted">{courseName(course)}</p>
    </div>
    {result === 'unavailable' ? <>
      <p className="v2-classroom-alert" role="alert">The join code couldn’t load. You can retry or open your class.</p>
      <button className="g5-button" type="button" onClick={() => onRetry(id)}>Retry join code</button>
    </> : value ? <>
      <div className="v2-teacher-onboarding-code">
        <code ref={code}>{value}</code>
        {copy.count > 0 && <span className="v2-teacher-onboarding-code-shimmer" key={copy.count} aria-hidden="true" />}
        <button className="g5-button" type="button" onClick={() => void copyCode()}
          aria-label={`Copy join code for ${name} (${courseName(course)})`}>
          {copy.count > 0 ? <><V2ConfirmedMark key={copy.count} /> Copied</> : 'Copy join code'}
        </button>
      </div>
      <p className={copy.count > 0 ? 'sr-only' : 'g5-caption g5-muted'} role="status">{copy.status}</p>
    </> : <p className="g5-muted" role="status">Loading join code…</p>}
  </li>
}

export default function TeacherOnboarding({ onCreate, onLoadClass }: TeacherOnboardingProps) {
  const [step, setStep] = useState(1)
  const [picks, setPicks] = useState<string[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [created, setCreated] = useState<CreatedClasses>({})
  const [codes, setCodes] = useState<Codes>({})
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const [ollieArrived, setOllieArrived] = useState(false)
  const submitting = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  const progressId = useId()
  const selected = v2Courses.filter(course => picks.includes(course.id))
  const multiple = selected.length > 1
  const firstClass = created[selected[0]?.id]
  const classHref = v2Route('/v2/classroom?teacher=1' + (firstClass ? '&period=' + encodeURIComponent(firstClass) : ''))

  useEffect(() => { heading.current?.focus() }, [step])

  async function loadCode(id: string) {
    setCodes(previous => ({ ...previous, [id]: 'loading' }))
    try {
      const period = await onLoadClass(id)
      setCodes(previous => ({ ...previous, [id]: period.code ? { code: period.code } : 'unavailable' }))
    } catch {
      setCodes(previous => ({ ...previous, [id]: 'unavailable' }))
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || !selected.length || selected.some(course => !names[course.id]?.trim())) return
    submitting.current = true
    setCreating(true)
    setError('')
    const classes = { ...created }
    let activeCourse = ''
    try {
      for (const course of selected) {
        if (classes[course.id]) continue
        activeCourse = course.name
        classes[course.id] = await onCreate(course.id, names[course.id].trim())
      }
      setCreated(classes)
      setStep(3)
      selected.forEach(course => { void loadCode(classes[course.id]) })
    } catch (cause) {
      setCreated(classes)
      const message = classroomError(cause)
      setError(multiple ? `${activeCourse}: ${message}` : message)
    } finally {
      submitting.current = false
      setCreating(false)
    }
  }

  return <>
    {step === 1 && <V2Backdrop />}
    <section className={`v2-panel v2-teacher-onboarding${step === 1 ? ' v2-teacher-onboarding-courses' : ''}`}
      aria-labelledby={headingId}>
      {step === 1 && <div className="v2-teacher-onboarding-scene" aria-hidden="true">
        <img className="v2-teacher-onboarding-bamboo" src="/v2-assets/screens/dashboard/assets/bamboo-edge.png" alt="" draggable={false} />
        <img className="v2-teacher-onboarding-ollie" data-arriving={!ollieArrived}
          src="/v2-assets/teacher-flow-wireframe/assets/ollie-zipline-hanging-v1.webp" alt="" width={640} height={640} draggable={false}
          onAnimationEnd={() => setOllieArrived(true)} />
      </div>}
      <header className="v2-teacher-onboarding-heading">
        <p className="g5-caption g5-muted" id={progressId}>Step {step} of 3</p>
        <h1 className="g5-title" id={headingId} ref={heading} tabIndex={-1} aria-describedby={progressId}>
          {step === 1 ? 'Choose your courses' : step === 2 ? 'Name your classes' : multiple ? 'Share your join codes' : 'Share your join code'}
        </h1>
        {step === 1 && <p className="g5-muted">Select the courses you teach.</p>}
      </header>
      {step === 1 && <form className="v2-teacher-onboarding-form" onSubmit={event => {
        event.preventDefault()
        if (picks.length) { setOllieArrived(true); setStep(2) }
      }}>
        <fieldset className="v2-picker-options" aria-label="Courses you teach">
          {v2Courses.map(course => <label key={course.id}>
            <input type="checkbox" name="course" value={course.id} checked={picks.includes(course.id)}
              onChange={event => setPicks(event.target.checked ? [...picks, course.id] : picks.filter(id => id !== course.id))} />
            <span>{course.name}</span>
          </label>)}
        </fieldset>
        <div className="v2-teacher-onboarding-actions">
          <Link className="g5-button g5-button--quiet" href={v2Route('/v2/dashboard')}>Back to my courses</Link>
          <button className="g5-button g5-button--primary" type="submit" disabled={!picks.length}>Continue</button>
        </div>
      </form>}
      {step === 2 && <form className="v2-teacher-onboarding-form" onSubmit={create}>
        {selected.map(course => <label className="g5-field" key={course.id}>
          <span className="g5-label">{course.name} class name</span>
          <input className="g5-input" name="className" data-course={course.id} value={names[course.id] ?? ''} required maxLength={60}
            placeholder="e.g. Period 2" autoComplete="off" readOnly={creating || Boolean(created[course.id])} onChange={event => {
              setNames({ ...names, [course.id]: event.target.value })
              setError('')
            }} />
        </label>)}
        {error && <p className="v2-classroom-alert" role="alert">{error}</p>}
        <div className="v2-teacher-onboarding-actions">
          {firstClass ? <a className="g5-button g5-button--quiet" href={classHref}>Open created classes</a>
            : <button className="g5-button g5-button--quiet" type="button" disabled={creating} onClick={() => {
              setError('')
              setStep(1)
            }}>Back</button>}
          <button className="g5-button g5-button--primary" type="submit" disabled={creating || selected.some(course => !names[course.id]?.trim())}>
            {creating ? (multiple ? 'Creating classes…' : 'Creating class…') : (multiple ? 'Create classes' : 'Create class')}
          </button>
        </div>
      </form>}
      {step === 3 && <>
        <p>Students enter their class code under <strong>Join a class</strong>. Approve their requests from the class roster.</p>
        <ul className="v2-teacher-onboarding-codes">
          {selected.map(course => <JoinCodeCard key={course.id} id={created[course.id]} name={names[course.id].trim()}
            course={course.id} result={codes[created[course.id]]} onRetry={loadCode} />)}
        </ul>
        <div className="v2-teacher-onboarding-actions">
          {/* Reload the classroom snapshot now that the account has its first classes. */}
          <a className="g5-button g5-button--primary" href={classHref}>Continue to class</a>
        </div>
      </>}
    </section>
  </>
}
