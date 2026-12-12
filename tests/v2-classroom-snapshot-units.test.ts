import { GET } from '@/app/api/v2/classroom/route'
import type { ClassroomSnapshot, TeacherRelease } from '@/lib/v2/classroom-model'
import { getProgressSession } from '@/lib/v2/progress-server'
import { createClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'

jest.mock('@/lib/v2/progress-server', () => ({ getProgressSession: jest.fn() }))

const actor = '5fa158ac-f1c3-446b-aad2-d343bbd22aac'
const release: TeacherRelease = {
  id: 'release', title: 'Practice', course: 'world', classId: 'class', className: 'Period 2',
  releaseAt: '2026-11-01T00:00:00Z', dueAt: '2026-11-02T00:00:00Z',
  questionCount: 4, eligible: 0, submitted: 0,
}
const snapshot: ClassroomSnapshot = {
  teacher: true, classes: [], memberships: [], studentReleases: [],
  teacherReleases: [release, { ...release, id: 'legacy' }],
}

function useDatabase(snapshot: ClassroomSnapshot, topicsResponse: () => Response) {
  const dbFetch = jest.fn(async (url: string | URL | Request) => {
    const endpoint = new URL(url instanceof Request ? url.url : url)
    return endpoint.pathname.endsWith('/rpc/v2_classroom_request')
      ? Response.json(snapshot)
      : topicsResponse()
  })
  const db = createClient('https://example.test', 'test-api-key', { global: { fetch: dbFetch } })
  jest.mocked(getProgressSession).mockResolvedValue({ configured: true, userId: actor, db })
  return dbFetch
}

const request = () => new NextRequest('https://geta5.app/api/v2/classroom')

test('attaches deduplicated unit IDs from a single read scoped to both teacher owners', async () => {
  const dbFetch = useDatabase(snapshot, () => Response.json([
    { id: release.id, assignment: { topics: ['9.1', '2.3', '2.4'] } },
    { id: 'legacy', assignment: { topics: ['unknown'] } },
    { id: 'unlisted', assignment: { topics: ['1.1'] } },
  ]))

  const response = await GET(request())
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    ...snapshot, teacherReleases: [{ ...release, unitIds: [2, 9] }, snapshot.teacherReleases[1]],
  })
  expect(dbFetch).toHaveBeenCalledTimes(2)
  const readUrl = new URL(String(dbFetch.mock.calls[1][0]))
  expect(readUrl.pathname).toBe('/rest/v1/v2_classroom_releases')
  expect(readUrl.searchParams.get('assignment.teacher_id')).toBe(`eq.${actor}`)
  expect(readUrl.searchParams.get('classroom.teacher_id')).toBe(`eq.${actor}`)
})

test('the existing snapshot still loads when optional unit metadata is unavailable', async () => {
  useDatabase(snapshot, () => Response.json({ code: 'unavailable' }, { status: 500 }))
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    const response = await GET(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(snapshot)
  } finally {
    warn.mockRestore()
  }
})

test('a student snapshot does not query teacher assignment metadata', async () => {
  const student = { ...snapshot, teacher: false, teacherReleases: [] }
  const dbFetch = useDatabase(student, () => Response.json([]))
  const response = await GET(request())
  expect(await response.json()).toEqual(student)
  expect(dbFetch).toHaveBeenCalledTimes(1)
})
