import Link from 'next/link'
import { v2Route } from '@/lib/v2/routes'
import type { ReactNode } from 'react'
import { buildOwnerReportCsv, ownerReportFilename } from '@/lib/v2/owner-report-export'
import {
  differenceCount,
  ownerActivityNames,
  ownerDefinitions,
  ownerHistoricalBaseline,
  ownerUnmeasured,
  ownerWindowDays,
  sumCounts,
  type Count,
  type OwnerPilotGroup,
  type OwnerReport as Report,
} from '@/lib/v2/owner-report-types'
import EfficacyExport from '../efficacy/EfficacyExport'

const numberFormat = new Intl.NumberFormat('en-US')

/** Deterministic UTC text so server and client render the same capture window. */
export function utc(value: string) {
  return value.slice(0, 16).replace('T', ' ') + ' UTC'
}

function Value({ value }: { value: Count }) {
  return value === null
    ? <span className="owner-unavailable">Unavailable</span>
    : <>{numberFormat.format(value)}</>
}

function Stat({ label, value }: { label: string; value: Count }) {
  return <div><dt>{label}</dt><dd><Value value={value} /></dd></div>
}

function Section({ id, title, definition, children }: {
  id: string; title: string; definition: string; children: ReactNode
}) {
  return <section className="g5-card g5-stack efficacy-panel owner-panel" aria-labelledby={id}>
    <h2 id={id}>{title}</h2>
    {children}
    <p className="g5-help owner-definition"><strong>How it’s counted.</strong> {definition}</p>
  </section>
}

function PilotRow({ label, group }: { label: string; group: OwnerPilotGroup }) {
  return <tr>
    <th scope="row">{label}</th>
    {[group.pilots, group.openInWindow, group.activeEnrolled, group.withdrawnInWindow,
      group.baseline, group.post, group.delayed].map((value, index) =>
      <td className="efficacy-num" key={index}><Value value={value} /></td>)}
  </tr>
}

export default function OwnerReport({ report }: { report: Report }) {
  const { attempts, classroom } = report
  const receipts = attempts.byActivity.map((row) => ({ ...row, total: sumCounts(row.practice, row.assignment) }))
  const totalReceipts = sumCounts(...receipts.map((row) => row.total))
  const missing = differenceCount(classroom.dueEligible, classroom.dueSubmitted)

  return <>
    <div className="g5-section-header efficacy-report-meta">
      <div className="g5-cluster">
        <span className="g5-badge">Metric {report.metricVersion}</span>
        <span className="g5-badge">Captured <time dateTime={report.capturedAt}>{utc(report.capturedAt)}</time></span>
      </div>
      <EfficacyExport csv={buildOwnerReportCsv(report)} filename={ownerReportFilename(report)} />
    </div>

    <nav className="owner-window" aria-label="Reporting window">
      <p>
        Window <time dateTime={report.windowStart}>{utc(report.windowStart)}</time> – <time
          dateTime={report.windowEnd}>{utc(report.windowEnd)}</time>
      </p>
      <div className="g5-cluster">
        {ownerWindowDays.map((days) => <Link key={days} href={`?window=${days}`}
          className={'g5-button' + (days === report.windowDays ? ' g5-button--primary' : ' g5-button--quiet')}
          aria-current={days === report.windowDays ? 'page' : undefined}>Last {days} days</Link>)}
      </div>
    </nav>

    <p className="g5-notice g5-notice--info">
      Aggregate counts from V2 records only. No names, emails, account IDs or answers are included.
      Unavailable means the source could not be read or does not exist yet. It is not zero.
    </p>

    <div className="owner-grid">
      <Section id="owner-registrations" title="Registrations" definition={ownerDefinitions.registrations}>
        <dl className="efficacy-stats">
          <Stat label="New in window" value={report.registrations.inWindow} />
          <Stat label="Registered accounts, all time" value={report.registrations.total} />
        </dl>
      </Section>

      <Section id="owner-practice" title="Practice learners" definition={ownerDefinitions.practice}>
        <dl className="efficacy-stats">
          <Stat label="First practice" value={report.practice.firstInWindow} />
          <Stat label="Returning" value={report.practice.returningInWindow} />
        </dl>
      </Section>
    </div>

    <Section id="owner-attempts" title="Submitted attempts" definition={ownerDefinitions.attempts}>
      <dl className="efficacy-stats">
        <Stat label="All receipts" value={totalReceipts} />
        <Stat label="Distinct items" value={attempts.distinctItems} />
        <Stat label="First answers" value={attempts.firstAnswers} />
        <Stat label="Repeat answers" value={differenceCount(totalReceipts, attempts.firstAnswers)} />
      </dl>
      <div className="efficacy-table">
        <table>
          <caption className="g5-help">Accepted receipts in the window, by activity and source.</caption>
          <thead><tr>
            <th scope="col">Activity</th>
            <th scope="col" className="efficacy-num">Practice</th>
            <th scope="col" className="efficacy-num">Assignment</th>
            <th scope="col" className="efficacy-num">Total</th>
          </tr></thead>
          <tbody>{receipts.map((row) => <tr key={row.activity}>
            <th scope="row">{ownerActivityNames[row.activity]}</th>
            <td className="efficacy-num"><Value value={row.practice} /></td>
            <td className="efficacy-num"><Value value={row.assignment} /></td>
            <td className="efficacy-num"><Value value={row.total} /></td>
          </tr>)}</tbody>
        </table>
      </div>
    </Section>

    <Section id="owner-classroom" title="Classroom submissions" definition={ownerDefinitions.classroom}>
      <dl className="efficacy-stats">
        <Stat label="Submissions" value={classroom.submissions} />
        <Stat label="Late" value={classroom.lateSubmissions} />
        <Stat label="Classes submitting" value={classroom.classesWithSubmissions} />
        <Stat label="Classes, all time" value={classroom.classes} />
      </dl>
      <dl className="efficacy-stats owner-stats--small">
        <Stat label="Releases due in window" value={classroom.releasesDue} />
        <Stat label="Due work expected" value={classroom.dueEligible} />
        <Stat label="Due work submitted" value={classroom.dueSubmitted} />
        <Stat label="Due work missing" value={missing} />
      </dl>
    </Section>

    <Section id="owner-pilots" title="Pilot activity" definition={ownerDefinitions.pilots}>
      <div className="efficacy-table">
        <table>
          <caption className="g5-help">
            Participation counts only. Staging fixtures are not pilot results and are never added to approved pilots.
          </caption>
          <thead><tr>
            <th scope="col">Group</th>
            <th scope="col" className="efficacy-num">Pilots</th>
            <th scope="col" className="efficacy-num">Check window in range</th>
            <th scope="col" className="efficacy-num">Active enrolled</th>
            <th scope="col" className="efficacy-num">Withdrawn in window</th>
            <th scope="col" className="efficacy-num">Baseline received</th>
            <th scope="col" className="efficacy-num">Post received</th>
            <th scope="col" className="efficacy-num">Delayed received</th>
          </tr></thead>
          <tbody>
            <PilotRow label="Approved pilots" group={report.pilots.approved} />
            <PilotRow label="Staging fixtures" group={report.pilots.fixture} />
          </tbody>
        </table>
      </div>
      <Link className="g5-button owner-link" href={v2Route('/v2/efficacy')}>Open pilot reports</Link>
    </Section>

    <Section id="owner-unmeasured" title="Not measured yet"
      definition="These requirements have no authoritative V2 record. They stay unavailable until one exists.">
      <dl className="owner-list">
        {ownerUnmeasured.map((item) => <div key={item.measure}>
          <dt>{item.measure}</dt>
          <dd><span className="owner-unavailable">Unavailable</span> <span className="g5-muted">{item.reason}</span></dd>
        </div>)}
      </dl>
    </Section>

    <section className="g5-card g5-stack efficacy-panel owner-panel owner-panel--historical" aria-labelledby="owner-historical">
      <h2 id="owner-historical">Historical baseline</h2>
      <div className="g5-cluster">
        <span className="g5-badge">Report-supplied</span>
        <span className="g5-badge">As of <time dateTime={ownerHistoricalBaseline.reportDate}>{ownerHistoricalBaseline.reportDate}</time></span>
      </div>
      <dl className="efficacy-stats">
        {ownerHistoricalBaseline.rows.map((row) => <Stat key={row.measure} label={row.measure} value={row.value} />)}
      </dl>
      <p className="g5-help owner-definition">
        <strong>Source.</strong> {ownerHistoricalBaseline.source}. {ownerHistoricalBaseline.note}
      </p>
    </section>
  </>
}
