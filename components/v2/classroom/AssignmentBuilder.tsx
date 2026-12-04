'use client'

import { v2Route } from '@/lib/v2/routes'
import { useEffect, useState, type FormEvent } from 'react'
import { classroomError, classroomRequest, courseName, localDate, localInputValue, toInstant } from '@/lib/v2/classroom-client'
import { classroomFormats, classroomFormatLimits, classroomLabels, dashboardStart, isWrittenQuestion, type ClassroomFormat, type ClassroomInventory, type ClassroomQuestion, type ClassPeriod, type Schedule } from '@/lib/v2/classroom-model'
import ClassroomDocuments from './ClassroomDocuments'
import ClassroomPassage from './ClassroomPassage'
import StimulusTable from '@/components/v2/study/StimulusTable'
import StimulusImage from '@/components/v2/study/StimulusImage'

type ScheduleDraft = { release: string; due: string; dashboard: string }
type Request = {
  title: string
  instructions: string
  course: string
  topics: string[]
  count: number
  vocabCount: number
  saqCount: number
  dbqCount: number
  leqCount: number
  schedules: Schedule[]
}
type Preview = { title: string; instructions: string; course: string; schedules: Schedule[]; questions: ClassroomQuestion[]; version: string }
type Review = { input: Request; data: Preview; publishKey: string }

function initialSchedule(): ScheduleDraft {
  return {
    release: localInputValue(new Date()),
    due: localInputValue(new Date(Date.now() + 3 * 86_400_000)),
    dashboard: '',
  }
}

export default function AssignmentBuilder({ classes }: { classes: ClassPeriod[] }) {
  const [course, setCourse] = useState(classes[0]?.course ?? 'world')
  const [title, setTitle] = useState('')
  const [instructions, setInstructions] = useState('')
  const [topics, setTopics] = useState<string[]>([])
  const [inventory, setInventory] = useState<ClassroomInventory | null>(null)
  const [inventoryError, setInventoryError] = useState('')
  const [counts, setCounts] = useState<Record<ClassroomFormat, string>>({ mcq: '0', vocab: '0', saq: '0', dbq: '0', leq: '0' })
  const [schedules, setSchedules] = useState<Record<string, ScheduleDraft>>({})
  const [review, setReview] = useState<Review | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const periods = classes.filter(period => period.course === course)
  const courses = Array.from(new Set(classes.map(period => period.course)))
  const available = (inventory?.units.flatMap(unit => unit.topics) || []).filter(topic => topics.includes(topic.id))
  const maxFor = (format: ClassroomFormat) =>
    Math.min(classroomFormatLimits[format], available.reduce((sum, topic) => sum + topic.counts[format], 0))

  useEffect(() => {
    let ignore = false
    classroomRequest<ClassroomInventory>(`?view=catalog&course=${encodeURIComponent(course)}`)
      .then(result => { if (!ignore) setInventory(result) })
      .catch(cause => { if (!ignore) setInventoryError(classroomError(cause)) })
    return () => { ignore = true }
  }, [course])

  function selectTopics(ids: string[], selected: boolean) {
    setTopics(current => selected ? [...new Set([...current, ...ids])] : current.filter(id => !ids.includes(id)))
  }

  async function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setError('')
    setPending(true)
    try {
      const input = {
        title, instructions, course,
        topics,
        count: Number(counts.mcq),
        vocabCount: Number(counts.vocab),
        saqCount: Number(counts.saq),
        dbqCount: Number(counts.dbq),
        leqCount: Number(counts.leq),
        schedules: Object.entries(schedules).map(([classId, dates]) => ({
          classId, releaseAt: toInstant(dates.release), dueAt: toInstant(dates.due),
          ...(dates.dashboard ? { dashboardFrom: toInstant(dates.dashboard) } : {}),
        })),
      }
      if (!input.schedules.length || !input.topics.length) {
        setError('Select the material and at least one class period.')
        return
      }
      const data = await classroomRequest<Preview>('', { action: 'preview', ...input })
      setReview({ input, data, publishKey: crypto.randomUUID() })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : classroomError(cause))
    } finally {
      setPending(false)
    }
  }

  async function publish() {
    if (!review || pending) return
    setPending(true)
    setError('')
    try {
      await classroomRequest('', { action: 'publish', ...review.input, version: review.data.version, publishKey: review.publishKey })
      window.location.assign(v2Route('/v2/classroom?teacher=1&published=1'))
    } catch (cause) {
      setError(classroomError(cause))
    } finally {
      setPending(false)
    }
  }

  return <>
    <div className="v2-classroom-heading">
      <div>
        <a className="g5-link" href={v2Route('/v2/classroom?teacher=1')}>My classes</a>
        <h1>{review ? 'Review assignment' : 'New assignment'}</h1>
      </div>
    </div>
    {error && <p role="alert" className="v2-classroom-alert">{error}</p>}
    {!classes.length && <p className="v2-panel">Create a period before making an assignment.</p>}
    {!!classes.length && !review && <form onSubmit={preview} className="v2-panel v2-classroom-form">
      <div className="v2-classroom-fields">
        <label>Title
          <input className="g5-input" required maxLength={90} value={title} onChange={event => setTitle(event.target.value)} />
        </label>
        <label>Course
          <select className="g5-input" value={course} onChange={event => {
            setCourse(event.target.value)
            setSchedules({})
            setTopics([])
            setCounts({ mcq: '0', vocab: '0', saq: '0', dbq: '0', leq: '0' })
            setInventory(null)
            setInventoryError('')
          }}>
            {courses.map(value => <option key={value} value={value}>{courseName(value)}</option>)}
          </select>
        </label>
      </div>
      <label>Instructions <span className="g5-muted">(optional)</span>
        <textarea className="g5-input" rows={3} maxLength={2000} value={instructions} onChange={event => setInstructions(event.target.value)} />
      </label>
      <section className="v2-classroom-fields">
        <fieldset>
          <legend>Material</legend>
          {inventoryError && <p role="alert">{inventoryError}</p>}
          {!inventory && !inventoryError && <p role="status">Loading available material…</p>}
          {inventory && !inventory.units.length && <p className="g5-muted">There are no assignable questions for this course yet.</p>}
          {inventory?.units.map(unit => {
            const ids = unit.topics.map(topic => topic.id)
            const selected = ids.filter(id => topics.includes(id)).length
            return <div key={unit.id}>
              <label className="v2-classroom-check"><input type="checkbox" checked={selected === ids.length}
                ref={input => { if (input) input.indeterminate = selected > 0 && selected < ids.length }}
                onChange={event => selectTopics(ids, event.target.checked)} /> Unit {unit.id}: {unit.title}</label>
              {unit.topics.map(topic => <label key={topic.id} className="v2-classroom-check v2-classroom-subunit">
                <input type="checkbox" checked={topics.includes(topic.id)} onChange={event => selectTopics([topic.id], event.target.checked)} /> {topic.id} {topic.title}
              </label>)}
            </div>
          })}
        </fieldset>
        <fieldset>
          <legend>Workload</legend>
          <div className="v2-classroom-fields">
            {classroomFormats.map(format => <label key={format}>{classroomLabels[format]}
              <input className="g5-input" type="number" min={0} max={maxFor(format)} required
                value={counts[format]} onChange={event => setCounts(current => ({ ...current, [format]: event.target.value }))} />
              <small className="g5-muted">{maxFor(format)} available</small>
            </label>)}
          </div>
        </fieldset>
      </section>
      <fieldset>
        <legend>Periods and schedule</legend>
        {periods.map(period => {
          const dates = schedules[period.id]
          return <div key={period.id} className="v2-classroom-schedule">
            <label className="v2-classroom-check">
              <input type="checkbox" checked={!!dates} onChange={event => setSchedules(current => {
                if (event.target.checked) return { ...current, [period.id]: initialSchedule() }
                const next = { ...current }
                delete next[period.id]
                return next
              })} />
              {period.name}
            </label>
            {dates && <div className="v2-classroom-fields">
              <label>Visible from <span className="v2-classroom-sr">for {period.name}</span>
                <input className="g5-input" type="datetime-local" required value={dates.release} onChange={event => setSchedules(current => ({ ...current, [period.id]: { ...dates, release: event.target.value } }))} />
              </label>
              <label>Due <span className="v2-classroom-sr">for {period.name}</span>
                <input className="g5-input" type="datetime-local" required value={dates.due} onChange={event => setSchedules(current => ({ ...current, [period.id]: { ...dates, due: event.target.value } }))} />
              </label>
              <label>Show in To do earlier <span className="v2-classroom-sr">for {period.name}</span>
                <input className="g5-input" type="datetime-local" value={dates.dashboard} onChange={event => setSchedules(current => ({ ...current, [period.id]: { ...dates, dashboard: event.target.value } }))} />
                <small className="g5-muted">Optional. To do normally shows the assignment within 3 days of its due time once released.</small>
              </label>
            </div>}
          </div>
        })}
      </fieldset>
      <div className="v2-actions">
        <button className="g5-button g5-button--primary" type="submit" disabled={pending || !topics.length}>{pending ? 'Loading preview…' : 'Review assignment'}</button>
      </div>
    </form>}
    {review && <section className="v2-panel v2-classroom-form">
      <div><h2>{review.data.title}</h2><p className="g5-muted">{courseName(review.data.course)} · {review.data.questions.length} {review.data.questions.length === 1 ? 'question' : 'questions'}</p></div>
      {review.data.instructions && <p>{review.data.instructions}</p>}
      <section className="v2-classroom-list" aria-label="Period schedules">
        {review.data.schedules.map(schedule => <div className="v2-classroom-row" key={schedule.classId}>
          <strong>{classes.find(period => period.id === schedule.classId)?.name}</strong>
          <div><span>Visible {localDate(schedule.releaseAt)}</span><br /><span>Due {localDate(schedule.dueAt)}</span>{schedule.dashboardFrom && <><br /><span>Show in To do from {localDate(new Date(dashboardStart(schedule)).toISOString())}</span></>}</div>
        </div>)}
      </section>
      <div className="v2-classroom-list">
        {review.data.questions.map((question, index) => <details key={question.id} className="v2-classroom-detail">
          <summary>Question {index + 1} · {question.prompt}</summary>
          {'stimulusImage' in question && question.stimulusImage
            && <div className="v2-classroom-stimulus"><StimulusImage image={question.stimulusImage} /></div>}
          {'stimulusTable' in question && question.stimulusTable
            ? <div className="v2-classroom-stimulus"><StimulusTable table={question.stimulusTable} /></div>
            : isWrittenQuestion(question) && question.passage
              ? <div className="v2-classroom-stimulus"><ClassroomPassage passage={question.passage} /></div>
              : 'stimulus' in question && question.stimulus && <p className="v2-classroom-stimulus">{question.stimulus}</p>}
          {isWrittenQuestion(question)
            ? <><ClassroomDocuments documents={question.documents} /><ol>{question.parts.map(part => <li key={part.id}>{part.prompt}</li>)}</ol></>
            : question.activity === 'vocab'
              ? <p>Expected term: {question.correctTerm}</p>
              : <ul>{question.choices.map(option => <li key={option.id}>{option.id}. {option.text}{option.id === question.correctChoiceId && ' (correct answer)'}</li>)}</ul>}
        </details>)}
      </div>
      <div className="v2-actions">
        <button className="g5-button" type="button" disabled={pending} onClick={() => { setReview(null); setError('') }}>Back to edit</button>
        <button className="g5-button g5-button--primary" type="button" disabled={pending} onClick={() => void publish()}>{pending ? 'Publishing…' : 'Publish assignment'}</button>
      </div>
    </section>}
  </>
}
