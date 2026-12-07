'use client'

import { v2Route } from '@/lib/v2/routes'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { V2Loading } from '@/components/v2/V2Loading'
import { classroomError, classroomRequest, localDate, localInputValue, toInstant } from '@/lib/v2/classroom-client'

type SettingsFields = {
  title: string
  instructions: string
  releaseAt: string
  dueAt: string
  dashboardFrom: string | null
}

type Settings = SettingsFields & {
  id: string
  className: string
  assignmentRevision: number
  releaseRevision: number
  canEditRelease: boolean
  archivedAt?: string | null
  history: { id: number; changedAt: string; className: string; previous: SettingsFields; revised: SettingsFields }[]
}

function localInput(instant: string | null) {
  return instant ? localInputValue(new Date(instant)) : ''
}

function historyDescription(entry: Settings['history'][number]) {
  const { previous, revised } = entry
  const details: string[] = []
  if (previous.title !== revised.title) details.push(`Title changed from “${previous.title}” to “${revised.title}”.`)
  if (previous.instructions !== revised.instructions) details.push('Instructions updated.')
  if (previous.releaseAt !== revised.releaseAt) details.push(`Release moved to ${localDate(revised.releaseAt)}.`)
  if (previous.dueAt !== revised.dueAt) details.push(`Due time moved from ${localDate(previous.dueAt)} to ${localDate(revised.dueAt)}.`)
  if (previous.dashboardFrom !== revised.dashboardFrom) details.push('Early To do placement updated.')
  return details
}

export default function AssignmentEditor({ id }: { id: string }) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [title, setTitle] = useState('')
  const [instructions, setInstructions] = useState('')
  const [release, setRelease] = useState('')
  const [due, setDue] = useState('')
  const [dashboard, setDashboard] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  const load = useCallback(async () => {
    setError('')
    setSaved(false)
    setPending(true)
    try {
      const data = await classroomRequest<Settings>(`?view=edit-settings&id=${encodeURIComponent(id)}`)
      setSettings(data)
      setTitle(data.title)
      setInstructions(data.instructions)
      setRelease(localInput(data.releaseAt))
      setDue(localInput(data.dueAt))
      setDashboard(localInput(data.dashboardFrom))
    } catch (cause) {
      setError(classroomError(cause))
    } finally {
      setPending(false)
    }
  }, [id])

  useEffect(() => { void load() }, [load])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !settings || settings.archivedAt) return
    setPending(true)
    setError('')
    setSaved(false)
    try {
      // Preserve seconds and the original UTC offset for unchanged fields.
      const releaseAt = release === localInput(settings.releaseAt) ? new Date(settings.releaseAt).toISOString() : toInstant(release)
      const dueAt = due === localInput(settings.dueAt) ? new Date(settings.dueAt).toISOString() : toInstant(due)
      const dashboardFrom = dashboard === localInput(settings.dashboardFrom)
        ? settings.dashboardFrom && new Date(settings.dashboardFrom).toISOString()
        : dashboard ? toInstant(dashboard) : null
      const data = await classroomRequest<Settings>('', {
        action: 'edit-assignment', releaseId: id, title, instructions,
        releaseAt, dueAt, dashboardFrom,
        assignmentRevision: settings.assignmentRevision, releaseRevision: settings.releaseRevision,
      })
      setSettings(data)
      setTitle(data.title)
      setInstructions(data.instructions)
      setSaved(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : classroomError(cause))
    } finally {
      setPending(false)
    }
  }

  return <>
    <header className="v2-classroom-heading">
      <div>
        <a className="g5-link" href={v2Route(`/v2/classroom?teacher=1&report=${id}`)}>Assignment results</a>
        <h1>Edit assignment</h1>
        {settings && <p>{settings.className}</p>}
      </div>
    </header>
    {error && <div className="v2-panel v2-classroom-alert" role="alert">
      <p>{error}</p>
      <button className="g5-button" type="button" disabled={pending} onClick={() => void load()}>Load current settings</button>
    </div>}
    {!settings && !error && <V2Loading message="Loading assignment settings…" />}
    {saved && <p className="v2-panel v2-classroom-confirmation" role="status">Assignment updated.</p>}
    {settings?.archivedAt && <p className="v2-panel" role="status">
      This assignment is archived for {settings.className}. Restore it from <a className="g5-link" href={v2Route(`/v2/classroom?teacher=1&report=${id}`)}>Assignment results</a> before editing.
    </p>}
    {settings && <form className="v2-panel v2-classroom-form" onSubmit={save}>
      <fieldset className="v2-classroom-form v2-classroom-edit-fields" disabled={!!settings.archivedAt}>
      <section className="v2-classroom-form">
        <h2>All assigned periods</h2>
        <label>Title<input className="g5-input" value={title} maxLength={90} required onChange={event => setTitle(event.target.value)} /></label>
        <label>Instructions<textarea className="g5-input" value={instructions} maxLength={2000} rows={3} onChange={event => setInstructions(event.target.value)} /></label>
      </section>
      <section className="v2-classroom-form">
        <h2>{settings.className} schedule</h2>
        <div className="v2-classroom-fields">
          <label>Visible from
            <input type="datetime-local" className="g5-input" required value={release} disabled={!settings.canEditRelease} onChange={event => setRelease(event.target.value)} />
            {!settings.canEditRelease && <small className="g5-muted">Students already have access.</small>}
          </label>
          <label>Due<input type="datetime-local" className="g5-input" required value={due} onChange={event => setDue(event.target.value)} /></label>
          <label>Show in To do earlier<input type="datetime-local" className="g5-input" value={dashboard} onChange={event => setDashboard(event.target.value)} /></label>
        </div>
      </section>
      <p className="g5-muted">Students who already submitted keep their original receipt.</p>
      <div className="v2-actions"><button className="g5-button g5-button--primary" type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save changes'}</button></div>
      </fieldset>
    </form>}
    {!!settings?.history.length && <section className="v2-panel v2-classroom-list">
      <h2>Recent changes</h2>
      {settings.history.map(entry => <div className="v2-classroom-row" key={entry.id}>
        <div><strong>{entry.className}</strong>{historyDescription(entry).map(text => <p key={text}>{text}</p>)}</div>
        <span>{localDate(entry.changedAt)}</span>
      </div>)}
    </section>}
  </>
}
