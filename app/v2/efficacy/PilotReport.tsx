import { buildEfficacyReportCsv, efficacyReportFilename } from '@/lib/v2/efficacy-export'
import {
  efficacyComparisons,
  efficacyPairRule,
  efficacyPhaseNames,
  efficacyStudyCaveat,
  type EfficacyPair,
  type EfficacyReport,
} from '@/lib/v2/efficacy-types'
import EfficacyExport from './EfficacyExport'
import { EfficacyDate } from './EfficacyForm'

const unavailable = 'Not available'

function percent(value: number | null) {
  return value === null ? unavailable : `${value}%`
}

function points(value: number | null, signed = false) {
  if (value === null) return unavailable
  return `${signed && value > 0 ? '+' : ''}${value} pp`
}

export default function PilotReport({ report }: { report: EfficacyReport }) {
  return <>
    <div className="g5-section-header efficacy-report-meta">
      <div className="g5-cluster">
        <span className="g5-badge">Protocol {report.protocolVersion}</span>
        <span className="g5-badge">As of <EfficacyDate value={report.capturedAt} /></span>
        {report.synthetic && <span className="g5-badge efficacy-badge--fixture">Staging fixture</span>}
      </div>
      <EfficacyExport csv={buildEfficacyReportCsv(report)} filename={efficacyReportFilename(report)} />
    </div>
    {report.synthetic && <p className="g5-notice g5-notice--warning">
      These figures come from synthetic staging forms. They are not pilot results.
    </p>}

    <section className="g5-card g5-stack efficacy-panel" aria-labelledby="efficacy-participation">
      <h2 id="efficacy-participation">Participation</h2>
      <dl className="efficacy-stats">
        <div><dt>Active enrolled</dt><dd>{report.enrolled}</dd></div>
        <div><dt>Withdrawn</dt><dd>{report.withdrawn}</dd></div>
      </dl>
      <div className="efficacy-table">
        <table>
          <caption className="g5-help">Counts use active authorized enrollments as of the capture time.</caption>
          <thead><tr>
            <th scope="col">Check</th><th scope="col">Form</th><th scope="col">Window</th>
            <th scope="col" className="efficacy-num">Submitted</th>
            <th scope="col" className="efficacy-num">Pending or missing</th>
            <th scope="col" className="efficacy-num">Excluded for exposure or help</th>
          </tr></thead>
          <tbody>{report.phases.map((phase) => <tr key={phase.phase}>
            <th scope="row">{efficacyPhaseNames[phase.phase]}</th>
            <td className="efficacy-form">{phase.formKey} v{phase.formVersion}</td>
            <td className="efficacy-window">
              <EfficacyDate value={phase.opensAt} /> – <EfficacyDate value={phase.closesAt} />
            </td>
            <td className="efficacy-num">{phase.submitted}</td>
            <td className="efficacy-num">{phase.missing}</td>
            <td className="efficacy-num">{phase.excluded}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>

    <section className="g5-card g5-stack efficacy-panel" aria-labelledby="efficacy-change">
      <h2 id="efficacy-change">Observed score change</h2>
      <p className="g5-muted">{efficacyPairRule}</p>
      <div className="efficacy-pairs">
        {efficacyComparisons.map((comparison) =>
          <PairResult key={comparison.key} title={comparison.name} pair={report[comparison.key]} />)}
      </div>
      <p className="g5-notice g5-notice--info">{efficacyStudyCaveat}</p>
    </section>
  </>
}

function PairResult({ title, pair }: { title: string; pair: EfficacyPair }) {
  const note = pair.n === 0 ? 'No eligible pairs yet.'
    : pair.standardError === null ? 'Standard error needs at least two eligible pairs.'
    : null
  return <div className="efficacy-pair">
    <h3>{title}</h3>
    <p className="efficacy-headline">
      <span>{points(pair.meanChange, true)}</span>
      <span className="g5-caption g5-muted">mean change · {pair.n} {pair.n === 1 ? 'pair' : 'pairs'}</span>
    </p>
    <dl>
      <div><dt>Baseline mean</dt><dd>{percent(pair.baselineMean)}</dd></div>
      <div><dt>Later mean</dt><dd>{percent(pair.followupMean)}</dd></div>
      <div><dt>Standard error</dt><dd>{points(pair.standardError)}</dd></div>
    </dl>
    {note && <p className="g5-help">{note}</p>}
  </div>
}
