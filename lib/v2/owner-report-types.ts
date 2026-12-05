/**
 * V2 owner overview contract (metric version owner-v1).
 *
 * Every figure is an aggregate count. `null` means the source could not be read
 * or does not exist yet and is shown as unavailable, never as zero.
 */

export const ownerMetricVersion = 'owner-v1'
export const ownerWindowDays = [7, 28, 90] as const
export type OwnerWindowDays = (typeof ownerWindowDays)[number]
export const defaultOwnerWindow: OwnerWindowDays = 28

export const ownerActivities = ['mcq', 'vocab', 'saq', 'dbq', 'leq'] as const
export type OwnerActivity = (typeof ownerActivities)[number] | 'numeric'
export const ownerActivityNames: Record<OwnerActivity, string> = {
  mcq: 'MCQ', vocab: 'Vocab', saq: 'SAQ', dbq: 'DBQ', leq: 'LEQ', numeric: 'Numeric practice',
}

export type Count = number | null

/** Sum of counts that stays unavailable if any part is unavailable. */
export function sumCounts(...values: Count[]): Count {
  let total = 0
  for (const value of values) {
    if (value === null) return null
    total += value
  }
  return total
}

/** Difference that is unavailable when either side is, or the part exceeds the whole. */
export function differenceCount(whole: Count, part: Count): Count {
  if (whole === null || part === null || part > whole) return null
  return whole - part
}

export type OwnerPilotGroup = {
  kind: 'approved' | 'fixture'
  pilots: Count
  openInWindow: Count
  activeEnrolled: Count
  withdrawnInWindow: Count
  baseline: Count
  post: Count
  delayed: Count
}

export type OwnerReport = {
  metricVersion: typeof ownerMetricVersion
  capturedAt: string
  windowStart: string
  windowEnd: string
  windowDays: OwnerWindowDays
  registrations: { total: Count; inWindow: Count }
  practice: { firstInWindow: Count; returningInWindow: Count }
  attempts: {
    byActivity: { activity: OwnerActivity; practice: Count; assignment: Count }[]
    distinctItems: Count
    firstAnswers: Count
  }
  classroom: {
    classes: Count
    classesWithSubmissions: Count
    submissions: Count
    lateSubmissions: Count
    releasesDue: Count
    dueEligible: Count
    dueSubmitted: Count
  }
  pilots: { approved: OwnerPilotGroup; fixture: OwnerPilotGroup }
}

export const ownerDefinitions = {
  registrations:
    'Supabase Auth accounts that are not anonymous or deleted. Students, teachers and legacy-site accounts share this identity, and a returning sign-in is never a new registration. Unavailable when the server cannot read the Auth account table.',
  practice:
    'Accounts with an accepted V2 self-practice answer. First: the account’s earliest V2 practice answer falls in the window. Returning: it practiced in the window and first practiced before it. Assignment work, guest answers not yet claimed, legacy-site practice, views and draft saves are excluded.',
  attempts:
    'Accepted V2 answer receipts in the window by activity. Practice is self-directed; Assignment is submitted classroom work. A replayed or duplicate submission is rejected when saved and never counted twice. First answers are an account’s earliest receipt for an item; repeats are the rest.',
  classroom:
    'Classroom receipts received in the window, including late receipts (also counted as late). Due work uses the roster eligibility snapshot of released assignments whose deadline fell in the window. Private practice never counts here.',
  pilots:
    'Reserved efficacy records only, counted separately from practice and classroom work. Pilots on synthetic staging forms are listed apart as fixtures. Score results stay in each pilot report.',
} as const

export const ownerSources = {
  registrations: 'auth.users',
  practice: 'v2_practice_attempts',
  attempts: 'v2_practice_attempts',
  classroom: 'v2_classroom_work, v2_classroom_releases',
  pilots: 'v2_efficacy_pilots, v2_efficacy_enrollments, v2_efficacy_submissions',
} as const

/** Report-supplied legacy baseline. Not re-verified, never added to V2 figures. */
export const ownerHistoricalBaseline = {
  reportDate: '2026-11-04',
  source: 'Owner-supplied November 4, 2026 report (legacy application)',
  note: 'Report-supplied baseline, not a verified live total. Its 31,511-question gap between the headline and category counters is unresolved. Do not combine with V2 counts until reconciled.',
  rows: [
    { measure: 'Registered users', value: 2796 },
    { measure: 'Legacy counted questions', value: 146665 },
    { measure: 'Learners at 100+ questions (legacy counter)', value: 376 },
  ],
} as const

/** Requirements with no authoritative V2 record yet. Always shown as unavailable. */
export const ownerUnmeasured = [
  { measure: 'Signup channel and conversion', reason: 'No V2 entrant or channel record exists yet.' },
  { measure: 'Account recovery failures', reason: 'Recovery failures are not recorded server-side yet.' },
  { measure: 'Save and session failures', reason: 'Failed saves are logged, not stored as countable records.' },
  { measure: 'Content and grading defects', reason: 'No defect log is connected to V2.' },
  { measure: 'Model cost', reason: 'Live model features are not enabled.' },
] as const
