import { GET, PUT } from '@/app/api/v2/progress/draft/route'
import { GET as readFigure } from '@/app/v2/study/written/stimulus/[filename]/route'
import { mayReadRestrictedMaterial } from '@/app/v2/study/access'
import { loadHistoryReleasedPractice, readHistoryReleasedFigure } from '@/lib/v2/course-release'
import { requireProgressSession } from '@/lib/v2/progress-server'
import { ProgressError } from '@/lib/v2/progress-validation'
import type { ReleasedEntry } from '@/lib/v2/unit-written'

jest.mock('@/lib/v2/progress-server', () => ({
  ...jest.requireActual('@/lib/v2/progress-server'), requireProgressSession: jest.fn(),
}))
jest.mock('@/lib/v2/course-release', () => ({ loadHistoryReleasedPractice: jest.fn(), readHistoryReleasedFigure: jest.fn() }))
jest.mock('@/app/v2/study/access', () => ({ mayReadRestrictedMaterial: jest.fn() }))

const endpoint = 'https://geta5.test/api/v2/progress/draft'
const actor = '00000000-0000-4000-8000-000000000601'
const gov1 = 'gov-u1-released-2026-q2'
const gov2 = 'gov-u2-released-2025-q4'
const ush1 = 'apush-u1-released-2026-leq-2'
const rpc = jest.fn()
const filters: [string, string][] = []
const select = {
  eq(field: string, value: string) {
    filters.push([field, value])
    return this
  },
  maybeSingle: jest.fn(),
}
const db = {
  from: jest.fn().mockReturnValue({ select: () => select }),
  rpc,
} as unknown as Awaited<ReturnType<typeof requireProgressSession>>['db']

function release(id: string, maxPoints: number, activity: ReleasedEntry['activity'] = 'frq'): ReleasedEntry {
  return { kind: 'released', id, activity, maxPoints, label: id, questionUrl: '', rubricUrl: '' }
}

function scope(course: string, topics: string) {
  return endpoint + '?' + new URLSearchParams({ course, topics, activity: 'material' })
}

function save(course: string, topics: string, draft: unknown, origin = 'https://geta5.test') {
  return PUT(new Request(scope(course, topics), {
    method: 'PUT', headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ draft, revision: 0, userId: 'client-cannot-select-owner' }),
  }))
}

beforeEach(() => {
  jest.resetAllMocks()
  filters.length = 0
  jest.replaceProperty(process, 'env', { ...process.env, GETA5_V2_HISTORY_COURSES_ROUTES: '1' })
  jest.mocked(requireProgressSession).mockResolvedValue({ db, userId: actor })
  jest.mocked(db.from).mockReturnValue({ select: () => select } as never)
  select.maybeSingle.mockResolvedValue({ data: null, error: null })
  jest.mocked(loadHistoryReleasedPractice).mockImplementation(async course => ({
    staging: false,
    units: course === 'gov'
      ? [{ unit: '1', entries: [release(gov1, 4)] }, { unit: '2', entries: [release(gov2, 6)] }]
      : [{ unit: '1', entries: [release(ush1, 6, 'leq')] }],
  }))
  rpc.mockImplementation(async (_name, args) => ({ data: { draft: args.p_draft, revision: args.p_revision + 1 }, error: null }))
})

afterEach(() => jest.restoreAllMocks())

test('persists scores and responses for the verified account in the exact course and unit scope', async () => {
  const marks = { [gov1]: 4 }
  const response = await save('gov', 'written:1', marks)
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ draft: marks, revision: 1 })
  expect(rpc).toHaveBeenCalledWith('v2_save_draft', {
    p_user_id: actor, p_activity: 'material', p_course: 'gov', p_topics: 'written:1', p_draft: marks, p_revision: 0,
  })

  const original = await save('apush', 'released:' + ush1, 'Example essay response')
  expect(original.status).toBe(200)
  const retrieved = await GET(new Request(scope('apush', 'released:' + ush1)))
  expect(retrieved.status).toBe(200)
  expect(filters).toEqual([['user_id', actor], ['activity', 'material'], ['course', 'apush'], ['topics', 'released:' + ush1]])
})

test.each([
  ['gov', 'written:1', { [gov1]: 5 }, 'invalid_released_marks'],
  ['gov', 'written:1', { [gov2]: 3 }, 'invalid_released_marks'],
  ['apush', 'written:1', { [gov1]: 4 }, 'invalid_released_marks'],
  ['apush', 'released:' + gov1, 'cross-course answer', 'invalid_draft_scope'],
  ['gov', 'released:gov-u1-released-unknown', 'unknown answer', 'invalid_draft_scope'],
  ['gov', 'written:9', {}, 'invalid_draft_scope'],
])('rejects invalid %s scope %s or scoring payload before saving', async (course, topics, draft, error) => {
  const response = await save(course, topics, draft)
  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error })
  expect(rpc).not.toHaveBeenCalled()
})

test('requires the existing account match and same-origin checks before data is persisted', async () => {
  const crossOrigin = await save('gov', 'written:1', { [gov1]: 1 }, 'https://unrelated.test')
  expect(crossOrigin.status).toBe(403)
  jest.mocked(requireProgressSession).mockRejectedValue(new ProgressError(409, 'account_changed'))
  const changed = await save('gov', 'written:1', { [gov1]: 1 })
  expect(changed.status).toBe(409)
  expect(rpc).not.toHaveBeenCalled()
})

test('with the launch switch off, the history scope and licensed figures are unavailable', async () => {
  process.env.GETA5_V2_HISTORY_COURSES_ROUTES = '0'
  const filename = gov1 + '.png'
  expect((await save('gov', 'written:1', { [gov1]: 4 })).status).toBe(400)
  const request = new Request('https://geta5.test/v2/study/written/stimulus/' + filename)
  expect((await readFigure(request, { params: Promise.resolve({ filename }) })).status).toBe(404)
  expect(loadHistoryReleasedPractice).not.toHaveBeenCalled()
  expect(mayReadRestrictedMaterial).not.toHaveBeenCalled()
  expect(readHistoryReleasedFigure).not.toHaveBeenCalled()
})

test('only an authenticated material request can read a private FRQ figure', async () => {
  const filename = gov1 + '.png'
  const request = new Request('https://geta5.test/v2/study/written/stimulus/' + filename)
  const params = Promise.resolve({ filename })
  jest.mocked(mayReadRestrictedMaterial).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  expect((await readFigure(request, { params })).status).toBe(404)
  expect(readHistoryReleasedFigure).not.toHaveBeenCalled()
  jest.mocked(readHistoryReleasedFigure).mockResolvedValue(Buffer.from([1, 2, 3]))
  const figure = await readFigure(request, { params })
  expect(figure.status).toBe(200)
  expect(figure.headers.get('Cache-Control')).toBe('private, no-store')
  expect(figure.headers.get('Content-Type')).toBe('image/png')
  expect(readHistoryReleasedFigure).toHaveBeenCalledWith(filename)
})
