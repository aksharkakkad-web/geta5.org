'use client'

import Link from 'next/link'
import { v2Route } from '@/lib/v2/routes'
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { createClient } from '@/lib/supabase-browser'
import { useV2 } from './V2Provider'
import { V2Header } from './V2Chrome'
import { V2Loading } from './V2Loading'
import { useV2RejectionShake, V2ConfirmedMark, V2SceneBackdrop } from './V2Interaction'
import { startV2GoogleSignIn, v2AccountCallbackUrl } from './v2-account-client'
import { GoogleSignInButton } from './GoogleSignInButton'

const errors: Record<string, string> = {
  expired: 'That reset link is unavailable. Request a fresh link below.',
  callback: 'Login didn’t finish. Try again.',
  confirmation: 'This email link couldn’t log you in. If you’ve already confirmed your email, log in with your email and password.',
  unavailable: 'Account access is unavailable in this environment.',
}

export function V2Account({ mode, returnTo, error, notice, hasRecovery, demoAllowed }: {
  mode?: string; returnTo: string; error?: string; notice?: string; hasRecovery: boolean; demoAllowed: boolean
}) {
  const { ready, configured, authenticated, demo, enableDemo, questionTotal, studyMetrics } = useV2()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState(notice === 'reset' ? 'Password updated.' : '')
  const [fault, setFault] = useState(error ? errors[error] ?? '' : '')
  const [credentialRejection, setCredentialRejection] = useState<{ message: string } | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const passwordField = useRef<HTMLInputElement>(null)
  const selection = useRef<{ start: number; end: number } | null>(null)
  useV2RejectionShake(passwordField, credentialRejection)
  useLayoutEffect(() => {
    if (selection.current) {
      passwordField.current?.setSelectionRange(selection.current.start, selection.current.end)
      selection.current = null
    }
  }, [showPassword])
  const signup = mode === 'signup'
  const forgot = mode === 'forgot'
  const reset = mode === 'reset'
  const settings = authenticated && !signup && !forgot && !reset
  const href = (nextMode: string) => v2Route('/v2/account?' + new URLSearchParams({ mode: nextMode, returnTo }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending) return
    setFault('')
    setCredentialRejection(null)
    setMessage('')
    setPending(true)
    try {
      if (reset) {
        const response = await fetch(v2Route('/v2/account/complete'), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Could not reset password.')
        location.assign(v2Route('/v2/account?' + new URLSearchParams({ notice: 'reset', returnTo })))
        return
      }
      const client = createClient()
      if (forgot) {
        const result = await client.auth.resetPasswordForEmail(email, { redirectTo: v2AccountCallbackUrl(returnTo, 'reset') })
        if (result.error?.status === 429) throw new Error('Please wait a moment before asking for another link.')
        if (result.error && (!result.error.status || result.error.status >= 500)) {
          throw new Error('Recovery email is temporarily unavailable. Try again.')
        }
        setMessage('If an account uses that email, a reset link is on its way.')
      } else if (signup) {
        const result = await client.auth.signUp({ email, password, options: { emailRedirectTo: v2AccountCallbackUrl(returnTo, 'confirm') } })
        const code = result.error?.code
        // Auth can return a user without identities for a repeated registration.
        // Invitations can also omit identities, so avoid claiming the account is active.
        if (code === 'user_already_exists' || code === 'email_exists' ||
          (!result.error && !result.data.session && result.data.user?.identities?.length === 0)) {
          setFault('This email may already have an account. Try logging in or resetting your password.')
          return
        }
        if (result.error) throw new Error('Could not create the account. Try again or log in.')
        if (result.data.session) location.assign(returnTo)
        else setMessage('Check your inbox for a link to confirm your email. If you already have an account, you can log in instead.')
      } else {
        const result = await client.auth.signInWithPassword({ email, password })
        if (result.error?.code === 'invalid_credentials') {
          setCredentialRejection({ message: 'Check your email and password, then try again.' })
          return
        }
        if (result.error?.status === 429) throw new Error('Too many attempts. Wait a moment and try again.')
        if (result.error) throw new Error('Could not log in. Try again or reset your password.')
        location.assign(returnTo)
      }
    } catch (failure) {
      setFault(failure instanceof Error ? failure.message : 'Something went wrong. Try again.')
    } finally {
      setPending(false)
    }
  }

  async function google() {
    setPending(true)
    setFault('')
    setCredentialRejection(null)
    try {
      await startV2GoogleSignIn(returnTo)
    } catch {
      setFault('Google sign-in is unavailable. Try again or use email.')
      setPending(false)
    }
  }

  async function signOut() {
    setPending(true)
    try {
      if (demo) localStorage.removeItem('geta5-v2-local-test')
      else {
        const result = await createClient().auth.signOut()
        if (result.error) throw result.error
      }
      location.assign(v2Route('/v2'))
    } catch {
      setFault('Could not sign out. Please try again.')
      setPending(false)
    }
  }

  const title = settings ? 'Your account' : reset ? 'Set a new password' : forgot ? 'Reset your password' : signup ? 'Create an account' : 'Log in'
  const emailStepConfirmed = Boolean(message && (forgot || signup))
  return <>
    <V2SceneBackdrop variant="dashboard" />
    <V2Header href={v2Route('/v2')}><Link className="g5-button" href={returnTo}>Back</Link></V2Header>
    <main className="v2-panel v2-center v2-account-panel">
      <h1 className="g5-title">{title}</h1>
      {message && !emailStepConfirmed && <p role="status">{notice === 'reset' && <V2ConfirmedMark animate={false} />} {message}</p>}
      {fault && <p className="v2-alert" role="alert">{fault}</p>}
      {!ready ? <V2Loading message="Loading account…" /> : settings ? <>
        {(questionTotal != null || studyMetrics) && <section className="v2-account-progress" aria-labelledby="v2-account-progress-title">
          <h2 className="g5-heading" id="v2-account-progress-title">My study progress</h2>
          <dl>
            {questionTotal != null && <div><dt>Questions answered</dt><dd>{questionTotal.toLocaleString()}</dd></div>}
            {studyMetrics && <>
              <div><dt>Study minutes</dt><dd>{Math.floor(studyMetrics.activeSeconds / 60).toLocaleString()}</dd></div>
              <div><dt>Streak (days)</dt><dd>{studyMetrics.streakDays.toLocaleString()}</dd></div>
            </>}
          </dl>
        </section>}
        <div className="v2-actions">
          <Link className="g5-button g5-button--primary" href={returnTo}>Continue studying</Link>
          <Link className="g5-button" href={v2Route('/v2/history')}>Study history</Link>
          {!demo && <Link href={href('forgot')}>Reset password</Link>}
          <button className="g5-button" disabled={pending} onClick={signOut}>Sign out</button>
        </div>
      </> : !configured ? <>
        <p className="v2-status">{demoAllowed
          ? 'Use a local test account to preview study activities. Your progress stays in this browser.'
          : 'Account access is unavailable in this environment.'}</p>
        <div className="v2-actions">
          {demoAllowed && <button className="g5-button g5-button--primary" onClick={() => { enableDemo(); location.assign(returnTo) }}>Use local test account</button>}
          <Link className="g5-button" href={v2Route('/v2')}>Continue as guest</Link>
        </div>
      </> : reset && !hasRecovery ? <p>This reset link expired. <Link href={href('forgot')}>Request a new one</Link>.</p> : <>
        {!forgot && !reset && <>
          <GoogleSignInButton pending={pending} onClick={google} />
          <p className="g5-caption g5-muted" id="v2-account-email-help">
            <strong>Using a school email?</strong> {signup
              ? 'If Google sign-in is blocked, enter your school email below and create a GetA5 password.'
              : 'If Google sign-in is blocked, enter your school email and your GetA5 password below.'}
          </p>
        </>}
        <form className="v2-form" onSubmit={submit}>
          {!reset && <label>Email<input type="email" autoComplete="email" aria-describedby={forgot ? undefined : 'v2-account-email-help'}
            required readOnly={pending} maxLength={254} value={email} onChange={event => {
            setEmail(event.target.value)
            setCredentialRejection(null)
            setMessage('')
          }} /></label>}
          {!forgot && <div className="v2-password">
            <label htmlFor="v2-account-password">{reset ? 'New password' : 'GetA5 password'}</label>
            <div className="v2-password-control">
              <input id="v2-account-password" ref={passwordField} type={showPassword ? 'text' : 'password'}
                className={credentialRejection ? 'v2-invalid-field' : undefined}
                aria-invalid={credentialRejection ? true : undefined} aria-describedby={credentialRejection ? 'v2-credential-error' : undefined}
                autoComplete={signup || reset ? 'new-password' : 'current-password'} required readOnly={pending} minLength={signup || reset ? 8 : undefined}
                maxLength={128} value={password} onChange={event => { setPassword(event.target.value); setCredentialRejection(null); setMessage('') }} />
              <button type="button" className="g5-icon-button v2-password-toggle" aria-controls="v2-account-password"
                aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => {
                  const field = passwordField.current
                  if (field?.selectionStart != null && field.selectionEnd != null) selection.current = { start: field.selectionStart, end: field.selectionEnd }
                  setShowPassword(visible => !visible)
                }}>
                {showPassword ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
              </button>
            </div>
            {credentialRejection && <p className="v2-alert v2-account-field-error" id="v2-credential-error" role="alert">{credentialRejection.message}</p>}
          </div>}
          <button className="g5-button g5-button--primary" disabled={pending || emailStepConfirmed}>
            {emailStepConfirmed && <V2ConfirmedMark />}
            {pending ? 'Please wait…' : emailStepConfirmed ? 'Request received' : forgot ? 'Send reset link' : reset ? 'Update password' : title}
          </button>
          {emailStepConfirmed && <p role="status">{message}</p>}
          {emailStepConfirmed && forgot && <button className="g5-button g5-button--quiet" type="submit">Send again</button>}
        </form>
        <div className="v2-actions">
          {!forgot && !reset && <Link href={href(signup ? 'login' : 'signup')}>{signup ? 'Log in instead' : 'Create an account'}</Link>}
          {!forgot && !reset && <Link href={href('forgot')}>Forgot password?</Link>}
          {(forgot || reset) && <Link href={href('login')}>Back to log in</Link>}
        </div>
      </>}
      {ready && settings && <nav aria-label="GetA5 resources" className="v2-actions v2-account-links">
        <a href="/feedback">Send feedback</a><a href="/score-report">Report an AP score</a><a href="/founder">About GetA5</a>
        {!demo && <Link href={v2Route('/v2/efficacy')}>Study pilot checks</Link>}
      </nav>}
    </main>
  </>
}
