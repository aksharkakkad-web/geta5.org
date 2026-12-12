'use client'

import Link from 'next/link'
import { usesCleanV2Routes, v2InternalPathname, v2Route } from '@/lib/v2/routes'
import { usePathname, useRouter } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { setAccountContext, v2AccountHeaders } from '@/lib/v2/account-context-client'
import { recordGuestAttempt, safeV2Return, TRIAL_LIMIT, type StudyAttempt } from '@/lib/v2/shell'
import { readCalcSelfGrade, type CalcSelfGrade } from '@/lib/v2/study-types'
import type { StudyMetrics } from '@/lib/v2/study-activity'
import { studyActivitySaved, useStudyActivity, type StudyClock } from './useStudyActivity'
import { V2SignInDialog } from './V2SignInDialog'
import { V2Loading } from './V2Loading'

type Progress = {
  configured: boolean
  authenticated: boolean
  questionTotal: number | null
  courses: string[] | null
  guestRemaining?: number
  accountContext?: string
  studyMetrics?: StudyMetrics | null
  serverTime?: number
}
type Receipt = { correct: boolean | null; questionTotal: number | null; selfGrade?: CalcSelfGrade | null }
type StudyKey = { activity: string; course: string; topics: string; version?: string }
type DraftCache = { draft: unknown; revision: number }
type V2Context = Omit<Progress, 'courses'> & {
  accountError: string | null
  ready: boolean
  courses: string[] | null
  demo: boolean
  claimedGuest: boolean
  remaining: number
  saveCourses: (courses: string[]) => Promise<void>
  submitAttempt: (attempt: StudyAttempt) => Promise<Receipt>
  beginSignIn: (href: string) => void
  openSignIn: (href: string, trigger?: HTMLElement) => void
  enableDemo: () => void
  draftCache: Map<string, DraftCache>
}

const Context = createContext<V2Context | null>(null)
const guestCoursesKey = 'geta5-v2-guest-courses'
const guestAttemptsKey = 'geta5-v2-guest-attempts'
const guestReturnKey = 'geta5-v2-guest-return'

function getLocal<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value === null ? fallback : JSON.parse(value) as T
  } catch {
    return fallback
  }
}
function putLocal(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* In-memory fallback. */ }
}

async function progressRequest(url: string, method = 'GET', value?: unknown) {
  const response = await fetch(url, {
    method, cache: 'no-store',
    headers: v2AccountHeaders(value === undefined ? undefined : { 'Content-Type': 'application/json' }),
    ...(value === undefined ? {} : { body: JSON.stringify(value) }),
  })
  if (!response.ok) {
    if (url === '/api/v2/progress/attempts' && response.status === 400) {
      const result = await response.json().catch(() => null)
      if (result?.error === 'expression_not_supported') {
        throw Object.assign(new Error('This expression could not be checked.'), { code: 'expression_not_supported' })
      }
    }
    throw new Error('Could not save or load your work. Try again.')
  }
  return await response.json()
}

// The server total only grows for one account, so late or out-of-order responses never lower it.
function higherTotal(previous: Progress, accountContext: string | undefined, next: number | null): Progress {
  if (!previous.authenticated || previous.accountContext !== accountContext || next === null) return previous
  return previous.questionTotal !== null && previous.questionTotal >= next ? previous : { ...previous, questionTotal: next }
}

export function V2Provider({ children, configured, demoAllowed }: { children: ReactNode; configured: boolean; demoAllowed: boolean }) {
  const [ready, setReady] = useState(false)
  const [accountError, setAccountError] = useState<string | null>(null)
  const [progress, setProgress] = useState<Progress>({ configured, authenticated: false, questionTotal: null, courses: null })
  const [guestCourses, setGuestCourses] = useState<string[] | null>(null)
  const [demo, setDemo] = useState(false)
  const [claimedGuest, setClaimedGuest] = useState(false)
  const guestEntries = useRef<StudyAttempt[]>([])
  const [guestCount, setGuestCount] = useState(0)
  const [draftCache] = useState(() => new Map<string, DraftCache>())
  const [signIn, setSignIn] = useState<{ destination: string; trigger?: HTMLElement } | null>(null)
  const pathname = usePathname()
  const studyClock = useRef<StudyClock | null>(null)
  useStudyActivity(ready && !demo && progress.authenticated && progress.studyMetrics ? progress.accountContext : undefined, studyClock)

  useEffect(() => {
    const initialCourses = getLocal<string[] | null>(guestCoursesKey, null)
    setGuestCourses(initialCourses)
    guestEntries.current = getLocal<StudyAttempt[]>(guestAttemptsKey, [])
    setGuestCount(guestEntries.current.length)
    if (demoAllowed && getLocal('geta5-v2-local-test', false)) {
      setDemo(true)
      setProgress({ configured: false, authenticated: true, questionTotal: getLocal<StudyAttempt[]>('geta5-v2-local-test-attempts', []).length, courses: getLocal('geta5-v2-local-test-courses', initialCourses) })
      setReady(true)
      return
    }
    if (!configured) { setReady(true); return }

    let mounted = true
    async function restore() {
      try {
        const info: Progress = await progressRequest('/api/v2/progress')
        if (!mounted) return
        setAccountContext(info.accountContext)
        if (typeof info.serverTime === 'number') studyClock.current = { serverTime: info.serverTime, receivedAt: Date.now() }
        setProgress(info)
        if (info.authenticated && info.courses === null && initialCourses?.length) {
          await progressRequest('/api/v2/progress', 'PUT', { courses: initialCourses })
          if (mounted) setProgress(previous => ({ ...previous, courses: initialCourses }))
        }
        if (info.authenticated) {
          const response = await fetch('/api/v2/progress/claim', {
            method: 'POST', headers: v2AccountHeaders({ 'Content-Type': 'application/json' }), body: '{}',
          })
          if (response.ok) {
            const claim: { questionTotal: number; claimedIds: string[] } = await response.json()
            if (mounted) {
              setClaimedGuest(claim.claimedIds.length > 0)
              setProgress(previous => higherTotal(previous, info.accountContext, claim.questionTotal))
            }
          } else {
            const body = await response.json().catch(() => null)
            if (response.status !== 409 || body?.error !== 'guest_already_claimed') {
              throw new Error('Could not restore guest progress. Refresh to try again.')
            }
          }
        } else if (typeof info.guestRemaining === 'number') {
          setGuestCount(TRIAL_LIMIT - info.guestRemaining)
        }
      } catch (error) {
        if (mounted) setAccountError(error instanceof Error ? error.message : 'Could not restore your account.')
      } finally {
        if (mounted) setReady(true)
      }
    }
    void restore()
    return () => { mounted = false }
  }, [configured, demoAllowed])

  useEffect(() => {
    if (!configured || !ready || demo || !progress.accountContext) return
    const account = progress.accountContext
    let refresh = false
    let queued = false
    let active = true
    const internalPath = v2InternalPathname(pathname)
    const showsMetrics = internalPath === '/v2/dashboard' || internalPath === '/v2/history'
    const update = () => {
      if (!active || document.hidden) return
      if (refresh) { queued = true; return }
      refresh = true
      void fetch('/api/v2/progress', { cache: 'no-store' }).then(async response => {
        if (!response.ok || !active) return
        const current: Progress = await response.json()
        if (!active) return
        if (current.accountContext !== account) window.location.reload()
        else if (current.authenticated) {
          if (typeof current.serverTime === 'number') studyClock.current = { serverTime: current.serverTime, receivedAt: Date.now() }
          setProgress(previous => {
            const next = higherTotal(previous, account, current.questionTotal)
            return current.studyMetrics && next.accountContext === account ? { ...next, studyMetrics: current.studyMetrics } : next
          })
        }
      }).catch(() => undefined).finally(() => {
        refresh = false
        if (queued) { queued = false; update() }
      })
    }
    const interval = showsMetrics ? window.setInterval(update, 60_000) : undefined
    if (showsMetrics) {
      window.addEventListener(studyActivitySaved, update)
      update()
    }
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener(studyActivitySaved, update)
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [configured, ready, demo, progress.accountContext, pathname])

  const rememberGuestReturn = useCallback((destination: string) => {
    if (!progress.authenticated) {
      try { sessionStorage.setItem(guestReturnKey, destination) } catch { /* Storage unavailable. */ }
    }
  }, [progress.authenticated])

  const beginSignIn = useCallback((href: string, mode?: 'signup') => {
    const destination = safeV2Return(href)
    rememberGuestReturn(destination)
    const query = new URLSearchParams({ returnTo: destination })
    if (mode) query.set('mode', mode)
    window.location.assign(v2Route('/v2/account?' + query))
  }, [rememberGuestReturn])

  const openSignIn = useCallback((href: string, trigger?: HTMLElement) => {
    if (!usesCleanV2Routes() || progress.authenticated) {
      beginSignIn(href)
      return
    }
    setSignIn({ destination: safeV2Return(href), trigger })
  }, [beginSignIn, progress.authenticated])

  const enableDemo = useCallback(() => {
    if (demoAllowed) putLocal('geta5-v2-local-test', true)
  }, [demoAllowed])

  const saveCourses = useCallback(async (courses: string[]) => {
    if (demo) {
      putLocal('geta5-v2-local-test-courses', courses)
      setProgress(previous => ({ ...previous, courses }))
    } else if (progress.authenticated) {
      await progressRequest('/api/v2/progress', 'PUT', { courses })
      setProgress(previous => ({ ...previous, courses }))
    } else {
      putLocal(guestCoursesKey, courses)
      setGuestCourses(courses)
    }
  }, [demo, progress.authenticated])

  const submitAttempt = useCallback(async (attempt: StudyAttempt): Promise<Receipt> => {
    if (!ready) throw new Error('Wait for your study session to load.')
    if (demo) {
      const entries = getLocal<StudyAttempt[]>('geta5-v2-local-test-attempts', [])
      const existing = entries.find(item => item.id === attempt.id || (item.sessionId === attempt.sessionId && item.itemId === attempt.itemId))
      const updated = existing ? entries : [...entries, attempt]
      putLocal('geta5-v2-local-test-attempts', updated)
      setProgress(previous => ({ ...previous, questionTotal: updated.length }))
      const saved = existing ?? attempt
      const receipt: Receipt = { questionTotal: updated.length, correct: saved.correct ?? null }
      if (saved.answer && typeof saved.answer === 'object' && 'completed' in saved.answer && saved.answer.completed === true) {
        receipt.selfGrade = readCalcSelfGrade('selfGrade' in saved.answer ? saved.answer.selfGrade : null)
      }
      return receipt
    }
    if (progress.authenticated) {
      const { id, itemId, itemVersion, sessionId, answer } = attempt
      const account = progress.accountContext
      const receipt: Receipt = await progressRequest('/api/v2/progress/attempts', 'POST', { id, itemId, itemVersion, sessionId, answer })
      setProgress(previous => higherTotal(previous, account, receipt.questionTotal))
      return receipt
    }

    if (configured) {
      const { id, itemId, itemVersion, sessionId, answer } = attempt
      const response = await fetch('/api/v2/progress/guest', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, itemId, itemVersion, sessionId, answer }),
      })
      const result = await response.json()
      if (typeof result.guestRemaining === 'number') setGuestCount(TRIAL_LIMIT - result.guestRemaining)
      if (!response.ok) throw new Error(result.error === 'guest_limit' ? 'Sign in to keep practicing.' : 'Could not save this answer. Try again.')
      return { questionTotal: null, correct: result.correct }
    }

    const latest = getLocal(guestAttemptsKey, guestEntries.current)
    const update = recordGuestAttempt(latest, attempt)
    if (!update.accepted) throw new Error('Sign in to keep practicing.')
    guestEntries.current = update.entries
    putLocal(guestAttemptsKey, update.entries)
    setGuestCount(update.entries.length)
    return { questionTotal: null, correct: update.accepted.correct ?? null }
  }, [configured, demo, progress.authenticated, progress.accountContext, ready])

  const value = useMemo<V2Context>(() => ({
    ...progress,
    ready, demo, claimedGuest, accountError, draftCache, beginSignIn, openSignIn, saveCourses, submitAttempt, enableDemo,
    courses: progress.authenticated ? progress.courses : guestCourses,
    remaining: progress.authenticated ? Infinity : Math.max(0, TRIAL_LIMIT - guestCount),
  }), [progress, ready, demo, claimedGuest, accountError, draftCache, beginSignIn, openSignIn, saveCourses, submitAttempt, enableDemo, guestCourses, guestCount])

  return <Context.Provider value={value}>
    {demo && <div className="v2-local-banner">Local test account · Work is saved on this browser</div>}
    <EnsureCourseSetup>{children}</EnsureCourseSetup>
    {signIn && <V2SignInDialog destination={signIn.destination} configured={progress.configured}
      onClose={() => {
        setSignIn(null)
        if (signIn.trigger?.isConnected) signIn.trigger.focus({ preventScroll: true })
      }}
      onEmail={() => beginSignIn(signIn.destination)}
      onCreateAccount={() => beginSignIn(signIn.destination, 'signup')}
      rememberReturn={() => rememberGuestReturn(signIn.destination)}
      onDemo={demoAllowed ? () => {
        enableDemo()
        window.location.assign(signIn.destination)
      } : undefined}
    />}
  </Context.Provider>
}

export function useV2() {
  const state = useContext(Context)
  if (!state) throw new Error('V2 routes require the study provider.')
  return state
}

function EnsureCourseSetup({ children }: { children: ReactNode }) {
  const { ready, courses, accountError, authenticated } = useV2()
  const pathname = v2InternalPathname(usePathname())
  const router = useRouter()
  const needsCourse = pathname === '/v2/course' || pathname === '/v2/activities' || pathname?.startsWith('/v2/study/') ||
    (authenticated && pathname === '/v2/dashboard')
  const redirect = needsCourse && ready && !accountError && courses === null
  useEffect(() => {
    if (redirect) {
      const destination = safeV2Return(window.location.pathname + window.location.search + window.location.hash)
      router.replace(v2Route('/v2/onboarding?returnTo=' + encodeURIComponent(destination)))
    }
  }, [redirect, router])
  return redirect ? <V2Loading layout="form" message="Loading course setup…" /> : children
}

export function V2AuthGate({
  href, heading = 'Keep studying', description = 'Log in or create an account to continue. We’ll save your place.',
}: { href: string; heading?: string; description?: string }) {
  const { openSignIn } = useV2()
  return <section className="v2-panel v2-gate">
    <h1>{heading}</h1>
    <p>{description}</p>
    <div className="v2-actions">
      <button type="button" className="g5-button g5-button--primary" aria-haspopup={usesCleanV2Routes() ? 'dialog' : undefined}
        onClick={event => openSignIn(href, event.currentTarget)}>Continue to log in</button>
      <Link className="g5-button" href={v2Route('/v2/dashboard')}>My courses</Link>
    </div>
  </section>
}

export function useStudyDraft<T>(key: StudyKey, initial: T): {
  draft: T; setDraft: Dispatch<SetStateAction<T>>; ready: boolean; saveError: string | null
} {
  const state = useV2()
  const params = new URLSearchParams({ activity: key.activity, course: key.course, topics: key.topics })
  if (key.version) params.set('version', key.version)
  const url = '/api/v2/progress/draft?' + params.toString()
  const persistent = state.authenticated && !state.demo
  const localKey = 'geta5-v2-draft:' + params
  const cache = state.draftCache
  const fallback = useRef(initial)
  const [draft, renderDraft] = useState(initial)
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const latest = useRef<T>(initial)
  const writes = useRef({ queue: Promise.resolve(), revision: 0, conflict: false })
  const generation = useRef(0)

  useEffect(() => {
    if (!state.ready) return
    const current = ++generation.current
    setLoadedUrl(null)
    setSaveError(null)
    const writer = { queue: Promise.resolve(), revision: 0, conflict: false }
    writes.current = writer
    function resume(entry: DraftCache | null) {
      if (current !== generation.current) return
      writer.revision = entry?.revision ?? 0
      const restored = entry?.draft === null || entry?.draft === undefined ? fallback.current : entry.draft as T
      latest.current = restored
      renderDraft(restored)
      setLoadedUrl(url)
    }
    if (!persistent) resume({ draft: getLocal(localKey, fallback.current), revision: 0 })
    else {
      void progressRequest(url).then(async (entry: DraftCache) => {
        if (current !== generation.current) return
        if (entry.draft === null && state.claimedGuest) {
          let returning = false
          try {
            const saved = sessionStorage.getItem(guestReturnKey)
            const destination = saved ? new URL(saved, location.origin) : null
            const currentRoute = new URL(location.href)
            const codes = (route: URL) => (route.searchParams.get('topics') ?? '').split(',').sort().join(',')
            returning = !!destination && destination.pathname === currentRoute.pathname &&
              destination.searchParams.get('course') === currentRoute.searchParams.get('course') &&
              codes(destination) === codes(currentRoute) &&
              destination.searchParams.get('revision') === currentRoute.searchParams.get('revision')
          } catch { /* Storage unavailable. */ }
          if (returning) {
            const guestDraft = getLocal<T | null>(localKey, null)
            if (guestDraft !== null) {
              entry = await progressRequest(url, 'PUT', { draft: guestDraft, revision: entry.revision })
              try {
                localStorage.removeItem(localKey)
                sessionStorage.removeItem(guestReturnKey)
              } catch { /* Server has the draft. */ }
            }
          }
        }
        cache.set(url, entry)
        resume(entry)
      }).catch(() => {
        if (current !== generation.current) return
        setSaveError('Could not load your saved work. Refresh to try again.')
        const entry = cache.get(url)
        if (entry) { resume(entry); writer.conflict = true }
      })
    }
    return () => { generation.current++ }
  }, [url, persistent, localKey, cache, state.ready, state.claimedGuest])

  const setDraft: Dispatch<SetStateAction<T>> = useCallback(update => {
    const next = typeof update === 'function' ? (update as (value: T) => T)(latest.current) : update
    if (next === latest.current) return
    latest.current = next
    renderDraft(next)
    if (!persistent) {
      putLocal(localKey, next)
      return
    }
    const current = generation.current
    const writer = writes.current
    const headers = v2AccountHeaders({ 'Content-Type': 'application/json' })
    writer.queue = writer.queue.then(async () => {
      if (writer.conflict) return
      const previousRevision = writer.revision
      try {
        const response = await fetch(url, {
          method: 'PUT', headers, keepalive: true,
          body: JSON.stringify({ draft: next, revision: previousRevision }),
        })
        if (response.status === 409) {
          writer.conflict = true
          if (current === generation.current) {
            setSaveError('A newer draft was saved on another device. Copy your unsaved work, then reload.')
          }
          return
        }
        if (!response.ok) throw new Error('Save failed')
        const saved: DraftCache = await response.json()
        writer.revision = saved.revision
        if (!cache.has(url) || cache.get(url)!.revision < saved.revision) {
          cache.set(url, { draft: next, revision: saved.revision })
        }
        if (current === generation.current) setSaveError(null)
      } catch {
        if (current === generation.current) setSaveError('Your latest changes could not be saved. Edit again to retry.')
      }
    })
  }, [persistent, localKey, url, cache])

  return { draft, setDraft, ready: loadedUrl === url && state.ready, saveError }
}
