'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useStudyDraft, useV2, V2AuthGate } from '@/components/v2/V2Provider'
import { V2ChangingCount, V2Reveal } from '@/components/v2/V2Interaction'
import { checkVocabCard, type MixedVocab, type VocabContent } from '@/lib/v2/study-types'
import { scramble } from '@/utils/scramble'
import { playStudySound, StudyCompletion, StudyProgress, StudyStatus, StudyLoading, type StudyWorkspaceProps } from './StudyShared'
import { CalcMath } from './CalcMath'
import { handlePracticeEnter } from './practice-enter'

const modes = { recall: 'Typed recall', flashcards: 'Flashcards', bank: 'Word bank' } as const
type Mode = keyof typeof modes

type Draft = {
  order?: string[]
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

export function VocabStudy({ course, topics, href, activities, version, milestone, content, initialMode = 'recall', mixed, onModeChange, topicMenu }: StudyWorkspaceProps & {
  content: VocabContent; initialMode?: Mode; mixed?: MixedVocab; onModeChange?: (mode: Mode) => void; topicMenu?: ReactNode
}) {
  const { cards, practiceIds } = content
  const calc = course === 'calc-ab'
  const { authenticated, remaining, submitAttempt } = useV2()
  const { draft, setDraft, ready, saveError } = useStudyDraft({
    activity: 'vocab', course, topics: mixed?.topics.join(',') ?? topics, version: mixed?.version ?? version,
  }, emptyDraft)
  const practice = useMemo(() => {
    const byId = new Map(cards.map(card => [card.id, card]))
    return (draft.order ?? practiceIds).map(id => byId.get(id)!).filter(Boolean)
  }, [cards, draft.order, practiceIds])

  useEffect(() => {
    if (mixed && ready && !draft.order) setDraft(previous => ({ ...previous, order: previous.order ?? scramble(practiceIds) }))
  }, [mixed, ready, draft.order, practiceIds, setDraft])
  const [mode, setMode] = useState<Mode>(initialMode)
  const [gate, setGate] = useState(false)
  const [pending, setPending] = useState(false)
  const request = useRef(false)
  const recallInput = useRef<HTMLInputElement>(null)
  const recallPrimary = useRef<HTMLButtonElement>(null)
  const moveRecallFocus = useRef(false)
  const flashFront = useRef<HTMLButtonElement>(null)
  const flashBack = useRef<HTMLButtonElement>(null)
  const moveFlashFocus = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [flipped, setFlipped] = useState(false)
  const flashIndex = draft.flashIndex ?? 0
  const flashRatings = draft.flashRatings ?? {}
  const [review, setReview] = useState(false)
  const [revealResults, setRevealResults] = useState(false)
  const [revealFlashResults, setRevealFlashResults] = useState(false)
  const card = practice[draft.index] ?? practice[0]
  const flashCards = calc ? cards : practice
  const flashCard = flashCards[flashIndex]
  const checked = Boolean(card && Object.hasOwn(draft.checked, card.id))
  const incorrect = checked && draft.checked[card.id] === false
  const answer = card ? draft.inputs[card.id] ?? '' : ''
  const total = Object.keys(draft.checked).length
  const isGuestBlocked = !authenticated && remaining <= 0
  const matched = cards.filter(({ answer, prompt }) => (answer + ' ' + prompt).toLowerCase().includes(search.trim().toLowerCase()))

  async function check() {
    if (!card || checked || !answer.trim() || request.current) return
    if (isGuestBlocked) { setGate(true); return }
    const sessionId = draft.sessionId ?? crypto.randomUUID()
    const id = draft.attemptIds[card.id] ?? crypto.randomUUID()
    setDraft((previous) => ({ ...previous, sessionId, attemptIds: { ...previous.attemptIds, [card.id]: id } }))
    request.current = true
    setPending(true)
    setError(null)
    try {
      const receipt = await submitAttempt({
        id, itemId: card.id, sessionId, itemVersion: mixed?.sources[card.id]?.version ?? version,
        answer, correct: checkVocabCard(course, answer, card),
      })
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
      else {
        moveRecallFocus.current = true
        setDraft((previous) => ({ ...previous, index }))
      }
      return
    }
    if (draft.index === practice.length - 1) {
      setRevealResults(true)
      setDraft((previous) => ({ ...previous, finished: true }))
      return
    }
    const nextCard = practice[draft.index + 1]
    if (isGuestBlocked && !Object.hasOwn(draft.checked, nextCard.id)) { setGate(true); return }
    moveRecallFocus.current = true
    setDraft((previous) => ({ ...previous, index: previous.index + 1 }))
    playStudySound('next')
  }

  function rateCard(known: boolean) {
    if (!flipped || !flashCard) return
    const last = flashIndex === flashCards.length - 1
    moveFlashFocus.current = !last
    setRevealFlashResults(last)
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
    setRevealFlashResults(false)
    setRevealResults(false)
    onModeChange?.(next)
    setGate(false)
    // Keep the mode across refresh and sign-in return without adding a history entry.
    const url = new URL(window.location.href)
    if (next === 'recall') url.searchParams.delete('mode')
    else url.searchParams.set('mode', next)
    window.history.replaceState(null, '', url)
  }

  useLayoutEffect(() => {
    if (!moveFlashFocus.current) return
    moveFlashFocus.current = false
    const target = flipped ? flashBack : flashFront
    target.current?.focus({ preventScroll: true })
  }, [flipped, flashIndex])

  useLayoutEffect(() => {
    if (!moveRecallFocus.current) return
    moveRecallFocus.current = false
    recallInput.current?.focus()
  }, [draft.index])

  function flipCard() {
    moveFlashFocus.current = true
    setFlipped(!flipped)
    playStudySound('flip')
  }

  if (!ready || (mixed && !draft.order)) return <StudyLoading layout="recall" message="Loading your practice…" error={saveError} />

  return <div>
    <div className="study-vocab-toolbar">
      {!calc && <div className="study-vocab-tabs" role="group" aria-label="Vocabulary modes">
        {(Object.entries(modes) as [Mode, string][]).map(([id, label]) =>
          <button type="button" className="g5-button" aria-pressed={mode === id} key={id} disabled={pending} onClick={() => chooseMode(id)}>{label}</button>)}
      </div>}
      {topicMenu}
    </div>
    {mode !== 'recall' && !authenticated ? <V2AuthGate href={href + '&mode=' + mode} />
    : mode === 'bank' ? <section className="g5-card vocab-bank">
      <label className="g5-label">Search terms<input type="search" className="g5-input" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      {matched.length === 0 ? <p className="vocab-bank-empty">No matching terms.</p> : <dl>
        {matched.map((entry) => <div className="vocab-bank-entry" key={entry.id}><dt>{entry.answer}</dt><dd>{entry.prompt}</dd></div>)}
      </dl>}
    </section>
    : mode === 'flashcards' ? flashCard ? <section className="g5-card vocab-workspace study-flash-workspace">
      <header className="vocab-progress-row"><p>Card {flashIndex + 1} of {flashCards.length}</p><p className="g5-caption">{Object.values(flashRatings).filter(Boolean).length} known</p></header>
      <StudyProgress value={flashIndex} total={flashCards.length} label="Cards reviewed" />
      <div className="vocab-flip-stage"><div className="vocab-flip-inner" data-flipped={flipped}>
        <button type="button" ref={flashFront} className="g5-card vocab-flip-face vocab-flip-front" inert={flipped} aria-hidden={flipped} onClick={flipCard}>
          {calc && flashCard.kind && <span className="g5-caption">{flashCard.kind === 'formula' ? 'Formula' : 'Concept'}</span>}
          <span className="vocab-definition">{calc ? <CalcMath inline>{flashCard.prompt}</CalcMath> : flashCard.prompt}</span><span className="g5-caption g5-muted">Flip card</span>
        </button>
        <div className="g5-card vocab-flip-face vocab-flip-back" inert={!flipped} aria-hidden={!flipped}>
          <div className="vocab-answer-area"><button type="button" ref={flashBack} className="g5-button g5-button--quiet vocab-term"
            aria-label={calc ? undefined : flashCard.answer + ', flip card back'} onClick={flipCard}>{calc
              ? <><CalcMath inline>{flashCard.answer}</CalcMath><span className="course-sr-only"> · Flip card back</span></>
              : flashCard.answer}</button></div>
          <div className="vocab-rating-actions"><button type="button" className="g5-button" onClick={() => rateCard(false)}>Still learning</button><button type="button" className="g5-button" onClick={() => rateCard(true)}>Know it</button></div>
        </div>
      </div></div>
    </section> : <StudyCompletion summary={Object.values(flashRatings).filter(Boolean).length + ' of ' + flashCards.length + ' marked as known'} activities={activities}
      animate={revealFlashResults} milestone={flashCards.length > 0 && flashCards.every(item => Object.hasOwn(flashRatings, item.id)) ? milestone : undefined}
      onRestart={() => {
        setRevealFlashResults(false)
        setDraft((previous) => ({ ...previous, flashIndex: 0, flashRatings: {} }))
      }} />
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
        milestone={practice.length > 0 && practice.every(item => Object.hasOwn(draft.checked, item.id)) ? milestone : undefined}
        onReview={total ? () => {
          const index = practice.findIndex((entry) => Object.hasOwn(draft.checked, entry.id))
          setDraft((previous) => ({ ...previous, index }))
          setRevealResults(false)
          setReview(true)
        } : undefined}
        onRestart={isGuestBlocked ? undefined : () => {
          setRevealResults(false)
          setDraft((previous) => ({ ...emptyDraft, order: previous.order, flashIndex: previous.flashIndex, flashRatings: previous.flashRatings }))
        }} />
      : <section className="g5-card vocab-workspace" aria-label="Typed recall">
        <header className="vocab-progress-row"><p>Term {draft.index + 1} of {practice.length}</p><p className="g5-caption"><V2ChangingCount value={total} /> checked</p></header>
        <StudyProgress value={total} total={practice.length} label="Terms checked" />
        <form onKeyDown={event => {
          if (event.target === recallInput.current || event.target === recallPrimary.current) {
            handlePracticeEnter(event, () => recallPrimary.current?.click())
          }
        }} onSubmit={event => {
          event.preventDefault()
          if (request.current) return
          if (checked) next()
          else void check()
        }}>
          {/* Keyed per term: the field mounts in its final state, so only a confirmed check animates its colour. */}
          <div className="study-recall-question" key={card.id}>
            <div className="vocab-recall-content">
              <p className="vocab-recall-definition" id="study-recall-prompt">{card.prompt}</p>
              <div>
                <label className="g5-label">Your answer<input ref={recallInput} className="g5-input" value={answer} aria-describedby="study-recall-prompt"
                  data-result={checked ? incorrect ? 'incorrect' : 'correct' : undefined}
                  readOnly={checked || pending || !!draft.attemptIds[card.id]} maxLength={240} autoComplete="off" spellCheck={false}
                  enterKeyHint={checked ? 'next' : 'go'}
                  onChange={(event) => setDraft((previous) => ({ ...previous, inputs: { ...previous.inputs, [card.id]: event.target.value } }))} /></label>
                <div className="course-sr-only" role="status">{incorrect ? 'Incorrect answer. Correct term: ' + card.answer : checked ? 'Correct answer' : ''}</div>
                <V2Reveal open={incorrect}>{incorrect && <p className="study-vocab-correction">
                  <span className="g5-caption g5-muted">Correct term</span> <strong>{card.answer}</strong>
                </p>}</V2Reveal>
              </div>
            </div>
          </div>
          <StudyStatus error={error ?? saveError} />
          <div className="vocab-recall-actions study-vocab-actions">
            {incorrect && !review && <button type="button" className="g5-button" aria-pressed={!!draft.selfKnown[card.id]}
              onClick={() => setDraft((previous) => ({ ...previous, selfKnown: { ...previous.selfKnown, [card.id]: !previous.selfKnown[card.id] } }))}>I knew this</button>}
            {review && <button type="button" className="g5-button" onClick={() => setReview(false)}>Back to results</button>}
            <button ref={recallPrimary} type="submit" className={checked ? 'g5-button' : 'g5-button g5-button--primary'} disabled={pending || !answer.trim()} aria-busy={pending || undefined}>
              {pending ? 'Checking…' : checked ? (draft.index === practice.length - 1 ? 'View results' : 'Next') : error ? 'Check again' : 'Check answer'}
            </button>
          </div>
        </form>
      </section>}
  </div>
}
