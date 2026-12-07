export function V2Loading({ message, layout = 'panel' }: {
  message: string
  layout?: 'courses' | 'study' | 'panel' | 'form'
}) {
  return <>
    <span className="sr-only" role="status">{message}</span>
    {layout === 'courses' ? <div className="v2-panel v2-world-study v2-course-skeleton" aria-hidden="true">
      <div className="v2-world-study-copy">
        <span className="v2-placeholder v2-placeholder--title" />
        <span className="v2-placeholder v2-placeholder--button" />
      </div>
      <span className="v2-placeholder v2-placeholder--art" />
    </div> : layout === 'study' ? <div className="v2-panel v2-study-skeleton" aria-hidden="true">
      <div className="v2-study-skeleton-toolbar">
        <span className="v2-placeholder v2-placeholder--track" />
        <span className="v2-placeholder v2-placeholder--counter" />
      </div>
      <div className="v2-study-skeleton-body">
        <span className="v2-placeholder v2-placeholder--line" />
        <span className="v2-placeholder v2-placeholder--short-line" />
        {[1, 2, 3, 4].map(row => <span key={row} className="v2-placeholder v2-placeholder--row" />)}
      </div>
    </div> : <div className={layout === 'form' ? 'v2-panel v2-center v2-panel-skeleton' : 'v2-panel v2-panel-skeleton'} aria-hidden="true">
      <span className="v2-placeholder v2-placeholder--title" />
      <span className="v2-placeholder v2-placeholder--row" />
      <span className="v2-placeholder v2-placeholder--row" />
    </div>}
  </>
}
