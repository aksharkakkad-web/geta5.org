'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { useStudyDraft, useV2, V2AuthGate } from '@/components/v2/V2Provider'
import { V2ChangingCount, V2Reveal } from '@/components/v2/V2Interaction'
import { checkRecall, type VocabContent } from '@/lib/v2/study-types'
import { playStudySound, StudyCompletion, StudyProgress, StudyStatus, StudyLoading, type StudyWorkspaceProps } from './StudyShared'

const modes = { recall: 'Typed recall', flashcards: 'Flashcards', bank: 'Word bank' } as const
type Mode = keyof typeof modes

type Draft = {
  sessionId: string | null
  index: number
  inputs: Record<string, string>
  checked: Record<string, boolean>
  attemptIds: Record<string, string>
  selfKnown: Record<string, boolean>
  finished: boolean
  flashIndex: number
  flashRatings: Record<string, boolean>
}
const emptyDraft: Draft = { sessionId: null, index: 0, inputs: {}, checked: {}, attemptIds: {}, selfKnown: {}, finished: false, flashIndex: 0, flashRatings: {} }

export function VocabStudy({ course, topics, href, activities, version, content, initialMode = 'recall' }: StudyWorkspaceProps & { content: VocabContent; initialMode?: Mode }) {
  const { cards, practiceIds } = content
  const practice = practiceIds.map((id) => cards.find((card) => card.id === id)!)
  const { authenticated, remaining, submitAttempt } = useV2()
  const { draft, setDraft, ready, saveError } = useStudyDraft({ activity: 'vocab', course, topics, version }, emptyDraft)
  const [mode, setMode] = useState<Mode>(initialMode)
  const [gate, setGate] = useState(false)
  const [pending, setPending] = useState(false)
  const request = useRef(false)
  const tabs = useRef<HTMLElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [flipped, setFlipped] = useState(false)
  const flashIndex = draft.flashIndex ?? 0
  const flashRatings = draft.flashRatings ?? {}
  const [review, setReview] = useState(false)
  const [revealResults, setRevealResults] = useState(false)
  const card = practice[draft.index] ?? practice[0]
  const flashCard = practice[flashIndex]
  const checked = Object.hasOwn(draft.checked, card.id)
  const answer = draft.inputs[card.id] ?? ''
  const total = Object.keys(draft.checked).length
  const isGuestBlocked = !authenticated && remaining <= 0
  const matched = cards.filter(({ answer, prompt }) => (answer + ' ' + prompt).toLowerCase().includes(search.trim().toLowerCase()))

  async function check() {
    if (checked || !answer.trim() || request.current) return
    if (isGuestBlocked) { setGate(true); return }
    const sessionId = draft.sessionId ?? crypto.randomUUID()
    const id = draft.attemptIds[card.id] ?? crypto.randomUUID()
    setDraft((previous) => ({ ...previous, sessionId, attemptIds: { ...previous.attemptIds, [card.id]: id } }))
    request.current = true
    setPending(true)
    setError(null)
    try {
      const receipt = await submitAttempt({ id, itemId: card.id, sessionId, itemVersion: version, answer, correct: checkRecall(answer, card.answer) })
      if (typeof receipt.correct !== 'boolean') throw new Error('No recall result')
      const correct = receipt.correct
      setDraft((previous) => ({ ...previous, checked: { ...previous.checked, [card.id]: correct } }))
      playStudySound(correct ? 'correct' : 'incorrect')
    } catch {
      setError('Your answer wasn’t recorded. Try checking it again.')
    } finally {
      request.current = false
      setPending(false)
    }
  }

  function next() {
    if (review) {
      const index = practice.findIndex((entry, i) => i > draft.index && Object.hasOwn(draft.checked, entry.id))
      if (index < 0) setReview(false)
      else setDraft((previous) => ({ ...previous, index }))
      return
    }
    if (draft.index === practice.length - 1) {
      setRevealResults(true)
      setDraft((previous) => ({ ...previous, finished: true }))
      return
    }
    const nextCard = practice[draft.index + 1]
    if (isGuestBlocked && !Object.hasOwn(draft.checked, nextCard.id)) { setGate(true); return }
    setDraft((previous) => ({ ...previous, index: previous.index + 1 }))
    playStudySound('next')
  }

  function rateCard(known: boolean) {
    if (!flipped || !flashCard) return
    setFlipped(false)
    setDraft((previous) => ({
      ...previous,
      flashIndex: (previous.flashIndex ?? 0) + 1,
      flashRatings: { ...previous.flashRatings, [flashCard.id]: known },
    }))
    // Explicit self-check reuses the outcome cues (not an objective grade); one cue per action.
    playStudySound(known ? 'correct' : 'incorrect')
  }

  function chooseMode(next: Mode) {
    setMode(next)
    setGate(false)
    // Keep the mode across refresh and sign-in return without adding a history entry.
    const url = new URL(window.location.href)
    if (next === 'recall') url.searchParams.delete('mode')
    else url.searchParams.set('mode', next)
    window.history.replaceState(null, '', url)
  }

  useLayoutEffect(() => {
    const nav = tabs.current
    const marker = nav?.querySelector<HTMLElement>('.study-mode-marker')
    const active = nav?.querySelector<HTMLElement>('.vocab-tab[aria-pressed="true"]')
    if (!nav || !marker || !active) return
    const place = () => {
      marker.style.width = active.offsetWidth + 'px'
      marker.style.transform = 'translateX(' + active.offsetLeft + 'px)'
    }
    place()
    // The first placement is static; later mode changes glide.
    const frame = requestAnimationFrame(() => { marker.dataset.ready = 'true' })
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    resize?.observe(nav)
    return () => { cancelAnimationFrame(frame); resize?.disconnect() }
  }, [mode, ready])

  if (!ready) return <StudyLoading message="Loading your practice…" error={saveError} />

  return <div>
    <nav className="vocab-tabs study-vocab-tabs" aria-label="Vocabulary modes" ref={tabs}>
      {(Object.entries(modes) as [Mode, string][]).map(([id, label]) =>
        <button className="g5-button vocab-tab" aria-pressed={mode === id} key={id} disabled={pending} onClick={() => chooseMode(id)}>{label}</button>)}
      <span className="study-mode-marker" aria-hidden />
    </nav>
    {mode !== 'recall' && !authenticated ? <V2AuthGate href={href + '&mode=' + mode} />
    : mode === 'bank' ? <section className="g5-card vocab-bank">
      <label className="g5-label">Search terms<input type="search" className="g5-input" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      {matched.length === 0 ? <p className="vocab-bank-empty">No matching terms.</p> : <dl>
        {matched.map((entry) => <div className="vocab-bank-entry" key={entry.id}><dt>{entry.answer}</dt><dd>{entry.prompt}</dd></div>)}
      </dl>}
    </section>
    : mode === 'flashcards' ? flashCard ? <section className="g5-card vocab-workspace">
      <header className="vocab-progress-row"><p>Card {flashIndex + 1} of {practice.length}</p><p className="g5-caption">{Object.values(flashRatings).filter(Boolean).length} known</p></header>
      <StudyProgress value={flashIndex} total={practice.length} label="Cards reviewed" />
      <div className="vocab-flip-stage"><div className="vocab-flip-inner" data-flipped={flipped}>
        <button className="g5-card vocab-flip-face vocab-flip-front" tabIndex={flipped ? -1 : 0} aria-hidden={flipped} onClick={() => { setFlipped(true); playStudySound('flip') }}>
          <span className="vocab-definition">{flashCard.prompt}</span><span className="g5-caption g5-muted">Flip card</span>
        </button>
        <div className="g5-card vocab-flip-face vocab-flip-back" inert={!flipped} aria-hidden={!flipped}>
          <div className="vocab-answer-area"><button className="g5-button g5-button--quiet vocab-term" onClick={() => { setFlipped(false); playStudySound('flip') }}>{flashCard.answer}</button></div>
          <div className="vocab-rating-actions"><button className="g5-button" onClick={() => rateCard(false)}>Still learning</button><button className="g5-button" onClick={() => rateCard(true)}>Know it</button></div>
        </div>
      </div></div>
    </section> : <StudyCompletion summary={Object.values(flashRatings).filter(Boolean).length + ' of ' + practice.length + ' marked as known'} activities={activities}
      onRestart={() => setDraft((previous) => ({ ...previous, flashIndex: 0, flashRatings: {} }))} />
    : (gate || (isGuestBlocked && !checked && !review && !pending)) && !authenticated && !draft.finished
      ? <section className="g5-stack"><V2AuthGate href={href} />
        {total > 0 && <button className="g5-button study-back-to-answer" onClick={() => {
          const index = practice.findIndex((entry) => Object.hasOwn(draft.checked, entry.id))
          setDraft((previous) => ({ ...previous, index }))
          setGate(false)
        }}>Back to my answers</button>}
      </section>
    : draft.finished && !review
      ? <StudyCompletion summary={total ? Object.values(draft.checked).filter(Boolean).length + ' out of ' + total + ' correct' : 'Choose a term to get started.'} empty={!total} activities={activities} animate={revealResults}
        onReview={total ? () => {
          const index = practice.findIndex((entry) => Object.hasOwn(draft.checked, entry.id))
          setDraft((previous) => ({ ...previous, index }))
          setRevealResults(false)
          setReview(true)
        } : undefined}
        onRestart={isGuestBlocked ? undefined : () => {
          setRevealResults(false)
          setDraft((previous) => ({ ...emptyDraft, flashIndex: previous.flashIndex, flashRatings: previous.flashRatings }))
        }} />
      : <section className="g5-card vocab-workspace" aria-label="Typed recall">
        <header className="vocab-progress-row"><p>Term {draft.index + 1} of {practice.length}</p><p className="g5-caption"><V2ChangingCount value={total} /> checked</p></header>
        <StudyProgress value={total} total={practice.length} label="Terms checked" />
        <form onSubmit={(event) => { event.preventDefault(); if (checked) next(); else void check() }}>
          {/* Keyed per term: the field mounts in its final state, so only a confirmed check animates its colour. */}
          <div className="study-recall-question" key={card.id}>
            <div className="vocab-recall-content">
              <p className="vocab-recall-definition" id="study-recall-prompt">{card.prompt}</p>
              <label className="g5-label">Your answer<input className="g5-input" value={answer} aria-describedby="study-recall-prompt"
                data-result={checked ? draft.checked[card.id] ? 'correct' : 'incorrect' : undefined}
                readOnly={checked || pending || !!draft.attemptIds[card.id]} maxLength={240} autoComplete="off" spellCheck={false}
                onChange={(event) => setDraft((previous) => ({ ...previous, inputs: { ...previous.inputs, [card.id]: event.target.value } }))} /></label>
              <V2Reveal open={checked}>{checked && <div className="vocab-recall-feedback" role="status">
                <span className="course-sr-only">{draft.checked[card.id] ? 'Correct answer' : 'Incorrect answer'}</span>
                <p><span className="g5-caption g5-muted">Term</span><br /><strong>{card.answer}</strong></p>
              </div>}</V2Reveal>
            </div>
          </div>
          <StudyStatus error={error ?? saveError} />
          <div className="vocab-recall-actions study-vocab-actions">
            {checked && !review && <button type="button" id="recall-correct" className="g5-button" aria-pressed={!!draft.selfKnown[card.id]}
              onClick={() => setDraft((previous) => ({ ...previous, selfKnown: { ...previous.selfKnown, [card.id]: !previous.selfKnown[card.id] } }))}>I knew this</button>}
            {review && <button type="button" className="g5-button" onClick={() => setReview(false)}>Back to results</button>}
            <button className="g5-button g5-button--primary" disabled={pending || !answer.trim()} aria-busy={pending || undefined}>
              {pending ? 'Checking…' : checked ? (draft.index === practice.length - 1 ? 'View results' : 'Next') : error ? 'Check again' : 'Check answer'}
            </button>
          </div>
        </form>
      </section>}
  </div>
}
