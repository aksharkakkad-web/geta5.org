import { v2RequestOrigin } from '@/lib/v2/http'
import calcReleased from '@/docs/content/ap-calculus-ab/released-frq/catalog.json'
import { v2Courses } from './shell'
import { isReleasedScore, releasedQuestionPoints, type ReleasedScoreLimits } from './released-frq-score'
import { isHistoryReleaseCourse, usesHistoryCourses } from './routes'

const COURSES = new Set<string>(v2Courses.map(course => course.id))
const ACTIVITIES = new Set(['mcq', 'vocab', 'saq', 'dbq', 'leq', 'guide', 'numeric'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ITEM_ID = /^[a-z0-9][a-z0-9._:-]{0,119}$/i
const VERSION = /^[a-z0-9][a-z0-9._-]{0,119}$/i
const TOPIC = /^[1-9]\d?\.[1-9]\d?$/
const MAX_REQUEST_BYTES = 64 * 1024
export const calcReleasedScoreLimits: ReleasedScoreLimits = Object.fromEntries(calcReleased.items.map(({ id }) => [id, releasedQuestionPoints.frq]))

export class ProgressError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code)
    this.name = 'ProgressError'
  }
}

function objectPayload(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ProgressError(400, 'invalid_payload')
  }
  return value as Record<string, unknown>
}

export async function readProgressJson(request: Request): Promise<unknown> {
  const origin = request.headers.get('origin')
  if (origin !== null && origin !== v2RequestOrigin(request)) {
    throw new ProgressError(403, 'cross_origin')
  }
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ProgressError(415, 'expected_json')
  }
  if (Number(request.headers.get('content-length')) > MAX_REQUEST_BYTES) {
    throw new ProgressError(413, 'request_too_large')
  }
  const reader = request.body?.getReader()
  if (!reader) throw new ProgressError(400, 'invalid_json')

  let bytes = 0
  let text = ''
  const decoder = new TextDecoder('utf-8', { fatal: true })
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_REQUEST_BYTES) {
        await reader.cancel().catch(() => undefined)
        throw new ProgressError(413, 'request_too_large')
      }
      text += decoder.decode(value, { stream: true })
    }
    return JSON.parse(text + decoder.decode())
  } catch (error) {
    if (error instanceof ProgressError) throw error
    throw new ProgressError(400, 'invalid_json')
  } finally {
    reader.releaseLock()
  }
}

export function parseCourses(value: unknown): string[] {
  const { courses } = objectPayload(value)
  if (!Array.isArray(courses) || courses.length > COURSES.size ||
      !courses.every((course): course is string => typeof course === 'string' && COURSES.has(course))) {
    throw new ProgressError(400, 'invalid_courses')
  }
  return [...new Set(courses)]
}

export function parseAttempt(value: unknown) {
  const record = objectPayload(value)
  const { id, sessionId, itemId, itemVersion, answer } = record
  if (typeof id !== 'string' || !UUID.test(id) ||
      typeof sessionId !== 'string' || !UUID.test(sessionId) ||
      typeof itemId !== 'string' || !ITEM_ID.test(itemId) ||
      (itemVersion !== undefined && (typeof itemVersion !== 'string' || !VERSION.test(itemVersion))) || !Object.hasOwn(record, 'answer')) {
    throw new ProgressError(400, 'invalid_attempt')
  }
  return { id, sessionId, itemId, answer, ...(typeof itemVersion === 'string' ? { itemVersion } : {}) }
}

export function parseDraftScope(params: URLSearchParams) {
  const course = params.get('course')
  const activity = params.get('activity')
  const rawTopics = params.get('topics')
  const version = params.get('version')
  if (version !== null && !VERSION.test(version)) throw new ProgressError(400, 'invalid_draft_scope')
  if (course && COURSES.has(course) && activity === 'material' && rawTopics === 'selection' && version === null) {
    return { course, activity, topics: rawTopics }
  }
  if (activity === 'material' && version === null && rawTopics) {
    const releasedId = rawTopics.startsWith('released:') ? rawTopics.slice('released:'.length) : null
    if ((course === 'world' && (/^written:[1-9]$/.test(rawTopics) || (releasedId?.startsWith('world-') && ITEM_ID.test(releasedId)))) ||
        (course === 'calc-ab' && (rawTopics === 'written:all' || (releasedId && Object.hasOwn(calcReleasedScoreLimits, releasedId)))) ||
        (isHistoryReleaseCourse(course) && usesHistoryCourses() &&
          (/^written:[1-9]$/.test(rawTopics) || (releasedId?.startsWith(course + '-') && ITEM_ID.test(releasedId))))) {
      return { course, activity, topics: rawTopics }
    }
  }
  const topics = rawTopics?.split(',').map((topic) => topic.trim()) ?? []
  if (!course || !COURSES.has(course) || !activity || !ACTIVITIES.has(activity) ||
      topics.length === 0 || topics.length > 125 || topics.some((topic) => !TOPIC.test(topic))) {
    throw new ProgressError(400, 'invalid_draft_scope')
  }
  const topicKey = [...new Set(topics)].sort().join(',') + (version ? '@' + version : '')
  if (topicKey.length > 750) throw new ProgressError(400, 'invalid_draft_scope')
  return { course, activity, topics: topicKey }
}

export function parseDraft(value: unknown) {
  const record = objectPayload(value)
  const { draft, revision } = record
  if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 0 ||
      revision >= 2_147_483_647 || !Object.hasOwn(record, 'draft')) {
    throw new ProgressError(400, 'invalid_draft')
  }
  return { draft, revision }
}

export function validateReleasedMarks(draft: unknown, limits: ReleasedScoreLimits) {
  const entries = Array.isArray(draft)
    ? draft.map(id => [id, null])
    : Object.entries(objectPayload(draft))
  if (entries.length > Object.keys(limits).length || entries.some(([id, score]) =>
    typeof id !== 'string' || !Object.hasOwn(limits, id) ||
    (score !== null && !isReleasedScore(score, limits[id])))) {
    throw new ProgressError(400, 'invalid_released_marks')
  }
}
