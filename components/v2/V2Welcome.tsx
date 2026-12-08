'use client'

import Link from 'next/link'
import { usesCleanV2Routes, v2Route } from '@/lib/v2/routes'
import Script from 'next/script'
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Presentation, UsersRound } from 'lucide-react'
import { V2Backdrop, V2Header } from './V2Chrome'
import { V2CourseOptions } from './V2CourseOptions'
import { V2Loading } from './V2Loading'
import { useV2 } from './V2Provider'
import '@/docs/design/teacher-flow-wireframe/onboarding-theme.css'

declare global {
  interface Window {
    GetA5WelcomeOllie?: { mount: (root: ParentNode, onReveal?: () => void, playEntrance?: boolean) => void }
    GetA5Zipline?: {
      start: (host: HTMLElement, root: HTMLElement, onSettled?: () => void, onReveal?: () => void) => { cancel: () => void }
    }
  }
}

const faceAsset = '/v2-assets/teacher-flow-wireframe/assets/ollie-welcome-sign-smooth-v4.png'
const ziplineSeenKey = 'geta5-welcome-zipline-seen'

function ziplineSeen() {
  try { return sessionStorage.getItem(ziplineSeenKey) === '1' } catch { return false }
}

function WelcomeOllie() {
  const id = useId()
  return <button className="entry-panda welcome-ollie" type="button" data-welcome-ollie aria-label="Say hello to Ollie. Tap to make him blink.">
    <img src={faceAsset} width="1254" height="1254" alt="" draggable={false} />
    <svg className="welcome-eyes" viewBox="0 0 1254 1254" aria-hidden="true">
      <defs>
        <clipPath id={id + '-left'}><ellipse cx="563" cy="436" rx="65" ry="64" /></clipPath>
        <clipPath id={id + '-right'}><ellipse cx="825" cy="420" rx="65" ry="65" /></clipPath>
        <radialGradient id={id + '-pupil'}><stop stopColor="#0d4c2d" /><stop offset="1" stopColor="#053a22" /></radialGradient>
      </defs>
      {([[563, 436, 'left'], [825, 420, 'right']] as const).map(([x, y, side]) => <g key={side}>
        <ellipse cx={x} cy={y} rx="68" ry="67" fill="#10492b" />
        <g className="ollie-eye-shutter" style={{ transformOrigin: `${x}px ${y}px` }}>
          <ellipse cx={x} cy={y} rx="65" ry="65" fill="#fff" />
          <g clipPath={`url(#${id}-${side})`}><g className="ollie-pupil">
            <ellipse cx={x + 14} cy={y} rx="32" ry="39" fill={`url(#${id}-pupil)`} />
            <circle cx={x + 25} cy={y - 21} r="9" fill="#fff" />
          </g></g>
        </g>
        <path className="ollie-closed-eye" d={`M${x - 38} ${y + 7} Q${x} ${y - 22} ${x + 38} ${y + 7}`} fill="none" stroke="#fff4e6" strokeWidth="7" strokeLinecap="round" />
      </g>)}
    </svg>
  </button>
}

export function V2Welcome() {
  const { courses, ready, authenticated, saveCourses } = useV2()
  const router = useRouter()
  const [eyesReady, setEyesReady] = useState(false)
  const [loadZipline, setLoadZipline] = useState(false)
  const [ziplineReady, setZiplineReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [picks, setPicks] = useState<string[]>([])
  const root = useRef<HTMLElement>(null)
  const ziplineStarted = useRef(false)
  const returning = ready && courses !== null
  const worldLaunch = usesCleanV2Routes()

  useEffect(() => {
    if (returning) router.replace(v2Route('/v2/dashboard'))
  }, [returning, router])

  useEffect(() => {
    if (ready && !returning && !document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches && !ziplineSeen()) {
      setLoadZipline(true)
    }
  }, [ready, returning])

  useLayoutEffect(() => {
    const ollie = window.GetA5WelcomeOllie
    if (!eyesReady || returning || !root.current || !ollie) return
    ollie.mount(root.current, undefined, false)
    return () => ollie.mount(document.createDocumentFragment())
  }, [returning, eyesReady])

  useEffect(() => {
    const view = root.current
    const host = view?.querySelector<HTMLElement>('[data-welcome-ollie]')
    const zipline = window.GetA5Zipline
    if (!ready || !ziplineReady || returning || !view || !host || !zipline || ziplineStarted.current || ziplineSeen()) return
    if (document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    ziplineStarted.current = true
    try { sessionStorage.setItem(ziplineSeenKey, '1') } catch { /* The mounted screen still plays once. */ }
    view.classList.add('is-entering')
    const entrance = zipline.start(host, view, undefined, () => view.classList.remove('is-entering'))
    return () => entrance.cancel()
  }, [ready, ziplineReady, returning])

  async function continueToDashboard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ready || saving || !picks.length) return
    setSaving(true)
    setSaveError(false)
    try {
      await saveCourses(picks)
    } catch {
      setSaveError(true)
      setSaving(false)
    }
  }

  if (!ready || returning) return <>
    <V2Backdrop />
    <V2Header href={v2Route('/v2')} />
    <V2Loading layout={returning ? 'form' : 'welcome'} message="Loading your courses…" />
  </>

  return <>
    <V2Backdrop />
    <div className="v2-entry-body">
      <V2Header href={v2Route('/v2')}><Link className="g5-button" href={v2Route('/v2/account')}>{authenticated ? 'Account' : 'Sign in'}</Link></V2Header>
      <main ref={root} className={`entry-view entry-view--welcome${worldLaunch ? ' v2-welcome-picker' : ''}`}>
        <section className="entry-panel">
          <WelcomeOllie />
          <h1>What are you studying?</h1>
          {worldLaunch ? <>
            <form className="v2-form v2-welcome-form" onSubmit={continueToDashboard}>
              <V2CourseOptions picks={picks} onChange={setPicks} disabled={!ready || saving} worldOnly />
              {saveError && <p className="v2-alert" role="alert">Couldn’t save your courses. Try again.</p>}
              <div className="v2-welcome-continue">
                <button type="submit" className="g5-button g5-button--primary" disabled={!ready || saving || !picks.length}>
                  {saving ? 'Opening your dashboard…' : 'Continue'}
                </button>
              </div>
            </form>
            <nav className="teacher-alternative v2-welcome-classroom" aria-label="Classroom">
              <Link className="g5-button" href={v2Route('/v2/classroom?join=1')}><UsersRound size={18} aria-hidden />Join a class</Link>
              <Link className="g5-button" href={v2Route('/v2/classroom?teacher=1')}><Presentation size={18} aria-hidden />I’m a teacher</Link>
            </nav>
          </> : <>
            <p>Choose your AP courses and start learning.</p>
            <Link className="g5-button g5-button--primary entry-primary" href={v2Route('/v2/onboarding')}>Choose my AP courses</Link>
            <p className="teacher-alternative">Here to teach? <Link className="text-link" href={v2Route('/v2/classroom?teacher=1')}>I’m a teacher</Link></p>
          </>}
        </section>
      </main>
    </div>
    {loadZipline && <Script src="/v2-assets/teacher-flow-wireframe/zipline-entry.js?v=2" onReady={() => setZiplineReady(true)} />}
    <Script src="/v2-assets/teacher-flow-wireframe/welcome-ollie.js?v=3" onReady={() => setEyesReady(true)} />
  </>
}
