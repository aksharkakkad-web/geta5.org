import ReactMarkdown from 'react-markdown'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import type { CalcFigure as Figure, GuideBlock } from '@/lib/v2/study-types'
import 'katex/dist/katex.min.css'

const remarkPlugins = [remarkMath]
const rehypePlugins = [rehypeKatex]

export function CalcMath({ children, inline = false }: { children: string; inline?: boolean }) {
  return <ReactMarkdown skipHtml remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins}
    components={inline ? { p: ({ children }) => <>{children}</> } : undefined}>{children}</ReactMarkdown>
}

export function CalcBlocks({ blocks }: { blocks: GuideBlock[] }) {
  return <>{blocks.map((block, index) => block.type === 'markdown'
    ? <CalcMath key={index}>{block.markdown}</CalcMath>
    : <div className="g5-learning-table-scroll" key={index} role="region" aria-label="Question table" tabIndex={0}>
      <table className="g5-learning-table" data-columns={block.columns.length}>
        <thead><tr>{block.columns.map((value, column) => <th scope="col" key={column}><CalcMath inline>{value}</CalcMath></th>)}</tr></thead>
        <tbody>{block.rows.map((row, index) => <tr key={index}>{row.map((value, column) => column === 0
          ? <th scope="row" key={column}><CalcMath inline>{value}</CalcMath></th>
          : <td key={column}><CalcMath inline>{value}</CalcMath></td>)}</tr>)}</tbody>
      </table>
    </div>)}</>
}

export function CalcFigure({ figure }: { figure: Figure }) {
  return <figure className="g5-learning-figure calc-study-figure">
    <img src={figure.src} alt={figure.alt} loading="lazy" />
    {(figure.caption || figure.credit) && <figcaption><CalcMath inline>{figure.caption ?? figure.credit!}</CalcMath></figcaption>}
  </figure>
}
