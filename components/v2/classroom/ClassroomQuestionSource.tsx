import type { WrittenQuestion } from '@/lib/v2/classroom-model'

export default function ClassroomQuestionSource({ source }: { source?: WrittenQuestion['source'] }) {
  if (!source) return null
  return <p className="v2-classroom-stimulus">
    <a className="g5-link" href={source.url} target="_blank" rel="noopener noreferrer">{source.label}</a>
  </p>
}
