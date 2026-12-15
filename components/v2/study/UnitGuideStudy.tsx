'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ExternalLink, List } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import type { UnitGuide } from '@/lib/v2/unit-guide'
import type { GuideContent } from '@/lib/v2/study-types'
import { CalcGuideSections, PreparedGuideSections } from './GuideStudy'
import { GuideTakeaways, GuideVideo, guideTakeawaysLabel, guideVideoLabel } from './GuideExtras'
import { CalcMath } from './CalcMath'

const overview = 'unit-overview'
const topicAnchor = (id: string) => 'topic-' + id.replace('.', '-')

type NativeUnitGuide = {
  unit: number
  title: string
  intro: string
  topics: { id: string; title: string; content: GuideContent; practiceHref: string }[]
}

export type CalcUnitGuide = NativeUnitGuide & {
  course: 'calc-ab'
  synthesis: string
  sources: { title: string; url: string }[]
}

export type HistoryUnitGuide = NativeUnitGuide & {
  course: 'gov' | 'apush'
  released: {
    id: string; label: string; href: string; rubricUrl: string; points: number
    activity?: 'saq' | 'dbq' | 'leq'
    topics?: string[]; prerequisiteTopics?: string[]
  }[]
  videoProviders?: Record<string, string>
}

const releasedAnchor = 'released-frqs'

export function UnitGuideStudy({ guide, startTopic }: { guide: UnitGuide | CalcUnitGuide | HistoryUnitGuide; startTopic?: string }) {
  const calcGuide = 'course' in guide && guide.course === 'calc-ab' ? guide : null
  const historyGuide = 'course' in guide && guide.course !== 'calc-ab' ? guide : null
  const released = historyGuide?.released ?? []
  const firstAnchor = startTopic ? topicAnchor(startTopic) : overview
  const [active, setActive] = useState(firstAnchor)
  const contents = useRef<HTMLDetailsElement>(null)
  const reading = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (contents.current) contents.current.open = matchMedia('(min-width: 761px)').matches
    const sections = [...(reading.current?.querySelectorAll<HTMLElement>('[data-unit-section]') ?? [])]
    const target = document.getElementById(location.hash.slice(1))
    const initial = target && reading.current?.contains(target) ? target :
      (startTopic ? sections.find(section => section.id === firstAnchor) : undefined)
    if (initial) {
      initial.scrollIntoView({ block: 'start' })
      setActive(initial.closest('[data-unit-section]')?.id ?? firstAnchor)
    }
    let frame = 0
    const trackTopic = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const current = sections.findLast(section => section.getBoundingClientRect().top <= 112)
        setActive(current?.id ?? overview)
      })
    }
    trackTopic()
    window.addEventListener('scroll', trackTopic, { passive: true })
    window.addEventListener('resize', trackTopic)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', trackTopic)
      window.removeEventListener('resize', trackTopic)
    }
  }, [firstAnchor, startTopic])

  return <div className="g5-learning-reader-layout guide-layout unit-guide-layout">
    <aside className="guide-sidebar">
      <details ref={contents} id="unit-guide-contents" className="g5-learning-toc guide-contents unit-guide-contents">
        <summary>Unit contents</summary>
        <nav className="guide-contents-links" aria-label="Unit guide contents">
          <a href={'#' + overview} aria-current={active === overview ? 'location' : undefined} onClick={() => setActive(overview)}>Overview</a>
          {guide.topics.map(({ id, title }) => {
            const anchor = topicAnchor(id)
            return <a key={id} href={'#' + anchor} aria-current={active === anchor ? 'location' : undefined} onClick={() => setActive(anchor)}>
              <span className="unit-guide-nav-number">{id}</span><span>{title}</span>
            </a>
          })}
          {released.length > 0 && <a href={'#' + releasedAnchor} onClick={() => setActive(releasedAnchor)}
            aria-current={active === releasedAnchor ? 'location' : undefined}>Released FRQs</a>}
        </nav>
      </details>
    </aside>
    <article className="g5-card guide-reading-surface unit-guide-surface" aria-label={'Unit ' + guide.unit + ' study guide'}>
      <div className="g5-learning-prose guide-prose unit-guide-prose" ref={reading}>
        <section id={overview} data-unit-section className="unit-guide-intro" tabIndex={-1}>
          <h2>Unit overview</h2>
          {calcGuide ? <CalcMath>{guide.intro}</CalcMath> : <ReactMarkdown skipHtml>{guide.intro}</ReactMarkdown>}
          <a className="g5-button" href={'#' + topicAnchor(guide.topics[0].id)}>Start with {guide.topics[0].id} <ArrowDown size={16} aria-hidden /></a>
        </section>
        {guide.topics.map((topic, index) => {
          const anchor = topicAnchor(topic.id)
          const next = guide.topics[index + 1]
          const nextTopicLink = next && <a className={'g5-button unit-guide-next' + (calcGuide || historyGuide ? '' : ' g5-button--quiet')} href={'#' + topicAnchor(next.id)}>
            Next topic <span>{next.id}</span> <ArrowDown size={16} aria-hidden />
          </a>
          const video = 'video' in topic ? topic.video : undefined
          return <section className="unit-guide-topic" id={anchor} data-unit-section tabIndex={-1} key={topic.id}>
            <header className="unit-guide-topic-header">
              <span className="unit-guide-topic-number">{topic.id}</span>
              <h2>{topic.title}</h2>
              <a className="unit-guide-contents-shortcut" href="#unit-guide-contents"
                onClick={() => { if (contents.current) contents.current.open = true }}>
                <List size={16} aria-hidden /> Contents
              </a>
            </header>
            {'content' in topic ? <>
              {topic.content.youtubeId && <GuideVideo id={anchor + '-video'} heading="h3"
                provider={calcGuide ? 'FlippedMath' : historyGuide?.videoProviders?.[topic.id]}
                videoId={topic.content.youtubeId} scope="topic" heimler={false} topicTitle={topic.id + ' ' + topic.title} />}
              {historyGuide ? <PreparedGuideSections content={topic.content} /> : <CalcGuideSections content={topic.content} />}
              <div className="g5-cluster unit-guide-topic-actions">
                <a className="g5-button g5-button--primary" href={topic.practiceHref}>Practice {topic.id}</a>
                {nextTopicLink}
              </div>
            </> : <>
            <nav className="unit-guide-topic-nav" aria-label={'On this topic, ' + topic.id}>
              <a href={'#' + anchor + '-recap'}>{guideTakeawaysLabel}</a>
              {video && <a href={'#' + anchor + '-video'}>{guideVideoLabel}</a>}
              <a href={'#' + anchor + '-reading'}>Detailed notes</a>
            </nav>
            <GuideTakeaways id={anchor + '-recap'} heading="h3">
              <ReactMarkdown skipHtml>{topic.recap}</ReactMarkdown>
            </GuideTakeaways>
            {video && <GuideVideo {...video} id={anchor + '-video'} heading="h3" heimler topicTitle={topic.id + ' ' + topic.title} />}
            <div className="unit-guide-reading" id={anchor + '-reading'} tabIndex={-1}>
              <ReactMarkdown skipHtml>{topic.reading}</ReactMarkdown>
            </div>
            <details className="guide-reference-panel">
              <summary>Sources <ChevronDown size={18} aria-hidden /></summary>
              <ReactMarkdown skipHtml>{topic.sources}</ReactMarkdown>
            </details>
            {nextTopicLink}
            </>}
          </section>
        })}
        {calcGuide && <>
          <section className="guide-section"><h2>Unit review</h2><CalcMath>{calcGuide.synthesis}</CalcMath></section>
          <details className="guide-reference-panel">
            <summary>Sources <ChevronDown size={18} aria-hidden /></summary>
            <ul>{calcGuide.sources.map(({ url, title }) => <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{title}</a></li>)}</ul>
          </details>
        </>}
        {released.length > 0 && <section id={releasedAnchor} className="unit-guide-topic" data-unit-section tabIndex={-1}>
          <h2>Released FRQs</h2>
          {released.map(entry => <section className="guide-section" key={entry.id}>
            <h3>{entry.label}</h3>
            <p className="g5-caption g5-muted">{entry.activity && entry.activity.toUpperCase() + ' · '}{entry.points} {entry.points === 1 ? 'point' : 'points'}
              {entry.topics?.length ? ' · Topics ' + entry.topics.join(', ') : ''}
              {!!entry.prerequisiteTopics?.length && <><br />Review {entry.prerequisiteTopics.length === 1 ? 'Topic' : 'Topics'} {entry.prerequisiteTopics.join(', ')} first.</>}
            </p>
            <div className="g5-cluster unit-guide-topic-actions">
              <a className="g5-button" href={entry.href} aria-label={'Practice ' + entry.label}>Practice FRQ</a>
              <a className="g5-button" href={entry.rubricUrl} target="_blank" rel="noopener noreferrer"
                aria-label={'Open scoring guidelines for ' + entry.label}>Scoring guidelines <ExternalLink size={16} aria-hidden /></a>
            </div>
          </section>)}
        </section>}
      </div>
      <footer className="g5-learning-footer guide-reading-footer">
        <a className="g5-button g5-button--quiet" href={'#' + overview}><ArrowUp size={16} aria-hidden /> Back to overview</a>
      </footer>
    </article>
  </div>
}
