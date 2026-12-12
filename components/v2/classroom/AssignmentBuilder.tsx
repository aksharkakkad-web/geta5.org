'use client'

import { v2Route } from '@/lib/v2/routes'
import Link from 'next/link'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { classroomError, classroomRequest, courseName, localDate, localInputValue, toInstant } from '@/lib/v2/classroom-client'
import { classroomFormats, classroomFormatLimits, classroomLabels, isWrittenQuestion, type AssignmentDraftQuestion, type ClassroomFormat, type ClassroomInventory, type ClassroomQuestion, type ClassPeriod, type Schedule } from '@/lib/v2/classroom-model'
import AssignmentQuestionEditor from './AssignmentQuestionEditor'
import { ChevronRight } from 'lucide-react'
import { ClassroomMathText } from './ClassroomMath'
import AssignmentQuestionPreview, { assignmentQuestionLabel } from './AssignmentQuestionPreview'
import { QuestionDialog } from './question-bank/QuestionDialog'
import { WorksheetImport, type WorksheetSource } from './question-bank/WorksheetImport'
import { choiceLetters, maxDraftQuestions } from './question-bank/model'
import { V2Loading } from '@/components/v2/V2Loading'
import { V2UnitPickerRow } from '@/components/v2/V2UnitPickerRow'

type ScheduleDraft = { release: string; due: string }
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
  calcPracticeCount: number
  calcFormulaCount: number
  calcFrqCount: number
  schedules: Schedule[]
  questionDraft?: AssignmentDraftQuestion[]
}
type Preview = { title: string; instructions: string; course: string; schedules: Schedule[]; questions: ClassroomQuestion[]; version: string }
type ReviewPanel = 'add' | 'student' | WorksheetSource | number

type Review = { input: Request; data: Preview; publishKey: string }

function draftQuestions(review: Review): AssignmentDraftQuestion[] {
  return review.input.questionDraft ?? review.data.questions.map(({ id, version }) => ({ kind: 'bank', id, version }))
}

function sameMaterial(left: Request, right: Request) {
  return left.course === right.course && left.topics.length === right.topics.length && left.topics.every(topic => right.topics.includes(topic))
    && left.count === right.count && left.vocabCount === right.vocabCount && left.saqCount === right.saqCount
    && left.dbqCount === right.dbqCount && left.leqCount === right.leqCount
    && left.calcPracticeCount === right.calcPracticeCount && left.calcFormulaCount === right.calcFormulaCount
    && left.calcFrqCount === right.calcFrqCount
}

function initialSchedule(): ScheduleDraft {
  const release = new Date()
  const due = new Date(release)
  due.setDate(due.getDate() + 3)
  due.setHours(23, 59, 0, 0)
  return {
    release: localInputValue(release),
    due: localInputValue(due),
  }
}

function countAvailable(topics: string[], inventory: ClassroomInventory | null) {
  const counts = { mcq: 0, vocab: 0, saq: 0, dbq: 0, leq: 0, calcPractice: 0, calcFormula: 0, calcFrq: 0 }
  const sharedWriting = new Set<string>()
  const sharedVocab = new Set<string>()
  for (const unit of inventory?.units ?? []) {
    for (const topic of unit.topics) {
      if (!topics.includes(topic.id)) continue
      for (const format of classroomFormats) counts[format] += topic.counts[format] ?? 0
      for (const id of topic.sharedWritingIds ?? []) {
        if (sharedWriting.has(id)) counts.calcFrq -= 1
        sharedWriting.add(id)
      }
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
  const [openUnits, setOpenUnits] = useState<Record<number, boolean>>({})
  const [inventory, setInventory] = useState<ClassroomInventory | null>(null)
  const [inventoryError, setInventoryError] = useState('')
  const [counts, setCounts] = useState<Record<ClassroomFormat, string>>({ mcq: '0', vocab: '0', saq: '0', dbq: '0', leq: '0', calcPractice: '0', calcFormula: '0', calcFrq: '0' })
  const [schedules, setSchedules] = useState<Record<string, ScheduleDraft>>(() =>
    selectedPeriod ? { [selectedPeriod.id]: initialSchedule() } : {})
  const [review, setReview] = useState<Review | null>(null)
  const [editingSetup, setEditingSetup] = useState(true)
  const [panel, setPanel] = useState<ReviewPanel | null>(null)
  const [importTopic, setImportTopic] = useState('')
  const [editor, setEditor] = useState<{ index: number | null } | null>(null)
  const [pending, setPending] = useState<'setup' | 'questions' | 'publish' | null>(null)
  const [error, setError] = useState('')
  const questionsHeading = useRef<HTMLHeadingElement>(null)
  const stageHeading = useRef<HTMLHeadingElement>(null)
  const previousEditingSetup = useRef(editingSetup)
  const periods = classes.filter(period => period.course === course)
  const courses = Array.from(new Set(classes.map(period => period.course)))
  const available = (inventory?.units.flatMap(unit => unit.topics) || []).filter(topic => topics.includes(topic.id))
  const availableCounts = countAvailable(topics, inventory)
  const visibleReview = editingSetup ? null : review
  const editingIndex = editor?.index
  const viewedQuestion = typeof panel === 'number' ? visibleReview?.data.questions[panel] : undefined
  const importedTopic = available.some(topic => topic.id === importTopic) ? importTopic : available[0]?.id
  const questionBeingEdited = visibleReview && editingIndex != null ? visibleReview.data.questions[editingIndex] : undefined

  useLayoutEffect(() => {
    if (previousEditingSetup.current === editingSetup) return
    previousEditingSetup.current = editingSetup
    stageHeading.current?.focus({ preventScroll: true })
    stageHeading.current?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' })
  }, [editingSetup])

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
        calcPracticeCount: Number(counts.calcPractice),
        calcFormulaCount: Number(counts.calcFormula),
        calcFrqCount: Number(counts.calcFrq),
        schedules: Object.entries(schedules).map(([classId, dates]) => ({
          classId, releaseAt: toInstant(dates.release), dueAt: toInstant(dates.due),
        })),
      }
      if (!input.schedules.length || !input.topics.length) {
        setError('Select the material and at least one class period.')
        return
      }
      if (review?.input.questionDraft && sameMaterial(review.input, input)) {
        input.questionDraft = review.input.questionDraft
      } else if (!classroomFormats.some(format => Number(counts[format]))) {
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
      setPanel(null)
      if (removed) questionsHeading.current?.focus({ preventScroll: true })
    } catch (cause) {
      setError(classroomError(cause))
    } finally {
      setPending(null)
    }
  }

  function openEditor(index: number | null) {
    setError('')
    setPanel(null)
    setEditor({ index })
  }

  function removeQuestion(index: number) {
    if (visibleReview) void updateQuestions(draftQuestions(visibleReview).filter((_, itemIndex) => itemIndex !== index), true)
  }

  function openPanel(next: ReviewPanel | null) {
    setPanel(next)
    setError('')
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

  return <div key={visibleReview ? 'review' : 'setup'} className="v2-teacher-builder-screen"
    data-teacher-motion={visibleReview || !review ? 'forward' : 'back'}>
    <div className="v2-classroom-heading">
      <div>
        <Link className="g5-link" href={backHref}>{selectedPeriod ? 'Back to class' : 'My classes'}</Link>
        <h1 ref={stageHeading} tabIndex={-1}>{visibleReview ? 'Review assignment' : 'New assignment'}</h1>
      </div>
    </div>
    {error && !editor && panel !== 'worksheet' && panel !== 'passage' && <p role="alert" className="v2-classroom-alert">{error}</p>}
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
            setOpenUnits({})
            setCounts({ mcq: '0', vocab: '0', saq: '0', dbq: '0', leq: '0', calcPractice: '0', calcFormula: '0', calcFrq: '0' })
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
          {!!inventory?.units.length && <div className="v2-classroom-material-picker">
            <div className="v2-section-title v2-units-header">
              <p className="g5-caption g5-muted">Select a unit or individual topics.</p>
              <button className="g5-button g5-button--quiet" type="button" disabled={!topics.length}
                onClick={() => selectTopics(topics, false)}>Clear</button>
            </div>
            {inventory.units.map((unit, index) => <V2UnitPickerRow key={unit.id}
              unit={{ ...unit, topics: unit.topics.map(topic => ({ ...topic, hideCode: topic.id.endsWith('.0') })) }}
              selected={topics} onToggle={selectTopics} open={openUnits[unit.id] ?? index === 0}
              onOpenChange={open => setOpenUnits(current => ({ ...current, [unit.id]: open }))} />)}
          </div>}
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
            </div>}
          </div>
        })}
      </fieldset>
      <div className="v2-actions">
        <button className="g5-button g5-button--primary" type="submit" disabled={!!pending || !topics.length}>{pending ? 'Loading preview…' : 'Review assignment'}</button>
      </div>
    </form>}
    {visibleReview && <>
      <header className="v2-assignment-review-title">
        <p className="g5-caption g5-muted">{courseName(visibleReview.data.course)}</p>
        <h2>{visibleReview.data.title}</h2>
        {visibleReview.data.instructions && <p>{visibleReview.data.instructions}</p>}
      </header>
      <div className="v2-assignment-review">
        <section className="v2-panel v2-question-panel" aria-labelledby="assignment-questions">
          <header className="v2-question-panel-header">
            <div>
              <h3 id="assignment-questions" ref={questionsHeading} tabIndex={-1}>Questions</h3>
              <p className="g5-caption g5-muted">{visibleReview.data.questions.length} {visibleReview.data.questions.length === 1 ? 'question' : 'questions'}</p>
            </div>
            <button className="g5-button" type="button" aria-haspopup="dialog" disabled={!!pending || visibleReview.data.questions.length >= maxDraftQuestions}
              onClick={() => openPanel('add')}>Add questions</button>
          </header>
          {pending === 'questions' && panel === null && !editor && <p className="v2-assignment-empty" role="status">Updating questions…</p>}
          {!visibleReview.data.questions.length && <p className="v2-assignment-empty g5-muted">Add at least one question to publish the assignment.</p>}
          <ol className="v2-assignment-rows">
            {visibleReview.data.questions.map((question, index) => <li key={question.id}>
              <button className="v2-assignment-view" type="button" disabled={!!pending} aria-haspopup="dialog" aria-label={`View question ${index + 1}: ${question.prompt}`}
                onClick={() => openPanel(index)}>
                <span className="v2-assignment-number" aria-hidden="true">{index + 1}</span>
                <span><strong><ClassroomMathText text={question.prompt} calc={course === 'calc-ab'} /></strong><span className="g5-caption g5-muted">{assignmentQuestionLabel(question, course === 'calc-ab')}</span></span>
                <span className="v2-assignment-view-label" aria-hidden="true">View</span>
              </button>
              <button className="g5-button g5-button--quiet v2-assignment-remove" type="button" disabled={!!pending}
                aria-label={`Remove question ${index + 1}`} onClick={() => removeQuestion(index)}>Remove</button>
            </li>)}
          </ol>
        </section>
        <aside className="v2-panel v2-assignment-details" aria-label="Assignment details">
          <header>
            <h3>Assignment details</h3>
            <button className="g5-button g5-button--quiet" type="button" aria-label="Edit assignment details"
              disabled={!!pending} onClick={() => { setEditingSetup(true); setError('') }}>Edit</button>
          </header>
          {visibleReview.data.schedules.map(schedule => <dl key={schedule.classId}>
            <div><dt>Class</dt><dd>{classes.find(period => period.id === schedule.classId)?.name}</dd></div>
            <div><dt>Opens</dt><dd>{localDate(schedule.releaseAt)}</dd></div>
            <div><dt>Due</dt><dd>{localDate(schedule.dueAt)}</dd></div>
          </dl>)}
          <div className="v2-assignment-publish">
            <button className="g5-button g5-button--primary" type="button" disabled={!!pending || !visibleReview.data.questions.length}
              onClick={() => void publish()}>{pending === 'publish' ? 'Publishing…' : 'Publish assignment'}</button>
            <button className="g5-button g5-button--quiet" type="button" disabled={!!pending || !visibleReview.data.questions.length}
              aria-haspopup="dialog" onClick={() => openPanel('student')}>Preview as student</button>
          </div>
        </aside>
      </div>
      {panel === 'add' && <QuestionDialog key="add" title="Add questions" onClose={() => openPanel(null)} footer={null}>
        <div className="v2-question-start-options">
          <button className="v2-question-start-option" type="button" onClick={() => openPanel('passage')}>
            <span><strong>Generate from a passage</strong><span>Create new questions from a reading you provide.</span></span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
          <button className="v2-question-start-option" type="button" onClick={() => openPanel('worksheet')}>
            <span><strong>Import your own questions</strong><span>Bring in questions from an existing quiz or worksheet.</span></span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </QuestionDialog>}
      {(panel === 'worksheet' || panel === 'passage') && <WorksheetImport key={panel} initialSource={panel}
        course={courseName(visibleReview.data.course)} remaining={maxDraftQuestions - visibleReview.data.questions.length}
        pending={pending === 'questions'} importError={error} onClose={() => openPanel('add')} onWrite={() => openEditor(null)}
        reviewFields={available.length > 1 && <label className="g5-field">
          <span className="g5-label">Topic for these questions</span>
          <select className="g5-input" value={importedTopic} disabled={!!pending} onChange={event => setImportTopic(event.target.value)}>
            {available.map(topic => <option value={topic.id} key={topic.id}>{topic.id} {topic.title}</option>)}
          </select>
        </label>}
        onImport={(_, items) => {
          if (!importedTopic) { setError('Select an assignment topic to attach these questions to.'); return }
          const imported: AssignmentDraftQuestion[] = items.map(item => ({
            kind: 'custom', id: crypto.randomUUID(), topic: importedTopic, prompt: item.prompt, stimulus: item.stimulus ?? undefined,
            ...(item.kind === 'mcq' ? { choices: [...item.choices], correctIndex: item.answer ? choiceLetters.indexOf(item.answer) : -1 } : {}),
          }))
          void updateQuestions([...draftQuestions(visibleReview), ...imported])
        }} />}
      {typeof panel === 'number' && viewedQuestion && <QuestionDialog key={viewedQuestion.id}
        title={`Question ${panel + 1} of ${visibleReview.data.questions.length}`} subtitle={assignmentQuestionLabel(viewedQuestion, course === 'calc-ab')}
        onClose={() => openPanel(null)} footer={
          <button className="g5-button" type="button" aria-label={`Edit question ${panel + 1}`} onClick={() => openEditor(panel)}>Edit question</button>
        }>
        <AssignmentQuestionPreview calc={course === 'calc-ab'} question={viewedQuestion} />
      </QuestionDialog>}
      {panel === 'student' && <QuestionDialog key="student" title="Student preview" subtitle={visibleReview.data.title}
        onClose={() => openPanel(null)} footer={<button className="g5-button" type="button" onClick={() => openPanel(null)}>Back to review</button>}>
        {visibleReview.data.questions.map((question, index) => <section className="v2-question-preview-card" key={question.id}>
          <h3 className="g5-caption g5-muted">Question {index + 1}</h3>
          <AssignmentQuestionPreview calc={course === 'calc-ab'} question={question} student />
        </section>)}
      </QuestionDialog>}
      {editor && <AssignmentQuestionEditor topics={available} pending={pending === 'questions'} error={error}
        editing={questionBeingEdited && editingIndex != null ? {
          index: editingIndex, question: questionBeingEdited, draft: draftQuestions(visibleReview)[editingIndex],
        } : undefined}
        onClose={() => { setEditor(null); setError('') }} onSave={draft => {
          const current = draftQuestions(visibleReview)
          void updateQuestions(editingIndex == null ? [...current, draft] : current.map((item, index) => index === editingIndex ? draft : item))
        }} />}
    </>}
  </div>
}
