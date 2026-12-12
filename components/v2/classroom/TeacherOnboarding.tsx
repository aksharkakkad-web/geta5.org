'use client'

import Link from 'next/link'
import { ArrowRight, ChevronLeft, LockKeyhole } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
import { GoogleSignInButton } from '@/components/v2/GoogleSignInButton'
import { authenticateV2WithEmail, signupMessage, startV2GoogleSignIn } from '@/components/v2/v2-account-client'
import { V2ConfirmedMark } from '@/components/v2/V2Interaction'
import { classroomError, courseName } from '@/lib/v2/classroom-client'
import type { ClassPeriod } from '@/lib/v2/classroom-model'
import { v2Route } from '@/lib/v2/routes'
import { v2TeacherCourseAvailable, v2TeacherCourses } from '@/lib/v2/shell'
import { clearTeacherSetup, saveTeacherSetup, teacherSetupHref, type TeacherSetupDraft } from './teacher-setup-draft'
import './teacher-onboarding.css'

type TeacherOnboardingProps = {
  authenticated: boolean
  initialDraft: TeacherSetupDraft | null
  onCreate: (course: string, name: string) => Promise<string>
  onLoadClass: (classId: string) => Promise<ClassPeriod>
}

type CreatedClasses = Record<string, string>
type Codes = Record<string, { code: string } | 'loading' | 'unavailable'>

const courseOptions = [
  ...v2TeacherCourses.filter(course => course.id === 'calc-ab'),
  ...v2TeacherCourses.filter(course => course.id === 'world'),
  ...v2TeacherCourses.filter(course => course.id !== 'calc-ab' && course.id !== 'world'),
]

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

export default function TeacherOnboarding({ authenticated, initialDraft, onCreate, onLoadClass }: TeacherOnboardingProps) {
  const [step, setStep] = useState(initialDraft ? 3 : 1)
  const [picks, setPicks] = useState<string[]>(Object.keys(initialDraft?.classes ?? {}))
  const [names, setNames] = useState<Record<string, string>>(initialDraft?.classes ?? {})
  const [accountMode, setAccountMode] = useState<'signup' | 'login'>('signup')
  const [signInPending, setSignInPending] = useState<'email' | 'google' | 'reset' | null>(null)
  const [confirmation, setConfirmation] = useState(false)
  const startedResume = useRef(false)
  const draftId = useRef(initialDraft?.id)
  const [created, setCreated] = useState<CreatedClasses>({})
  const [codes, setCodes] = useState<Codes>({})
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  const available = v2TeacherCourses.filter(course => v2TeacherCourseAvailable(course.id))
  const selected = available.filter(course => picks.includes(course.id))
  const multiple = selected.length > 1
  const firstClass = created[selected[0]?.id]
  const needsSignIn = !authenticated || !!initialDraft
  const stepLabels = ['Choose courses', 'Set up classes', ...(needsSignIn ? ['Account'] : []), 'Finish']
  const codeStep = stepLabels.length
  const progressFill = (step - 1) / (codeStep - 1)
  const showSignIn = step === 3 && !authenticated
  const classHref = v2Route('/v2/classroom?teacher=1' + (firstClass ? '&period=' + encodeURIComponent(firstClass) : ''))

  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [step, accountMode])

  async function loadCode(id: string) {
    setCodes(previous => ({ ...previous, [id]: 'loading' }))
    try {
      const period = await onLoadClass(id)
      setCodes(previous => ({ ...previous, [id]: period.code ? { code: period.code } : 'unavailable' }))
    } catch {
      setCodes(previous => ({ ...previous, [id]: 'unavailable' }))
    }
  }

  function setupClasses() {
    return Object.fromEntries(selected.map(course => [course.id, names[course.id].trim()]))
  }

  async function runAccountAction(method: 'email' | 'google' | 'reset', form?: FormData) {
    if (signInPending) return
    setSignInPending(method)
    setError('')
    let returnTo: string
    try {
      draftId.current = saveTeacherSetup(setupClasses(), draftId.current)
      returnTo = teacherSetupHref(draftId.current)
    } catch {
      setError('Class setup couldn’t be saved. Allow site storage and try again.')
      setSignInPending(null)
      return
    }

    if (method === 'reset') {
      window.location.assign(v2Route('/v2/account?' + new URLSearchParams({ mode: 'forgot', returnTo })))
      return
    }

    try {
      if (method === 'google') {
        await startV2GoogleSignIn(returnTo)
        return
      }
      const result = await authenticateV2WithEmail(accountMode,
        String(form?.get('email') ?? '').trim(), String(form?.get('password') ?? ''), returnTo)
      if (result === 'authenticated') {
        window.location.assign(returnTo)
        return
      }
      if (result === 'confirmation') setConfirmation(true)
      else setError('Check your email and password, then try again.')
    } catch (cause) {
      setError(method === 'google' ? 'Google sign-in couldn’t open. Try again or use email.'
        : cause instanceof Error ? cause.message : 'Couldn’t finish. Try again.')
    }
    setSignInPending(null)
  }

  async function create() {
    if (!authenticated || submitting.current || !selected.length || selected.some(course => !names[course.id]?.trim())) return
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
      if (draftId.current) clearTeacherSetup(draftId.current)
      setStep(codeStep)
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

  const finishSetup = useEffectEvent(create)
  useEffect(() => {
    if (!initialDraft || !authenticated || startedResume.current) return
    startedResume.current = true
    void finishSetup()
  }, [authenticated, initialDraft])

  function submitNames(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected.length || selected.some(course => !names[course.id]?.trim())) return
    if (authenticated) void create()
    else setStep(3)
  }

  return <div className="v2-teacher-setup">
    <div className="v2-teacher-onboarding-backdrop" aria-hidden="true" />
    <Link className="v2-teacher-onboarding-brand" href={v2Route('/v2/dashboard')}>
      <img src="/v2-assets/screens/teacher/assets/onboarding-ollie-head.webp" alt="" width={69} height={53} />
      GetA5
    </Link>
    <section className={`v2-panel v2-teacher-onboarding${step === 1 ? ' v2-teacher-onboarding-courses' : showSignIn ? ' v2-teacher-onboarding-account' : ''}`}
      aria-labelledby={headingId}>
      <nav className="v2-teacher-onboarding-progress" aria-label="Class setup progress">
        <span className="v2-teacher-progress-track" aria-hidden="true" style={{ insetInline: `${50 / codeStep}%` }}>
          <span style={{ inlineSize: `${progressFill * 100}%` }} />
        </span>
        <ol role="list">
          {stepLabels.map((label, index) => <li key={label} aria-current={step === index + 1 ? 'step' : undefined}
            data-completed={step > index + 1}>
            <span className="v2-teacher-progress-number" aria-hidden="true">{index + 1}</span>
            <span>{label}</span>
          </li>)}
        </ol>
      </nav>
      <div className="v2-teacher-onboarding-step" key={step}>
        <header className="v2-teacher-onboarding-heading">
          <div>
            <h1 className="g5-title" id={headingId} ref={heading} tabIndex={-1}>
              {step === 1 ? 'Choose your courses' : step === 2 ? 'Name your classes'
                : showSignIn ? (accountMode === 'signup' ? 'Create an account' : 'Sign in')
                  : step < codeStep ? (multiple ? 'Create your classes' : 'Create your class')
                    : multiple ? 'Share your join codes' : 'Share your join code'}
            </h1>
            {step === 1 && <p className="g5-muted">Select the courses you teach.</p>}
          </div>
          {step === 1 && <div className="v2-teacher-onboarding-art" aria-hidden="true">
            <img src="/v2-assets/screens/teacher/assets/onboarding-reading-ollie.webp" alt="" width={315} height={230} />
          </div>}
        </header>
        {step === 1 && <form className="v2-teacher-onboarding-form" onSubmit={event => {
          event.preventDefault()
          if (selected.length) setStep(2)
        }}>
          <fieldset className="v2-picker-options v2-teacher-onboarding-options" aria-label="Courses you teach">
            {courseOptions.map(course => {
              const isAvailable = v2TeacherCourseAvailable(course.id)
              return <label key={course.id}>
                <input type="checkbox" name="course" value={course.id} disabled={!isAvailable} checked={picks.includes(course.id)}
                  onChange={event => setPicks(event.target.checked ? [...picks, course.id] : picks.filter(id => id !== course.id))} />
                <span className="v2-teacher-course-name">
                  {course.name}
                  {!isAvailable && <span className="v2-teacher-course-status">Coming soon</span>}
                </span>
                {!isAvailable && <LockKeyhole size={16} aria-hidden="true" />}
              </label>
            })}
          </fieldset>
          <div className="v2-teacher-onboarding-actions">
            <Link className="g5-button g5-button--quiet" href={v2Route('/v2/dashboard')}>
              <ChevronLeft size={17} aria-hidden="true" /> Back to my courses
            </Link>
            <button className="g5-button g5-button--primary v2-teacher-course-continue" type="submit" disabled={!selected.length}>
              <span>Continue</span><ArrowRight size={18} aria-hidden="true" />
            </button>
          </div>
        </form>}
        {step === 2 && <form className="v2-teacher-onboarding-form" onSubmit={submitNames}>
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
              {creating ? (multiple ? 'Creating classes…' : 'Creating class…') : !authenticated ? 'Continue' : multiple ? 'Create classes' : 'Create class'}
            </button>
          </div>
        </form>}
        {showSignIn && <div className="v2-teacher-account">
          <form className="v2-teacher-account-form" onSubmit={event => {
            event.preventDefault()
            if (!confirmation) void runAccountAction('email', new FormData(event.currentTarget))
          }}>
            <label className="g5-field">
              <span className="g5-label">Email</span>
              <input className="g5-input" name="email" type="email" autoComplete="email"
                aria-describedby={headingId + '-email'} required readOnly={!!signInPending} maxLength={254}
                onChange={() => { setError(''); setConfirmation(false) }} />
              <span className="g5-caption g5-muted" id={headingId + '-email'}>You can use your school email here.</span>
            </label>
            <label className="g5-field">
              <span className="g5-label">Password</span>
              <input key={accountMode} className="g5-input" name="password" type="password"
                autoComplete={accountMode === 'signup' ? 'new-password' : 'current-password'}
                required readOnly={!!signInPending} minLength={accountMode === 'signup' ? 8 : undefined} maxLength={128}
                aria-describedby={accountMode === 'signup' ? headingId + '-password' : undefined}
                onChange={() => setError('')} />
              {accountMode === 'signup' && <span className="g5-caption g5-muted" id={headingId + '-password'}>Use at least 8 characters.</span>}
            </label>
            {confirmation && <p className="g5-caption" role="status">{signupMessage}</p>}
            {error && <p className="v2-classroom-alert" role="alert">{error}</p>}
            <button className="g5-button g5-button--primary" type="submit" disabled={!!signInPending || confirmation}>
              {signInPending === 'email' ? 'Please wait…' : confirmation ? 'Check your email' : accountMode === 'signup' ? 'Create account' : 'Sign in with email'}
            </button>
          </form>
          {(!confirmation || accountMode === 'login') && <>
            <div className="v2-teacher-account-divider" aria-hidden="true">or</div>
            <GoogleSignInButton fullWidth label="Continue with Google" disabled={!!signInPending} pending={signInPending === 'google'}
              onClick={() => void runAccountAction('google')} />
          </>}
          <div className="v2-teacher-account-links">
            <p className="g5-caption g5-muted">{accountMode === 'signup' ? 'Already have an account?' : 'New to GetA5?'}{' '}
              <button className="g5-link" type="button" disabled={!!signInPending} onClick={() => {
                setAccountMode(accountMode === 'signup' ? 'login' : 'signup')
                setConfirmation(false)
                setError('')
              }}>{accountMode === 'signup' ? 'Sign in' : 'Create an account'}</button>
            </p>
            {(accountMode === 'login' || confirmation) && <button className="g5-link" type="button"
              disabled={!!signInPending} onClick={() => void runAccountAction('reset')}>Forgot password?</button>}
          </div>
          <button className="g5-link v2-teacher-sign-in-back" type="button" disabled={!!signInPending} onClick={() => {
            setAccountMode('signup')
            setConfirmation(false)
            setError('')
            setStep(2)
          }}>Back</button>
        </div>}
        {needsSignIn && authenticated && step === 3 && <>
          {creating && <p role="status">{multiple ? 'Creating your classes…' : 'Creating your class…'}</p>}
          {error && <p className="v2-classroom-alert" role="alert">{error}</p>}
          {!creating && error && <button className="g5-button g5-button--primary" type="button"
            onClick={() => void create()}>Try again</button>}
        </>}
        {authenticated && step === codeStep && <>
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
      </div>
    </section>
  </div>
}
