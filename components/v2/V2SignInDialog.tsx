'use client'

import { useId, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { v2InternalPathname } from '@/lib/v2/routes'
import { startV2GoogleSignIn } from './v2-account-client'
import './v2-sign-in-dialog.css'

const intentCopy: Record<string, string> = {
  '/v2/dashboard': 'Save your progress and pick up where you left off.',
  '/v2/study/guide': 'Sign in to open the study guide and keep your place.',
  '/v2/study/saq': 'Sign in to open written practice and keep your place.',
  '/v2/study/dbq': 'Sign in to open written practice and keep your place.',
  '/v2/study/leq': 'Sign in to open written practice and keep your place.',
  '/v2/study/written': 'Sign in to open written practice and keep your place.',
}

export function V2SignInDialog({ destination, configured, onClose, onEmail, rememberReturn, onDemo }: {
  destination: string
  configured: boolean
  onClose: () => void
  onEmail: () => void
  rememberReturn: () => void
  onDemo?: () => void
}) {
  const titleId = useId()
  const descriptionId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const initialFocus = useRef<HTMLButtonElement>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const path = v2InternalPathname(new URL(destination, 'https://geta5.invalid').pathname)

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
      <button type="button" className="g5-icon-button" aria-label="Close sign-in dialog" disabled={pending} onClick={dismiss}>
        <X aria-hidden />
      </button>
    </div>
    <div className="v2-signin-copy">
      <h2 className="g5-title" id={titleId}>Sign in to GetA5</h2>
      <p className="g5-muted" id={descriptionId}>{configured
        ? intentCopy[path] ?? 'Sign in to continue and keep your place.'
        : onDemo ? 'Use a local test account. Your work stays in this browser.' : 'Account access is unavailable in this environment.'}</p>
    </div>
    <div className="v2-signin-actions">
      {configured ? <>
        <button type="button" ref={initialFocus} className="g5-button g5-button--block v2-signin-google"
          aria-disabled={pending || undefined} onClick={google}>
          <svg viewBox="0 0 48 48" width="19" height="19" aria-hidden="true" focusable="false">
            <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.7-.4-4H24v7.6h11a9.4 9.4 0 0 1-4.1 6.2v5h6.6c3.9-3.6 6.1-8.7 6.1-14.8Z" />
            <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5a12.4 12.4 0 0 1-18.5-6.5H5.6v5.2A20 20 0 0 0 24 44Z" />
            <path fill="#FBBC05" d="M12.4 27.7a12 12 0 0 1 0-7.4v-5.2H5.6a20 20 0 0 0 0 17.8l6.8-5.2Z" />
            <path fill="#EA4335" d="M24 11.9c3 0 5.6 1 7.6 3l5.8-5.8A19.3 19.3 0 0 0 24 4 20 20 0 0 0 5.6 15.1l6.8 5.2A12.2 12.2 0 0 1 24 11.9Z" />
          </svg>
          <span aria-live="polite">{pending ? 'Opening Google…' : 'Continue with Google'}</span>
        </button>
        <button type="button" className="g5-button g5-button--block" disabled={pending} onClick={onEmail}>Use email</button>
      </> : onDemo && <button type="button" ref={initialFocus} className="g5-button g5-button--primary g5-button--block" onClick={onDemo}>Use local test account</button>}
      <button type="button" ref={!configured && !onDemo ? initialFocus : undefined} className="g5-button g5-button--quiet g5-button--block"
        disabled={pending} onClick={dismiss}>Keep browsing</button>
      {error && <p className="v2-alert" role="alert">{error}</p>}
    </div>
  </dialog>
}
