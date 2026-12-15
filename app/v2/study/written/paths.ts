import { v2Route } from '@/lib/v2/routes'

export type UnitWrittenScope = { course?: 'world' | 'calc-ab' | 'apush' | 'gov'; topics?: string; from?: 'activities'; preferredTopic?: string }

export function unitWrittenHref(unit: string, { course, topics, from, preferredTopic }: UnitWrittenScope, question?: string) {
  const params = new URLSearchParams({ unit })
  if (course && course !== 'world') params.set('course', course)
  if (topics) params.set('topics', topics)
  if (from) params.set('from', from)
  if (preferredTopic) params.set('preferredTopic', preferredTopic)
  if (question) params.set('question', question)
  return v2Route('/v2/study/written?' + params)
}
