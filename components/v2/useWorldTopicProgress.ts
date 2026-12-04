'use client'

import { useEffect, useState } from 'react'
import { v2AccountHeaders } from '@/lib/v2/account-context-client'
import type { WorldTopicProgress } from '@/lib/v2/topic-progress'
import { useV2 } from './V2Provider'

const empty: Record<string, WorldTopicProgress> = {}
const updated = 'geta5-world-topic-progress'

export function refreshWorldTopicProgress() {
  window.dispatchEvent(new Event(updated))
}

export function useWorldTopicProgress(unit: string | null | undefined) {
  const { accountContext, authenticated, configured, ready } = useV2()
  const scope = ready && configured && authenticated && accountContext && unit ? accountContext + ':' + unit : null
  const [response, setResponse] = useState<{ scope: string; topics: Record<string, WorldTopicProgress> }>()

  useEffect(() => {
    if (!scope || !unit) return
    const activeScope = scope
    const query = new URLSearchParams({ unit })
    let active = true
    let request: AbortController | undefined

    function load() {
      request?.abort()
      const next = new AbortController()
      request = next
      void fetch('/api/v2/progress/topics?' + query, {
        cache: 'no-store', headers: v2AccountHeaders(), signal: next.signal,
      }).then(async result => {
        if (!result.ok) return
        const body = await result.json()
        if (active && !next.signal.aborted) setResponse({ scope: activeScope, topics: body.topics ?? empty })
      }).catch(() => undefined)
    }

    load()
    window.addEventListener(updated, load)
    return () => {
      active = false
      request?.abort()
      window.removeEventListener(updated, load)
    }
  }, [scope, unit])

  return response && response.scope === scope ? response.topics : empty
}
