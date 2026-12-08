import type { ReactNode } from 'react'

type StudyLayout = 'study' | 'recall' | 'writing' | 'guide'
export type V2LoadingLayout = StudyLayout | 'courses' | 'catalog' | 'activities' | 'topics' | 'panel' | 'form' | 'welcome' | 'rows'

function Placeholder({ shape }: { shape: string }) {
  return <span className={'v2-placeholder v2-placeholder--' + shape} aria-hidden="true" />
}

function Rows({ count, shape = 'row' }: { count: number; shape?: string }) {
  return Array.from({ length: count }, (_, index) => <Placeholder key={index} shape={shape} />)
}

function StudySkeleton({ layout }: { layout: StudyLayout }) {
  return <div className="v2-panel v2-study-skeleton">
    {layout !== 'guide' && <div className="v2-study-skeleton-toolbar">
      <Placeholder shape="track" />
      <Placeholder shape="counter" />
    </div>}
    <div className={'v2-study-skeleton-body v2-study-skeleton-body--' + layout}>
      <Placeholder shape="line" />
      <Placeholder shape="short-line" />
      {layout === 'study' ? <Rows count={4} /> : layout === 'recall' ? <Placeholder shape="row" />
        : <Placeholder shape={layout === 'guide' ? 'video' : 'response'} />}
      {layout === 'guide' && <Rows count={3} shape="line" />}
    </div>
  </div>
}

function LoadingContent({ layout }: { layout: V2LoadingLayout }): ReactNode {
  switch (layout) {
    case 'study':
    case 'recall':
    case 'writing':
    case 'guide':
      return <StudySkeleton layout={layout} />
    case 'courses':
      return <div className="v2-dashboard-courses" data-layout="pair">
        {[1, 2].map(card => <div className="v2-panel v2-dashboard-course" key={card}>
          <Placeholder shape="title" />
          <Placeholder shape="art" />
        </div>)}
      </div>
    case 'activities':
    case 'catalog':
      return <div className="v2-skeleton-stack">
        <Placeholder shape="title" />
        <div className={layout === 'activities' ? 'v2-activity-grid' : 'v2-course-grid'}>
          {[1, 2, 3, 4].map(card => <div key={card} className={layout === 'activities' ? 'v2-panel v2-activity' : 'v2-panel v2-course-card'}>
            <Placeholder shape="line" />
            <Placeholder shape="art" />
          </div>)}
        </div>
      </div>
    case 'topics':
      return <div className="v2-skeleton-stack">
        <div className="v2-cover-title"><Placeholder shape="title" /><Placeholder shape="art" /></div>
        <div className="v2-panel v2-panel-skeleton"><Rows count={6} /></div>
      </div>
    case 'welcome':
      return <div className="v2-panel v2-welcome-skeleton">
        <Placeholder shape="mascot" />
        <Placeholder shape="title" />
        <div className="v2-picker-options"><Rows count={6} /></div>
        <Placeholder shape="button" />
      </div>
    case 'rows':
      return <div className="v2-skeleton-stack"><Rows count={3} shape="list" /></div>
    default:
      return <div className={layout === 'form' ? 'v2-panel v2-center v2-panel-skeleton' : 'v2-panel v2-panel-skeleton'}>
        <Placeholder shape="title" />
        <Rows count={2} />
      </div>
  }
}

export function V2Loading({ message, layout = 'panel' }: { message: string; layout?: V2LoadingLayout }) {
  return <>
    <span className="sr-only" role="status">{message}</span>
    <div data-v2-skeleton={layout} aria-hidden="true"><LoadingContent layout={layout} /></div>
  </>
}

export function V2LoadingLine({ message, field = false }: { message?: string; field?: boolean }) {
  return <>
    {message && <span className="sr-only" role="status">{message}</span>}
    <Placeholder shape={field ? 'row' : 'caption'} />
  </>
}
