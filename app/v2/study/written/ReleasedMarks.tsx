'use client'

import { useV2 } from '@/components/v2/V2Provider'
import { v2AccountHeaders } from '@/lib/v2/account-context-client'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

type Snapshot = { revision: number; done: string[] }
type MarkControls = { done: string[]; ready: boolean; pending: string | null; change: (id: string) => void }
const Marks = createContext<MarkControls | null>(null)

function readSnapshot(data: { revision?: unknown; draft?: unknown }, ids: string[]): Snapshot {
  if (typeof data.revision !== 'number' || !Number.isInteger(data.revision) || data.revision < 0) throw new Error('Invalid revision')
  const draft = data.draft
  return { revision: data.revision, done: Array.isArray(draft) ? ids.filter(id => draft.includes(id)) : [] }
}

function UnitMarks({ course, unit, ids, children }: { course: 'world' | 'calc-ab'; unit: string; ids: string[]; children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const saving = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const url = '/api/v2/progress/draft?' + new URLSearchParams({ course, activity: 'material', topics: 'written:' + unit })

  useEffect(() => {
    const request = new AbortController()
    void fetch(url, { headers: v2AccountHeaders(), cache: 'no-store', signal: request.signal }).then(async response => {
      if (!response.ok) throw new Error('Load failed')
      const next = readSnapshot(await response.json(), ids)
      if (!request.signal.aborted) setSnapshot(next)
    }).catch(() => {
      if (!request.signal.aborted) setError('Could not load your completion marks.')
    })
    return () => request.abort()
  }, [url, ids, reload])

  async function change(id: string) {
    if (!snapshot || saving.current || !ids.includes(id)) return
    const draft = snapshot.done.includes(id) ? snapshot.done.filter(item => item !== id) : [...snapshot.done, id]
    saving.current = true
    setPending(id)
    setError(null)
    try {
      const response = await fetch(url, {
        method: 'PUT', headers: v2AccountHeaders({ 'Content-Type': 'application/json' }), keepalive: true,
        body: JSON.stringify({ draft, revision: snapshot.revision }),
      })
      const body = await response.json()
      const conflict = response.status === 409 && body.error === 'draft_conflict'
      if (!response.ok && !conflict) throw new Error('Save failed')
      setSnapshot(readSnapshot(body, ids))
      if (conflict) setError('Your marks changed on another device. Review them and try again.')
    } catch {
      setError('Could not save your completion mark. Try again.')
    } finally {
      saving.current = false
      setPending(null)
    }
  }

  return <Marks.Provider value={{ done: snapshot?.done ?? [], ready: snapshot !== null, pending, change }}>
    {children}
    {error && <div className="v2-actions v2-writing-mark-status" role="status">
      <p className="g5-caption">{error}</p>
      {!snapshot && <button type="button" className="g5-button g5-button--quiet" onClick={() => {
        setError(null)
        setReload(value => value + 1)
      }}>Try again</button>}
    </div>}
  </Marks.Provider>
}

export function ReleasedMarks({ course = 'world', unit, ids, children }: {
  course?: 'world' | 'calc-ab'; unit: string; ids: string[]; children: ReactNode
}) {
  const { accountContext } = useV2()
  return <UnitMarks key={[course, unit, accountContext, ...ids].join(',')} course={course} unit={unit} ids={ids}>{children}</UnitMarks>
}

export function ReleasedMark({ id, label }: { id: string; label: string }) {
  const marks = useContext(Marks)
  if (!marks) return null
  const done = marks.done.includes(id)
  const action = marks.pending === id ? 'Saving mark' : done ? 'Undo completion' : 'Mark as done'
  return <div className="v2-writing-mark">
    {done && <span className="g5-caption v2-writing-done" role="status">✓ Marked done by you</span>}
    <button className="g5-button g5-button--quiet" type="button" disabled={!marks.ready}
      aria-disabled={marks.pending !== null} aria-label={`${action} for ${label}`} onClick={() => marks.change(id)}>
      {marks.pending === id ? 'Saving…' : action}
    </button>
  </div>
}
