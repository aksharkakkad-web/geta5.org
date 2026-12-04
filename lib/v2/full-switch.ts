// Full-launch switch: sends legacy student study entry points into V2 and retires the legacy
// progress routes. Default off. Rules and limits: docs/GETA5-V2-FULL-SWITCH.md.
// next.config.ts imports this file, so keep it free of path aliases and server-only modules.
import { v2Courses } from './shell'
import { legacyRootAuthKeys } from './routes'

type SwitchEnv = Record<string, string | undefined>

export function isFullSwitch(env: SwitchEnv = process.env): boolean {
  return env.GETA5_V2_ENABLED === '1' && env.GETA5_V2_FULL_SWITCH === '1'
}

const studyPages = ['drills', 'vocab', 'practice', 'practice-test', 'study-guide', 'frq']

/**
 * Explicit paths only: no `:subject` wildcard, so admin, auth, account, feedback and API paths
 * cannot match. Pages with no V2 equivalent stay: the AP Comparative Government country
 * profiles and the AP Government Docs and Cases reference.
 * Next carries the incoming query to the destination; the destination's `course` wins.
 * 307, so switching back is not defeated by a cached redirect.
 */
export function fullSwitchRedirects(env: SwitchEnv = process.env) {
  if (!isFullSwitch(env)) return []
  const redirect = (source: string, destination: string) => ({ source, destination, permanent: false })
  return [
    { ...redirect('/', '/v2'), missing: legacyRootAuthKeys.map(key => ({ type: 'query' as const, key })) },
    ...v2Courses.flatMap(({ id, legacy }) => ['', ...studyPages.map(page => '/' + page)]
      .map(page => redirect('/' + legacy + page, '/v2/course?course=' + id))),
  ]
}

/** 409 for a legacy progress request that was not applied. The body carries no `stats` or `progress`. */
export function legacyRefusal(error: 'legacy_study_retired' | 'legacy_write_frozen'): Response {
  return Response.json({ ok: false, error }, { status: 409, headers: { 'Cache-Control': 'no-store' } })
}

/** SQLSTATE raised by the cutover guard on the legacy tables. */
export const LEGACY_FROZEN_CODE = 'GA5C1'
