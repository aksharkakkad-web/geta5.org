import { createClient } from '@supabase/supabase-js'
import { GET, PUT } from '@/app/api/v2/progress/draft/route'
import { requireProgressSession } from '@/lib/v2/progress-server'
import { releasedGradingPrompt } from '@/lib/v2/released-question'
import { releasedQuestionPoints } from '@/lib/v2/released-frq-score'
import { loadUnitWrittenPractice, type ReleasedEntry } from '@/lib/v2/unit-written'
import { getWorldReleasedQuestion } from '@/lib/v2/world-released-bank'
import reviewedQuestions from '@/docs/content/ap-world-history/released-questions.json'

jest.mock('@/lib/v2/progress-server', () => ({
  ...jest.requireActual('@/lib/v2/progress-server'),
  requireProgressSession: jest.fn(),
}))
jest.mock('@/lib/v2/unit-written', () => ({ loadUnitWrittenPractice: jest.fn() }))

const owner = '00000000-0000-4000-8000-000000000001'
const endpoint = 'https://geta5.test/api/v2/progress/draft?course=world&activity=material&topics='
const databaseFetch = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit | undefined]>()
const db = createClient('https://database.geta5.test', 'fixture-key', {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: (url, init) => databaseFetch(url, init) },
})
const saqId = 'world-2023-set2-saq-2'
const dbqId = 'world-2023-set1-dbq-1'
const leqId = 'world-2025-set1-leq-2'
const entries = [
  [saqId, 'saq'], [dbqId, 'dbq'], [leqId, 'leq'],
].map(([id, activity]) => {
  const known = reviewedQuestions[id as keyof typeof reviewedQuestions]
  return {
    id, activity, kind: 'released', label: id,
    maxPoints: releasedQuestionPoints[activity as keyof typeof releasedQuestionPoints],
    questionUrl: known.questionUrl, questionPage: known.questionPage, rubricUrl: 'https://apcentral.collegeboard.org/rubric.pdf',
  } as ReleasedEntry
})

function put(topics: string, draft: unknown) {
  return PUT(new Request(endpoint + encodeURIComponent(topics), {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ draft, revision: 1 }),
  }))
}

beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(requireProgressSession).mockResolvedValue({ db, userId: owner })
  jest.mocked(loadUnitWrittenPractice).mockResolvedValue({
    staging: false, units: [{ unit: '1', entries: [entries[0], entries[2]] }, { unit: '6', entries: [entries[1]] }],
  })
})

test('World marks enforce each approved unit and rubric maximum before writing', async () => {
  for (const [unit, id, invalidScore] of [['1', saqId, 4], ['1', leqId, 7], ['6', dbqId, 8], ['1', dbqId, 0]] as const) {
    const response = await put('written:' + unit, { [id]: invalidScore })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'invalid_released_marks' })
  }
  expect(databaseFetch).not.toHaveBeenCalled()

  const draft = { [saqId]: null, [leqId]: 0 }
  databaseFetch.mockResolvedValueOnce(Response.json({ status: 'saved', draft, revision: 2 }))
  const response = await put('written:1', draft)
  expect(await response.json()).toEqual({ draft, revision: 2 })
  const [, request] = databaseFetch.mock.calls[0]
  expect(JSON.parse(String(request?.body))).toMatchObject({
    p_user_id: owner, p_activity: 'material', p_course: 'world', p_topics: 'written:1', p_draft: draft, p_revision: 1,
  })

  databaseFetch.mockResolvedValueOnce(Response.json({ status: 'saved', draft: [saqId], revision: 2 }))
  expect((await put('written:1', [saqId])).status).toBe(200)
})

test('World response drafts must belong to a released question in the approved bank', async () => {
  const response = await put('released:world-2024-saq-99', 'Unlisted question')
  expect(response.status).toBe(400)
  expect(databaseFetch).not.toHaveBeenCalled()

  databaseFetch.mockResolvedValueOnce(Response.json({ draft: { A: 'Saved response' }, revision: 2 }))
  const read = await GET(new Request(endpoint + encodeURIComponent('released:' + saqId)))
  expect(await read.json()).toEqual({ draft: { A: 'Saved response' }, revision: 2 })
  const [url] = databaseFetch.mock.calls[0]
  const params = new URL(String(url)).searchParams
  expect(params.get('user_id')).toBe('eq.' + owner)
  expect(params.get('topics')).toBe('eq.released:' + saqId)
})

test('World released prompts follow the approved source and grading prompt uses the question format', () => {
  const [saq, dbq, leq] = entries
  expect(getWorldReleasedQuestion(saq)?.parts.map(part => part.label)).toEqual(['A', 'B', 'C'])
  expect(getWorldReleasedQuestion({ ...saq, questionPage: 999 })).toBeUndefined()
  expect(getWorldReleasedQuestion(dbq)?.sourceLinkLabel).toBe('Read the documents')
  expect(getWorldReleasedQuestion(leq)?.sourceLinkLabel).toBeUndefined()
  const prompt = releasedGradingPrompt({
    label: dbq.label, questionHref: dbq.questionUrl, rubricHref: dbq.rubricUrl, draft: 'Essay draft',
    question: getWorldReleasedQuestion(dbq), course: 'AP World History: Modern', maxPoints: dbq.maxPoints,
  })
  expect(prompt).toContain('out of 7')
  expect(prompt).toContain('Essay prompt:')
  expect(prompt).toContain('Essay draft')
})
