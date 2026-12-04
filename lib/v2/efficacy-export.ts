import {
  efficacyComparisons,
  efficacyPairRule,
  efficacyPhaseNames,
  efficacyStudyCaveat,
  type EfficacyPair,
  type EfficacyReport,
} from './efficacy-types'

/**
 * Aggregate-only CSV for an already authorized pilot report.
 *
 * Every value is picked explicitly from the typed report, so extra fields a
 * future server response might carry (identities, answers, items) are never
 * serialized. Text cells are always quoted and neutralized against spreadsheet
 * formula execution. Numbers come only from finite numeric fields; anything
 * absent stays blank instead of becoming zero.
 */

type Cell = { text: string } | { number: number | null }
type Row = [section: string, check: string, measure: string, value: Cell, unit: string]

export const efficacyCsvHeader = ['section', 'check', 'measure', 'value', 'unit'] as const

const FORMULA_START = /^[\s 　]*[=+\-@＝＋－＠]|^[\t\r\n]/

export function neutralizeCsvText(value: string) {
  return FORMULA_START.test(value) ? "'" + value : value
}

function quote(value: string) {
  return '"' + neutralizeCsvText(value).replace(/"/g, '""') + '"'
}

function encode(cell: Cell) {
  if ('text' in cell) return quote(cell.text)
  return typeof cell.number === 'number' && Number.isFinite(cell.number) ? String(cell.number) : ''
}

const text = (value: unknown): Cell => ({ text: typeof value === 'string' ? value : '' })
const number = (value: unknown): Cell => ({ number: typeof value === 'number' ? value : null })

function pairRows(check: string, pair: EfficacyPair | undefined): Row[] {
  return [
    ['comparison', check, 'eligible_pairs', number(pair?.n), 'learners'],
    ['comparison', check, 'baseline_mean', number(pair?.baselineMean), 'percent'],
    ['comparison', check, 'later_mean', number(pair?.followupMean), 'percent'],
    ['comparison', check, 'mean_change', number(pair?.meanChange), 'percentage_points'],
    ['comparison', check, 'standard_error_of_change', number(pair?.standardError), 'percentage_points'],
  ]
}

export function efficacyReportRows(report: EfficacyReport): Row[] {
  const rows: Row[] = [
    ['report', '', 'title', text(report.title), ''],
    ['report', '', 'protocol_version', text(report.protocolVersion), ''],
    ['report', '', 'captured_at', text(report.capturedAt), 'iso_8601'],
    ['report', '', 'design', text(report.design), ''],
    ['report', '', 'synthetic_fixture', text(report.synthetic === true ? 'yes' : report.synthetic === false ? 'no' : ''), ''],
    ['enrollment', '', 'active_enrolled', number(report.enrolled), 'learners'],
    ['enrollment', '', 'withdrawn', number(report.withdrawn), 'learners'],
  ]
  for (const phase of Array.isArray(report.phases) ? report.phases : []) {
    const name = efficacyPhaseNames[phase.phase] ?? String(phase.phase ?? '')
    rows.push(
      ['phase', name, 'form_key', text(phase.formKey), ''],
      ['phase', name, 'form_version', number(phase.formVersion), ''],
      ['phase', name, 'opens_at', text(phase.opensAt), 'iso_8601'],
      ['phase', name, 'closes_at', text(phase.closesAt), 'iso_8601'],
      ['phase', name, 'submitted', number(phase.submitted), 'learners'],
      ['phase', name, 'pending_or_missing', number(phase.missing), 'learners'],
      ['phase', name, 'excluded_exposure_or_help', number(phase.excluded), 'learners'],
    )
  }
  for (const comparison of efficacyComparisons) rows.push(...pairRows(comparison.name, report[comparison.key]))
  rows.push(
    ['caveat', '', 'pair_rule', text(efficacyPairRule), ''],
    ['caveat', '', 'study_caveat', text(efficacyStudyCaveat), ''],
  )
  return rows
}

export function buildEfficacyReportCsv(report: EfficacyReport) {
  const header = efficacyCsvHeader.map(quote).join(',')
  const body = efficacyReportRows(report).map(([section, check, measure, value, unit]) =>
    [quote(section), quote(check), quote(measure), encode(value), quote(unit)].join(','))
  return [header, ...body].join('\r\n') + '\r\n'
}

/** Dated by the report's capture time (UTC) so repeated downloads are distinguishable. */
export function efficacyReportFilename(report: EfficacyReport) {
  const captured = new Date(report.capturedAt)
  const date = Number.isNaN(captured.getTime()) ? 'undated' : captured.toISOString().slice(0, 10)
  const protocol = String(report.protocolVersion ?? '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return ['geta5-pilot-report', protocol, date].filter(Boolean).join('-')
    + (report.synthetic ? '-synthetic' : '') + '.csv'
}
