'use client'

import { Fragment, useEffect, useRef, useState } from 'react'
import { Clipboard, FileText } from 'lucide-react'
import { useStudyDraft, useV2 } from '@/components/v2/V2Provider'
import { refreshStudyTopicProgress, supportsStudyTopicProgress } from '@/components/v2/useStudyTopicProgress'
import { openV2Dialog, V2ConfirmedMark } from '@/components/v2/V2Interaction'
import { writtenCriterionDetails, writtenGradingPrompt, type WrittenContent } from '@/lib/v2/study-types'
import { SourcePassage, SourceReferences, SourceTable } from './PassageParts'
import StimulusImage from './StimulusImage'
import { asset, playStudySound, StudyCompletion, StudyStatus, StudyLoading, type StudyWorkspaceProps } from './StudyShared'

type Activity = 'saq' | 'dbq' | 'leq'
type Timer = { mode: 'timed' | 'untimed'; deadline: number | null; seconds: number }
type Score = { points: number; source: 'Self-check' | 'Student-reported AI score' }
type Draft = {
  sessionId: string | null
  attemptId: string | null
  part: number
  document: number
  responses: Record<string, string>
  stage: 'write' | 'review' | 'done'
  timer: Timer | null
  score: Score | null
  criteriaChecked: string[]
}
const initial: Draft = {
  sessionId: null, attemptId: null, part: 0, document: 0, responses: {}, stage: 'write', timer: null, score: null, criteriaChecked: [],
}
const limits = { saq: 13 * 60, dbq: 60 * 60, leq: 40 * 60 }

function remaining(timer: Timer, now: number) {
  return timer.deadline === null ? timer.seconds : Math.max(0, Math.ceil((timer.deadline - now) / 1000))
}

export function WrittenStudy({ activity, course, topics, activities, version, content }: StudyWorkspaceProps & { activity: Activity; content: WrittenContent }) {
  const { submitAttempt } = useV2()
  const { draft, setDraft, ready, saveError } = useStudyDraft({ activity, course, topics, version }, initial)
  const [now, setNow] = useState(() => Date.now())
  const [timed, setTimed] = useState(true)
  const [pane, setPane] = useState<'source' | 'response'>('response')
  const [detail, setDetail] = useState<'prompt' | 'response' | 'score'>('prompt')
  const [scoreInput, setScoreInput] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [pending, setPending] = useState(false)
  const [revealResults, setRevealResults] = useState(false)
  const submitting = useRef(false)
  const timingDialog = useRef<HTMLDialogElement>(null)
  const zoomDialog = useRef<HTMLDialogElement>(null)
  const detailDialog = useRef<HTMLDialogElement>(null)
  const documentScroll = useRef<HTMLDivElement>(null)
  const documentPositions = useRef(new Map<string | number, number>())
  const [documentSwitched, setDocumentSwitched] = useState(false)
  const withSource = activity !== 'leq'
  const isSaq = activity === 'saq'
  const isDbq = activity === 'dbq'
  const { id, parts, criteria, label, passage, questionUrl, rubricUrl } = content
  const documents = content.documents ?? []
  const documentEntry = documents[draft.document] ?? documents[0]
  const documentImageAlt = (course === 'apush' && documentEntry?.content) ||
    'Primary source image for document ' + documentEntry?.number
  const partIndex = Math.min(Math.max(0, draft.part), parts.length - 1)
  const part = parts[partIndex]
  const field = part.letter
  const prompt = part.prompt
  const essayParagraphs = course === 'apush' && activity === 'leq'
    ? prompt.trim().split(/\r?\n(?:[ \t]*\r?\n)+/)
    : []
  const response = draft.responses[field] ?? ''
  const answered = parts.filter(({ letter }) => draft.responses[letter]?.trim()).length
  const max = criteria.reduce((total, criterion) => total + criterion.max, 0)
  const timer = draft.timer
  const secondsLeft = timer?.mode === 'timed' ? remaining(timer, now) : null
  const gradingPrompt = writtenGradingPrompt(activity, content, draft.responses, course === 'apush' ? 'AP U.S. History' : undefined)
  const rubricNotes = content.rubric?.notes ?? []

  useEffect(() => {
    if (ready && draft.stage === 'write' && !timer && !timingDialog.current?.open) timingDialog.current?.showModal()
  }, [ready, draft.stage, timer])

  useEffect(() => {
    if (!timer?.deadline || draft.stage !== 'write') return
    const interval = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(interval)
  }, [timer?.deadline, draft.stage])

  // DBQ: each document keeps its own reading position; only the source pane changes.
  const documentNumber = documentEntry?.number
  useEffect(() => {
    const node = documentScroll.current
    if (node && documentNumber !== undefined) node.scrollTop = documentPositions.current.get(documentNumber) ?? 0
  }, [documentNumber, ready, draft.stage])

  useEffect(() => {
    if (secondsLeft !== 0 || !timer?.deadline) return
    setDraft((previous) => previous.timer?.deadline
      ? { ...previous, timer: { mode: 'timed', deadline: null, seconds: 0 } }
      : previous)
  }, [secondsLeft, timer?.deadline, setDraft])

  function start() {
    const timestamp = Date.now()
    setNow(timestamp)
    setDraft((previous) => ({
      ...previous,
      timer: timed
        ? { mode: 'timed', deadline: timestamp + limits[activity] * 1000, seconds: limits[activity] }
        : { mode: 'untimed', deadline: null, seconds: 0 },
    }))
    timingDialog.current?.close()
  }

  function pauseOrResume() {
    if (!timer || timer.mode !== 'timed' || secondsLeft === 0) return
    const timestamp = Date.now()
    setNow(timestamp)
    const next = timer.deadline === null
      ? { ...timer, deadline: timestamp + timer.seconds * 1000 }
      : { ...timer, deadline: null, seconds: remaining(timer, timestamp) }
    setDraft((previous) => ({ ...previous, timer: next }))
  }

  function reviewResponse() {
    if (isSaq && partIndex < parts.length - 1) {
      setDraft((previous) => ({ ...previous, part: partIndex + 1 }))
      return
    }
    if (answered !== parts.length) {
      setError('Write a response for each required part before checking.')
      return
    }
    setError(null)
    setDraft((previous) => ({
      ...previous,
      stage: 'review',
      timer: previous.timer ? { ...previous.timer, seconds: remaining(previous.timer, Date.now()), deadline: null } : null,
    }))
    playStudySound('check')
  }

  async function copyPrompt() {
    setError(null)
    try {
      await navigator.clipboard.writeText(gradingPrompt)
      setCopied(true)
    } catch {
      setCopied(false)
      setError('Couldn’t copy the prompt. Open it to copy it manually.')
    }
  }

  async function finish(score: Score | null) {
    if (submitting.current || answered !== parts.length) return
    const sessionId = draft.sessionId ?? crypto.randomUUID()
    const attemptId = draft.attemptId ?? crypto.randomUUID()
    setDraft((previous) => ({ ...previous, sessionId, attemptId }))
    setPending(true)
    setError(null)
    submitting.current = true
    try {
      const answer = isSaq ? Object.fromEntries(parts.map(({ letter }) => [letter, draft.responses[letter]])) : response
      await submitAttempt({ id: attemptId, itemId: id, sessionId, itemVersion: version, answer, correct: null })
      if (supportsStudyTopicProgress(course) && (course !== 'world' || activity === 'saq')) refreshStudyTopicProgress()
      detailDialog.current?.close()
      setRevealResults(true)
      setDraft((previous) => ({ ...previous, score, stage: 'done' }))
      playStudySound('next')
    } catch {
      setError('Your practice wasn’t submitted. Your writing is still here. Try again.')
    } finally {
      setPending(false)
      submitting.current = false
    }
  }

  function showDetail(kind: typeof detail, trigger: HTMLElement) {
    setDetail(kind)
    setError(null)
    openV2Dialog(detailDialog.current, trigger)
  }

  if (!ready) return <StudyLoading layout="writing" message="Loading your writing…" error={saveError} />
  const done = draft.stage === 'done' ? <StudyCompletion summary={draft.score ? draft.score.source + ': ' + draft.score.points + ' out of ' + max : 'Response saved'} activities={activities}
    animate={revealResults} reviewLabel="Review response" onReview={event => showDetail('response', event.currentTarget)} onRestart={() => {
      setCopied(false)
      setRevealResults(false)
      setDraft(initial)
    }} /> : null

  return <>
    {done ?? (draft.stage === 'write' ? <section className={'g5-card frq-card' + (activity === 'leq' ? ' leq-card' : '')} aria-label={activity.toUpperCase() + ' workspace'}>
      <header className="frq-toolbar">
        <p className="g5-body frq-counter">{label}</p>
        <div className="g5-cluster study-timer">
          {timer?.mode === 'timed' && <><span role="timer" aria-label="Time remaining">{Math.floor((secondsLeft ?? 0) / 60)}:{String((secondsLeft ?? 0) % 60).padStart(2, '0')}</span>
            {secondsLeft !== 0 && <button className="g5-button g5-button--quiet" onClick={pauseOrResume}>{timer.deadline === null ? 'Resume' : 'Pause'}</button>}</>}
          <button className="g5-button g5-button--quiet" onClick={() => { setTimed(!timer || timer.mode === 'timed'); timingDialog.current?.showModal() }}>
            {timer ? 'Timing' : 'Start practice'}
          </button>
        </div>
      </header>
      {secondsLeft === 0 && <p className="study-status" role="status">Time is up. You can keep writing.</p>}
      {!isSaq && <div className={isDbq ? 'dbq-prompt-bar' : 'leq-prompt-bar'}>
        {essayParagraphs.length > 1 ? <div className="g5-stack leq-prompt-copy" id="written-prompt">
          <p className="g5-body">{essayParagraphs[0]}</p>
          <h2 className="g5-heading">{essayParagraphs[1]}</h2>
          {essayParagraphs.slice(2).map((paragraph, index) => <p className="g5-body" key={index}>{paragraph}</p>)}
        </div> : <h2 className="g5-heading leq-prompt-copy" id="written-prompt">{prompt}</h2>}
      </div>}
      {withSource && <div className="frq-pane-switch" role="group" aria-label="Workspace view">
        <button className="g5-button" aria-pressed={pane === 'source'} onClick={() => setPane('source')}>{isSaq ? 'Source' : 'Documents'}</button>
        <button className="g5-button" aria-pressed={pane === 'response'} onClick={() => setPane('response')}>Response</button>
      </div>}
      <div className={withSource ? 'g5-learning-workspace frq-workspace' : ''} data-pane={pane}>
        {isSaq && <section className="g5-learning-source frq-source" aria-label="Source">
          <header className="frq-pane-heading"><h2 className="g5-body">Source</h2>
            {questionUrl && <a className="g5-caption" href={questionUrl} target="_blank" rel="noopener noreferrer">Original question ↗</a>}</header>
          <div className="g5-learning-source-content frq-source-content" tabIndex={0} role="region" aria-label="Source passage">
            {passage?.title && <h3 className="g5-body frq-source-title">{passage.title}</h3>}
            {passage?.image && <StimulusImage image={passage.image} />}
            {passage?.text && <blockquote className="frq-passage"><SourcePassage text={passage.text} /></blockquote>}
            {passage?.table && <SourceTable table={passage.table} title={passage.title} />}
          </div>
          <p className="frq-attribution g5-caption">{passage?.attribution}</p>
          {passage?.note && <p className="frq-source-note g5-caption g5-muted">{passage.note}</p>}
          {passage?.references?.length ? <SourceReferences references={passage.references} /> : null}
        </section>}
        {isDbq && documentEntry && <section className="g5-learning-source dbq-documents" aria-label="Source documents">
          <nav className="dbq-document-nav" aria-label="Documents">{documents.map((entry, index) =>
            <button className="g5-button" key={entry.number} aria-label={'Document ' + entry.number} aria-current={draft.document === index ? 'step' : undefined}
              onClick={() => { if (index !== draft.document) setDocumentSwitched(true); setDraft((previous) => ({ ...previous, document: index })) }}>{entry.number}</button>)}</nav>
          <div className="dbq-document-heading"><h3 className="g5-body">Document {documentEntry.number}</h3></div>
          <div key={documentEntry.number} ref={documentScroll} className="dbq-document-scroll" tabIndex={0} role="region" aria-label="Document content"
            data-enter={documentSwitched || undefined} onScroll={(event) => documentPositions.current.set(documentEntry.number, event.currentTarget.scrollTop)}>
            <p className="dbq-document-source">{documentEntry.source}</p>
            {documentEntry.image ? <>
              <img className="dbq-document-image" src={documentEntry.image} alt={documentImageAlt} />
              <button className="g5-button dbq-image-zoom" aria-haspopup="dialog" onClick={event => openV2Dialog(zoomDialog.current, event.currentTarget)}>Enlarge image</button>
            </> : documentEntry.content && (
              <blockquote className="dbq-document-body"><SourcePassage text={documentEntry.content} /></blockquote>
            )}
          </div>
        </section>}
        <section className="g5-learning-response frq-response" aria-label="Your response">
          {isSaq && <nav className="frq-part-nav" aria-label="Question parts">{parts.map((entry, index) =>
            <button className="g5-button frq-part-button" key={entry.letter} aria-current={draft.part === index ? 'step' : undefined}
              onClick={() => setDraft((previous) => ({ ...previous, part: index }))}>Part {entry.letter.toUpperCase()}</button>)}</nav>}
          <div className={'frq-response-content' + (isDbq ? ' dbq-response-body' : !isSaq ? ' leq-response-body study-leq-response' : '')}>
            {content.instructions && <p className="g5-caption g5-muted frq-instructions">{content.instructions}</p>}
            {isSaq && <div className="frq-prompt-heading">
              <h2 className="g5-heading frq-prompt" id="written-prompt">{prompt}</h2>
              <span className="g5-caption g5-muted frq-points">{part.pointValue === undefined ? null : part.pointValue + (part.pointValue === 1 ? ' point' : ' points')}</span>
            </div>}
            <div className="frq-writing-view">
              <label className="g5-label">
                Your response
                <textarea className="g5-input" value={response} aria-describedby="written-prompt" spellCheck maxLength={isSaq ? 12000 : 20000}
                  onChange={(event) => {
                    const value = event.target.value
                    setError(null)
                    setDraft((previous) => ({
                      ...previous,
                      responses: { ...previous.responses, [field]: value },
                    }))
                  }} />
              </label>
              <p className="g5-caption g5-muted frq-word-count">{response.trim() ? response.trim().split(/\s+/).length : 0} words</p>
            </div>
            <StudyStatus error={error ?? saveError} />
          </div>
          <footer className="frq-response-actions"><p className="g5-caption g5-muted">{isSaq ? answered + ' of ' + parts.length + ' parts written' : response.trim() ? 'Draft' : ''}</p>
            <button className="g5-button g5-button--primary" onClick={reviewResponse} disabled={isSaq ? partIndex === parts.length - 1 && answered !== parts.length : !response.trim()}>
              {isSaq && partIndex < parts.length - 1 ? 'Next' : 'Check response'}
            </button>
          </footer>
        </section>
      </div>
    </section> : <section className="g5-card study-grading frq-external-grading" aria-label="Check response">
      <div className="frq-grading-invite">
        <img className="frq-grading-composite" src={asset('screens/frq/assets/ollie-grading-speech-v7.png')} width={1336} height={1177}
          alt="Ollie says: Copy this prompt and let your favorite AI grade your response." />
        <button className="g5-button g5-button--primary study-copy-prompt" onClick={() => void copyPrompt()}>
          {copied ? <V2ConfirmedMark /> : <Clipboard size={18} aria-hidden />}
          <span aria-live="polite">{copied ? 'Copied' : 'Copy grading prompt'}</span>
        </button>
      </div>
      <div className="frq-review-tools">
        <button aria-haspopup="dialog" onClick={event => showDetail('prompt', event.currentTarget)}><FileText aria-hidden />View grading prompt</button>
        <button aria-haspopup="dialog" onClick={event => showDetail('response', event.currentTarget)}><FileText aria-hidden />Review response</button>
      </div>
      <details className="g5-accordion v2-motion-details">
        <summary>Rubric self-check</summary>
        <div className="v2-details-clip"><div className="study-rubric-body">
        {rubricNotes.length > 0 && <section className="study-rubric-notes" aria-label={content.rubric?.label ?? 'Scoring notes'}>
          <p className="g5-caption">{content.rubric?.label ?? 'Scoring notes'}</p>
          <ul className="g5-caption">{rubricNotes.map((note, index) => <li key={index}>{note}</li>)}</ul>
        </section>}
        <fieldset className="g5-fieldset"><legend className="g5-caption">Mark the criteria your response meets</legend>
          {criteria.map((criterion) => {
            const details = writtenCriterionDetails(criterion)
            return <Fragment key={criterion.id}>
              <label className="g5-choice">
                <input type="checkbox" checked={draft.criteriaChecked.includes(criterion.id)} onChange={(event) => {
                  const checked = event.target.checked
                  setDraft((previous) => ({ ...previous, criteriaChecked: checked
                    ? [...previous.criteriaChecked, criterion.id] : previous.criteriaChecked.filter((entry) => entry !== criterion.id) }))
                }} />{criterion.description}
              </label>
              {details.length > 0 && <details className="study-criterion-guide">
                <summary className="g5-caption">Scoring guide for this point</summary>
                {details.map(({ key, heading, items }) => <div key={key} className="g5-caption">
                  <p>{heading}</p>
                  <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
                </div>)}
              </details>}
            </Fragment>
          })}
        </fieldset>
        {rubricUrl && <a href={rubricUrl} target="_blank" rel="noopener noreferrer">Scoring guidelines ↗</a>}
        <button className="g5-button" disabled={pending} onClick={() => void finish({
          points: criteria.filter((criterion) => draft.criteriaChecked.includes(criterion.id)).reduce((sum, criterion) => sum + criterion.max, 0),
          source: 'Self-check',
        })}>Use self-check score</button>
        </div></div>
      </details>
      <StudyStatus error={error ?? saveError} />
      <div className="frq-external-actions">
        <button className="g5-button g5-button--quiet" disabled={pending || draft.attemptId !== null} onClick={() => { setError(null); setDraft((previous) => ({ ...previous, stage: 'write' })) }}>Back to writing</button>
        <div className="g5-cluster">
          <button className="g5-button" aria-haspopup="dialog" disabled={pending} onClick={event => showDetail('score', event.currentTarget)}>Enter score</button>
          <button className="g5-button g5-button--primary" disabled={pending} onClick={() => void finish(null)}>{pending ? 'Saving…' : 'Finish without a score'}</button>
        </div>
      </div>
    </section>)}
    {isDbq && documentEntry?.image && <dialog ref={zoomDialog} className="g5-dialog study-dialog dbq-zoom-dialog v2-motion-dialog" aria-labelledby="study-dbq-zoom">
      <header><h2 className="g5-heading" id="study-dbq-zoom">Document {documentEntry.number}</h2>
        <button className="g5-icon-button" aria-label="Close image" onClick={() => zoomDialog.current?.close()}>×</button></header>
      <div className="study-dialog-body">
        <img className="dbq-zoom-image" src={documentEntry.image} alt={documentImageAlt} />
        <p className="g5-caption dbq-zoom-caption">{documentEntry.source}</p>
      </div>
    </dialog>}
    <dialog ref={timingDialog} className="g5-dialog study-dialog frq-timing-dialog" aria-labelledby="study-timing-title">
      <form onSubmit={(event) => { event.preventDefault(); start() }}>
        <header><h2 className="g5-heading" id="study-timing-title">How do you want to practice?</h2><button type="button" className="g5-icon-button" aria-label="Close timing options" onClick={() => timingDialog.current?.close()}>×</button></header>
        <div className="g5-stack study-dialog-body">
          <label className="g5-choice"><input type="radio" name="writing-timing" checked={timed} onChange={() => setTimed(true)} /> <span>Timed · {limits[activity] / 60} minutes</span></label>
          <label className="g5-choice"><input type="radio" name="writing-timing" checked={!timed} onChange={() => setTimed(false)} /> <span>Untimed</span></label>
        </div>
        <footer><button className="g5-button g5-button--primary">Start practice</button></footer>
      </form>
    </dialog>
    <dialog ref={detailDialog} className={'g5-dialog study-dialog v2-motion-dialog ' + (detail === 'score' ? 'frq-score-dialog' : 'frq-review-dialog')} aria-labelledby="study-written-detail">
      <header><h2 className="g5-heading" id="study-written-detail">{detail === 'prompt' ? 'Grading prompt' : detail === 'score' ? 'Enter your score' : 'Your response'}</h2>
        <button className="g5-icon-button" disabled={pending} aria-label="Close" onClick={() => detailDialog.current?.close()}>×</button></header>
      <div className="g5-stack study-dialog-body">
        {detail === 'prompt' && <label className="g5-label">Complete grading prompt<textarea className="g5-input" rows={12} value={gradingPrompt} readOnly /></label>}
        {detail === 'response' && parts.map((entry) => <section key={entry.letter}><h3 className="g5-body">{entry.prompt}</h3><p className="frq-external-response">{draft.responses[entry.letter]}</p></section>)}
        {detail === 'score' && <form className="g5-stack" onSubmit={(event) => {
          event.preventDefault()
          const points = Number(scoreInput)
          if (!scoreInput.trim() || !Number.isInteger(points) || points < 0 || points > max) return
          void finish({ points, source: 'Student-reported AI score' })
        }}>
          <label className="g5-label">AI score out of {max}<input type="number" className="g5-input" required min={0} max={max} step={1} value={scoreInput} onChange={(event) => setScoreInput(event.target.value)} /></label>
          <StudyStatus error={error} />
          <button className="g5-button g5-button--primary" disabled={pending}>{pending ? 'Saving…' : 'Save score and finish'}</button>
        </form>}
      </div>
    </dialog>
  </>
}
