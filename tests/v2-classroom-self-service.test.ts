import { NextRequest } from 'next/server'
import { POST } from '@/app/api/v2/classroom/route'
import { getProgressSession } from '@/lib/v2/progress-server'

jest.mock('@/lib/v2/progress-server', () => ({ getProgressSession: jest.fn() }))

const origin = 'https://www.geta5.app'
const actor = '00000000-0000-4000-8000-000000000501'
const otherActor = '00000000-0000-4000-8000-000000000502'

function request(from = origin) {
  return new NextRequest(origin + '/api/v2/classroom', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: from },
    body: JSON.stringify({ action: 'enable-teacher', actor: otherActor, self_service: false }),
  })
}

function session(userId: string | null, rpc: jest.Mock) {
  jest.mocked(getProgressSession).mockResolvedValue({
    configured: true, userId, db: { rpc },
  } as unknown as Awaited<ReturnType<typeof getProgressSession>>)
}

test('enables classroom tools only for the account verified by the server', async () => {
  const rpc = jest.fn().mockResolvedValue({ data: { enabled: true }, error: null })
  session(actor, rpc)

  const response = await POST(request())

  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  expect(await response.json()).toEqual({ enabled: true })
  expect(rpc).toHaveBeenCalledWith('v2_enable_classroom_tools', { p_actor: actor })
})

test('denies signed-out and cross-origin requests without attempting a grant', async () => {
  const rpc = jest.fn()
  session(null, rpc)
  expect((await POST(request())).status).toBe(401)
  session(actor, rpc)
  expect((await POST(request('https://unrelated.test'))).status).toBe(403)
  expect(rpc).not.toHaveBeenCalled()
})

test('returns a sign-in error when the database rejects a stale account', async () => {
  const rpc = jest.fn().mockResolvedValue({ data: { error: 'unauthorized' }, error: null })
  session(actor, rpc)

  const response = await POST(request())

  expect(response.status).toBe(401)
  expect(await response.json()).toMatchObject({ error: 'unauthorized' })
})
