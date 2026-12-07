import { getProgressSession } from './progress-server'
import {
  defaultOwnerWindow,
  ownerActivities,
  ownerMetricVersion,
  ownerWindowDays,
  type Count,
  type OwnerPilotGroup,
  type OwnerReport,
  type OwnerWindowDays,
} from './owner-report-types'

/**
 * Server-only owner authorization and report loading.
 *
 * Access requires a Supabase session verified by the Auth server (getUser, not a
 * cookie alone), a non-anonymous user, and an exact match against the canonical
 * UUIDs in GETA5_V2_OWNER_USER_IDS. Unset, empty or malformed configuration denies
 * every request. The aggregate RPC runs only after that check passes.
 */

export const ownerEnvName = 'GETA5_V2_OWNER_USER_IDS'

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const NIL_UUID = '00000000-0000-0000-0000-000000000000'

/** Returns the configured owner IDs, or null when the value is unset or any entry is malformed. */
export function parseOwnerIds(raw: string | undefined): ReadonlySet<string> | null {
  if (typeof raw !== 'string') return null
  const entries = raw.split(',').map((entry) => entry.trim())
  if (entries.some((entry) => !CANONICAL_UUID.test(entry) || entry === NIL_UUID)) return null
  return new Set(entries)
}

export function isOwnerAccount(userId: string | null | undefined, raw: string | undefined) {
  if (typeof userId !== 'string' || !CANONICAL_UUID.test(userId)) return false
  return parseOwnerIds(raw)?.has(userId) ?? false
}

export function parseOwnerWindow(value: unknown): OwnerWindowDays {
  return ownerWindowDays.find((days) => String(days) === value) ?? defaultOwnerWindow
}

export type OwnerAccess =
  | { status: 'unconfigured' }
  | { status: 'signed_out' }
  | { status: 'denied' }
  | { status: 'unavailable' }
  | { status: 'ready'; report: OwnerReport }

export async function loadOwnerReport(days: OwnerWindowDays): Promise<OwnerAccess> {
  let session: Awaited<ReturnType<typeof getProgressSession>>
  try {
    session = await getProgressSession()
  } catch {
    return { status: 'unavailable' }
  }
  if (!session.configured) return { status: 'unconfigured' }
  if (!session.userId) return { status: 'signed_out' }
  if (!isOwnerAccount(session.userId, process.env[ownerEnvName])) return { status: 'denied' }

  try {
    const { data, error } = await session.db.rpc('v2_owner_report', {
      p_actor: session.userId, p_owner_authorized: true, p_days: days,
    })
    if (error || !data) return { status: 'unavailable' }
    if (typeof data.error === 'string') {
      return { status: data.error === 'not_authorized' ? 'denied' : 'unavailable' }
    }
    const report = normalizeOwnerReport(data)
    if (!report || report.windowDays !== days) return { status: 'unavailable' }

    // The existing RPC includes all receipts in its distinct and first-answer
    // counts. Include Calc numeric receipts in the activity breakdown as well.
    const numericCount = async (source: 'practice' | 'assignment') => {
      const { count: total, error: countError } = await session.db.from('v2_practice_attempts')
        .select('attempt_id', { count: 'exact', head: true })
        .eq('activity', 'numeric').eq('source', source)
        .gte('accepted_at', data.windowStart).lt('accepted_at', data.windowEnd)
      return countError ? null : count(total)
    }
    const [practice, assignment] = await Promise.all([numericCount('practice'), numericCount('assignment')])
    if (practice !== 0 || assignment !== 0) report.attempts.byActivity.push({ activity: 'numeric', practice, assignment })
    return { status: 'ready', report }
  } catch {
    return { status: 'unavailable' }
  }
}

class InvalidReport extends Error {}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InvalidReport()
  return value as Record<string, unknown>
}

function count(value: unknown): Count {
  if (value === null || value === undefined) return null
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
  throw new InvalidReport()
}

function timestamp(value: unknown) {
  if (typeof value !== 'string') throw new InvalidReport()
  const time = Date.parse(value)
  if (!Number.isFinite(time)) throw new InvalidReport()
  return new Date(time).toISOString()
}

function pilotGroup(groups: unknown, kind: OwnerPilotGroup['kind']): OwnerPilotGroup {
  const match = Array.isArray(groups) ? groups.map(record).find((group) => group.kind === kind) : undefined
  if (!match) throw new InvalidReport()
  return {
    kind,
    pilots: count(match.pilots),
    openInWindow: count(match.openInWindow),
    activeEnrolled: count(match.activeEnrolled),
    withdrawnInWindow: count(match.withdrawnInWindow),
    baseline: count(match.baseline),
    post: count(match.post),
    delayed: count(match.delayed),
  }
}

/**
 * Rebuilds the report from explicitly picked aggregate fields. Anything else the
 * database returns (identifiers, names, answers) is dropped before rendering.
 */
export function normalizeOwnerReport(value: unknown): OwnerReport | null {
  try {
    const data = record(value)
    if (data.metricVersion !== ownerMetricVersion) return null
    const windowDays = ownerWindowDays.find((days) => days === data.windowDays)
    if (!windowDays) return null
    const registrations = record(data.registrations)
    const practice = record(data.practice)
    const attempts = record(data.attempts)
    const classroom = record(data.classroom)
    const rows = Array.isArray(attempts.byActivity) ? attempts.byActivity.map(record) : []
    const byActivity = ownerActivities.map((activity) => {
      const row = rows.find((candidate) => candidate.activity === activity)
      if (!row) throw new InvalidReport()
      return { activity, practice: count(row.practice), assignment: count(row.assignment) }
    })
    const report: OwnerReport = {
      metricVersion: ownerMetricVersion,
      capturedAt: timestamp(data.capturedAt),
      windowStart: timestamp(data.windowStart),
      windowEnd: timestamp(data.windowEnd),
      windowDays,
      registrations: { total: count(registrations.total), inWindow: count(registrations.inWindow) },
      practice: {
        firstInWindow: count(practice.firstInWindow),
        returningInWindow: count(practice.returningInWindow),
      },
      attempts: {
        byActivity,
        distinctItems: count(attempts.distinctItems),
        firstAnswers: count(attempts.firstAnswers),
      },
      classroom: {
        classes: count(classroom.classes),
        classesWithSubmissions: count(classroom.classesWithSubmissions),
        submissions: count(classroom.submissions),
        lateSubmissions: count(classroom.lateSubmissions),
        releasesDue: count(classroom.releasesDue),
        dueEligible: count(classroom.dueEligible),
        dueSubmitted: count(classroom.dueSubmitted),
      },
      pilots: { approved: pilotGroup(data.pilots, 'approved'), fixture: pilotGroup(data.pilots, 'fixture') },
    }
    if (Date.parse(report.windowStart) >= Date.parse(report.windowEnd)) return null
    return report
  } catch (error) {
    if (error instanceof InvalidReport) return null
    throw error
  }
}
