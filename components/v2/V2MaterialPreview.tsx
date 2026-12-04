'use client'

import { useRef } from 'react'
import type { Unit } from '@/lib/v2/course-outline'
import { openV2Dialog } from './V2Interaction'

export function V2MaterialPreview({ groups }: { groups: Unit[] }) {
  const dialog = useRef<HTMLDialogElement>(null)

  return <>
    <button className="g5-button g5-button--quiet" type="button" aria-haspopup="dialog"
      onClick={event => openV2Dialog(dialog.current, event.currentTarget)}>View selected material</button>
    <dialog ref={dialog} className="g5-dialog v2-motion-dialog v2-material-dialog" aria-labelledby="v2-material-title">
      <header className="v2-section-title">
        <h2 className="g5-heading" id="v2-material-title">Selected material</h2>
        <button className="g5-icon-button" type="button" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
      </header>
      {groups.map(unit => <section key={unit.id} className="v2-material-unit">
        <h3>Unit {unit.id} · {unit.title}</h3>
        <ul>{unit.topics.map(topic => <li key={topic.id}>{topic.id} {topic.title}</li>)}</ul>
      </section>)}
    </dialog>
  </>
}
