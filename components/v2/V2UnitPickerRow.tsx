'use client'

import { useId, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { V2Reveal } from './V2Interaction'

type PickerTopic = { id: string; title: string; hideCode?: boolean }

export function V2UnitPickerRow({ unit, selected, open, onOpenChange, onToggle, topicStatus }: {
  unit: { id: number; title: string; topics: PickerTopic[] }
  selected: string[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onToggle: (ids: string[], selected: boolean) => void
  topicStatus?: (id: string) => { done: boolean; current: boolean; content?: ReactNode }
}) {
  const topicsId = useId()
  const ids = unit.topics.map(topic => topic.id)
  const count = ids.filter(id => selected.includes(id)).length
  const all = count === ids.length

  return <section className="v2-unit">
    <div className="v2-unit-main">
      <label>
        <input type="checkbox" checked={all} ref={input => { if (input) input.indeterminate = count > 0 && !all }}
          onChange={() => {
            onToggle(ids, !all)
            if (!all) onOpenChange(true)
          }} />
        <span><strong>Unit {unit.id}</strong> · {unit.title}</span>
      </label>
      <button className="g5-icon-button v2-unit-toggle" type="button" aria-expanded={open} aria-controls={topicsId}
        aria-label={`${open ? 'Hide' : 'Show'} topics for Unit ${unit.id}`} onClick={() => onOpenChange(!open)}>
        <ChevronDown aria-hidden />
      </button>
    </div>
    <V2Reveal id={topicsId} open={open}>
      <div className="v2-topics">
        {unit.topics.map(topic => {
          const status = topicStatus?.(topic.id)
          return <label key={topic.id} data-topic-done={status?.done} data-topic-current={status?.current}>
            <input type="checkbox" checked={selected.includes(topic.id)} onChange={event => onToggle([topic.id], event.target.checked)} />
            <span className="v2-topic-copy">{!topic.hideCode && <><span className="v2-topic-code">{topic.id}</span>{' '}</>}{topic.title}</span>
            {status?.content}
          </label>
        })}
      </div>
    </V2Reveal>
  </section>
}
