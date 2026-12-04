import { v2Route } from '@/lib/v2/routes'

export type UnitWrittenScope = { topics?: string; from?: 'activities'; preferredTopic?: string }

export function unitWrittenHref(unit: string, { topics, from, preferredTopic }: UnitWrittenScope) {
  const params = new URLSearchParams({ unit })
  if (topics) params.set('topics', topics)
  if (from) params.set('from', from)
  if (preferredTopic) params.set('preferredTopic', preferredTopic)
  return v2Route('/v2/study/written?' + params)
}
