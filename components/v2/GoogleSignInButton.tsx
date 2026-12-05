import type { Ref } from 'react'
import './google-sign-in-button.css'

export function GoogleSignInButton({ pending, onClick, buttonRef }: {
  pending: boolean
  onClick: () => void
  buttonRef?: Ref<HTMLButtonElement>
}) {
  return <button type="button" ref={buttonRef} className="g5-button v2-google-sign-in"
    aria-disabled={pending || undefined} onClick={pending ? undefined : onClick}>
    <img src="/brands/google-sign-in-light.png" alt="" width={180} height={40} draggable={false} />
    <span className="v2-google-sign-in-label" aria-live="polite">{pending ? 'Opening Google…' : 'Sign in with Google'}</span>
  </button>
}
