import type { WrittenActivity } from './study-types'

export const releasedQuestionPoints = { frq: 9, saq: 3, dbq: 7, leq: 6 } as const satisfies Record<WrittenActivity | 'frq', number>
export type ReleasedScoreLimits = Readonly<Record<string, number>>

// A key marks completion. Null means the student finished without reporting points.
export type ReleasedMarksDraft = Record<string, number | null>

export function isReleasedScore(value: unknown, maxPoints: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= maxPoints
}

export function readReleasedMarks(draft: unknown, limits: ReleasedScoreLimits): ReleasedMarksDraft {
  const ids = Object.keys(limits)
  if (Array.isArray(draft)) {
    return Object.fromEntries(ids.filter(id => draft.includes(id)).map(id => [id, null]))
  }
  if (!draft || typeof draft !== 'object') return {}
  const scores = draft as Record<string, unknown>
  return Object.fromEntries(ids.flatMap(id => {
    const score = scores[id]
    return score === null || isReleasedScore(score, limits[id]) ? [[id, score]] : []
  }))
}

export function updateReleasedMarks(draft: ReleasedMarksDraft, id: string, score?: number | null): ReleasedMarksDraft {
  const next = { ...draft }
  if (score === undefined && Object.hasOwn(next, id)) delete next[id]
  else next[id] = score ?? null
  return next
}
