'use client'

import Link from 'next/link'
import { v2Route } from '@/lib/v2/routes'
import { useEffect, useRef, useState, type FocusEvent } from 'react'
import { useRouter } from 'next/navigation'
import type { Unit } from '@/lib/v2/course-outline'
import { v2Art, v2Courses } from '@/lib/v2/shell'
import { V2Header } from './V2Chrome'
import { V2ChangingCount, V2Reveal, V2SceneBackdrop } from './V2Interaction'
import { useStudyDraft } from './V2Provider'
import { useWorldTopicProgress } from './useWorldTopicProgress'

function UnitRow({ unit, selected, defaultOpen, world, preferredTopic, onChange }: {
  unit: Unit; selected: string[]; defaultOpen: boolean; world: boolean; preferredTopic?: string; onChange: (topics: string[]) => void
}) {
  const [expanded, setExpanded] = useState<boolean | null>(null)
  const open = expanded ?? defaultOpen
  const progress = useWorldTopicProgress(open && world ? String(unit.id) : null)
  const box = useRef<HTMLInputElement>(null)
  const ids = unit.topics.map(topic => topic.id)
  const count = ids.filter(id => selected.includes(id)).length
  const all = count === ids.length
  useEffect(() => { if (box.current) box.current.indeterminate = count > 0 && count < ids.length }, [count, ids.length])

  function toggleUnit() {
    if (all) {
      onChange(selected.filter(id => !ids.includes(id)))
      return
    }
    onChange([...new Set([...selected, ...ids])])
    setExpanded(true)
  }

  return <section className="v2-unit">
    <div className="v2-unit-main">
      <label>
        <input ref={box} type="checkbox" checked={all} onChange={toggleUnit} />
        <span><strong>Unit {unit.id}</strong> · {unit.title}</span>
      </label>
      <button className="g5-button g5-button--quiet" type="button" aria-expanded={open} aria-controls={`unit-${unit.id}-topics`}
        aria-label={`${open ? 'Hide' : 'Show'} topics for Unit ${unit.id}`} onClick={() => setExpanded(!open)}>
        {open ? 'Hide topics' : 'Show topics'}
      </button>
    </div>
    <V2Reveal id={`unit-${unit.id}-topics`} open={open}>
      <div className="v2-topics">
        {unit.topics.map(topic => {
          const mcq = progress[topic.id]?.mcq
          const mcqsDone = Boolean(mcq && mcq.total > 0 && mcq.answered >= mcq.total)
          const frqDone = progress[topic.id]?.written === 'completed'
          const current = topic.id === preferredTopic
          return <label key={topic.id} data-topic-done={mcqsDone || frqDone} data-topic-current={current}>
            <input type="checkbox" checked={selected.includes(topic.id)} onChange={event => onChange(event.target.checked ? [...selected, topic.id] : selected.filter(id => id !== topic.id))} />
            <span className="v2-topic-copy"><span className="v2-topic-code">{topic.id}</span> {topic.title}</span>
            {(current || mcqsDone || frqDone) && <span className="v2-topic-statuses">
              {current && <span className="v2-topic-current">Current topic</span>}
              {mcqsDone && <span>MCQs done</span>}
              {frqDone && <span>FRQ done</span>}
            </span>}
          </label>
        })}
      </div>
    </V2Reveal>
  </section>
}

export function V2Course({ courseId, units, initial, fromActivity, preferredTopic, fullSwitch = false }: {
  courseId: string
  units: Unit[]
  initial: string[]
  fromActivity: boolean
  preferredTopic?: string
  fullSwitch?: boolean
}) {
  const router = useRouter()
  const [selection, setSelected] = useState<string[] | null>(initial.length ? initial : null)
  const tray = useRef<HTMLElement>(null)
  const saved = useStudyDraft<unknown>({ activity: 'material', course: courseId, topics: 'selection' }, [])
  const valid = units.flatMap(unit => unit.topics.map(topic => topic.id))
  const savedTopics = saved.ready && Array.isArray(saved.draft) ? saved.draft : []
  const savedSelection = valid.filter(id => savedTopics.includes(id))
  const selected = selection ?? savedSelection
  const visibleTopic = preferredTopic ?? initial[0] ?? savedSelection[0]
  const course = v2Courses.find(item => item.id === courseId)
  const activitiesRoute = (topics: string[]) => {
    const params = new URLSearchParams({ course: courseId, topics: topics.join(',') })
    if (preferredTopic && topics.includes(preferredTopic)) params.set('preferredTopic', preferredTopic)
    return v2Route('/v2/activities?' + params)
  }

  function advance() {
    const order = valid.filter(id => selected.includes(id))
    saved.setDraft(order)
    router.push(activitiesRoute(order))
  }

  function revealFocusedTopic(event: FocusEvent<HTMLElement>) {
    // The sticky tray can cover a focusable row the browser considers on-screen.
    const trayTop = tray.current?.getBoundingClientRect().top
    const row = event.target.closest('label') ?? event.target
    if (trayTop !== undefined && row.getBoundingClientRect().bottom > trayTop - 8) {
      row.scrollIntoView({ block: 'center' })
    }
  }

  return <>
    <V2SceneBackdrop variant="material" />
    <V2Header><Link href={fromActivity && initial.length ? activitiesRoute(initial) : v2Route('/v2/dashboard')} className="g5-button g5-button--quiet">
      {fromActivity && initial.length ? 'Cancel' : 'My courses'}
    </Link></V2Header>
    <main className="v2-main v2-topic-picker">
      <div className="v2-cover-title"><div>
        {units.length > 0 && course && <p className="g5-caption g5-muted">{course.name}</p>}
        <h1 className="g5-title">{units.length ? 'Choose topics' : course?.name ?? 'Choose material'}</h1>
        {units.length > 0 && <p className="g5-muted">Pick a few topics or a whole unit.</p>}
      </div>
        {course && <img src={v2Art + course.art} alt="" />}
      </div>
      {units.length === 0 ? <section className="v2-panel">
        <h2>V2 material is still being prepared</h2>
        {/* Under the full switch the legacy page redirects back here, so it is not offered. */}
        {course && !fullSwitch ? <a className="g5-button g5-button--primary" href={'/' + course.legacy}>Open the current course</a> : <Link className="g5-button g5-button--primary" href={v2Route('/v2/dashboard')}>My courses</Link>}
      </section> : <>
        <section className="v2-panel v2-units" aria-labelledby="v2-units-title" onFocusCapture={revealFocusedTopic}>
          <header className="v2-section-title v2-units-header">
            <div><h2 className="g5-heading" id="v2-units-title">Units and topics</h2><p className="g5-caption g5-muted">Check a unit to select all its topics.</p></div>
            <button className="g5-button g5-button--quiet" type="button" onClick={() => setSelected([])}>Clear</button>
          </header>
          {units.map((unit, index) => <UnitRow key={unit.id} unit={unit} selected={selected} onChange={setSelected} world={courseId === 'world'}
            preferredTopic={preferredTopic}
            defaultOpen={(!initial.length && index === 0) || unit.topics.some(topic => topic.id === visibleTopic)} />)}
          {saved.saveError && <p role="status" className="v2-alert v2-units-error">{saved.saveError}</p>}
        </section>
        <footer className="v2-topic-tray" ref={tray}>
          <strong aria-live="polite" aria-atomic="true"><V2ChangingCount value={selected.length} /> topic{selected.length === 1 ? '' : 's'} selected</strong>
          <button className="g5-button g5-button--primary" type="button" disabled={!selected.length} onClick={advance}>
            Continue <span aria-hidden="true">→</span>
          </button>
        </footer>
      </>}
    </main>
  </>
}
