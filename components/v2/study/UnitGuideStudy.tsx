'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ExternalLink, List } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import type { UnitGuide } from '@/lib/v2/unit-guide'
import type { GuideContent } from '@/lib/v2/study-types'
import { CalcGuideSections, GuideVideoFrame } from './GuideStudy'
import { CalcMath } from './CalcMath'

const overview = 'unit-overview'
const topicAnchor = (id: string) => 'topic-' + id.replace('.', '-')

export type CalcUnitGuide = {
  course: 'calc-ab'
  unit: number
  title: string
  intro: string
  synthesis: string
  sources: { title: string; url: string }[]
  topics: { id: string; title: string; content: GuideContent; practiceHref: string }[]
}

export function UnitGuideStudy({ guide, startTopic }: { guide: UnitGuide | CalcUnitGuide; startTopic?: string }) {
  const calcGuide = 'course' in guide ? guide : null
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
          const nextTopicLink = next && <a className={'g5-button unit-guide-next' + (calcGuide ? '' : ' g5-button--quiet')} href={'#' + topicAnchor(next.id)}>
            Next topic <span>{next.id}</span> <ArrowDown size={16} aria-hidden />
          </a>
          const video = 'video' in topic ? topic.video : undefined
          const videoScope = video?.scope === 'unit-short' ? 'Quick unit review' : video?.scope === 'unit' ? 'Unit review' : 'Topic review'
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
              {topic.content.youtubeId && <section className="unit-guide-video" aria-label={'Video for topic ' + topic.id}>
                <div className="unit-guide-video-heading">
                  <h3>FlippedMath lesson</h3>
                  <a href={'https://www.youtube.com/watch?v=' + topic.content.youtubeId} target="_blank" rel="noopener noreferrer">
                    YouTube <ExternalLink size={13} aria-hidden />
                  </a>
                </div>
                <GuideVideoFrame videoId={topic.content.youtubeId} title={'FlippedMath · ' + topic.id + ' ' + topic.title} />
              </section>}
              <CalcGuideSections content={topic.content} />
              <div className="g5-cluster unit-guide-topic-actions">
                <a className="g5-button g5-button--primary" href={topic.practiceHref}>Practice {topic.id}</a>
                {nextTopicLink}
              </div>
            </> : <>
            <nav className="unit-guide-topic-nav" aria-label={'On this topic, ' + topic.id}>
              <a href={'#' + anchor + '-reading'}>Read</a>
              <a href={'#' + anchor + '-recap'}>Quiz recap</a>
              {video && <a href={'#' + anchor + '-video'}>Heimler video</a>}
            </nav>
            <div className="unit-guide-reading" id={anchor + '-reading'} tabIndex={-1}>
              <ReactMarkdown skipHtml>{topic.reading}</ReactMarkdown>
            </div>
            <section className="guide-quick-review unit-guide-recap" id={anchor + '-recap'} tabIndex={-1} aria-label={'Quiz recap for ' + topic.id}>
              <h3>Quiz recap</h3>
              <ReactMarkdown skipHtml>{topic.recap}</ReactMarkdown>
            </section>
            {video && <section className="unit-guide-video" id={anchor + '-video'} tabIndex={-1} aria-label={'Video review for ' + topic.id}>
              <div className="unit-guide-video-heading">
                <div><h3>Heimler’s History</h3><p className="g5-caption g5-muted">{videoScope}</p></div>
                <a href={'https://www.youtube.com/watch?v=' + video.videoId} target="_blank" rel="noopener noreferrer">
                  YouTube <ExternalLink size={13} aria-hidden />
                </a>
              </div>
              <GuideVideoFrame videoId={video.videoId} title={'Heimler’s History · ' + videoScope + ' · ' + topic.id + ' ' + topic.title} />
            </section>}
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
      </div>
      <footer className="g5-learning-footer guide-reading-footer">
        <a className="g5-button g5-button--quiet" href={'#' + overview}><ArrowUp size={16} aria-hidden /> Back to overview</a>
      </footer>
    </article>
  </div>
}
