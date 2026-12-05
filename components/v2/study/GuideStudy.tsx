'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { BookOpen, ChevronDown, ExternalLink, Play } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import type { GuideBlock, GuideContent } from '@/lib/v2/study-types'
import type { GuideResources } from '@/lib/v2/guide-resources'
import { guideCitations, guideTermEmphasis } from './guide-display'
import { CalcBlocks, CalcFigure, CalcMath } from './CalcMath'

type Section = GuideContent['sections'][number]
const inlineElements = ['strong', 'em', 'code', 'a']
const summaryTitle = /(?:key |final )?takeaways?$|^recap\b|^summary$|^what to carry forward$/i
const sourceTitle = /^(?:sources(?: and further reading)?|selected sources|source credits|references)$/i

function visibleNotes(markdown: string) {
  // The navigation and video from the original 1.1 intro now have their own controls.
  return markdown.replace(/^\*\*Optional video:\*\* \[Watch Heimler[^\n]*\n*/gm, '')
    .replace(/^Jump to \[[^\n]*\n*/gm, '')
}

function Cell({ value }: { value: string }) {
  return <ReactMarkdown skipHtml allowedElements={inlineElements} unwrapDisallowed>{value}</ReactMarkdown>
}

function GuideTable({ columns, rows }: Extract<GuideBlock, { type: 'table' }>) {
  const name = 'Table: ' + columns.map(column => column.replace(/[*_`]/g, '')).join(', ')
  return <div className="g5-learning-table-scroll" role="region" aria-label={name} tabIndex={0}>
    <table className="g5-learning-table" data-columns={columns.length}>
      <thead><tr>{columns.map((column, index) => <th scope="col" key={index}><Cell value={column} /></th>)}</tr></thead>
      <tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((value, index) => index === 0
        ? <th scope="row" key={index}><Cell value={value} /></th>
        : <td key={index}><Cell value={value} /></td>)}</tr>)}</tbody>
    </table>
  </div>
}

function SectionContent({ section, citations = true }: { section: Section; citations?: boolean }) {
  const renderNotes = (markdown: string, key?: number) => <ReactMarkdown
    key={key} skipHtml rehypePlugins={citations ? [guideCitations] : []}>{visibleNotes(markdown)}</ReactMarkdown>
  if (section.blocks) return <>{section.blocks.map((block, index) => block.type === 'table'
    ? <GuideTable key={index} {...block} />
    : renderNotes(block.markdown, index))}</>
  if (section.markdown !== undefined) return renderNotes(section.markdown)
  // Trusted legacy staging fixture.
  return <div dangerouslySetInnerHTML={{ __html: (section.html ?? '').replace(/<aside class="guide-concept[\s\S]*?<\/aside>/g, '') }} />
}

export function CalcGuideSections({ content }: { content: GuideContent }) {
  return <>{content.sections.map(section => <section className="guide-section" key={section.id}>
    <h3>{section.title}</h3>
    {section.blocks ? <CalcBlocks blocks={section.blocks} /> : <CalcMath>{section.markdown ?? ''}</CalcMath>}
    {section.figure && <CalcFigure figure={section.figure} />}
    {section.figures && <div className="calc-study-figure-grid">{section.figures.map((figure, index) =>
      <CalcFigure figure={figure} key={index} />)}</div>}
  </section>)}</>
}

export function GuideVideoFrame({ videoId, title }: { videoId: string; title: string }) {
  return <div className="guide-video-slot">
    <iframe title={title} width={640} height={360} src={'https://www.youtube-nocookie.com/embed/' + videoId + '?playsinline=1'}
      allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen loading="lazy" />
  </div>
}

function GuideVideo({ videoId, scope, heimler }: NonNullable<GuideResources['video']> & { heimler: boolean }) {
  const [playing, setPlaying] = useState(false)
  const playerId = useId()
  const title = heimler ? 'Heimler’s History' : 'Topic video'
  const label = scope === 'unit-short' ? 'Quick unit review' : scope === 'unit' ? 'Unit review' : 'Topic review'
  return <section className="guide-video-card" aria-label="Video review">
    <div className="guide-video-row">
      <div><h2 className="guide-video-title">{title}</h2>{heimler && <p className="g5-caption g5-muted">{label}</p>}</div>
      <div className="g5-cluster">
        <button type="button" className="g5-button" aria-expanded={playing}
          aria-controls={playerId} onClick={() => setPlaying(open => !open)}>
          <Play size={16} aria-hidden />{playing ? 'Close video' : 'Watch'}
        </button>
        <a className="g5-button g5-button--quiet" href={'https://www.youtube.com/watch?v=' + videoId} target="_blank" rel="noopener noreferrer">
          YouTube <ExternalLink size={14} aria-hidden />
        </a>
      </div>
    </div>
    <figure className="guide-video" id={playerId} hidden={!playing}>
      {playing && <GuideVideoFrame videoId={videoId} title={title + ' · ' + label} />}
    </figure>
  </section>
}

export function GuideStudy({ content, resources, calc = false }: { content: GuideContent; resources?: GuideResources; calc?: boolean }) {
  const { sections, youtubeId } = content
  const summary = sections.filter(part => summaryTitle.test(part.title)).at(-1)
  const sources = sections.filter(part => sourceTitle.test(part.title))
  const notes = sections.filter(part => !sourceTitle.test(part.title) && !summaryTitle.test(part.title))
  const showReview = Boolean(resources?.recap || summary)
  const summaryId = summary?.id ?? 'quiz-summary'
  const [active, setActive] = useState(showReview ? summaryId : notes[0]?.id)
  const contents = useRef<HTMLDetailsElement>(null)
  const video = resources?.video ?? (youtubeId ? { videoId: youtubeId, scope: 'topic' as const } : undefined)

  useEffect(() => {
    if (contents.current) contents.current.open = matchMedia('(min-width: 761px)').matches
    if (!('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver(entries => {
      const inView = entries.find(entry => entry.isIntersecting)
      if (inView) setActive(inView.target.id)
    }, { rootMargin: '-8% 0px -72% 0px' })
    for (const part of new Set([...sections.map(section => section.id), summaryId, 'guide-references'])) {
      const target = document.getElementById(part)
      if (target) observer.observe(target)
    }
    return () => observer.disconnect()
  }, [sections, summaryId])

  const navigation = [
    ...(showReview ? [{ id: summaryId, title: 'Quiz summary' }] : []),
    ...notes,
    ...(sources.length ? [{ id: 'guide-references', title: 'Sources' }] : []),
  ]

  return <div className="g5-learning-reader-layout guide-layout">
    <aside className="guide-sidebar"><details ref={contents} className="g5-learning-toc guide-contents">
      <summary>Contents</summary>
      <nav className="guide-contents-links" aria-label="Study guide contents">
        {navigation.map(({ id, title }) => <a href={'#' + id} aria-current={active === id ? 'location' : undefined} key={id} onClick={() => setActive(id)}>{title}</a>)}
      </nav>
    </details></aside>
    <article className="g5-card guide-reading-surface" aria-label="Study guide">
      <div className="g5-learning-prose guide-prose" id="guide-prose">
        {showReview && <section className="guide-quick-review" id={summaryId}>
          <h2>Quiz summary</h2>
          {calc && summary ? (summary.blocks ? <CalcBlocks blocks={summary.blocks} /> : <CalcMath>{summary.markdown ?? ''}</CalcMath>)
            : resources?.recap ? <ReactMarkdown skipHtml>{resources.recap}</ReactMarkdown>
            : summary?.markdown !== undefined
              ? <ReactMarkdown skipHtml rehypePlugins={[[guideTermEmphasis, resources?.terms ?? []]]}>{summary.markdown}</ReactMarkdown>
              : summary && <SectionContent section={summary} />}
        </section>}
        {video && <GuideVideo {...video} heimler={Boolean(resources?.video)} />}
        <section className="guide-notes" aria-labelledby="guide-detailed-heading">
          <h2 id="guide-detailed-heading"><BookOpen size={21} aria-hidden />Detailed notes</h2>
          {notes.map(part => <section className="guide-section" id={part.id} key={part.id}>
            <h3>{part.title}</h3>
            {calc ? <>
              {part.blocks ? <CalcBlocks blocks={part.blocks} /> : <CalcMath>{part.markdown ?? ''}</CalcMath>}
              {part.figure && <CalcFigure figure={part.figure} />}
              {part.figures?.map((figure, index) => <CalcFigure figure={figure} key={index} />)}
            </> : <SectionContent section={part} />}
          </section>)}
        </section>
        {resources?.recap && summary && <details className="guide-reference-panel">
          <summary>More review notes <ChevronDown size={18} aria-hidden /></summary>
          <div><SectionContent section={summary} /></div>
        </details>}
        {sources.length > 0 && <details className="guide-reference-panel" id="guide-references">
          <summary>Sources <ChevronDown size={18} aria-hidden /></summary>
          <div>{sources.map(part => <section key={part.id}><SectionContent section={part} citations={false} /></section>)}</div>
        </details>}
      </div>
      <footer className="g5-learning-footer guide-reading-footer">
        <a className="g5-button g5-button--quiet" href="#study-main">Back to top</a>
      </footer>
    </article>
  </div>
}
