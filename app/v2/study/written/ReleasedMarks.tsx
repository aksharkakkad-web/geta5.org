'use client'

import { useStudyDraft, useV2 } from '@/components/v2/V2Provider'
import { v2AccountHeaders } from '@/lib/v2/account-context-client'
import { isReleasedScore, readReleasedMarks, updateReleasedMarks, type ReleasedMarksDraft, type ReleasedScoreLimits } from '@/lib/v2/released-frq-score'
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'

type Snapshot = { revision: number; marks: ReleasedMarksDraft }
type MarkControls = {
  marks: ReleasedMarksDraft
  ready: boolean
  pending: string | null
  change: (id: string, score?: number | null) => Promise<boolean>
}
const Marks = createContext<MarkControls | null>(null)

function readSnapshot(data: { revision?: unknown; draft?: unknown }, limits: ReleasedScoreLimits): Snapshot {
  if (typeof data.revision !== 'number' || !Number.isInteger(data.revision) || data.revision < 0) throw new Error('Invalid revision')
  return { revision: data.revision, marks: readReleasedMarks(data.draft, limits) }
}

type ReleasedCourse = 'world' | 'calc-ab' | 'gov' | 'apush'

function UnitMarks({ course, unit, limits, children }: { course: ReleasedCourse; unit: string; limits: ReleasedScoreLimits; children: ReactNode }) {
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
      const next = readSnapshot(await response.json(), limits)
      if (!request.signal.aborted) setSnapshot(next)
    }).catch(() => {
      if (!request.signal.aborted) setError('Could not load your completion marks.')
    })
    return () => request.abort()
  }, [url, limits, reload])

  async function change(id: string, score?: number | null) {
    if (!snapshot || saving.current || !Object.hasOwn(limits, id)) return false
    const draft = updateReleasedMarks(snapshot.marks, id, score)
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
      setSnapshot(readSnapshot(body, limits))
      if (conflict) setError('Your marks changed on another device. Review them and try again.')
      return !conflict
    } catch {
      setError('Could not save your completion mark. Try again.')
      return false
    } finally {
      saving.current = false
      setPending(null)
    }
  }

  return <Marks.Provider value={{ marks: snapshot?.marks ?? {}, ready: snapshot !== null, pending, change }}>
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

export function ReleasedMarks({ course = 'world', unit, limits, children }: {
  course?: ReleasedCourse; unit: string; limits: ReleasedScoreLimits; children: ReactNode
}) {
  const { accountContext, demo } = useV2()
  if (demo) return <DemoMarks key={course + ':' + unit} course={course} unit={unit} limits={limits}>{children}</DemoMarks>
  return <UnitMarks key={[course, unit, accountContext, ...Object.keys(limits)].join(',')} course={course} unit={unit} limits={limits}>{children}</UnitMarks>
}

function DemoMarks({ course, unit, limits, children }: { course: string; unit: string; limits: ReleasedScoreLimits; children: ReactNode }) {
  const { draft, setDraft, ready } = useStudyDraft<string[] | ReleasedMarksDraft>({ course, activity: 'material', topics: 'written:' + unit }, [])
  async function change(id: string, score?: number | null) {
    if (!Object.hasOwn(limits, id)) return false
    setDraft(previous => updateReleasedMarks(readReleasedMarks(previous, limits), id, score))
    return true
  }
  return <Marks.Provider value={{ marks: readReleasedMarks(draft, limits), ready, pending: null, change }}>{children}</Marks.Provider>
}

export function ReleasedStatus({ id, maxPoints }: { id: string; maxPoints: number }) {
  const score = useContext(Marks)?.marks[id]
  if (score === undefined) return null
  return <span className="g5-caption v2-writing-done">{score === null ? '✓ Done' : `${score}/${maxPoints}`}</span>
}

export function ReleasedMark({ id, typeLabel, maxPoints }: { id: string; typeLabel: string; maxPoints: number }) {
  const controls = useContext(Marks)
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const pointsId = useId()
  const [points, setPoints] = useState('')
  const [failed, setFailed] = useState(false)
  if (!controls) return null
  const { marks, ready, pending, change } = controls
  const score = marks[id]
  const title = typeof score === 'number' ? `Edit score · ${score}/${maxPoints}`
    : score === null ? 'Add score' : 'Mark as done'

  async function save(value?: number | null) {
    if (pending !== null) return
    setFailed(false)
    if (await change(id, value)) dialog.current?.close()
    else setFailed(true)
  }

  return <>
    <button type="button" className="g5-button g5-button--primary" disabled={!ready || pending !== null}
      aria-haspopup="dialog" onClick={() => {
        setPoints(typeof score === 'number' ? String(score) : '')
        setFailed(false)
        dialog.current?.showModal()
      }}>{title}</button>
    <dialog className="g5-dialog calc-frq-score-dialog" ref={dialog} aria-labelledby={headingId}>
      <form className="g5-dialog-shell" onSubmit={event => {
        event.preventDefault()
        const reported = Number(points)
        if (points.trim() && isReleasedScore(reported, maxPoints)) void save(reported)
      }}>
        <header className="g5-dialog-header">
          <h2 className="g5-heading" id={headingId}>Report {typeLabel} score</h2>
        </header>
        <div className="g5-dialog-body">
          <label className="g5-label" htmlFor={pointsId}>Points out of {maxPoints}</label>
          <input id={pointsId} className="g5-input" type="number" required min={0} max={maxPoints} step={1}
            value={points} onChange={event => setPoints(event.target.value)} disabled={pending !== null} />
          {failed && <p role="alert" className="g5-caption">Couldn’t save your score. Try again.</p>}
        </div>
        <footer className="g5-dialog-footer">
          <button type="button" className="g5-button g5-button--quiet" disabled={pending !== null} onClick={() => dialog.current?.close()}>Cancel</button>
          {score === undefined
            ? <button type="button" className="g5-button" disabled={pending !== null} onClick={() => void save(null)}>Finish without a score</button>
            : <button type="button" className="g5-button" disabled={pending !== null} onClick={() => void save()}>Undo completion</button>}
          <button type="submit" className="g5-button g5-button--primary" disabled={pending !== null}>{pending === id ? 'Saving…' : 'Save score'}</button>
        </footer>
      </form>
    </dialog>
  </>
}
