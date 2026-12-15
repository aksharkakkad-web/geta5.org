import { isHttpsUrl, type WrittenPassage } from '@/lib/v2/study-types'

function sourceEmphasis(text: string) {
  return text.split(/(\*\*[^*\r\n]+\*\*)/).map((part, index) =>
    index % 2 === 0 ? part : <strong key={index}>{part.slice(2, -2)}</strong>)
}

export function SourcePassage({ text }: { text: string }) {
  // Numbered source labels sometimes start on a single newline within one stimulus.
  const paragraphs = text.trim().split(/\r?\n(?:[ \t]*\r?\n)+|\r?\n(?=(?:Source|Passage|Note|Document) [A-Z0-9]+[.: —–])/)
  return <div className="study-source-passage">
    {paragraphs.filter(Boolean).map((paragraph, index) => {
      const [first, ...rest] = paragraph.split(/\r?\n/)
      const provenance = first.length < 240 && (
        /^(?:Source|Passage|Note|Document) [A-Z0-9]+[.: —–]/.test(first) || first.endsWith(':')
      )
      return <div className="study-source-paragraph" key={index}>
        {provenance && <p className="study-source-byline">{sourceEmphasis(first)}</p>}
        {(!provenance || rest.length > 0) && <p>{sourceEmphasis(provenance ? rest.join('\n') : paragraph)}</p>}
      </div>
    })}
  </div>
}

/** An original source table: column headers, and the first cell of each row as its row header. */
export function SourceTable({ table, title }: { table: NonNullable<WrittenPassage['table']>; title?: string }) {
  return <div className="g5-learning-table-scroll" role="region" aria-label={title ?? 'Source table'} tabIndex={0}>
    <table className="g5-learning-table" data-columns={table.columns.length}>
      <thead><tr>{table.columns.map((column, index) => <th key={index} scope="col">{column}</th>)}</tr></thead>
      <tbody>{table.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => column === 0
        ? <th key={column} scope="row">{cell}</th> : <td key={column}>{cell}</td>)}</tr>)}</tbody>
    </table>
  </div>
}

export function SourceReferences({ references }: { references: NonNullable<WrittenPassage['references']> }) {
  return <details className="study-source-references">
    <summary>Sources</summary>
    <ul>{references.map((reference, index) => {
      const name = [reference.creator, reference.title, reference.publisher, reference.date].filter(Boolean).join(', ')
      return <li key={index}>
        {isHttpsUrl(reference.url) ? <a href={reference.url} target="_blank" rel="noopener noreferrer">{name} ↗</a> : name}
        {reference.locator ? <> · {reference.locator}</> : null}
        {reference.note ? <> · {reference.note}</> : null}
      </li>
    })}</ul>
  </details>
}
