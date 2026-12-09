'use client'

import { v2Route } from '@/lib/v2/routes'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { classroomError, classroomRequest, courseName, localDate, localInputValue, toInstant } from '@/lib/v2/classroom-client'
import { classroomFormats, classroomFormatLimits, classroomLabels, dashboardStart, isWrittenQuestion, type AssignmentDraftQuestion, type ClassroomFormat, type ClassroomInventory, type ClassroomQuestion, type ClassPeriod, type Schedule } from '@/lib/v2/classroom-model'
import AssignmentQuestionEditor from './AssignmentQuestionEditor'
import ClassroomDocuments from './ClassroomDocuments'
import ClassroomPassage from './ClassroomPassage'
import ClassroomQuestionSource from './ClassroomQuestionSource'
import StimulusTable from '@/components/v2/study/StimulusTable'
import StimulusImage from '@/components/v2/study/StimulusImage'
import { V2Loading } from '@/components/v2/V2Loading'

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
  questionDraft?: AssignmentDraftQuestion[]
}
type Preview = { title: string; instructions: string; course: string; schedules: Schedule[]; questions: ClassroomQuestion[]; version: string }
type Review = { input: Request; data: Preview; publishKey: string }

function draftQuestions(review: Review): AssignmentDraftQuestion[] {
  return review.input.questionDraft ?? review.data.questions.map(({ id, version }) => ({ kind: 'bank', id, version }))
}

function sameMaterial(left: Request, right: Request) {
  return left.course === right.course && left.topics.length === right.topics.length && left.topics.every(topic => right.topics.includes(topic))
    && left.count === right.count && left.vocabCount === right.vocabCount && left.saqCount === right.saqCount
    && left.dbqCount === right.dbqCount && left.leqCount === right.leqCount
}

function initialSchedule(): ScheduleDraft {
  return {
    release: localInputValue(new Date()),
    due: localInputValue(new Date(Date.now() + 3 * 86_400_000)),
    dashboard: '',
  }
}

function countAvailable(topics: string[], inventory: ClassroomInventory | null) {
  const counts = { mcq: 0, vocab: 0, saq: 0, dbq: 0, leq: 0 }
  const sharedVocab = new Set<string>()
  for (const unit of inventory?.units ?? []) {
    for (const topic of unit.topics) {
      if (!topics.includes(topic.id)) continue
      for (const format of classroomFormats) counts[format] += topic.counts[format]
      for (const id of topic.sharedVocabIds ?? []) {
        if (sharedVocab.has(id)) counts.vocab -= 1
        sharedVocab.add(id)
      }
    }
  }
  return counts
}

export default function AssignmentBuilder({ classes, periodId }: { classes: ClassPeriod[]; periodId?: string }) {
  const selectedPeriod = classes.find(period => period.id === periodId)
  const classPath = '/v2/classroom?teacher=1'
  const backHref = v2Route(classPath + (selectedPeriod ? '&period=' + encodeURIComponent(selectedPeriod.id) : ''))
  const [course, setCourse] = useState(selectedPeriod?.course ?? classes[0]?.course ?? 'world')
  const [title, setTitle] = useState('')
  const [instructions, setInstructions] = useState('')
  const [topics, setTopics] = useState<string[]>([])
  const [inventory, setInventory] = useState<ClassroomInventory | null>(null)
  const [inventoryError, setInventoryError] = useState('')
  const [counts, setCounts] = useState<Record<ClassroomFormat, string>>({ mcq: '0', vocab: '0', saq: '0', dbq: '0', leq: '0' })
  const [schedules, setSchedules] = useState<Record<string, ScheduleDraft>>(() =>
    selectedPeriod ? { [selectedPeriod.id]: initialSchedule() } : {})
  const [review, setReview] = useState<Review | null>(null)
  const [editingSetup, setEditingSetup] = useState(true)
  const [editor, setEditor] = useState<{ index: number | null } | null>(null)
  const [pending, setPending] = useState<'setup' | 'questions' | 'publish' | null>(null)
  const [error, setError] = useState('')
  const questionsHeading = useRef<HTMLHeadingElement>(null)
  const materialId = useId()
  const periods = classes.filter(period => period.course === course)
  const courses = Array.from(new Set(classes.map(period => period.course)))
  const available = (inventory?.units.flatMap(unit => unit.topics) || []).filter(topic => topics.includes(topic.id))
  const availableCounts = countAvailable(topics, inventory)
  const visibleReview = editingSetup ? null : review
  const editingIndex = editor?.index
  const questionBeingEdited = visibleReview && editingIndex != null ? visibleReview.data.questions[editingIndex] : undefined

  useEffect(() => {
    let ignore = false
    classroomRequest<ClassroomInventory>(`?view=catalog&course=${encodeURIComponent(course)}`)
      .then(result => { if (!ignore) setInventory(result) })
      .catch(cause => { if (!ignore) setInventoryError(classroomError(cause)) })
    return () => { ignore = true }
  }, [course])

  function selectTopics(ids: string[], selected: boolean) {
    const next = selected ? [...new Set([...topics, ...ids])] : topics.filter(id => !ids.includes(id))
    setTopics(next)
    const nextCounts = countAvailable(next, inventory)
    setCounts(current => {
      const updated = { ...current }
      for (const format of classroomFormats) {
        if (Number(current[format]) > nextCounts[format]) updated[format] = String(nextCounts[format])
      }
      return updated
    })
  }

  async function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setError('')
    setPending('setup')
    try {
      const input: Request = {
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
      if (review?.input.questionDraft && sameMaterial(review.input, input)) {
        input.questionDraft = review.input.questionDraft
      } else if (!input.count && !input.vocabCount && !input.saqCount && !input.dbqCount && !input.leqCount) {
        input.questionDraft = []
      }
      const data = await classroomRequest<Preview>('', { action: 'preview', ...input })
      setReview({ input, data, publishKey: crypto.randomUUID() })
      setEditingSetup(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : classroomError(cause))
    } finally {
      setPending(null)
    }
  }

  async function updateQuestions(questionDraft: AssignmentDraftQuestion[], removed = false) {
    if (!review || pending) return
    const input = { ...review.input, questionDraft }
    setPending('questions')
    setError('')
    try {
      const data = await classroomRequest<Preview>('', { action: 'preview', ...input })
      setReview({ input, data, publishKey: crypto.randomUUID() })
      setEditor(null)
      if (removed) questionsHeading.current?.focus({ preventScroll: true })
    } catch (cause) {
      setError(classroomError(cause))
    } finally {
      setPending(null)
    }
  }

  function openEditor(index: number | null) {
    setError('')
    setEditor({ index })
  }

  async function publish() {
    if (!review?.data.questions.length || pending) return
    setPending('publish')
    setError('')
    try {
      await classroomRequest('', { action: 'publish', ...review.input, version: review.data.version, publishKey: review.publishKey })
      const publishedPeriod = review.input.schedules.find(schedule => schedule.classId === selectedPeriod?.id) ?? review.input.schedules[0]
      window.location.assign(v2Route(classPath + '&published=1' + (publishedPeriod ? '&period=' + encodeURIComponent(publishedPeriod.classId) : '')))
    } catch (cause) {
      setError(classroomError(cause))
    } finally {
      setPending(null)
    }
  }

  return <>
    <div className="v2-classroom-heading">
      <div>
        <a className="g5-link" href={backHref}>{selectedPeriod ? 'Back to class' : 'My classes'}</a>
        <h1>{visibleReview ? 'Review assignment' : 'New assignment'}</h1>
      </div>
    </div>
    {error && !editor && <p role="alert" className="v2-classroom-alert">{error}</p>}
    {!classes.length && <p className="v2-panel">Create a period before making an assignment.</p>}
    {!!classes.length && editingSetup && <form onSubmit={preview} className="v2-panel v2-classroom-form">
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
          {!inventory && !inventoryError && <V2Loading layout="rows" message="Loading available material…" />}
          {inventory && !inventory.units.length && <p className="g5-muted">There are no assignable questions for this course yet.</p>}
          {!!inventory?.units.length && <p className="g5-caption g5-muted v2-classroom-material-help">Check a unit to select it all, or open it to choose topics.</p>}
          {inventory?.units.map(unit => {
            const ids = unit.topics.map(topic => topic.id)
            const selected = ids.filter(id => topics.includes(id)).length
            const unitId = materialId + '-unit-' + unit.id
            const title = `Unit ${unit.id}: ${unit.title}`
            return <div className="v2-classroom-material-unit" key={unit.id}>
              <label className="sr-only" htmlFor={unitId}>{title}</label>
              <input id={unitId} type="checkbox" checked={selected === ids.length}
                ref={input => { if (input) input.indeterminate = selected > 0 && selected < ids.length }}
                onChange={event => selectTopics(ids, event.target.checked)} />
              <details>
                <summary>{title}</summary>
                {unit.topics.map(topic => <label key={topic.id} className="v2-classroom-check v2-classroom-subunit">
                  <input type="checkbox" checked={topics.includes(topic.id)} onChange={event => selectTopics([topic.id], event.target.checked)} />
                  {' '}{topic.id.endsWith('.0') ? topic.title : topic.id + ' ' + topic.title}
                </label>)}
              </details>
            </div>
          })}
        </fieldset>
        <fieldset>
          <legend>Workload</legend>
          {!topics.length ? <p className="g5-muted" role="status">Select a unit or topic under Material to see what you can assign.</p> : <>
            <p className="g5-muted">Choose how many questions to assign. Leave the counts at zero to add your own on the review screen.</p>
            {review?.input.questionDraft?.length ? <p className="g5-muted">Changing the material or workload starts a new question list.</p> : null}
            <div className="v2-classroom-fields">
              {classroomFormats.filter(format => availableCounts[format] > 0).map(format => {
                const limit = Math.min(classroomFormatLimits[format], availableCounts[format])
                return <label key={format}>{classroomLabels[format]}
                  <input className="g5-input" type="number" min={0} max={limit} required
                    value={counts[format]} onChange={event => setCounts(current => ({ ...current, [format]: event.target.value }))} />
                  <small className="g5-muted">{availableCounts[format]} available{limit < availableCounts[format] && ` · up to ${limit} per assignment`}</small>
                </label>
              })}
            </div>
          </>}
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
        <button className="g5-button g5-button--primary" type="submit" disabled={!!pending || !topics.length}>{pending ? 'Loading preview…' : 'Review assignment'}</button>
      </div>
    </form>}
    {visibleReview && <section className="v2-panel v2-classroom-form">
      <div><h2>{visibleReview.data.title}</h2><p className="g5-muted">{courseName(visibleReview.data.course)}</p></div>
      {visibleReview.data.instructions && <p>{visibleReview.data.instructions}</p>}
      <section className="v2-classroom-list" aria-label="Period schedules">
        {visibleReview.data.schedules.map(schedule => <div className="v2-classroom-row" key={schedule.classId}>
          <strong>{classes.find(period => period.id === schedule.classId)?.name}</strong>
          <div><span>Visible {localDate(schedule.releaseAt)}</span><br /><span>Due {localDate(schedule.dueAt)}</span>{schedule.dashboardFrom && <><br /><span>Show in To do from {localDate(new Date(dashboardStart(schedule)).toISOString())}</span></>}</div>
        </div>)}
      </section>
      <div className="v2-classroom-row">
        <h3 ref={questionsHeading} tabIndex={-1}>{visibleReview.data.questions.length} {visibleReview.data.questions.length === 1 ? 'question' : 'questions'}</h3>
        <button className="g5-button" type="button" disabled={!!pending || visibleReview.data.questions.length >= 100}
          onClick={() => openEditor(null)}>Add question</button>
      </div>
      {pending === 'questions' && !editor && <p role="status">Updating questions…</p>}
      {!visibleReview.data.questions.length && <p className="g5-muted">Add at least one question to publish the assignment.</p>}
      <div className="v2-classroom-list">
        {visibleReview.data.questions.map((question, index) => <details key={question.id} className="v2-classroom-detail">
          <summary>Question {index + 1} · {question.prompt}</summary>
          {'stimulusImage' in question && question.stimulusImage
            && <div className="v2-classroom-stimulus"><StimulusImage image={question.stimulusImage} /></div>}
          {'stimulusTable' in question && question.stimulusTable
            ? <div className="v2-classroom-stimulus"><StimulusTable table={question.stimulusTable} /></div>
            : isWrittenQuestion(question) && question.passage
              ? <div className="v2-classroom-stimulus"><ClassroomPassage passage={question.passage} /></div>
              : 'stimulus' in question && question.stimulus && <p className="v2-classroom-stimulus">{question.stimulus}</p>}
          {isWrittenQuestion(question)
            ? <><ClassroomQuestionSource source={question.source} /><ClassroomDocuments documents={question.documents} />
              {(question.activity === 'saq' || question.parts.length !== 1 || question.parts[0].prompt !== question.prompt)
                && <ol>{question.parts.map(part => <li key={part.id}>{part.prompt}</li>)}</ol>}</>
            : question.activity === 'vocab'
              ? <p>Expected term: {question.correctTerm}</p>
              : <ul>{question.choices.map(option => <li key={option.id}>{option.id}. {option.text}{option.id === question.correctChoiceId && ' (correct answer)'}</li>)}</ul>}
          <div className="v2-actions">
            <button className="g5-button" type="button" disabled={!!pending} aria-label={`Edit question ${index + 1}`} onClick={() => openEditor(index)}>Edit</button>
            <button className="g5-button g5-button--quiet" type="button" disabled={!!pending} aria-label={`Remove question ${index + 1}`}
              onClick={() => void updateQuestions(draftQuestions(visibleReview).filter((_, itemIndex) => itemIndex !== index), true)}>Remove</button>
          </div>
        </details>)}
      </div>
      <div className="v2-actions">
        <button className="g5-button" type="button" disabled={!!pending} onClick={() => { setEditingSetup(true); setError('') }}>Edit assignment details</button>
        <button className="g5-button g5-button--primary" type="button" disabled={!!pending || !visibleReview.data.questions.length}
          onClick={() => void publish()}>{pending === 'publish' ? 'Publishing…' : 'Publish assignment'}</button>
      </div>
      {editor && <AssignmentQuestionEditor topics={available} pending={pending === 'questions'} error={error}
        editing={questionBeingEdited && editingIndex != null ? {
          index: editingIndex, question: questionBeingEdited, draft: draftQuestions(visibleReview)[editingIndex],
        } : undefined}
        onClose={() => { setEditor(null); setError('') }} onSave={draft => {
          const current = draftQuestions(visibleReview)
          void updateQuestions(editingIndex == null ? [...current, draft] : current.map((item, index) => index === editingIndex ? draft : item))
        }} />}
    </section>}
  </>
}
