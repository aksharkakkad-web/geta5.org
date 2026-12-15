'use client'

import { Fragment, useState, type ReactNode } from 'react'
import { Clipboard, ExternalLink } from 'lucide-react'
import { useStudyDraft } from '@/components/v2/V2Provider'
import { CalcBlocks, CalcFigure, CalcMath } from '@/components/v2/study/CalcMath'
import { releasedGradingPrompt, type ReleasedQuestion } from '@/lib/v2/released-question'

type Draft = string | Record<string, string>
const responseLimit = 10000

export function ReleasedResponse({ course, courseTitle, id, label, typeLabel, maxPoints, formatNote, questionHref, rubricHref, question, useOfficialSourceLinks, children }: {
  course: 'world' | 'calc-ab' | 'apush' | 'gov'; courseTitle: string; id: string; label: string; typeLabel: string; maxPoints: number
  formatNote?: string; questionHref: string; rubricHref: string
  question?: ReleasedQuestion; useOfficialSourceLinks?: boolean; children: ReactNode
}) {
  const { draft, setDraft, ready, saveError } = useStudyDraft<Draft>({
    course, activity: 'material', topics: 'released:' + id,
  }, '')
  const [copiedPrompt, setCopiedPrompt] = useState('')
  const [copyFailed, setCopyFailed] = useState(false)
  const combined = !question || question.parts.length === 1
  const responses: Record<string, string> = typeof draft === 'string' ? { previous: draft }
    : Object.fromEntries(Object.entries(draft ?? {}).filter(([, value]) => typeof value === 'string'))
  const hasWork = Object.values(responses).some(response => response.trim())
  const totalLength = Object.values(responses).reduce((total, response) => total + response.length, 0)
  const gradingPrompt = releasedGradingPrompt({
    label, questionHref, rubricHref, draft: combined ? responses.previous ?? '' : responses,
    question, course: courseTitle, maxPoints, includeQuestionText: !useOfficialSourceLinks,
  })
  const sourceLinkLabel = question ? question.sourceLinkLabel : 'Read the official question'
  const context = question?.context ?? []
  const figures = question?.figures ?? []
  const stimulus = question?.stimulus ?? []
  const instructions = question?.instructions
  const hasContext = context.length > 0 || figures.length > 0 || stimulus.length > 0 || Boolean(instructions)
  const essayAboveContext = (stimulus.length > 0 || Boolean(instructions)) &&
    question?.parts.length === 1 && question.parts[0].label === 'Essay'

  function edit(part: string, value: string) {
    setCopiedPrompt('')
    setCopyFailed(false)
    setDraft(previous => {
      if (combined) return value
      const parts = typeof previous === 'string' ? { previous } : previous ?? {}
      return { ...parts, [part]: value }
    })
  }

  async function copyPrompt() {
    if (!hasWork) return
    setCopyFailed(false)
    try {
      await navigator.clipboard.writeText(gradingPrompt)
      setCopiedPrompt(gradingPrompt)
    } catch {
      setCopiedPrompt('')
      setCopyFailed(true)
    }
  }

  function responseField(part: string, fieldLabel: string, rows = 4) {
    const response = responses[part] ?? ''
    const loading = !ready && !saveError
    return <div className="v2-response-field">
      <textarea className="g5-input calc-frq-response-field" aria-label={fieldLabel} rows={rows}
        aria-hidden={loading || undefined} maxLength={Math.max(0, responseLimit - totalLength + response.length)}
        disabled={!ready} value={response} onChange={event => edit(part, event.target.value)} />
      {loading && <span className="v2-placeholder v2-response-loading" aria-hidden="true" />}
    </div>
  }

  return <section className="v2-panel calc-released-workspace g5-learning" aria-label={typeLabel + " workspace"}>
    {essayAboveContext && <div className="calc-frq-part-text"><CalcMath>{question.parts[0].prompt}</CalcMath></div>}
    {(formatNote || sourceLinkLabel || hasContext) ? <div className="calc-released-context">
      {formatNote && <p className="g5-caption g5-muted">{formatNote}</p>}
      {instructions && <div className="calc-frq-context-copy"><CalcMath>{instructions}</CalcMath></div>}
      {stimulus.length > 0 && <div className="calc-frq-context-copy v2-released-stimulus">
        {stimulus.map((block, index) => block.type === 'figure'
          ? <Fragment key={index}>
            <CalcFigure figure={block.figure} />
            {block.figure.description && <details className="calc-released-prompt">
              <summary>Data as text</summary>
              <CalcMath>{block.figure.description}</CalcMath>
            </details>}
          </Fragment>
          : <CalcBlocks key={index} blocks={[block]} />)}
      </div>}
      {(context.length > 0 || figures.length > 0) && <div className="calc-frq-context-copy">
        <CalcBlocks blocks={context} />
        {figures.length > 0 && <div className="calc-frq-figures">
          {figures.map(figure => <CalcFigure key={figure.src} figure={figure} />)}
        </div>}
      </div>}
      {!question || useOfficialSourceLinks ? <div className="v2-actions">
        <a className="g5-button" href={questionHref} target="_blank" rel="noopener noreferrer">
          {sourceLinkLabel ?? 'Official question'} <ExternalLink size={14} aria-hidden />
        </a>
        <a className="g5-button" href={rubricHref} target="_blank" rel="noopener noreferrer">
          Scoring guidelines <ExternalLink size={14} aria-hidden />
        </a>
      </div> : sourceLinkLabel && <a className="g5-button" href={questionHref} target="_blank" rel="noopener noreferrer">
        {sourceLinkLabel} <ExternalLink size={14} aria-hidden />
      </a>}
    </div> : null}
    {!ready && !saveError && <span className="sr-only" role="status">Loading your response…</span>}
    {!combined ? <>
      {responses.previous && <details className="calc-released-prompt">
        <summary>Earlier combined draft</summary>
        {responseField('previous', 'Earlier response')}
      </details>}
      {question?.parts.map(part => <section className="calc-frq-part" key={part.label} aria-labelledby={'calc-frq-part-' + part.label}>
        <div className="calc-frq-part-prompt">
          <h2 className="calc-frq-part-marker" id={'calc-frq-part-' + part.label}><span className="sr-only">Part </span>{part.label}</h2>
          <div className="calc-frq-part-text"><CalcMath>{part.prompt}</CalcMath></div>
        </div>
        {responseField(part.label, 'Response for part ' + part.label)}
      </section>)}
    </> : <div className="calc-frq-single-response">
      {question && !essayAboveContext && <div className="calc-frq-part-text"><CalcMath>{question.parts[0].prompt}</CalcMath></div>}
      {responseField('previous', 'Your response', 10)}
    </div>}
    {saveError && <p className="study-error" role="alert">{saveError}</p>}
    <footer className="calc-frq-footer">
      <div className="v2-actions calc-frq-actions">
        <button type="button" className="g5-button" disabled={!ready || !hasWork} onClick={() => void copyPrompt()}>
          <Clipboard size={17} aria-hidden /> {copiedPrompt === gradingPrompt ? 'Prompt copied' : 'Copy grading prompt'}
        </button>
        {children}
      </div>
      {copiedPrompt === gradingPrompt && <span className="sr-only" role="status">Prompt copied.</span>}
      {copyFailed && <>
        <p className="g5-caption" role="status">Couldn’t copy automatically. Select and copy the prompt below.</p>
        <textarea className="g5-input" rows={8} aria-label="Grading prompt" value={gradingPrompt} readOnly />
      </>}
    </footer>
  </section>
}
