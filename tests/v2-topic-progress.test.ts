import { createClient } from '@supabase/supabase-js'
import { GET } from '@/app/api/v2/progress/topics/route'
import { requireProgressSession } from '@/lib/v2/progress-server'
import { ProgressError } from '@/lib/v2/progress-validation'
import { getServerStudyPackages } from '@/lib/v2/study-server'
import type { StudyPackage } from '@/lib/v2/study-types'
import { loadUnitWrittenPractice } from '@/lib/v2/unit-written'
import { loadHistoryReleasedPractice } from '@/lib/v2/course-release'

jest.mock('@/lib/v2/progress-server', () => ({
  ...jest.requireActual('@/lib/v2/progress-server'),
  requireProgressSession: jest.fn(),
}))
jest.mock('@/lib/v2/study-server', () => ({ getServerStudyPackages: jest.fn() }))
jest.mock('@/lib/v2/unit-written', () => ({ loadUnitWrittenPractice: jest.fn() }))
jest.mock('@/lib/v2/course-release', () => ({ loadHistoryReleasedPractice: jest.fn() }))

const owner = '00000000-0000-4000-8000-000000000001'
const endpoint = 'https://geta5.test/api/v2/progress/topics'
const databaseFetch = jest.fn<Promise<Response>, [string]>()
const db = createClient('https://database.geta5.test', 'fixture-key', {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: (url) => databaseFetch(String(url)) },
})

function packet(topic: string, mcqs: string[], saq?: string, course = 'world'): StudyPackage {
  return {
    course, topic, title: topic, version: `world-${topic}:v2`,
    activities: {
      ...(mcqs.length ? { mcq: { questions: mcqs.map(id => ({ id, question: 'Example question', choices: [] })) } } : {}),
      ...(saq ? { saq: { id: saq, label: 'Example SAQ', parts: [], criteria: [] } } : {}),
    },
  }
}

function receipt(item_id: string, item_version: string, activity = 'mcq') {
  return { item_id, item_version, activity, answer: 'Excluded from the response' }
}

beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(requireProgressSession).mockResolvedValue({ db, userId: owner })
  jest.mocked(getServerStudyPackages).mockResolvedValue([])
  jest.mocked(loadUnitWrittenPractice).mockResolvedValue(null)
  databaseFetch.mockImplementation(async () => Response.json([]))
})

test('counts distinct current MCQs and only exact-version original writing in the requested unit', async () => {
  jest.mocked(getServerStudyPackages).mockResolvedValue([
    packet('1.1', ['east-asia:one', 'east-asia-two']), packet('1.2', ['dar-al-islam'], 'original-saq'),
    packet('1.3', [], 'released-saq'), packet('1.4', [], 'unlisted-saq'), packet('2.1', ['trade']),
    packet('1.2', ['different-course'], undefined, 'bio'),
  ])
  jest.mocked(loadUnitWrittenPractice).mockResolvedValue({ staging: false, units: [{ unit: '1', entries: [
    { kind: 'original', id: 'original-saq', activity: 'saq', label: 'Original', topic: '1.2', revision: 'world-1.2:v2' },
    { kind: 'released', id: 'released-saq', activity: 'saq', label: 'Released', maxPoints: 3, questionUrl: '', rubricUrl: '' },
  ] }] })
  databaseFetch.mockResolvedValueOnce(Response.json([
    receipt('east-asia:one', 'world-1.1:v2'), receipt('east-asia:one', 'world-1.1:v2'),
    receipt('east-asia-two', 'world-1.1:v1'), receipt('east-asia-two', 'world-1.2:v2'),
    receipt('dar-al-islam', 'world-1.2:v2'), receipt('original-saq', 'world-1.2:v1', 'saq'),
    receipt('released-saq', 'world-1.3:v2', 'saq'),
  ]))
  databaseFetch.mockResolvedValueOnce(Response.json([receipt('original-saq', 'world-1.2:v2', 'saq')]))

  const request = new Request(endpoint + '?unit=1&user_id=ignored', { headers: { 'X-GetA5-Account': 'fixture-context' } })
  const response = await GET(request)
  expect(requireProgressSession).toHaveBeenCalledWith(request)
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  expect(await response.json()).toEqual({ topics: {
    '1.1': { mcq: { answered: 1, total: 2 }, written: null },
    '1.2': { mcq: { answered: 1, total: 1 }, written: 'completed' },
    '1.3': { mcq: null, written: null },
    '1.4': { mcq: null, written: null },
  } })
  const [initial, followup] = databaseFetch.mock.calls.map(([url]) => new URL(url).searchParams)
  expect(initial.get('user_id')).toBe(`eq.${owner}`)
  expect(initial.get('source')).toBe('eq.practice')
  expect(initial.get('select')).toBe('item_id,item_version,activity')
  expect(initial.get('or')).toContain('and(activity.eq.mcq,item_version.eq."world-1.1:v2",item_id.in.("east-asia:one","east-asia-two"))')
  expect(initial.get('or')).toContain('and(activity.eq.saq,item_version.eq."world-1.2:v2",item_id.in.("original-saq"))')
  expect(initial.get('or')).not.toMatch(/released-saq|unlisted-saq|trade|different-course/)
  expect(followup.get('or')).not.toMatch(/east-asia:one|dar-al-islam/)
})

test('handles an empty history and leaves writing incomplete only for a trackable original', async () => {
  jest.mocked(getServerStudyPackages).mockResolvedValue([packet('1.2', ['current-mcq'], 'original-saq')])
  const writing = { kind: 'original', id: 'original-saq', activity: 'saq', label: 'Original', topic: '1.2' } as const
  const setRevision = (revision: string) => jest.mocked(loadUnitWrittenPractice).mockResolvedValue({
    staging: false, units: [{ unit: '1', entries: [{ ...writing, revision }] }],
  })
  setRevision('world-1.2:v2')
  const active = await GET(new Request(endpoint + '?unit=1'))
  expect(await active.json()).toEqual({ topics: { '1.2': { mcq: { answered: 0, total: 1 }, written: 'incomplete' } } })
  setRevision('world-1.2:v1')
  const stale = await GET(new Request(endpoint + '?unit=1'))
  expect(await stale.json()).toEqual({ topics: { '1.2': { mcq: { answered: 0, total: 1 }, written: null } } })
})

test('new reads can confirm completion even when repeats fill the preceding receipt page', async () => {
  jest.mocked(getServerStudyPackages).mockResolvedValue([packet('1.1', ['first', 'last'])])
  databaseFetch.mockResolvedValueOnce(Response.json(Array.from({ length: 100 }, () => receipt('first', 'world-1.1:v2'))))
  databaseFetch.mockResolvedValueOnce(Response.json([receipt('last', 'world-1.1:v2')]))
  const response = await GET(new Request(endpoint + '?unit=1'))
  expect(await response.json()).toEqual({ topics: { '1.1': { mcq: { answered: 2, total: 2 }, written: null } } })
  expect(databaseFetch).toHaveBeenCalledTimes(2)
})

test('keeps request URLs bounded for long IDs and large banks', async () => {
  const ids = Array.from({ length: 150 }, (_, index) => `${index}${':'.repeat(100)}`)
  jest.mocked(getServerStudyPackages).mockResolvedValue([packet('1.1', ids)])
  const response = await GET(new Request(endpoint + '?unit=1'))
  expect(await response.json()).toEqual({ topics: { '1.1': { mcq: { answered: 0, total: 150 }, written: null } } })
  expect(databaseFetch.mock.calls.length).toBeGreaterThan(1)
  expect(databaseFetch.mock.calls.every(([url]) => url.length < 6000)).toBe(true)
})

test.each(['', '?unit=0', '?unit=10', '?unit=02', '?unit=1&unit=2'])('rejects an invalid unit %s', async (suffix) => {
  const response = await GET(new Request(endpoint + suffix))
  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: 'invalid_unit' })
  expect(requireProgressSession).not.toHaveBeenCalled()
})

test.each([[401, 'sign_in_required'], [409, 'account_changed'], [503, 'persistence_unconfigured']])(
  'returns %s when progress cannot be read for the current account', async (status, error) => {
    jest.mocked(requireProgressSession).mockRejectedValue(new ProgressError(status as number, String(error)))
    const response = await GET(new Request(endpoint + '?unit=1'))
    expect(response.status).toBe(status)
    expect(await response.json()).toEqual({ error })
    expect(getServerStudyPackages).not.toHaveBeenCalled()
    expect(databaseFetch).not.toHaveBeenCalled()
  },
)

test('reports failed receipt reads as unavailable without sending incomplete counts', async () => {
  jest.mocked(getServerStudyPackages).mockResolvedValue([packet('1.1', ['current-mcq'])])
  databaseFetch.mockResolvedValueOnce(Response.json({ message: 'Internal database error' }, { status: 400 }))
  const response = await GET(new Request(endpoint + '?unit=1'))
  expect(response.status).toBe(503)
  expect(await response.json()).toEqual({ error: 'persistence_unavailable' })
})

test('scopes APUSH topic badges to its active MCQs and authored writing receipts', async () => {
  jest.replaceProperty(process, 'env', { ...process.env, GETA5_V2_HISTORY_COURSES_ROUTES: '1' })
  try {
    const history = packet('1.2', ['apush-one', 'apush-two'], 'apush-saq', 'apush')
    history.activities.leq = { id: 'apush-essay', label: 'Essay', parts: [], criteria: [] }
    jest.mocked(getServerStudyPackages).mockResolvedValue([history, packet('1.2', ['world-one'], 'world-saq')])
    jest.mocked(loadHistoryReleasedPractice).mockResolvedValue({ staging: false, units: [{ unit: '1', entries: [
      { kind: 'original', id: 'apush-saq', activity: 'saq', label: 'Original SAQ', topic: '1.2', revision: history.version },
      { kind: 'original', id: 'apush-essay', activity: 'leq', label: 'Original LEQ', topic: '1.2', revision: history.version },
      { kind: 'released', id: 'apush-released', activity: 'leq', label: 'Released', maxPoints: 6, questionUrl: '', rubricUrl: '' },
    ] }] })
    databaseFetch.mockResolvedValueOnce(Response.json([
      receipt('apush-one', history.version),
      receipt('apush-saq', history.version, 'saq'),
      receipt('apush-essay', 'old-catalog-version', 'leq'),
    ]))
    const response = await GET(new Request(endpoint + '?unit=1&course=apush'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ topics: { '1.2': { mcq: { answered: 1, total: 2 }, written: 'incomplete' } } })
    const [first] = databaseFetch.mock.calls
    expect(new URL(first[0]).searchParams.get('or')).toMatch(/apush-one.*apush-saq.*apush-essay/)
    expect(new URL(first[0]).searchParams.get('or')).not.toMatch(/world-one|world-saq|apush-released/)
  } finally {
    jest.restoreAllMocks()
  }
})
