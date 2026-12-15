// The Next config imports this module. Keep it usable in Node and client bundles.
type RouteEnv = Record<string, string | undefined>

export function isWorldLaunch(env: RouteEnv = process.env) {
  return env.GETA5_V2_ENABLED === '1' && env.GETA5_V2_WORLD_LAUNCH === '1' && env.GETA5_V2_FULL_SWITCH !== '1'
}

// Next sets this derived value at build time so server and client links agree.
export function usesCleanV2Routes() {
  return process.env.GETA5_V2_WORLD_ROUTES === '1'
}

export function isCalcAbLaunch(env: RouteEnv = process.env) {
  return env.GETA5_V2_ENABLED === '1' && env.GETA5_V2_CALC_AB_LAUNCH === '1'
}

export function usesCalcAbCourse() {
  return process.env.GETA5_V2_CALC_AB_ROUTES === '1'
}

export function isHistoryCoursesLaunch(env: RouteEnv = process.env) {
  return env.GETA5_V2_ENABLED === '1' && env.GETA5_V2_HISTORY_COURSES === '1'
}

export function usesHistoryCourses() {
  return process.env.GETA5_V2_HISTORY_COURSES_ROUTES === '1'
}

export function isHistoryReleaseCourse(course: unknown): course is 'gov' | 'apush' {
  return course === 'gov' || course === 'apush'
}

export const legacyRootAuthKeys = ['code', 'token_hash', 'error', 'error_code']
export const legacyV2AccountPath = '/v2/account'
export const v2AccountCallback = legacyV2AccountPath + '/callback'

const worldPath = '/ap-world-history'
const calcPath = '/ap-calculus-ab'
const coursePath = '/v2/course'
const routes = {
  '/': '/v2',
  '/courses': '/v2/courses',
  '/dashboard': '/v2/dashboard',
  '/onboarding': '/v2/onboarding',
  '/course': coursePath,
  '/activities': '/v2/activities',
  '/study/guide': '/v2/study/guide',
  '/study/vocab': '/v2/study/vocab',
  '/study/mcq': '/v2/study/mcq',
  '/study/numeric': '/v2/study/numeric',
  '/study/saq': '/v2/study/saq',
  '/study/dbq': '/v2/study/dbq',
  '/study/leq': '/v2/study/leq',
  '/study/written': '/v2/study/written',
  '/account': legacyV2AccountPath,
  '/account/complete': legacyV2AccountPath + '/complete',
  '/history': '/v2/history',
  '/classroom': '/v2/classroom',
  '/efficacy': '/v2/efficacy',
  '/owner': '/v2/owner',
}
const internalByPublicPath = new Map(Object.entries(routes))
internalByPublicPath.set(worldPath, coursePath)
const publicByInternalPath = new Map(Object.entries(routes).map(([clean, internal]) => [internal, clean]))

export function worldLaunchRewrites(env: RouteEnv = process.env) {
  if (!isWorldLaunch(env)) return []
  return [
    ...Object.entries(routes).map(([source, destination]) => ({
      source,
      destination,
      ...(source === '/' ? { missing: legacyRootAuthKeys.map(key => ({ type: 'query' as const, key })) } : {}),
    })),
    { source: worldPath, destination: coursePath + '?course=world' },
    ...(isCalcAbLaunch(env) ? [{ source: calcPath, destination: coursePath + '?course=calc-ab' }] : []),
  ]
}

export function worldLaunchRedirects(env: RouteEnv = process.env) {
  if (!isWorldLaunch(env)) return []
  return [{
    source: '/v2',
    destination: '/',
    permanent: false,
    missing: legacyRootAuthKeys.map(key => ({ type: 'query' as const, key })),
  }]
}

export function v2InternalPathname(pathname: string) {
  if (pathname === calcPath && usesCleanV2Routes() && usesCalcAbCourse()) return coursePath
  return usesCleanV2Routes() ? internalByPublicPath.get(pathname) ?? pathname : pathname
}

export function isV2PagePathname(pathname: string) {
  const internal = v2InternalPathname(pathname)
  if (usesCleanV2Routes()) return publicByInternalPath.has(internal)
  return internal === '/v2' || internal.startsWith('/v2/')
}

export function v2Route(href: string) {
  if (!usesCleanV2Routes()) return href
  const path = href.split(/[?#]/, 1)[0]
  const clean = publicByInternalPath.get(path)
  if (!clean) return href
  const suffix = href.slice(path.length)
  if (path !== coursePath) return clean + suffix

  const route = new URL(href, 'https://geta5.invalid')
  const course = route.searchParams.get('course')
  if (course === 'calc-ab' && usesCalcAbCourse()) {
    route.searchParams.delete('course')
    return calcPath + route.search + route.hash
  }
  if (course && course !== 'world') return clean + suffix
  route.searchParams.delete('course')
  return worldPath + route.search + route.hash
}
