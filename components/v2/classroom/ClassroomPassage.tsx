import { SourceReferences, SourceTable } from '@/components/v2/study/PassageParts'
import StimulusImage from '@/components/v2/study/StimulusImage'
import type { WrittenPassage } from '@/lib/v2/study-types'

/** The frozen SAQ source, in the same order as individual study. Every string renders as literal text. */
export default function ClassroomPassage({ passage }: { passage: WrittenPassage }) {
  return <section className="v2-classroom-passage" aria-label="Source">
    {passage.title && <h3>{passage.title}</h3>}
    {passage.image && <StimulusImage image={passage.image} />}
    {passage.text !== undefined && <blockquote>{passage.text}</blockquote>}
    {passage.table && <SourceTable table={passage.table} title={passage.title} />}
    <p className="g5-caption">{passage.attribution}</p>
    {passage.note && <p className="g5-caption g5-muted">{passage.note}</p>}
    {passage.references?.length ? <SourceReferences references={passage.references} /> : null}
  </section>
}
