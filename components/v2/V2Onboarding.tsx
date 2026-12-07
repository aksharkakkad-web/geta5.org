'use client'

import Link from 'next/link'
import { usesCleanV2Routes, v2InternalPathname, v2Route } from '@/lib/v2/routes'
import Script from 'next/script'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { safeV2Return, v2CourseComingSoon } from '@/lib/v2/shell'
import { V2Backdrop, V2Header } from './V2Chrome'
import { V2CourseOptions } from './V2CourseOptions'
import { V2Loading } from './V2Loading'
import { useV2 } from './V2Provider'

declare global {
  interface Window {
    GetA5Panda?: { bind(dialog: HTMLDialogElement): void; enter(dialog: HTMLDialogElement): Promise<void>; destroy(): void; react(kind?: string): void }
  }
}

export function V2Onboarding({ edit, returnTo, comparative = false, worldOnly = false }: {
  edit: boolean; returnTo?: string; comparative?: boolean; worldOnly?: boolean
}) {
  const { ready, courses, saveCourses, beginSignIn, authenticated } = useV2()
  const router = useRouter()
  const [selected, setSelected] = useState<string[] | null>(null)
  const [motionReady, setMotionReady] = useState(false)
  const [mascotReady, setMascotReady] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const picks = selected ?? courses ?? []
  const hasAvailablePick = picks.some(id => !v2CourseComingSoon(id, worldOnly))
  const destination = safeV2Return(returnTo)
  const signInReturn = v2Route('/v2/onboarding?' + new URLSearchParams({ returnTo: destination }))
  const skipSetup = ready && authenticated && !edit && Boolean(courses?.length)

  useEffect(() => {
    if (!skipSetup) return
    const pathname = v2InternalPathname(new URL(destination, window.location.origin).pathname)
    const next = pathname === '/v2/onboarding' ? v2Route('/v2/dashboard') : destination
    if (usesCleanV2Routes() && next.includes('#')) window.location.replace(next)
    else router.replace(next)
  }, [destination, router, skipSetup])

  useEffect(() => {
    const element = dialog.current
    const animation = window.GetA5Panda
    if (!motionReady || !mascotReady || !element || !animation) return
    animation.bind(element)
    if (!edit) void animation.enter(element).catch(() => animation.destroy())
    return () => animation.destroy()
  }, [motionReady, mascotReady, ready, skipSetup, edit])

  async function continueToDashboard(event: FormEvent) {
    event.preventDefault()
    if (!ready || pending || (!edit && !hasAvailablePick)) return
    setPending(true)
    setError('')
    try {
      await saveCourses(picks)
      // Next can append the fragment twice when navigating to a rewritten route.
      if (usesCleanV2Routes() && destination.includes('#')) window.location.assign(destination)
      else router.push(destination)
    } catch {
      setError('Could not save your courses. Try again.')
      setPending(false)
    }
  }

  if (!ready || skipSetup) return <>
    <V2Backdrop />
    <V2Header href={v2Route('/v2')} />
    <V2Loading layout="form" message="Loading your courses…" />
  </>

  return <>
    <link rel="stylesheet" href="/v2-assets/system/mascot.css" />
    <link rel="stylesheet" href="/v2-assets/class-picker/panda-motion.css" />
    <V2Backdrop />
    <V2Header href={v2Route('/v2')}>
      {edit ? <Link className="g5-button" href={v2Route('/v2/dashboard')}>Cancel</Link> : authenticated ?
        <Link className="g5-button" href={v2Route('/v2/account')}>Account</Link> :
        <button className="g5-button" type="button" disabled={!ready || pending} onClick={async () => {
          if (hasAvailablePick) await saveCourses(picks)
          beginSignIn(hasAvailablePick ? destination : signInReturn)
        }}>Sign in</button>}
    </V2Header>
    <main className="v2-center v2-picker-shell">
      <dialog open ref={dialog} className="v2-onboarding-dialog v2-panel" aria-labelledby="v2-picker-title">
        <div className="dialog-shell v2-picker-enter">
        {!edit && <button className="mascot-stage v2-picker-art-button" type="button" aria-label="Give Ollie a bamboo snack">
          <span className="mascot-arrival"><span className="panda-body">
            {(['idle', 'chew-closed', 'chew-open'] as const).map(pose => <img
              key={pose} className={`panda-frame panda-${pose}`} src={`/v2-assets/class-picker/assets/panda-${pose}.webp`} alt="" draggable={false}
            />)}
          </span></span>
        </button>}
        <h1 className="g5-heading" id="v2-picker-title">{edit ? 'Manage courses' : 'Which AP classes are you taking?'}</h1>
        {!edit && <p className="v2-status">Pick your classes to set up your dashboard.</p>}
        <form className="v2-form" onSubmit={continueToDashboard}>
          <V2CourseOptions picks={picks} disabled={!ready || pending} worldOnly={worldOnly} comparative={comparative}
            onChange={next => {
              setSelected(next)
              window.GetA5Panda?.react('happy')
            }} />
          {error && <p className="v2-alert" role="alert">{error}</p>}
          <div className="v2-actions">
            <button className="g5-button g5-button--primary" disabled={!ready || (!edit && !hasAvailablePick) || pending}>{pending ? 'Saving…' : edit ? 'Save courses' : 'Continue'}</button>
            {!edit && <Link className="g5-button" href={v2Route('/v2/classroom?join=1')}>Join with a class code</Link>}
          </div>
        </form>
        {usesCleanV2Routes() && !edit && <p><Link className="g5-link" href="/courses">Browse all AP courses</Link></p>}
        </div>
      </dialog>
    </main>
    {!edit && <>
      <Script src="/v2-assets/system/mascot.js" onReady={() => setMascotReady(true)} />
      <Script src="/v2-assets/class-picker/panda-motion.js" onReady={() => setMotionReady(true)} />
    </>}
  </>
}
