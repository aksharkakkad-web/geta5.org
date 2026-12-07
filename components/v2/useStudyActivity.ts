'use client'

import { useEffect, type RefObject } from 'react'
import { usePathname } from 'next/navigation'
import { v2AccountHeaders } from '@/lib/v2/account-context-client'
import { v2InternalPathname } from '@/lib/v2/routes'
import { studyHeartbeatMs, studyIdleMs, studyWindowLimitMs, type StudyWindow } from '@/lib/v2/study-activity'

export const studyActivitySaved = 'geta5:study-activity-saved'

export type StudyClock = { serverTime: number; receivedAt: number }

export function useStudyActivity(account: string | undefined, clock?: RefObject<StudyClock | null>) {
  const path = v2InternalPathname(usePathname())

  useEffect(() => {
    if (!account || !path?.startsWith('/v2/study/')) return
    const nowMs = () => {
      const current = Date.now()
      const anchor = clock?.current
      return anchor ? anchor.serverTime + current - anchor.receivedAt : current
    }
    let started: number | null = null
    let lastInput = 0
    const canCount = () => !document.hidden && document.hasFocus()
    const headers = v2AccountHeaders({ 'Content-Type': 'application/json' })

    function send(interval: StudyWindow) {
      const submit = () => fetch('/api/v2/progress/activity', {
        method: 'POST', headers, keepalive: true, body: JSON.stringify(interval),
      })
      // A replay sends the identical interval. The database only counts its union.
      void submit().then(response => response.status >= 500 ? submit() : response, submit)
        .then(response => {
          if (response.ok) window.dispatchEvent(new Event(studyActivitySaved))
        }).catch(() => undefined)
    }

    function flush(stop = false) {
      if (started === null) return
      const now = nowMs()
      const end = Math.min(now, lastInput + studyIdleMs)
      if (now - started > studyWindowLimitMs || end < started) {
        started = null // Discard a suspended tab's elapsed wall time.
        return
      }
      if (end - started >= 1000) {
        send({ start: started, end })
        started = end
      }
      if (stop || now >= lastInput + studyIdleMs) started = null
    }

    function activity() {
      if (!canCount()) return
      const now = nowMs()
      if (started === null || now - started > studyWindowLimitMs || now >= lastInput + studyIdleMs) {
        flush(true)
        started = now
      }
      lastInput = now
    }

    function pause() { flush(true) }
    function visibility() {
      if (canCount()) activity()
      else pause()
    }

    const inputEvents = ['pointerdown', 'keydown', 'wheel', 'touchstart']
    for (const event of inputEvents) window.addEventListener(event, activity, { passive: true })
    window.addEventListener('focus', activity)
    window.addEventListener('blur', pause)
    window.addEventListener('pagehide', pause)
    document.addEventListener('visibilitychange', visibility)
    const timer = window.setInterval(() => flush(!canCount()), studyHeartbeatMs)
    activity()

    return () => {
      pause()
      for (const event of inputEvents) window.removeEventListener(event, activity)
      window.removeEventListener('focus', activity)
      window.removeEventListener('blur', pause)
      window.removeEventListener('pagehide', pause)
      document.removeEventListener('visibilitychange', visibility)
      window.clearInterval(timer)
    }
  }, [account, clock, path])
}
