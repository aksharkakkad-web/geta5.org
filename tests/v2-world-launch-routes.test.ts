import { NextRequest } from 'next/server'
import { unstable_getResponseFromNextConfig } from 'next/experimental/testing/server'
import { GET as callback } from '@/app/v2/account/callback/route'
import { POST as completeRecovery } from '@/app/v2/account/complete/route'
import { generateMetadata as welcomeMetadata } from '@/app/v2/page'
import sitemap from '@/app/sitemap'
import { createClient } from '@/lib/supabase-server'
import { isFullSwitch } from '@/lib/v2/full-switch'
import { isWorldLaunch, v2AccountCallback, v2Route } from '@/lib/v2/routes'
import { safeV2Return } from '@/lib/v2/shell'
import nextConfig from '@/next.config'

jest.mock('@/lib/supabase-server', () => ({ createClient: jest.fn() }))

const liveOrigin = 'https://geta5.app'

function responseFor(path: string) {
  return unstable_getResponseFromNextConfig({ url: liveOrigin + path, nextConfig })
}

afterEach(() => jest.restoreAllMocks())

describe('launch flags', () => {
  test.each([
    {},
    { GETA5_V2_ENABLED: '1' },
    { GETA5_V2_WORLD_LAUNCH: '1' },
    { GETA5_V2_ENABLED: '1', GETA5_V2_WORLD_LAUNCH: '1', GETA5_V2_FULL_SWITCH: '1' },
  ])('World launch stays off for %j', flags => {
    expect(isWorldLaunch(flags)).toBe(false)
  })

  test('the World launch does not enable the full switch', () => {
    const flags = { GETA5_V2_ENABLED: '1', GETA5_V2_WORLD_LAUNCH: '1' }
    expect(isWorldLaunch(flags)).toBe(true)
    expect(isFullSwitch(flags)).toBe(false)
  })
})

describe('World launch routes', () => {
  beforeEach(() => jest.replaceProperty(process, 'env', {
    ...process.env, GETA5_V2_ENABLED: '1', GETA5_V2_WORLD_LAUNCH: '1', GETA5_V2_WORLD_ROUTES: '1', GETA5_V2_FULL_SWITCH: '0',
  }))

  test.each([
    ['/?replay=1', '/v2?replay=1'],
    ['/courses', '/v2/courses'],
    ['/dashboard', '/v2/dashboard'],
    ['/ap-world-history?course=chem&topics=1.1', '/v2/course?course=world&topics=1.1'],
    ['/study/mcq?course=world&topic=1.1&revision=saved', '/v2/study/mcq?course=world&topic=1.1&revision=saved'],
    ['/account/complete', '/v2/account/complete'],
  ])('%s matches the exact V2 route and retains scope', async (path, destination) => {
    const response = await responseFor(path)
    expect(response.headers.get('x-middleware-rewrite')).toBe(liveOrigin + destination)
  })

  test.each([
    '/?code=fake',
    '/?token_hash=fake&type=recovery',
    '/?error=denied',
    '/?error_code=expired',
    '/ap-world-history/study-guide',
    '/ap-chemistry',
    '/ap-chemistry/practice',
    '/auth/callback?code=fake',
    '/v2/account/callback?code=fake',
    '/api/user/progress',
    '/study/unknown',
  ])('%s reaches the existing route matcher', async path => {
    const response = await responseFor(path)
    expect(response.headers.get('x-middleware-rewrite')).toBeNull()
    expect(response.headers.get('location')).toBeNull()
  })

  test('the old welcome redirects and the public homepage metadata uses the clean URL', async () => {
    const response = await responseFor('/v2?replay=1')
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(liveOrigin + '/?replay=1')
    expect(welcomeMetadata().alternates?.canonical).toBe('/')
    expect(sitemap().map(entry => entry.url)).toEqual(expect.arrayContaining([liveOrigin, liveOrigin + '/courses']))
  })

  test.each([
    ['/v2/course?course=world&topics=1.1%2C1.2#material', '/ap-world-history?topics=1.1%2C1.2#material'],
    ['/v2/course?course=chem', '/course?course=chem'],
    ['/dashboard?from=sign-in', '/dashboard?from=sign-in'],
    ['/v2/courses', '/courses'],
    ['/v2/study/mcq?revision=saved#study-main', '/study/mcq?revision=saved#study-main'],
    ['/?error=access_denied', '/dashboard'],
    ['/v2?code=credential', '/dashboard'],
    ['/account/complete', '/dashboard'],
    ['/v2/account/callback', '/dashboard'],
    ['/v2/missing', '/dashboard'],
    ['//elsewhere.example/path', '/dashboard'],
    ['/v2/%2f%2felsewhere.example', '/dashboard'],
    ['/v2/../signup', '/dashboard'],
  ])('sign-in return %s resolves to %s', (path, destination) => {
    expect(safeV2Return(path)).toBe(destination)
  })

  test('legacy recovery callback sets a marker for the clean account page and completion endpoint', async () => {
    Object.assign(process.env, {
      NEXT_PUBLIC_SUPABASE_URL: 'https://supabase.example',
      SUPABASE_ANON_KEY: 'local-test-key',
      SUPABASE_SERVICE_ROLE_KEY: 'local-test-secret',
    })
    const user = { id: '11111111-1111-1111-1111-111111111111' }
    const claims = Buffer.from(JSON.stringify({ sub: user.id, session_id: '22222222-2222-2222-2222-222222222222' })).toString('base64url')
    const session = { access_token: 'header.' + claims + '.signature' }
    const verifyOtp = jest.fn().mockResolvedValue({ data: { user, session }, error: null })
    const updateUser = jest.fn().mockResolvedValue({ error: null })
    jest.mocked(createClient).mockResolvedValue({
      auth: {
        verifyOtp, updateUser,
        getUser: jest.fn().mockResolvedValue({ data: { user } }),
        getSession: jest.fn().mockResolvedValue({ data: { session } }),
      },
    } as unknown as Awaited<ReturnType<typeof createClient>>)

    expect(v2AccountCallback).toBe('/v2/account/callback')
    const reply = await callback(new NextRequest(liveOrigin + v2AccountCallback + '?mode=reset&token_hash=test&returnTo=%2Fv2%2Fdashboard'))
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'test', type: 'recovery' })
    expect(reply.headers.get('location')).toBe(liveOrigin + '/account?returnTo=%2Fdashboard&mode=reset')
    const marker = reply.cookies.get('geta5-v2-recovery')
    expect(marker).toMatchObject({ path: '/account', httpOnly: true, secure: true })

    const complete = await completeRecovery(new NextRequest(liveOrigin + v2Route('/v2/account/complete'), {
      method: 'POST', headers: { origin: liveOrigin, cookie: marker!.name + '=' + marker!.value },
      body: JSON.stringify({ password: 'test-password-135' }),
    }))
    expect(complete.status).toBe(200)
    expect(updateUser).toHaveBeenCalledWith({ password: 'test-password-135' })
    expect(complete.cookies.get('geta5-v2-recovery')).toMatchObject({ path: '/account', maxAge: 0 })
  })

  test('signup confirmation verifies the email token in a browser without signup cookies', async () => {
    Object.assign(process.env, {
      NEXT_PUBLIC_SUPABASE_URL: 'https://supabase.example',
      SUPABASE_ANON_KEY: 'local-test-key',
    })
    const verifyOtp = jest.fn().mockResolvedValue({ data: { user: { id: 'test-user' }, session: {} }, error: null })
    jest.mocked(createClient).mockResolvedValue({ auth: { verifyOtp } } as unknown as Awaited<ReturnType<typeof createClient>>)

    const reply = await callback(new NextRequest(liveOrigin + v2AccountCallback + '?returnTo=%2Fclassroom%3Fteacher%3D1&mode=confirm&type=email&token_hash=test'))
    expect(verifyOtp).toHaveBeenCalledWith({ type: 'email', token_hash: 'test' })
    expect(reply.headers.get('location')).toBe(liveOrigin + '/classroom?teacher=1')
    expect(reply.cookies.get('geta5-v2-recovery')).toBeUndefined()

    const noToken = await callback(new NextRequest(liveOrigin + v2AccountCallback + '?returnTo=%2Fdashboard&mode=confirm'))
    expect(noToken.headers.get('location')).toBe(liveOrigin + '/account?returnTo=%2Fdashboard&error=confirmation')
    expect(verifyOtp).toHaveBeenCalledTimes(1)
  })
})

test('an enabled preview retains the legacy homepage, catalog and course landing', async () => {
  jest.replaceProperty(process, 'env', {
    ...process.env, GETA5_V2_ENABLED: '1', GETA5_V2_WORLD_LAUNCH: '0', GETA5_V2_WORLD_ROUTES: '0', GETA5_V2_FULL_SWITCH: '0',
  })
  for (const path of ['/', '/courses', '/ap-world-history']) {
    const response = await responseFor(path)
    expect(response.headers.get('location')).toBeNull()
    expect(response.headers.get('x-middleware-rewrite')).toBeNull()
  }
  expect(v2Route('/v2/course?course=world')).toBe('/v2/course?course=world')
  expect(safeV2Return('/v2/study/mcq')).toBe('/v2/study/mcq')
})
