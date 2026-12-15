'use client'

import Link from 'next/link'
import { v2Route } from '@/lib/v2/routes'
import { useRef, useState, type FocusEvent } from 'react'
import { useRouter } from 'next/navigation'
import type { Unit } from '@/lib/v2/course-outline'
import { v2Art, v2Courses } from '@/lib/v2/shell'
import { V2Header } from './V2Chrome'
import { V2ChangingCount, V2SceneBackdrop } from './V2Interaction'
import { V2UnitPickerRow } from './V2UnitPickerRow'
import { useStudyTopicProgress } from './useStudyTopicProgress'

function UnitRow({ unit, selected, defaultOpen, course, preferredTopic, onChange }: {
  unit: Unit; selected: string[]; defaultOpen: boolean; course: string; preferredTopic?: string; onChange: (topics: string[]) => void
}) {
  const [expanded, setExpanded] = useState<boolean | null>(null)
  const open = expanded ?? defaultOpen
  const progress = useStudyTopicProgress(course, open ? String(unit.id) : null)
  return <V2UnitPickerRow unit={unit} selected={selected} open={open} onOpenChange={setExpanded}
    onToggle={(ids, checked) => onChange(checked ? [...new Set([...selected, ...ids])] : selected.filter(id => !ids.includes(id)))}
    topicStatus={id => {
      const mcq = progress[id]?.mcq
      const mcqsDone = Boolean(mcq && mcq.total > 0 && mcq.answered >= mcq.total)
      const frqDone = progress[id]?.written === 'completed'
      const current = id === preferredTopic
      return {
        done: mcqsDone || frqDone,
        current,
        content: (current || mcqsDone || frqDone) && <span className="v2-topic-statuses">
          {current && <span className="v2-topic-current">Current topic</span>}
          {mcqsDone && <span>MCQs done</span>}
          {frqDone && <span>FRQ done</span>}
        </span>,
      }
    }} />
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
  const [selected, setSelected] = useState(initial)
  const tray = useRef<HTMLElement>(null)
  const valid = units.flatMap(unit => unit.topics.map(topic => topic.id))
  const visibleTopic = preferredTopic ?? initial[0]
  const course = v2Courses.find(item => item.id === courseId)
  const activitiesRoute = (topics: string[]) => {
    const params = new URLSearchParams({ course: courseId, topics: topics.join(',') })
    if (preferredTopic && topics.includes(preferredTopic)) params.set('preferredTopic', preferredTopic)
    return v2Route('/v2/activities?' + params)
  }

  function advance() {
    const order = valid.filter(id => selected.includes(id))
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
      </div>
        {course && <img src={v2Art + course.art} alt="" />}
      </div>
      {units.length === 0 ? <section className="v2-panel">
        <h2>V2 material is still being prepared</h2>
        {/* Under the full switch the legacy page redirects back here, so it is not offered. */}
        {course && course.id !== 'apush' && !fullSwitch
          ? <a className="g5-button g5-button--primary" href={'/' + course.legacy}>Open the current course</a>
          : <Link className="g5-button g5-button--primary" href={v2Route('/v2/dashboard')}>My courses</Link>}
      </section> : <>
        <section className="v2-panel v2-units" aria-labelledby="v2-units-title" onFocusCapture={revealFocusedTopic}>
          <header className="v2-section-title v2-units-header">
            <h2 className="sr-only" id="v2-units-title">Units and topics</h2>
            <p className="g5-caption g5-muted">Select a unit or individual topics.</p>
            <button className="g5-button g5-button--quiet" type="button" disabled={!selected.length} onClick={() => setSelected([])}>Clear</button>
          </header>
          {units.map((unit, index) => <UnitRow key={unit.id} unit={unit} selected={selected} onChange={setSelected} course={courseId}
            preferredTopic={preferredTopic}
            defaultOpen={(!initial.length && index === 0) || unit.topics.some(topic => topic.id === visibleTopic)} />)}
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
