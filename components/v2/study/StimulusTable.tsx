import { Fragment } from 'react'
import { isHttpsUrl, writtenReferenceText, type McqStimulusTable } from '@/lib/v2/study-types'

/** Literal source text; only **bold** is interpreted, so "1. First city" or a footnote asterisk stays as written. */
function Text({ value }: { value: string }) {
  return <>{value.split(/\*\*([^*\n]+)\*\*/).map((part, index) =>
    index % 2 ? <strong key={index}>{part}</strong> : <Fragment key={index}>{part}</Fragment>)}</>
}

/** A table stimulus for MCQ practice and classroom views, using the guide's table conventions. */
export default function StimulusTable({ table }: { table: McqStimulusTable }) {
  return <>
    {table.blocks.map((block, position) => block.type === 'markdown'
      ? <p key={position}><Text value={block.markdown} /></p>
      : <div className="g5-learning-table-scroll" key={position} role="region" tabIndex={0}
          aria-label={'Table: ' + block.columns.join(', ').replaceAll('**', '')}>
          <table className="g5-learning-table" data-columns={block.columns.length}>
            <thead><tr>{block.columns.map((column, index) => <th scope="col" key={index}><Text value={column} /></th>)}</tr></thead>
            <tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((value, index) => index === 0
              ? <th scope="row" key={index}><Text value={value} /></th>
              : <td key={index}><Text value={value} /></td>)}</tr>)}</tbody>
          </table>
        </div>)}
    <details className="study-source-references">
      <summary>Sources</summary>
      <ul>{table.references.map((reference, index) => <li key={index}>
        {writtenReferenceText({ ...reference, url: undefined })}
        {isHttpsUrl(reference.url) && <> <a href={reference.url} target="_blank" rel="noopener noreferrer">
          Source<span className="course-sr-only"> (opens in a new tab)</span></a></>}
      </li>)}</ul>
    </details>
  </>
}
