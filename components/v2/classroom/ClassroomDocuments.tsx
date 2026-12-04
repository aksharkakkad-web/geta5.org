import type { WrittenQuestion } from '@/lib/v2/classroom-model'

export default function ClassroomDocuments({ documents }: { documents: WrittenQuestion['documents'] }) {
  if (!documents?.length) return null
  return <section className="v2-classroom-stimulus" aria-label="Source documents">
    <h3>Source documents</h3>
    {documents.map(document => <details className="v2-classroom-detail" key={document.number}>
      <summary>Document {document.number}</summary>
      <p className="g5-muted">{document.source}</p>
      {document.content && <p>{document.content}</p>}
      {document.image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="v2-classroom-document" src={document.image} alt={`Document ${document.number}`} loading="lazy" referrerPolicy="no-referrer" />
      )}
    </details>)}
  </section>
}
