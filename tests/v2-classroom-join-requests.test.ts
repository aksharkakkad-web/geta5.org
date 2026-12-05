import { NextRequest } from 'next/server'
import { GET, POST } from '@/app/api/v2/classroom/route'
import { getProgressSession } from '@/lib/v2/progress-server'

jest.mock('@/lib/v2/progress-server', () => ({ getProgressSession: jest.fn() }))

const actor = '00000000-0000-4000-8000-000000000501'
const classId = '00000000-0000-4000-8000-000000000502'
const requestId = '00000000-0000-4000-8000-000000000503'
const origin = 'https://www.geta5.app'
const endpoint = origin + '/api/v2/classroom'

function post(body: object) {
  return new NextRequest(endpoint, {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
}

function mockSession(data: object, userId: string | null = actor) {
  const rpc = jest.fn().mockResolvedValue({ data, error: null })
  jest.mocked(getProgressSession).mockResolvedValue({ configured: true, userId, db: { rpc } } as unknown as Awaited<ReturnType<typeof getProgressSession>>)
  return rpc
}

test('a class code starts a pending request without submitting a name or enrolling immediately', async () => {
  const rpc = mockSession({ name: 'World History', pending: true })
  const response = await POST(post({ action: 'join', code: 'abcd-1234 efab-5678', name: 'ignored' }))

  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  expect(await response.json()).toEqual({ name: 'World History', pending: true })
  expect(rpc.mock.calls).toEqual([['v2_classroom_join_requests', {
    p_actor: actor, p_action: 'request', p_data: { code: 'ABCD1234EFAB5678' },
  }]])
})

test('requests are scoped to the server session and a decision requires a boolean', async () => {
  const rpc = mockSession({ requests: [] })

  expect((await GET(new NextRequest(endpoint + '?view=pending-joins'))).status).toBe(200)
  expect((await GET(new NextRequest(endpoint + `?view=join-requests&classId=${classId}`))).status).toBe(200)
  expect((await POST(post({ action: 'decide-join', classId, requestId, approve: 'false' }))).status).toBe(400)
  expect((await POST(post({ action: 'decide-join', classId, requestId, approve: true }))).status).toBe(200)
  expect(rpc.mock.calls).toEqual([
    ['v2_classroom_join_requests', { p_actor: actor, p_action: 'pending', p_data: {} }],
    ['v2_classroom_join_requests', { p_actor: actor, p_action: 'list', p_data: { classId } }],
    ['v2_classroom_join_requests', { p_actor: actor, p_action: 'decide', p_data: { classId, requestId, approve: true } }],
  ])
})

test('signed-out requests stay outside the classroom service', async () => {
  const rpc = mockSession({}, null)

  expect((await POST(post({ action: 'join', code: 'ABCD1234EFAB5678' }))).status).toBe(401)
  expect(rpc).not.toHaveBeenCalled()
})
