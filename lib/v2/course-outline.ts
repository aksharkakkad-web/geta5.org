import outline from '@/docs/design/screens/course/course-data.js'
import { getServerStudyPackages } from './study-server'

export type Topic = { id: string; title: string }
export type Unit = { id: number; title: string; period: string; topics: Topic[] }

export const worldOutline: Unit[] = outline
export const worldTopics = worldOutline.flatMap(unit => unit.topics)

const calcUnitTitles = [
  'Limits and Continuity',
  'Differentiation: Definition and Fundamental Properties',
  'Differentiation: Composite, Implicit, and Inverse Functions',
  'Contextual Applications of Differentiation',
  'Analytical Applications of Differentiation',
  'Integration and Accumulation of Change',
  'Differential Equations',
  'Applications of Integration',
]

export function selectWorldTopics(value: unknown): string[] {
  const selected = new Set(typeof value === 'string' ? value.split(',') : [])
  return worldTopics.filter(topic => selected.has(topic.id)).map(topic => topic.id)
}

export async function getV2CourseOutline(course: string): Promise<Unit[]> {
  if (course === 'world') return worldOutline
  const units = new Map<number, Unit>()
  for (const packet of await getServerStudyPackages()) {
    if (packet.course !== course) continue
    const unitId = Number(packet.topic.split('.')[0])
    const title = course === 'calc-ab' ? calcUnitTitles[unitId - 1] : undefined
    const unit = units.get(unitId) ?? { id: unitId, title: title ?? 'Unit ' + unitId, period: '', topics: [] }
    unit.topics.push({ id: packet.topic, title: packet.title })
    units.set(unitId, unit)
  }
  return [...units.values()].sort((a, b) => a.id - b.id).map(unit => course === 'calc-ab'
    ? { ...unit, topics: unit.topics.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true })) }
    : unit)
}

export function selectV2Topics(value: unknown, units: Unit[]): string[] {
  const selected = new Set(typeof value === 'string' ? value.split(',') : [])
  return units.flatMap(unit => unit.topics).filter(topic => selected.has(topic.id)).map(topic => topic.id)
}
