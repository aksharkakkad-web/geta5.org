'use client'

import Link from 'next/link'
import { useEffect, useRef, type MouseEventHandler } from 'react'
import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { V2Loading, type V2LoadingLayout } from '@/components/v2/V2Loading'
import { progressRatio } from './mcq-state'

export const asset = (path: string) => '/v2-assets/' + path

export type TopicMilestone = {
  topic: string
  next?: { topic: string; title: string; href: string }
}

export type StudyWorkspaceProps = {
  course: string
  topics: string
  href: string
  activities: string
  version: string
  milestone?: TopicMilestone
}

export function StudyBackLink({ href, label = 'Back to activities' }: { href: string; label?: string }) {
  return <Link className="g5-button study-back" href={href}>
    <ArrowLeft size={18} aria-hidden />{label}
  </Link>
}

type SoundKind = 'correct' | 'incorrect' | 'check' | 'flip' | 'next'
export type StudyWindow = Window & {
  GetA5LearningSounds?: { play: (kind: SoundKind) => Promise<void>; isEnabled: () => boolean; setEnabled: (enabled: boolean) => void }
  GetA5BambooBreeze?: { refresh: (scope: Element | null) => void }
}

export function playStudySound(kind: SoundKind) {
  void (window as StudyWindow).GetA5LearningSounds?.play(kind)
}

/**
 * Fluid completion bar. The accessible value is the true count; the visual fill is a
 * transform so a changed value eases (460ms) while a mount or remount renders statically.
 */
export function StudyProgress({ value, total, label, className }: { value: number; total: number; label: string; className?: string }) {
  return <div className={'study-progress' + (className ? ' ' + className : '')} role="progressbar" aria-label={label}
    aria-valuemin={0} aria-valuemax={total} aria-valuenow={value} aria-valuetext={value + ' of ' + total}>
    <div className="study-progress-fill" style={{ transform: 'scaleX(' + progressRatio(value, total) + ')' }} />
  </div>
}

export function StudyCompletion({
  summary,
  activities,
  onReview,
  reviewLabel = 'Review answers',
  onRestart,
  empty,
  animate = false,
  title,
  milestone,
}: {
  summary: string
  activities: string
  onReview?: MouseEventHandler<HTMLButtonElement>
  reviewLabel?: string
  onRestart?: () => void
  empty?: boolean
  animate?: boolean
  title?: string
  milestone?: TopicMilestone
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (animate) heading.current?.focus() }, [animate])

  if (milestone && !empty) {
    const { topic, next } = milestone
    return <section className="mcq-results completion-milestone" aria-label="Practice results" data-celebrate={animate}>
      <div className="g5-card completion-card">
        <div className="completion-copy">
          <h2 className="g5-title completion-title" ref={heading} tabIndex={-1}>Nice work! You finished {topic}.</h2>
          <p className="completion-summary">{summary}</p>
          <div className="completion-next">
            {next
              ? <><p className="completion-next-title">{next.title}</p><Link className="g5-button g5-button--primary" href={next.href}>
                Continue to {next.topic}<ArrowRight size={18} aria-hidden />
              </Link></>
              : <Link className="g5-button g5-button--primary" href={activities}>Back to activities</Link>}
          </div>
          {(onReview || onRestart || next) && <div className="completion-actions">
            {onReview && <button className="g5-button g5-button--quiet" onClick={onReview}>{reviewLabel}</button>}
            {onRestart && <button className="g5-button g5-button--quiet" onClick={onRestart}>Practice again</button>}
            {next && <Link className="g5-button g5-button--quiet" href={activities}>Back to activities</Link>}
          </div>}
        </div>
        <div className="completion-scene" aria-hidden="true">
          <img className="completion-art" src={asset('system/panda-scenes/completion-pose-studies/trophy-v3-clean.png')} width={320} height={300} alt="" />
          {animate && <span className="completion-sparks"><i /><i /><i /><i /><i /><i /></span>}
        </div>
      </div>
    </section>
  }

  return <section className="mcq-results" aria-label="Practice results" data-reveal={animate && !empty}>
    <div className="g5-card completion-card">
      <h2 className="g5-title completion-title" ref={heading} tabIndex={-1}>{empty ? 'No answers submitted' : title ?? 'Practice complete'}</h2>
      <p className="completion-summary">{summary}</p>
      <img className="completion-art" src={asset(empty ? 'system/panda-scenes/static-states/images/empty-state-v1.png' : 'system/panda-scenes/completion-pose-studies/trophy-v3-clean.png')} width={320} height={300} alt="" />
      <div className="completion-actions">
        {onReview && <button className="g5-button g5-button--primary" onClick={onReview}>{reviewLabel}</button>}
        {onRestart && <button className="g5-button" onClick={onRestart}>Practice again</button>}
        <StudyBackLink href={activities} />
      </div>
    </div>
  </section>
}

export function StudyStatus({ error, saved }: { error?: string | null; saved?: string | null }) {
  if (error) return <p className="study-status study-error" role="alert">{error}</p>
  if (saved) return <p className="study-status" role="status"><Check size={16} aria-hidden />{saved}</p>
  return null
}

export function StudyLoading({ message, error, layout = 'study' }: {
  message: string; error?: string | null; layout?: V2LoadingLayout
}) {
  if (!error) return <V2Loading layout={layout} message={message} />
  return <div className="g5-card study-message" role="alert">
    {error}
    <button className="g5-button" onClick={() => window.location.reload()}>Retry</button>
  </div>
}
