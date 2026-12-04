import { neutralizeCsvText } from './efficacy-export'
import {
  differenceCount,
  ownerActivityNames,
  ownerDefinitions,
  ownerHistoricalBaseline,
  ownerSources,
  ownerUnmeasured,
  sumCounts,
  type Count,
  type OwnerPilotGroup,
  type OwnerReport,
} from './owner-report-types'

/**
 * Aggregate-only owner CSV. Each row carries its metric version, window, source
 * and definition. Unavailable figures export as blank values with status
 * "unavailable", never as zero. Historical baseline rows keep their own date and
 * source and are never summed with V2 rows.
 */

export const ownerCsvHeader = [
  'section', 'measure', 'value', 'status', 'window_start', 'window_end', 'captured_at',
  'metric_version', 'source', 'definition',
] as const

type Row = { section: string; measure: string; value: Count; source: string; definition: string; historical?: boolean }

function quote(value: string) {
  return '"' + neutralizeCsvText(value).replace(/"/g, '""') + '"'
}

function pilotRows(label: string, group: OwnerPilotGroup): Row[] {
  const base = { section: 'pilots', source: ownerSources.pilots, definition: ownerDefinitions.pilots }
  return [
    { ...base, measure: `${label} pilots`, value: group.pilots },
    { ...base, measure: `${label} pilots with a check window in range`, value: group.openInWindow },
    { ...base, measure: `${label} active enrollments`, value: group.activeEnrolled },
    { ...base, measure: `${label} withdrawals in window`, value: group.withdrawnInWindow },
    { ...base, measure: `${label} baseline checks received`, value: group.baseline },
    { ...base, measure: `${label} post checks received`, value: group.post },
    { ...base, measure: `${label} delayed checks received`, value: group.delayed },
  ]
}

export function ownerReportRows(report: OwnerReport): Row[] {
  const reg = { section: 'registrations', source: ownerSources.registrations, definition: ownerDefinitions.registrations }
  const practice = { section: 'practice', source: ownerSources.practice, definition: ownerDefinitions.practice }
  const attempts = { section: 'attempts', source: ownerSources.attempts, definition: ownerDefinitions.attempts }
  const classroom = { section: 'classroom', source: ownerSources.classroom, definition: ownerDefinitions.classroom }
  const total = sumCounts(...report.attempts.byActivity.flatMap((row) => [row.practice, row.assignment]))
  const c = report.classroom
  return [
    { ...reg, measure: 'Registered accounts (all time)', value: report.registrations.total },
    { ...reg, measure: 'New registrations in window', value: report.registrations.inWindow },
    { ...practice, measure: 'First-time practice accounts', value: report.practice.firstInWindow },
    { ...practice, measure: 'Returning practice accounts', value: report.practice.returningInWindow },
    ...report.attempts.byActivity.flatMap((row) => [
      { ...attempts, measure: `${ownerActivityNames[row.activity]} practice receipts`, value: row.practice },
      { ...attempts, measure: `${ownerActivityNames[row.activity]} assignment receipts`, value: row.assignment },
    ]),
    { ...attempts, measure: 'All submitted receipts', value: total },
    { ...attempts, measure: 'Distinct items answered', value: report.attempts.distinctItems },
    { ...attempts, measure: 'First answers', value: report.attempts.firstAnswers },
    { ...attempts, measure: 'Repeat answers', value: differenceCount(total, report.attempts.firstAnswers) },
    { ...classroom, measure: 'Classes (all time)', value: c.classes },
    { ...classroom, measure: 'Classes with submissions in window', value: c.classesWithSubmissions },
    { ...classroom, measure: 'Classroom submissions', value: c.submissions },
    { ...classroom, measure: 'Late classroom submissions', value: c.lateSubmissions },
    { ...classroom, measure: 'Assignment releases due', value: c.releasesDue },
    { ...classroom, measure: 'Due work expected', value: c.dueEligible },
    { ...classroom, measure: 'Due work submitted', value: c.dueSubmitted },
    { ...classroom, measure: 'Due work missing', value: differenceCount(c.dueEligible, c.dueSubmitted) },
    ...pilotRows('Approved', report.pilots.approved),
    ...pilotRows('Staging fixture', report.pilots.fixture),
    ...ownerUnmeasured.map((item) => ({
      section: 'not_measured', measure: item.measure, value: null, source: 'none', definition: item.reason,
    })),
    ...ownerHistoricalBaseline.rows.map((row) => ({
      section: 'historical_baseline', measure: row.measure, value: row.value,
      source: ownerHistoricalBaseline.source, definition: ownerHistoricalBaseline.note, historical: true,
    })),
  ]
}

export function buildOwnerReportCsv(report: OwnerReport) {
  const lines = ownerReportRows(report).map((row) => {
    const window = row.historical
      ? [ownerHistoricalBaseline.reportDate, ownerHistoricalBaseline.reportDate, ownerHistoricalBaseline.reportDate, 'report-supplied']
      : [report.windowStart, report.windowEnd, report.capturedAt, report.metricVersion]
    return [
      quote(row.section), quote(row.measure),
      row.value === null ? '' : String(row.value),
      quote(row.value === null ? 'unavailable' : 'available'),
      ...window.map(quote), quote(row.source), quote(row.definition),
    ].join(',')
  })
  return [ownerCsvHeader.join(','), ...lines].join('\r\n') + '\r\n'
}

export function ownerReportFilename(report: OwnerReport) {
  return `geta5-v2-owner-overview-${report.capturedAt.slice(0, 10)}-${report.windowDays}d.csv`
}
