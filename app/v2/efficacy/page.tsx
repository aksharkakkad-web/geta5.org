import { v2Route } from '@/lib/v2/routes'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { parseEfficacySelection, runEfficacy } from '@/lib/v2/efficacy-server'
import { efficacyPhaseNames, type EfficacyList } from '@/lib/v2/efficacy-types'
import { getProgressSession } from '@/lib/v2/progress-server'
import { ProgressError } from '@/lib/v2/progress-validation'
import EfficacyForm, { EfficacyConfirmation, EfficacyDate } from './EfficacyForm'
import PilotReport from './PilotReport'
import './efficacy.css'

export default async function EfficacyPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === 'string') query.set(key, value)
  }
  const back = v2Route('/v2/efficacy')
  const requested = query.size ? back + '?' + query : back

  try {
    const selection = parseEfficacySelection(query)
    const session = await getProgressSession()
    if (!session.configured) return <PilotPage title="Pilot checks">
      <p>Connect the staged Supabase project to load approved pilot checks.</p>
    </PilotPage>
    if (!session.userId) return <PilotPage title="Pilot checks">
      <p>Sign in to view checks and reports available to your account.</p>
      <Link className="g5-button g5-button--primary" href={v2Route('/v2/account?returnTo=' + encodeURIComponent(requested))}>Sign in</Link>
    </PilotPage>
    const access = { db: session.db, userId: session.userId }

    if (selection.action === 'report') {
      const report = await runEfficacy(access, selection)
      return <PilotPage title={report.title} detail><PilotReport report={report} /></PilotPage>
    }
    if (selection.action === 'form') {
      const form = await runEfficacy(access, selection)
      const title = efficacyPhaseNames[selection.payload.phase]
      return <PilotPage title={title} detail>
        {form.status === 'submitted'
          ? <EfficacyConfirmation receipt={form} />
          : <>
            <p>{form.title}{form.synthetic && ' · Staging fixture'}</p>
            <EfficacyForm form={form} pilotId={selection.payload.pilotId} phase={selection.payload.phase} />
          </>
        }
      </PilotPage>
    }
    return <PilotPage title="Pilot checks"><PilotList data={await runEfficacy(access, selection)} /></PilotPage>
  } catch (error) {
    const code = error instanceof ProgressError ? error.code : ''
    const message = code === 'outside_window' ? 'This check is outside its scheduled window.'
      : ['invalid_pilot', 'invalid_phase', 'not_found'].includes(code) ? 'This check or report is unavailable.'
      : 'Could not load pilot information. Try again in a moment.'
    return <PilotPage title="Pilot checks" detail><p role="status">{message}</p></PilotPage>
  }
}

function PilotPage({ title, detail, children }: { title: string; detail?: boolean; children: ReactNode }) {
  return <main className="g5-container g5-stack efficacy-page">
    <Link className="g5-button" href={v2Route(detail ? '/v2/efficacy' : '/v2/classroom')}>{detail ? 'Back to pilot checks' : 'Back to classes'}</Link>
    <h1>{title}</h1>
    {children}
  </main>
}

function PilotList({ data }: { data: EfficacyList }) {
  const now = Date.now()
  return <>
    {!data.checks.length && !data.reports.length && <p>No pilot checks or reports are available to your account.</p>}
    {data.checks.map((pilot) =>
      <section className="g5-card g5-stack efficacy-panel" key={pilot.id}>
        <h2>{pilot.title}</h2>
        <p>{pilot.className}{pilot.synthetic && ' · Staging fixture'}</p>
        {pilot.phases.map((window) => {
          const open = new Date(window.opensAt).getTime() <= now && now < new Date(window.closesAt).getTime()
          return <div className="efficacy-row" key={window.phase}>
            <div>
              <strong>{efficacyPhaseNames[window.phase]}</strong>
              <p><EfficacyDate value={window.opensAt} /> – <EfficacyDate value={window.closesAt} /></p>
            </div>
            {window.receivedAt
              ? <span>Submitted</span>
              : open
                ? <Link className="g5-button g5-button--primary"
                    href={`?pilotId=${pilot.id}&phase=${window.phase}`}>Open check</Link>
                : <span>{now < new Date(window.opensAt).getTime() ? 'Scheduled' : 'Closed'}</span>
            }
          </div>
        })}
      </section>
    )}
    {!!data.reports.length &&
      <section className="g5-card g5-stack efficacy-panel">
        <h2>Class pilot reports</h2>
        {data.reports.map((pilot) => <div className="efficacy-row" key={pilot.id}>
          <div>
            <strong>{pilot.title}</strong>
            <p>{pilot.className}{pilot.synthetic && ' · Staging fixture'}</p>
          </div>
          <Link className="g5-button" href={`?pilotId=${pilot.id}&report=1`}>View report</Link>
        </div>)}
      </section>
    }
  </>
}
