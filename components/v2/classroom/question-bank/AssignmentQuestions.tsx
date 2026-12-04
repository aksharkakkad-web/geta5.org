'use client'

import { ArrowRight, Check, ChevronRight, Search, Undo2 } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { EditQuestion } from './EditQuestion'
import { QuestionContent, QuestionDialog } from './QuestionDialog'
import { WorksheetImport } from './WorksheetImport'
import {
  filterBank, fromBank, isInDraft, maxDraftQuestions, questionCopy, questionError, replaceQuestion, restoreRemoved,
  type BankQuestion, type DraftQuestion, type QuestionBody, type RemovedQuestion,
} from './model'

type OpenPanel =
  | { type: 'bank'; item: BankQuestion }
  | { type: 'draft' | 'edit'; slot: number }
  | { type: 'topics' | 'own' | 'write' | 'import' | 'student' | 'review' }

const pageSize = 5
const questionCount = (count: number) => `${count} ${count === 1 ? 'question' : 'questions'}`
const typeLabel = (question: QuestionBody) => question.kind === 'mcq' ? 'MCQ' : 'FRQ'

export function AssignmentQuestions({ bank, starterIds, initialTitle = '', courseName, className }: {
  bank: readonly BankQuestion[]
  starterIds: readonly string[]
  initialTitle?: string
  courseName: string
  className: string
}) {
  const [draft, setDraft] = useState<DraftQuestion[]>([])
  const [started, setStarted] = useState(false)
  const [showBank, setShowBank] = useState(false)
  const nextSlot = useRef(1)
  const [title, setTitle] = useState('')
  const [topic, setTopic] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [removed, setRemoved] = useState<RemovedQuestion | null>(null)
  const [replacing, setReplacing] = useState<number | null>(null)
  const [panel, setPanel] = useState<OpenPanel | null>(null)
  const [notice, setNotice] = useState('')
  const [published, setPublished] = useState(false)

  const search = useRef<HTMLInputElement>(null)
  const draftHeading = useRef<HTMLHeadingElement>(null)
  const undoButton = useRef<HTMLButtonElement>(null)
  const publishHeading = useRef<HTMLHeadingElement>(null)
  const container = useRef<HTMLDivElement>(null)
  const bankId = useId()
  const draftId = useId()
  const titleErrorId = useId()

  const replacedItem = draft.find(item => item.slot === replacing)
  const replaceIndex = replacedItem ? draft.indexOf(replacedItem) : -1
  const matches = filterBank(bank, topic, query, replacedItem?.question.kind)
    .filter(item => !isInDraft(draft, item))
  const topics = [...new Set(bank.map(item => item.topic))].sort()
  const starterQuestions = starterIds.flatMap(id => bank.find(item => item.id === id) ?? [])
  const starterTopics = [...new Set(starterQuestions.map(item => item.topic))].sort()
  const [selectedTopics, setSelectedTopics] = useState(starterTopics)
  const selectedQuestions = starterQuestions.filter(item => selectedTopics.includes(item.topic)).slice(0, maxDraftQuestions)
  const bankOpen = showBank || replacedItem !== undefined
  const visible = matches.slice(page * pageSize, (page + 1) * pageSize)
  const addable = replacedItem ? [] : matches.filter(item => !isInDraft(draft, item)).slice(0, maxDraftQuestions - draft.length)
  const activeIndex = panel && 'slot' in panel ? draft.findIndex(item => item.slot === panel.slot) : -1
  const activeItem = draft[activeIndex]
  const readyToReview = !!draft.length && !!title.trim() && draft.every(item => !questionError(item.question, true))
  const full = draft.length >= maxDraftQuestions

  useEffect(() => {
    if (removed) undoButton.current?.focus()
  }, [removed])

  function focusDraft(slot: number) {
    requestAnimationFrame(() => container.current?.querySelector<HTMLElement>(`[data-slot="${slot}"] button`)?.focus())
  }

  function close() { setPanel(null) }

  function beginDraft(questions: BankQuestion[]) {
    setDraft(questions.map(item => fromBank(item, nextSlot.current++)))
    setTitle(initialTitle)
    setStarted(true)
    close()
    requestAnimationFrame(() => draftHeading.current?.focus())
  }

  function addWrittenQuestion(question: QuestionBody) {
    if (full || questionError(question, true)) return
    const item: DraftQuestion = { slot: nextSlot.current++, question: questionCopy(question), origin: { type: 'teacher' }, edited: false }
    setDraft([...draft, item])
    setStarted(true)
    setNotice('Question added to the draft.')
    close()
    focusDraft(item.slot)
  }

  function startReplacement(item: DraftQuestion) {
    const topic = item.origin.type === 'bank' ? item.origin.item.topic : ''
    const eligible = bank.filter(question => question.kind === item.question.kind && !isInDraft(draft, question))
    setTopic(eligible.some(question => question.topic === topic) ? topic : '')
    setQuery('')
    setPage(0)
    setReplacing(item.slot)
    close()
    requestAnimationFrame(() => search.current?.focus())
  }

  function cancelReplacement() {
    setReplacing(null)
    setPage(0)
    if (replacing !== null) focusDraft(replacing)
  }

  function choose(item: BankQuestion) {
    if (isInDraft(draft, item) || (full && !replacedItem)) return
    close()
    if (removed?.item.origin.type === 'bank' && removed.item.origin.item.id === item.id) setRemoved(null)
    if (replacedItem) {
      setDraft(replaceQuestion(draft, replacedItem.slot, item))
      setReplacing(null)
      setPage(0)
      setNotice(`Replaced question ${replaceIndex + 1}.`)
      focusDraft(replacedItem.slot)
      return
    }
    setDraft([...draft, fromBank(item, nextSlot.current++)])
    setPage(0)
    setNotice(`Added ${item.label} to the draft.`)
    requestAnimationFrame(() => search.current?.focus())
  }

  function addMatchingQuestions() {
    if (addable.length === 0) return
    const additions = addable.map(item => fromBank(item, nextSlot.current++))
    const removedOrigin = removed?.item.origin
    if (removedOrigin?.type === 'bank' && addable.some(item => item.id === removedOrigin.item.id)) setRemoved(null)
    setDraft([...draft, ...additions])
    setPage(0)
    setNotice(`Added ${questionCount(additions.length)} to the draft.`)
    requestAnimationFrame(() => search.current?.focus())
  }

  function remove(item: DraftQuestion, index: number) {
    if (item.slot === replacing) cancelReplacement()
    setDraft(draft.filter(current => current.slot !== item.slot))
    setRemoved({ item, index })
    close()
    setNotice(`Removed question ${index + 1}.`)
  }

  function undo() {
    if (!removed) return
    const restored = restoreRemoved(draft, removed)
    if (restored === draft) return
    setDraft(restored)
    setPage(0)
    setRemoved(null)
    setNotice('Restored the removed question.')
    focusDraft(removed.item.slot)
  }

  function addWorksheet(title: string, questions: QuestionBody[]) {
    if (draft.length + questions.length > maxDraftQuestions || questions.some(question => questionError(question, true))) return
    const additions = questions.map((question, index): DraftQuestion => ({
      slot: nextSlot.current++,
      question: questionCopy(question),
      origin: { type: 'worksheet', title, number: index + 1 },
      edited: false,
    }))
    setDraft([...draft, ...additions])
    if (!started) setTitle(title.slice(0, 90))
    setStarted(true)
    setNotice(`Added ${questionCount(questions.length)} from ${title}.`)
    close()
    focusDraft(additions[0].slot)
  }

  return <div className="v2-question-builder" ref={container}>
    {published ? <section className="v2-panel v2-question-published">
      <span className="v2-question-published-mark"><Check size={24} aria-hidden="true" /></span>
      <h2 className="g5-heading" tabIndex={-1} ref={publishHeading}>Demo assignment published</h2>
      <p><strong>{title.trim()}</strong></p>
      <p>{className}, {questionCount(draft.length)}</p>
      <p className="g5-muted">Publish simulated locally. No students were notified.</p>
      <div className="v2-actions">
        <button className="g5-button" type="button" onClick={() => setPublished(false)}>Back to draft</button>
        <button className="g5-button g5-button--primary" type="button" onClick={() => setPanel({ type: 'student' })}>Student preview</button>
      </div>
    </section> : !started ? <section className="v2-panel v2-question-start">
      <p className="g5-muted">{className}, {courseName}</p>
      <h2>How do you want to start?</h2>
      <div className="v2-question-start-options">
        <button className="v2-question-start-option" type="button" aria-haspopup="dialog" onClick={() => setPanel({ type: 'topics' })}>
          <span><strong>Use GetA5 questions</strong><span>Choose topics and start with the full set.</span></span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        <button className="v2-question-start-option" type="button" aria-haspopup="dialog" onClick={() => setPanel({ type: 'own' })}>
          <span><strong>Add your own questions</strong><span>Write a question or start with a quiz or reading.</span></span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
    </section> : <>
      <div className="v2-question-settings v2-panel">
        <label className="g5-field">
          <span className="g5-label">Assignment title</span>
          <input className="g5-input" required maxLength={90} value={title} onChange={event => setTitle(event.target.value)}
            aria-invalid={!title.trim()} aria-describedby={title.trim() ? undefined : titleErrorId} />
          {!title.trim() && <span className="g5-help" id={titleErrorId}>Enter a title to review the assignment.</span>}
        </label>
        <div className="v2-question-class">
          <span className="g5-label">Class</span>
          <strong>{className}</strong>
          <p className="g5-caption g5-muted">{courseName}</p>
        </div>
      </div>
      <div className={`v2-question-columns${bankOpen ? ' v2-question-columns-open' : ''}`}>
        <section id={draftId} className="v2-panel v2-question-panel v2-question-draft" aria-labelledby={`${draftId}-heading`}>
          <header className="v2-question-panel-header">
            <div>
              <h2 id={`${draftId}-heading`} ref={draftHeading} tabIndex={-1}>Assignment draft</h2>
              <p className="g5-caption g5-muted">{questionCount(draft.length)}</p>
            </div>
            <button className="g5-button g5-button--quiet" type="button" disabled={full || !!replacedItem}
              aria-haspopup="dialog" onClick={() => setPanel({ type: 'own' })}>Add questions</button>
          </header>
          <div className="v2-question-draft-content" role="region" aria-label="Selected questions" tabIndex={0}>
            {removed && <div className="v2-question-undo">
              <span>Removed question {removed.index + 1}.</span>
              <button ref={undoButton} className="g5-button g5-button--quiet" type="button" disabled={full} onClick={undo}><Undo2 size={17} aria-hidden="true" /> Undo</button>
            </div>}
            <p className="v2-classroom-sr" role="status">{notice}</p>
            {!draft.length ? <p className="v2-question-empty g5-muted">Add GetA5 questions or add your own.</p>
              : <ol className="v2-question-draft-list">
                {draft.map((item, index) => {
                  const bankItem = item.origin.type === 'bank' ? item.origin.item : null
                  const origin = item.origin.type === 'bank' ? item.origin.item.topic
                    : item.origin.type === 'worksheet' ? item.origin.title : 'Your question'
                  const label = bankItem && !item.edited ? bankItem.label : item.question.prompt
                  return <li key={item.slot} data-slot={item.slot} data-replacing={item.slot === replacing}>
                    <button className="v2-question-draft-row" type="button" aria-haspopup="dialog"
                      onClick={() => setPanel({ type: 'draft', slot: item.slot })}>
                      <span className="v2-question-slot" aria-hidden="true">{index + 1}</span>
                      <span className="v2-question-row-text">
                        <strong>{label}</strong>
                        <span className="g5-caption g5-muted">{origin}{item.edited ? ' (edited)' : item.question.kind === 'frq' ? ' (written response)' : ''}</span>
                      </span>
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </li>
                })}
              </ol>}
          </div>
          <footer className="v2-question-draft-footer">
            <button className="g5-button g5-button--primary" type="button" disabled={!readyToReview}
              aria-haspopup="dialog" onClick={() => setPanel({ type: 'review' })}>Review assignment <ArrowRight size={17} aria-hidden="true" /></button>
          </footer>
        </section>
        {bankOpen && <section className="v2-panel v2-question-panel" aria-labelledby={bankId}>
          <header className="v2-question-panel-header">
            <div>
              <h2 id={bankId}>Question bank</h2>
            </div>
            {!replacedItem && <button className="g5-button g5-button--quiet" type="button" onClick={() => {
              setShowBank(false)
              draftHeading.current?.focus()
            }}>Close bank</button>}
          </header>

          <div className="v2-question-filters">
            {replacedItem && <div className="v2-question-replace">
              <div><strong>Replace question {replaceIndex + 1}</strong>
                <p className="g5-caption">Showing unused {typeLabel(replacedItem.question)} questions.</p>
              </div>
              <button className="g5-button g5-button--quiet" type="button" onClick={cancelReplacement}>Cancel</button>
            </div>}
            <div className="v2-question-filter-fields">
              <label className="v2-question-search">
                <span className="v2-classroom-sr">Search question bank</span>
                <Search size={17} aria-hidden="true" />
                <input className="g5-input" type="search" ref={search} placeholder="Search questions" value={query}
                  onChange={event => { setQuery(event.target.value); setPage(0) }} />
              </label>
              <label><span className="v2-classroom-sr">Filter by topic</span>
                <select className="g5-input" value={topic} onChange={event => { setTopic(event.target.value); setPage(0) }}>
                  <option value="">All topics</option>
                  {topics.map(topic => <option key={topic}>{topic}</option>)}
                </select>
              </label>
            </div>
          </div>

          {visible.length ? <ul className="v2-question-bank-list">
            {visible.map(item => <li key={item.id}>
              <button className="v2-question-bank-row" type="button" aria-haspopup="dialog" onClick={() => setPanel({ type: 'bank', item })}>
                <span className="v2-question-row-text">
                  <strong>{item.label}</strong>
                  <span className="g5-caption g5-muted">{item.topic}{isInDraft(draft, item) && ' (in draft)'}</span>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>)}
          </ul> : <p className="v2-question-empty g5-muted">{!topic && !query && !replacedItem
            ? 'All questions from the bank are in your draft.' : 'No questions match these filters.'}</p>}
          <footer className="v2-question-bank-footer">
            <span className="g5-caption g5-muted" role="status">{questionCount(matches.length)}{matches.length > pageSize && ` (showing ${page * pageSize + 1}–${page * pageSize + visible.length})`}</span>
            {addable.length > 1 && <button className="g5-button g5-button--quiet" type="button" onClick={addMatchingQuestions}>
              Add all {addable.length}
            </button>}
            {matches.length > pageSize && <div className="v2-question-pagination">
              <button className="g5-button" type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
              <button className="g5-button" type="button" disabled={(page + 1) * pageSize >= matches.length} onClick={() => setPage(page + 1)}>Next</button>
            </div>}
          </footer>
        </section>}
      </div>
    </>}

    {panel?.type === 'bank' && <QuestionDialog title={panel.item.label} subtitle={`${panel.item.topic} (${typeLabel(panel.item)})`} onClose={close} footer={<>
      <button className="g5-button g5-button--primary" type="button" disabled={isInDraft(draft, panel.item) || (full && !replacedItem)}
        onClick={() => choose(panel.item)}>{isInDraft(draft, panel.item) ? 'Already in draft' : replacedItem ? `Replace question ${replaceIndex + 1}` : 'Add to draft'}</button>
    </>}><QuestionContent question={panel.item} /></QuestionDialog>}
    {panel?.type === 'draft' && activeItem && <QuestionDialog title={`Draft question ${activeIndex + 1}`}
      subtitle={activeItem.edited ? 'Edited assignment copy' : typeLabel(activeItem.question)} onClose={close} footer={<>
        <button className="g5-button g5-button--quiet v2-question-remove" type="button" onClick={() => remove(activeItem, activeIndex)}>Remove</button>
        {bank.some(candidate => candidate.kind === activeItem.question.kind && !isInDraft(draft, candidate)) &&
          <button className="g5-button" type="button" onClick={() => startReplacement(activeItem)}>Replace</button>}
        <button className="g5-button" type="button" onClick={() => setPanel({ type: 'edit', slot: activeItem.slot })}>Edit copy</button>
      </>}><QuestionContent question={activeItem.question} /></QuestionDialog>}
    {panel?.type === 'edit' && activeItem && <EditQuestion edit={{ item: activeItem, number: activeIndex + 1 }} onClose={() => { close(); focusDraft(activeItem.slot) }}
      onSave={question => {
        setDraft(draft.map(item => item.slot === activeItem.slot ? { ...item, question, edited: true } : item))
        setNotice(`Saved an assignment-only copy of question ${activeIndex + 1}.`)
        close()
        focusDraft(activeItem.slot)
      }} />}
    {panel?.type === 'topics' && <QuestionDialog title="Choose topics" onClose={close} footer={
      <button className="g5-button g5-button--primary" type="button" disabled={!selectedQuestions.length}
        onClick={() => beginDraft(selectedQuestions)}>Use {questionCount(selectedQuestions.length)}</button>
    }>
      <fieldset className="v2-question-topic-options">
        <legend>Topics for {courseName}</legend>
        {starterTopics.map(topic => <label key={topic}>
          <input type="checkbox" checked={selectedTopics.includes(topic)} onChange={event => {
            setSelectedTopics(event.target.checked ? [...selectedTopics, topic] : selectedTopics.filter(selected => selected !== topic))
          }} />
          <span>{topic}</span>
          <span className="g5-caption g5-muted">{questionCount(starterQuestions.filter(item => item.topic === topic).length)}</span>
        </label>)}
      </fieldset>
    </QuestionDialog>}
    {panel?.type === 'own' && <QuestionDialog title={started ? 'Add questions' : 'Add your own questions'} onClose={close} footer={null}>
      <div className="v2-question-start-options">
        {started && <button className="v2-question-start-option" type="button" onClick={() => {
          setTopic('')
          setQuery('')
          setPage(0)
          setShowBank(true)
          close()
          requestAnimationFrame(() => search.current?.focus())
        }}>
          <span><strong>Use the question bank</strong><span>Choose more GetA5 questions for this assignment.</span></span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>}
        <button className="v2-question-start-option" type="button" onClick={() => setPanel({ type: 'write' })}>
          <span><strong>Write a question</strong><span>Enter a multiple-choice question or a written prompt.</span></span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        <button className="v2-question-start-option" type="button" onClick={() => setPanel({ type: 'import' })}>
          <span><strong>Use a quiz or reading</strong><span>Bring in existing questions or create new ones from a passage.</span></span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
    </QuestionDialog>}
    {panel?.type === 'write' && <EditQuestion onClose={() => setPanel({ type: 'own' })} onSave={addWrittenQuestion} />}
    {panel?.type === 'import' && <WorksheetImport remaining={maxDraftQuestions - draft.length} onClose={() => setPanel({ type: 'own' })} onImport={addWorksheet} />}
    {(panel?.type === 'student' || panel?.type === 'review') && <QuestionDialog
      key={panel.type}
      title={panel.type === 'student' ? 'Student preview' : 'Review assignment'}
      subtitle={`${className}, ${questionCount(draft.length)}`}
      onClose={() => panel.type === 'student' && !published ? setPanel({ type: 'review' }) : close()} footer={
        panel.type === 'review' && <button className="g5-button g5-button--primary" type="button" onClick={() => {
          setPublished(true)
          close()
          requestAnimationFrame(() => publishHeading.current?.focus())
        }}>Simulate publish</button>
      }>
      <div className="v2-question-row">
        <h3>{title.trim() || 'Untitled assignment'}</h3>
        {panel.type === 'review' && <button className="g5-button g5-button--quiet" type="button" onClick={() => setPanel({ type: 'student' })}>
          Student preview
        </button>}
      </div>
      {draft.map((item, index) => <section className="v2-question-preview-card" key={item.slot}>
        <h4>Question {index + 1} <span className="g5-caption g5-muted">({typeLabel(item.question)})</span></h4>
        <QuestionContent question={item.question} student={panel.type === 'student'} number={index + 1} />
      </section>)}
    </QuestionDialog>}
  </div>
}
