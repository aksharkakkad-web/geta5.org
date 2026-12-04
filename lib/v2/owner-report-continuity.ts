/**
 * Offline continuity check for the legacy-to-V2 progress cutover (continuity-v1).
 *
 * Combines two private read-only exports (the cutoff baseline and the current
 * evidence) of legacy counters, V2 progress rows and V2 answer receipts. It proves, per canonical account ID, that
 * the stored V2 total equals the legacy total carried forward at the cutoff plus
 * each accepted V2 receipt counted once. Accounts whose evidence cannot prove that
 * are reported as unavailable with a reason and are never added to an aggregate.
 *
 * This is reconciliation of stored records, not analytics instrumentation. It
 * emits no events, reads no browser counters and never derives legacy category
 * totals. Pure functions only: no network, database or file access here.
 */

export const continuityDefinitionVersion = 'continuity-v1'

/** The single legacy figure carried forward: the stored mixed lifetime counter. */
export const legacyCounterDefinition =
  'public.user_stats.total_questions as stored for one Supabase Auth account at the cutoff. Mixed legacy counter (drill cards, MCQs, FRQs and practice-test questions), browser-reported and overwrite-on-sync. Carried forward unchanged and never split into categories.'

export const v2CounterDefinition =
  'Distinct accepted rows in public.v2_practice_attempts for the account (practice and assignment sources). One receipt per attempt ID and per source, session and item. Replays and duplicate export rows count once.'

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SOURCES = new Set(['practice', 'assignment'])
const ACTIVITIES = new Set(['mcq', 'vocab', 'saq', 'dbq', 'leq'])

export type ContinuityStatus =
  | 'verified'
  | 'unknown_identity'
  | 'invalid_evidence'
  | 'missing_baseline'
  | 'counter_mismatch'
  | 'cutoff_overlap'
  | 'late_legacy_write'
  | 'base_mismatch'
  | 'legacy_changed_after_cutoff'

/** Earlier entries win when an account has several problems. */
export const continuityStatusOrder: readonly ContinuityStatus[] = [
  'unknown_identity',
  'invalid_evidence',
  'missing_baseline',
  'counter_mismatch',
  'cutoff_overlap',
  'late_legacy_write',
  'base_mismatch',
  'legacy_changed_after_cutoff',
  'verified',
]

export const continuityStatusMeaning: Record<ContinuityStatus, string> = {
  verified:
    'Stored V2 total equals the cutoff legacy total plus distinct accepted V2 receipts, and the legacy total has not changed since the cutoff.',
  unknown_identity: 'Account ID is not canonical or is not a current non-anonymous Auth account.',
  invalid_evidence: 'A required record is malformed, duplicated or internally inconsistent.',
  missing_baseline: 'The snapshot is incomplete and has no legacy row for this account.',
  counter_mismatch: 'Stored V2 count differs from the distinct accepted receipts.',
  cutoff_overlap:
    'V2 recorded a first-V2 floor before the cutoff that is above the legacy value at the cutoff (a lowered or restored legacy snapshot). Needs explicit owner reconciliation. A legacy total that rose above the floor before the cutoff is not this case and verifies.',
  late_legacy_write: 'The legacy writer changed this account after the cutoff and the V2 total depends on that change.',
  base_mismatch: 'Frozen V2 base differs from the cutoff value with no recorded later legacy write.',
  legacy_changed_after_cutoff:
    'The V2 total is internally consistent with the cutoff value, but the legacy total changed afterward, so carrying it forward is not proven for this account.',
}

export type ContinuitySnapshotMeta = {
  cutoffAt: string
  capturedAt: string
  /** Opaque backup label recorded by the operator. Never a URL or credential, and never echoed in the aggregate. */
  backupReference: string
  /** True only when the snapshot copied every legacy counter row, so an absent row is a confirmed empty history. */
  complete: boolean
}

/** Raw export rows. Values stay `unknown` until validated here. */
export type ContinuityInput = {
  snapshot: ContinuitySnapshotMeta
  checkedAt: string
  /** Current non-anonymous, non-deleted Auth account IDs. `null` when the list could not be read. */
  identities: unknown[] | null
  baseline: unknown[]
  currentLegacy: unknown[]
  progress: unknown[]
  receipts: unknown[]
}

export type AccountContinuity = {
  userId: string
  status: ContinuityStatus
  reasons: string[]
  carriedLegacy: number | null
  acceptedV2: number | null
  storedTotal: number | null
  lateLegacyChange: boolean
  /** Shown total equals carried legacy plus accepted V2, whatever the status. */
  internallyConsistent: boolean
}

export type ContinuityAggregate = {
  definitionVersion: typeof continuityDefinitionVersion
  legacyCounterDefinition: string
  v2CounterDefinition: string
  cutoffAt: string
  baselineCapturedAt: string
  evidenceCapturedAt: string
  backupReferenceRecorded: true
  /** Every stored legacy row in the baseline, identity not checked. The existing lifetime counter as stored. */
  legacyCounterAsStored: {
    rows: number
    validRowsTotal: number
    invalidRows: number
    rowsSavedAfterCutoff: number
    note: string
  }
  coverage: 'complete' | 'partial' | 'unavailable'
  /** Why coverage is not complete. Status codes and other gaps with their account or row counts. */
  coverageBlockers: { reason: string; count: number }[]
  accounts: { considered: number; verified: number; unavailable: number; byStatus: Record<ContinuityStatus, number> }
  /** Sums over verified accounts only. `null` when no account identity could be verified. */
  verifiedTotals: { carriedLegacy: number; acceptedV2: number; continuityTotal: number } | null
  lateLegacyWrites: { changedAfterCutoff: number; changedWithConsistentV2Total: number; touchedUnchanged: number }
  receipts: { duplicateRowsIgnored: number }
  approval: 'not_approved_for_release'
  notProduced: { measure: string; blocker: string }[]
}

export class ContinuityInputError extends Error {}

export const continuityNotProduced = [
  {
    measure: 'Legacy drill, MCQ and FRQ category totals',
    blocker:
      'The category counters are absent from the repository schema and did not sum to the stored total on November 4 (31,511-question gap). Needs the live schema and an approved definition.',
  },
  {
    measure: 'Learners at 100+ under V2',
    blocker: 'The proposed distinct-item definition is not approved. The legacy mixed-counter series stays separate.',
  },
  {
    measure: 'Change since the November 4 snapshot',
    blocker:
      'That snapshot is report-supplied with different coverage and an open discrepancy. Comparing needs a live capture under this definition and an approved reconciliation.',
  },
  {
    measure: 'Unclaimed guest answers',
    blocker: 'Not attached to any account. Counted only after a verified claim adds them as receipts.',
  },
  {
    measure: 'Legacy activity after the cutoff',
    blocker:
      'A higher legacy save after the cutoff is shown in the V2 total under the owner-approved legacy high-water rule, but the fixed cutoff evidence cannot prove it. Such accounts stay reported as late_legacy_write or legacy_changed_after_cutoff and are never summed.',
  },
] as const

export const legacyCounterAsStoredNote =
  'Sum of valid stored legacy totals in the baseline file across every row, before identity checks. Legacy mixed counter as stored at capture. Not reconciled, not comparable with the November 4 report and not approved for release.'

const URL_LIKE = /:\/\/|[@?#=]/

type LegacyRow = { total: number | null; updatedAt: number | null }
type ProgressRow = { base: number | null; count: number | null }
type Receipt = { attemptId: string; sessionId: string; source: string; itemId: string; acceptedAt: number }

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Epoch microseconds. PostgreSQL keeps microseconds and Date.parse keeps milliseconds,
 * so the extra digits are added back to avoid misplacing a write next to the cutoff.
 */
function time(value: unknown): number | null {
  if (typeof value !== 'string' || value.length === 0) return null
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return null
  const fraction = /T[0-9:]+\.(\d+)/.exec(value)?.[1] ?? ''
  return parsed * 1000 + Number(fraction.padEnd(6, '0').slice(3, 6))
}

function nonNegativeInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

function safeAdd(a: number, b: number) {
  const sum = a + b
  if (!Number.isSafeInteger(sum)) throw new ContinuityInputError('total_exceeds_safe_integer')
  return sum
}

function userIdOf(row: unknown): string | null {
  return isRecord(row) && typeof row.userId === 'string' ? row.userId : null
}

/** Groups rows by account. Rows without a string account ID are counted as orphan evidence. */
function byUser(rows: unknown[]) {
  const grouped = new Map<string, Record<string, unknown>[]>()
  let orphans = 0
  for (const row of rows) {
    const id = userIdOf(row)
    if (!id || !isRecord(row)) {
      orphans += 1
      continue
    }
    grouped.set(id, [...(grouped.get(id) ?? []), row])
  }
  return { grouped, orphans }
}

function legacyRow(row: Record<string, unknown>): LegacyRow {
  return { total: nonNegativeInt(row.totalQuestions), updatedAt: time(row.updatedAt) }
}

/**
 * Proof that a stored row is a first-time signup initialization: the evidence export shows
 * the Auth account was created after the cutoff and every stored counter is still empty.
 * Evidence without both proof fields never qualifies.
 */
function isNewEmptySignup(row: Record<string, unknown>, cutoff: number, checked: number) {
  const createdAt = time(row.authCreatedAt)
  return row.emptyStats === true && row.totalQuestions === 0 && createdAt !== null && createdAt > cutoff && createdAt <= checked
}

function receiptKey(r: Receipt) {
  return `${r.source}\u0000${r.sessionId}\u0000${r.itemId}`
}

function parseReceipt(row: Record<string, unknown>): Receipt | null {
  const { attemptId, sessionId, source, itemId, activity } = row
  const acceptedAt = time(row.acceptedAt)
  if (typeof attemptId !== 'string' || !CANONICAL_UUID.test(attemptId)) return null
  if (typeof sessionId !== 'string' || !CANONICAL_UUID.test(sessionId)) return null
  if (typeof source !== 'string' || !SOURCES.has(source)) return null
  if (typeof activity !== 'string' || !ACTIVITIES.has(activity)) return null
  if (typeof itemId !== 'string' || itemId.length < 1 || itemId.length > 120) return null
  if (acceptedAt === null) return null
  return { attemptId, sessionId, source, itemId, acceptedAt }
}

function validateMeta(input: ContinuityInput) {
  const { snapshot } = input
  if (!isRecord(snapshot)) throw new ContinuityInputError('snapshot_missing')
  const cutoff = time(snapshot.cutoffAt)
  const captured = time(snapshot.capturedAt)
  const checked = time(input.checkedAt)
  if (cutoff === null || captured === null || checked === null) throw new ContinuityInputError('timestamp_invalid')
  if (cutoff > captured || captured > checked) throw new ContinuityInputError('timestamps_out_of_order')
  if (typeof snapshot.backupReference !== 'string' || snapshot.backupReference.trim().length === 0) {
    throw new ContinuityInputError('backup_reference_required')
  }
  if (snapshot.backupReference.length > 200 || URL_LIKE.test(snapshot.backupReference)) {
    throw new ContinuityInputError('backup_reference_must_be_opaque_label')
  }
  if (typeof snapshot.complete !== 'boolean') throw new ContinuityInputError('snapshot_completeness_unknown')
  for (const key of ['baseline', 'currentLegacy', 'progress', 'receipts'] as const) {
    if (!Array.isArray(input[key])) throw new ContinuityInputError(`${key}_missing`)
  }
  if (input.identities !== null && !Array.isArray(input.identities)) throw new ContinuityInputError('identities_invalid')
  return { cutoff, checked }
}

function pick(status: ContinuityStatus[]): ContinuityStatus {
  return continuityStatusOrder.find((candidate) => status.includes(candidate)) ?? 'verified'
}

/**
 * Classifies every account found in any source. Throws ContinuityInputError only
 * when the export as a whole is unusable (bad snapshot metadata or missing arrays).
 */
export function reconcileAccounts(input: ContinuityInput): {
  accounts: AccountContinuity[]
  duplicateRowsIgnored: number
  orphanRows: number
} {
  const { cutoff, checked } = validateMeta(input)
  const identities = input.identities === null
    ? null
    : new Set(input.identities.filter((id): id is string => typeof id === 'string'))

  const baseline = byUser(input.baseline)
  const current = byUser(input.currentLegacy)
  const progress = byUser(input.progress)
  const receipts = byUser(input.receipts)
  const orphanRows = baseline.orphans + current.orphans + progress.orphans + receipts.orphans

  const ids = new Set<string>([
    ...(identities ?? []),
    ...baseline.grouped.keys(),
    ...current.grouped.keys(),
    ...progress.grouped.keys(),
    ...receipts.grouped.keys(),
  ])

  let duplicateRowsIgnored = 0
  const accounts: AccountContinuity[] = []

  for (const userId of [...ids].sort()) {
    const statuses: ContinuityStatus[] = []
    const reasons: string[] = []
    const flag = (status: ContinuityStatus, reason: string) => {
      statuses.push(status)
      reasons.push(reason)
    }

    if (identities === null) flag('unknown_identity', 'identity_list_unavailable')
    else if (!CANONICAL_UUID.test(userId)) flag('unknown_identity', 'non_canonical_account_id')
    else if (!identities.has(userId)) flag('unknown_identity', 'not_a_current_auth_account')

    // Legacy value at the cutoff.
    const baseRows = baseline.grouped.get(userId) ?? []
    let carried: number | null = null
    let baseRow: LegacyRow | null = null
    if (baseRows.length > 1) flag('invalid_evidence', 'duplicate_baseline_row')
    else if (baseRows.length === 1) {
      baseRow = legacyRow(baseRows[0])
      if (baseRow.total === null) flag('invalid_evidence', 'invalid_legacy_total')
      else if (baseRow.updatedAt === null) flag('invalid_evidence', 'baseline_timestamp_missing')
      else if (baseRow.updatedAt > cutoff) flag('invalid_evidence', 'baseline_written_after_cutoff')
      else carried = baseRow.total
    } else if (input.snapshot.complete) {
      carried = 0
      reasons.push('no_legacy_row_at_cutoff')
    } else {
      flag('missing_baseline', 'no_legacy_row_in_partial_snapshot')
    }

    // Legacy writes after the cutoff. The legacy writer stamps updated_at on every save.
    const currentRows = current.grouped.get(userId) ?? []
    let currentRow: LegacyRow | null = null
    let lateChange = false
    let lateTouch = false
    if (currentRows.length > 1) flag('invalid_evidence', 'duplicate_current_legacy_row')
    else if (currentRows.length === 1) {
      currentRow = legacyRow(currentRows[0])
      const changed = baseRows.length !== 1 || !Object.is(currentRows[0].totalQuestions, baseRows[0].totalQuestions)
      if (currentRow.updatedAt === null) flag('invalid_evidence', 'current_legacy_timestamp_missing')
      else if (currentRow.updatedAt > checked) flag('invalid_evidence', 'current_legacy_after_check')
      else if (currentRow.updatedAt > cutoff) {
        if (baseRows.length === 0 && input.snapshot.complete && isNewEmptySignup(currentRows[0], cutoff, checked)) {
          reasons.push('new_signup_empty_row')
        } else if (changed) lateChange = true
        else lateTouch = true
      } else if (changed) flag('invalid_evidence', 'legacy_changed_without_later_timestamp')
    } else if (baseRows.length === 1) {
      lateChange = true
      reasons.push('legacy_row_removed_after_cutoff')
    }
    if (lateChange) reasons.push('legacy_changed_after_cutoff')
    if (lateTouch) reasons.push('legacy_touched_after_cutoff_unchanged')

    // V2 receipts, deduplicated by attempt ID.
    const seen = new Map<string, Receipt>()
    let receiptsValid = true
    for (const row of receipts.grouped.get(userId) ?? []) {
      const parsed = parseReceipt(row)
      if (!parsed) {
        receiptsValid = false
        flag('invalid_evidence', 'invalid_receipt')
        continue
      }
      if (parsed.acceptedAt > checked) {
        receiptsValid = false
        flag('invalid_evidence', 'receipt_after_check')
        continue
      }
      const prior = seen.get(parsed.attemptId)
      if (!prior) seen.set(parsed.attemptId, parsed)
      else if (receiptKey(prior) === receiptKey(parsed) && prior.acceptedAt === parsed.acceptedAt) duplicateRowsIgnored += 1
      else {
        receiptsValid = false
        flag('invalid_evidence', 'attempt_id_conflict')
      }
    }
    const slots = new Map<string, string>()
    for (const receipt of seen.values()) {
      const key = receiptKey(receipt)
      if (slots.has(key)) {
        receiptsValid = false
        flag('invalid_evidence', 'session_item_conflict')
      } else slots.set(key, receipt.attemptId)
    }
    const accepted = receiptsValid ? seen.size : null
    const firstAccepted = [...seen.values()].reduce<number | null>(
      (min, r) => (min === null || r.acceptedAt < min ? r.acceptedAt : min),
      null,
    )

    // Stored V2 progress.
    const progressRows = progress.grouped.get(userId) ?? []
    let stored: ProgressRow | null = null
    if (progressRows.length > 1) flag('invalid_evidence', 'duplicate_progress_row')
    else if (progressRows.length === 1) {
      const row = progressRows[0]
      const base = row.legacyQuestionBase === null ? null : nonNegativeInt(row.legacyQuestionBase)
      const count = nonNegativeInt(row.v2QuestionCount)
      if ((row.legacyQuestionBase !== null && base === null) || count === null) flag('invalid_evidence', 'invalid_progress_row')
      else if (base === null && count > 0) flag('invalid_evidence', 'count_without_frozen_base')
      // Cutover activation freezes the cutoff value for accounts with no receipt. Any other
      // base without receipts is unexplained.
      else if (base !== null && count === 0 && base !== carried) flag('invalid_evidence', 'frozen_base_without_receipts')
      else stored = { base, count }
    } else if (seen.size > 0) {
      flag('invalid_evidence', 'receipts_without_progress_row')
    }

    if (stored && accepted !== null && stored.count !== accepted) flag('counter_mismatch', 'stored_count_differs_from_receipts')

    // The total V2 shows, mirroring v2_get_progress: the higher of the frozen base and the live
    // legacy row, plus accepted receipts (migration 20261128210444_v2_legacy_high_water). Before
    // the first receipt it reads the live legacy row. An invalid live value stays null here
    // instead of the SQL clamp to zero, unless a frozen base already covers it.
    const frozen = stored?.base ?? null
    const live = currentRow ? currentRow.total : currentRows.length === 0 ? 0 : null
    let storedTotal: number | null = null
    if (frozen !== null) storedTotal = safeAdd(Math.max(frozen, live ?? 0), stored?.count ?? 0)
    else storedTotal = live
    // Frozen base (the first-V2 floor) against the cutoff value. Owner-approved rule,
    // November 28, 2026: a legacy total that rose above the floor before the cutoff is the
    // normal case. The shown total is then the cutoff value plus receipts and verifies below.
    // A floor above the cutoff value (a lowered or restored legacy snapshot) stays an
    // explicit reconciliation exception, and so does a raise after the cutoff.
    const firstBeforeCutoff = firstAccepted !== null && firstAccepted < cutoff
    if (carried !== null && accepted !== null) {
      if (frozen !== null) {
        if (frozen > carried) {
          if (firstBeforeCutoff) flag('cutoff_overlap', 'v2_floor_above_cutoff_value')
          else if (lateChange) flag('late_legacy_write', 'v2_base_frozen_after_late_legacy_write')
          else flag('base_mismatch', 'frozen_base_differs_from_cutoff')
        } else if (frozen < carried) {
          if (firstBeforeCutoff) reasons.push('legacy_rose_above_v2_floor_before_cutoff')
          // A floor frozen at or after the cutoff reads a legacy value no lower than the cutoff one.
          else flag('base_mismatch', 'frozen_base_below_cutoff_value')
        }
        if (lateChange && live !== null && live > Math.max(frozen, carried)) {
          // The legacy high-water rose after the cutoff, so the shown total depends on it.
          flag('late_legacy_write', 'v2_shows_raised_legacy_total')
        }
      } else if (lateChange) {
        flag('late_legacy_write', 'v2_shows_live_legacy_value')
      }
    }
    // A later legacy change blocks the continuation claim even when V2 is internally consistent.
    if (lateChange) statuses.push('legacy_changed_after_cutoff')

    const expected = carried !== null && accepted !== null ? safeAdd(carried, accepted) : null
    const internallyConsistent = expected !== null && storedTotal === expected
    if (statuses.length === 0 && !internallyConsistent) {
      statuses.push('base_mismatch')
      reasons.push('stored_total_differs_from_expected')
    }
    const finalStatus = pick(statuses)
    accounts.push({
      userId,
      status: finalStatus,
      reasons,
      carriedLegacy: carried,
      acceptedV2: accepted,
      storedTotal,
      lateLegacyChange: lateChange,
      internallyConsistent,
    })
  }

  return { accounts, duplicateRowsIgnored, orphanRows }
}

/** Aggregate without account or backup identifiers. Unverified accounts never contribute to sums. */
export function summarizeContinuity(input: ContinuityInput): ContinuityAggregate {
  const { accounts, duplicateRowsIgnored, orphanRows } = reconcileAccounts(input)
  const cutoff = time(input.snapshot.cutoffAt) as number
  const byStatus = Object.fromEntries(continuityStatusOrder.map((s) => [s, 0])) as Record<ContinuityStatus, number>
  let carriedLegacy = 0
  let acceptedV2 = 0
  let changedAfterCutoff = 0
  let changedWithConsistentV2Total = 0
  let touchedUnchanged = 0
  for (const account of accounts) {
    byStatus[account.status] += 1
    if (account.lateLegacyChange) {
      changedAfterCutoff += 1
      if (account.internallyConsistent) changedWithConsistentV2Total += 1
    }
    if (account.status !== 'verified') continue
    carriedLegacy = safeAdd(carriedLegacy, account.carriedLegacy ?? 0)
    acceptedV2 = safeAdd(acceptedV2, account.acceptedV2 ?? 0)
    if (account.reasons.includes('legacy_touched_after_cutoff_unchanged')) touchedUnchanged += 1
  }

  // The existing lifetime counter as stored in the baseline, before any identity check.
  let validRowsTotal = 0
  let invalidRows = 0
  let rowsSavedAfterCutoff = 0
  const baselineRows = byUser(input.baseline)
  invalidRows += baselineRows.orphans
  for (const rows of baselineRows.grouped.values()) {
    if (rows.length > 1) {
      invalidRows += rows.length
      continue
    }
    const row = legacyRow(rows[0])
    if (row.total === null) invalidRows += 1
    else validRowsTotal = safeAdd(validRowsTotal, row.total)
    if (row.updatedAt === null || row.updatedAt > cutoff) rowsSavedAfterCutoff += 1
  }

  const verified = byStatus.verified
  const identitiesAvailable = input.identities !== null
  const coverageBlockers = continuityStatusOrder
    .filter((status) => status !== 'verified' && byStatus[status] > 0)
    .map((status) => ({ reason: status as string, count: byStatus[status] }))
  if (!input.snapshot.complete) coverageBlockers.push({ reason: 'partial_baseline', count: 1 })
  if (orphanRows > 0) coverageBlockers.push({ reason: 'rows_without_account_id', count: orphanRows })
  if (!identitiesAvailable) coverageBlockers.unshift({ reason: 'identity_list_unavailable', count: 1 })
  const coverage = !identitiesAvailable ? 'unavailable' : coverageBlockers.length === 0 ? 'complete' : 'partial'

  return {
    definitionVersion: continuityDefinitionVersion,
    legacyCounterDefinition,
    v2CounterDefinition,
    cutoffAt: input.snapshot.cutoffAt,
    baselineCapturedAt: input.snapshot.capturedAt,
    evidenceCapturedAt: input.checkedAt,
    backupReferenceRecorded: true,
    legacyCounterAsStored: {
      rows: input.baseline.length,
      validRowsTotal,
      invalidRows,
      rowsSavedAfterCutoff,
      note: legacyCounterAsStoredNote,
    },
    coverage,
    coverageBlockers,
    accounts: { considered: accounts.length, verified, unavailable: accounts.length - verified, byStatus },
    verifiedTotals: identitiesAvailable
      ? { carriedLegacy, acceptedV2, continuityTotal: safeAdd(carriedLegacy, acceptedV2) }
      : null,
    lateLegacyWrites: { changedAfterCutoff, changedWithConsistentV2Total, touchedUnchanged },
    receipts: { duplicateRowsIgnored },
    approval: 'not_approved_for_release',
    notProduced: continuityNotProduced.map((entry) => ({ ...entry })),
  }
}

function exportArray(file: Record<string, unknown>, key: string, expected: unknown): unknown[] {
  const rows = file[key]
  if (!Array.isArray(rows)) throw new ContinuityInputError(`${key}_missing`)
  if (typeof expected !== 'number' || rows.length !== expected) throw new ContinuityInputError(`${key}_count_mismatch`)
  return rows
}

/**
 * Combines the baseline file (scripts/v2-owner-continuity-baseline.sql) and the evidence
 * file (scripts/v2-owner-continuity-evidence.sql). Each file carries row counts from its
 * own snapshot, so a truncated or edited file is rejected instead of read as partial.
 * The baseline row count proves it holds every legacy row at capture, which makes an
 * absent row a confirmed empty history.
 */
export function combineContinuityExports(baseline: unknown, evidence: unknown): ContinuityInput {
  if (!isRecord(baseline) || baseline.kind !== 'geta5-continuity-baseline' || baseline.version !== 1) {
    throw new ContinuityInputError('baseline_file_invalid')
  }
  if (!isRecord(evidence) || evidence.kind !== 'geta5-continuity-evidence' || evidence.version !== 1) {
    throw new ContinuityInputError('evidence_file_invalid')
  }
  const counts = isRecord(evidence.counts) ? evidence.counts : {}
  return {
    snapshot: {
      cutoffAt: String(baseline.cutoffAt ?? ''),
      capturedAt: String(baseline.capturedAt ?? ''),
      backupReference: typeof baseline.backupReference === 'string' ? baseline.backupReference : '',
      complete: true,
    },
    checkedAt: String(evidence.capturedAt ?? ''),
    identities: exportArray(evidence, 'identities', counts.identities),
    baseline: exportArray(baseline, 'rows', baseline.rowCount),
    currentLegacy: exportArray(evidence, 'currentLegacy', counts.currentLegacy),
    progress: exportArray(evidence, 'progress', counts.progress),
    receipts: exportArray(evidence, 'receipts', counts.receipts),
  }
}
