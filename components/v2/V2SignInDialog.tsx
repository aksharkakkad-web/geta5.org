'use client'

import { useId, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { v2InternalPathname } from '@/lib/v2/routes'
import { GoogleSignInButton } from './GoogleSignInButton'
import { startV2GoogleSignIn } from './v2-account-client'
import './v2-sign-in-dialog.css'

const intentCopy: Record<string, string> = {
  '/v2/dashboard': 'Save your progress and pick up where you left off.',
  '/v2/study/guide': 'Log in to open the study guide and keep your place.',
  '/v2/study/saq': 'Log in to open written practice and keep your place.',
  '/v2/study/dbq': 'Log in to open written practice and keep your place.',
  '/v2/study/leq': 'Log in to open written practice and keep your place.',
  '/v2/study/written': 'Log in to open written practice and keep your place.',
}

export function V2SignInDialog({ destination, configured, onClose, onEmail, onCreateAccount, rememberReturn, onDemo }: {
  destination: string
  configured: boolean
  onClose: () => void
  onEmail: () => void
  onCreateAccount: () => void
  rememberReturn: () => void
  onDemo?: () => void
}) {
  const titleId = useId()
  const descriptionId = useId()
  const emailHelpId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const initialFocus = useRef<HTMLButtonElement>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const target = new URL(destination, 'https://geta5.invalid')
  const path = v2InternalPathname(target.pathname)
  const intent = path === '/v2/classroom' && target.searchParams.get('teacher') === '1'
    ? 'Log in to manage your classes and assignments.'
    : intentCopy[path] ?? 'Log in to continue and keep your place.'

  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    if (!element.open) element.showModal()
    initialFocus.current?.focus({ preventScroll: true })
    const closeOnBack = () => element.close()
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) setPending(false)
    }
    window.addEventListener('popstate', closeOnBack)
    window.addEventListener('pageshow', restore)
    return () => {
      window.removeEventListener('popstate', closeOnBack)
      window.removeEventListener('pageshow', restore)
    }
  }, [])

  function dismiss() {
    if (!pending) dialog.current?.close()
  }

  async function google() {
    if (pending) return
    setError('')
    setPending(true)
    try {
      rememberReturn()
      await startV2GoogleSignIn(destination)
    } catch {
      setError('Google sign-in is unavailable. Try again or use email.')
      setPending(false)
    }
  }

  return <dialog ref={dialog} className="g5-dialog v2-signin-dialog" aria-labelledby={titleId} aria-describedby={descriptionId}
    onClose={onClose} onCancel={event => { if (pending) event.preventDefault() }}>
    <div className="v2-signin-top">
      <img src="/v2-assets/class-picker/assets/panda-idle.webp" alt="" width={66} height={66} draggable={false} />
      <button type="button" className="g5-icon-button" aria-label="Close login dialog" disabled={pending} onClick={dismiss}>
        <X aria-hidden />
      </button>
    </div>
    <div className="v2-signin-copy">
      <h2 className="g5-title" id={titleId}>Log in to GetA5</h2>
      <p className="g5-muted" id={descriptionId}>{configured
        ? intent
        : onDemo ? 'Use a local test account. Your work stays in this browser.' : 'Account access is unavailable in this environment.'}</p>
    </div>
    <div className="v2-signin-actions">
      {configured ? <>
        <GoogleSignInButton buttonRef={initialFocus} pending={pending} onClick={google} />
        <button type="button" className="g5-button g5-button--block" aria-describedby={emailHelpId}
          disabled={pending} onClick={onEmail}>Log in with email</button>
        <button type="button" className="g5-button g5-button--block" disabled={pending} onClick={onCreateAccount}>Create an account</button>
        <p className="g5-caption g5-muted" id={emailHelpId}>If your school blocks Google sign-in, use your school email here.</p>
      </> : onDemo && <button type="button" ref={initialFocus} className="g5-button g5-button--primary g5-button--block" onClick={onDemo}>Use local test account</button>}
      <button type="button" ref={!configured && !onDemo ? initialFocus : undefined} className="g5-button g5-button--quiet g5-button--block"
        disabled={pending} onClick={dismiss}>Keep browsing</button>
      {error && <p className="v2-alert" role="alert">{error}</p>}
    </div>
  </dialog>
}
