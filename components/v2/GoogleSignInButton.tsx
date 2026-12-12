import type { Ref } from 'react'
import './google-sign-in-button.css'

export function GoogleSignInButton({ pending, onClick, buttonRef, fullWidth = false, disabled = false, label = 'Sign in with Google' }: {
  pending: boolean
  onClick: () => void
  buttonRef?: Ref<HTMLButtonElement>
  fullWidth?: boolean
  disabled?: boolean
  label?: string
}) {
  return <button type="button" ref={buttonRef} className={`g5-button v2-google-sign-in${fullWidth ? ' v2-google-sign-in--full' : ''}`}
    disabled={disabled && !pending} aria-disabled={pending || undefined} onClick={pending ? undefined : onClick}>
    <span className="v2-google-sign-in-art" aria-hidden="true">
      <img src="/brands/google-sign-in-light.png" alt="" width={180} height={40} draggable={false} />
    </span>
    <span className="v2-google-sign-in-label" aria-live="polite">{pending ? 'Opening Google…' : label}</span>
  </button>
}
