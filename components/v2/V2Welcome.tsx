'use client'

import Link from 'next/link'
import { usesCleanV2Routes, v2Route } from '@/lib/v2/routes'
import Script from 'next/script'
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Presentation, UsersRound } from 'lucide-react'
import { V2Backdrop, V2Header } from './V2Chrome'
import { V2CourseOptions } from './V2CourseOptions'
import { useV2 } from './V2Provider'

declare global {
  interface Window {
    GetA5WelcomeOllie?: { mount: (root: ParentNode, onReveal?: () => void) => void }
  }
}

const faceAsset = '/v2-assets/teacher-flow-wireframe/assets/ollie-welcome-sign-smooth-v4.png'
const splashPoses = ['crawl-a', 'crawl-b', 'sit-transition', 'idle'] as const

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

const splashKey = 'geta5-v2-splash-seen'
function splashSeen() {
  try { return window.sessionStorage.getItem(splashKey) === '1' } catch { return false }
}
function markSplashSeen() {
  try { window.sessionStorage.setItem(splashKey, '1') } catch { /* storage blocked: the intro may replay */ }
}

export function V2Welcome({ replay }: { replay: boolean }) {
  const { courses, ready, authenticated, saveCourses } = useV2()
  const router = useRouter()
  const [intro, setIntro] = useState<'splash' | 'zipline' | 'ready'>('splash')
  const [play, setPlay] = useState(false)
  const [eyesReady, setEyesReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [selectedOnWelcome, setSelectedOnWelcome] = useState(false)
  const [picks, setPicks] = useState<string[]>([])
  const root = useRef<HTMLElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const splash = intro === 'splash'
  const returning = ready && courses !== null && (!replay || selectedOnWelcome)
  const showWelcome = intro === 'ready' && !returning
  const worldLaunch = usesCleanV2Routes()

  useEffect(() => {
    if (returning) router.replace(v2Route('/v2/dashboard'))
  }, [returning, router])

  useEffect(() => {
    if (!ready || returning || !splash) return
    // The intro plays once per browser session; in-app returns to /v2 skip it unless ?replay=1.
    if (!replay && splashSeen()) { setIntro('ready'); return }
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    if (motion.matches || document.hidden) { markSplashSeen(); setIntro('ready'); return }
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const skip = () => { markSplashSeen(); setIntro('ready') }
    const deadline = setTimeout(skip, 2300)
    const images = [...(stage.current?.querySelectorAll('img') ?? [])]
    void Promise.all(images.map(image => image.decode())).then(() => {
      if (!alive) return
      markSplashSeen()
      setPlay(true)
      timer = setTimeout(() => {
        setIntro(window.GetA5WelcomeOllie ? 'zipline' : 'ready')
      }, 1700)
    }).catch(skip)
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') skip() }
    const visibility = () => { if (document.hidden) skip() }
    window.addEventListener('keydown', key)
    document.addEventListener('visibilitychange', visibility)
    motion.addEventListener('change', skip)
    return () => {
      alive = false
      clearTimeout(deadline)
      clearTimeout(timer)
      window.removeEventListener('keydown', key)
      document.removeEventListener('visibilitychange', visibility)
      motion.removeEventListener('change', skip)
    }
  }, [ready, returning, splash, replay])

  useEffect(() => {
    if (showWelcome) root.current?.focus({ preventScroll: true })
  }, [showWelcome])

  useLayoutEffect(() => {
    const ollie = window.GetA5WelcomeOllie
    if (splash || returning || !root.current || !ollie) return
    let active = true
    ollie.mount(root.current, () => {
      if (active) setIntro(current => current === 'zipline' ? 'ready' : current)
    })
    return () => {
      active = false
      ollie.mount(document.createDocumentFragment())
    }
  }, [splash, returning, eyesReady])

  async function continueToDashboard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ready || saving || !picks.length) return
    setSaving(true)
    setSaveError(false)
    try {
      await saveCourses(picks)
      setSelectedOnWelcome(true)
    } catch {
      setSaveError(true)
      setSaving(false)
    }
  }

  return <>
    <link rel="stylesheet" href="/v2-assets/teacher-flow-wireframe/onboarding-theme.css" />
    <V2Backdrop />
    <div inert={!showWelcome} style={showWelcome ? undefined : { opacity: 0 }} className="v2-entry-body">
      <V2Header href={v2Route('/v2')}><Link className="g5-button" href={v2Route('/v2/account')}>{authenticated ? 'Account' : 'Sign in'}</Link></V2Header>
      <main ref={root} tabIndex={-1} className={`entry-view entry-view--welcome${worldLaunch ? ' v2-welcome-picker' : ''}${intro === 'zipline' ? ' is-entering' : ''}`}>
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
    {splash && <section className="v2-splash" aria-label="GetA5 welcome" data-playing={play}>
      <button className="g5-button g5-button--quiet v2-splash-skip" onClick={() => { markSplashSeen(); setIntro('ready') }}>Skip intro</button>
      <div className="v2-splash-stage" ref={stage} aria-hidden="true">
        <div className="v2-splash-word"><span>geta</span><span>5</span><span>.app</span></div>
        <div className="v2-splash-panda">
          {splashPoses.map(pose => <img key={pose} data-pose={pose} src={`/v2-assets/class-picker/assets/panda-${pose}.webp`} alt="" />)}
        </div>
      </div>
    </section>}
    <Script src="/v2-assets/teacher-flow-wireframe/zipline-entry.js" />
    <Script src="/v2-assets/teacher-flow-wireframe/welcome-ollie.js" onReady={() => setEyesReady(true)} />
  </>
}
