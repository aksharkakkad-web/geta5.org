'use client'

import { useEffect } from 'react'
import { lsGet, lsSet, LS_KEYS } from '@/utils/localStorage'
import { syncStats } from '@/utils/persistence'
import { useAuth } from '@/contexts/AuthContext'

const idleTimeout = 180_000
const syncInterval = 20_000

// The legacy site keeps its existing saved seconds and sync format.
export default function ActiveTimeTracker() {
  const { isAuthenticated } = useAuth()

  useEffect(() => {
    let start: number | null = null
    let lastInput = 0
    let unsynced = 0
    let lastSync = Date.now()
    const focused = () => !document.hidden && document.hasFocus()

    function flush(stop = false) {
      if (start !== null) {
        const now = Date.now()
        const end = Math.min(now, lastInput + idleTimeout)
        const seconds = Math.floor((end - start) / 1000)
        if (seconds > 0 && now - start <= syncInterval + 5000) {
          lsSet(LS_KEYS.totalSeconds, lsGet<number>(LS_KEYS.totalSeconds, 0) + seconds)
          unsynced += seconds
          start += seconds * 1000
        }
        if (stop || now >= lastInput + idleTimeout || now - start > syncInterval + 5000) start = null
      }
      if (isAuthenticated && unsynced && (stop || Date.now() - lastSync >= idleTimeout)) {
        syncStats()
        unsynced = 0
        lastSync = Date.now()
      }
    }

    function recordInput() {
      if (!focused()) return
      const now = Date.now()
      if (start === null || now >= lastInput + idleTimeout) {
        flush(true)
        start = now
      }
      lastInput = now
    }

    function pause() { flush(true) }
    function onVisibility() {
      if (focused()) recordInput()
      else pause()
    }

    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart']
    for (const event of events) window.addEventListener(event, recordInput, { passive: true })
    window.addEventListener('focus', recordInput)
    window.addEventListener('blur', pause)
    window.addEventListener('pagehide', pause)
    document.addEventListener('visibilitychange', onVisibility)
    const interval = window.setInterval(() => flush(!focused()), syncInterval)
    recordInput()

    return () => {
      pause()
      for (const event of events) window.removeEventListener(event, recordInput)
      window.removeEventListener('focus', recordInput)
      window.removeEventListener('blur', pause)
      window.removeEventListener('pagehide', pause)
      document.removeEventListener('visibilitychange', onVisibility)
      window.clearInterval(interval)
    }
  }, [isAuthenticated])

  return null
}
