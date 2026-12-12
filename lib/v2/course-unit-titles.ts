import outline from '@/docs/design/screens/course/course-data.js'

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

export function courseUnitTitle(course: string, id: number) {
  if (course === 'world') return outline.find((unit: { id: number; title: string }) => unit.id === id)?.title
  if (course === 'calc-ab') return calcUnitTitles[id - 1]
  return undefined
}
