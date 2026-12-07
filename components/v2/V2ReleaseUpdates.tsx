'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { changelogStorageKey, findUnseen, type ChangelogEntry } from '@/utils/changelog'
import { lsGet, lsSet } from '@/utils/localStorage'

const newBrowserAnnouncementMs = 7 * 24 * 60 * 60 * 1000
const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
})

export function V2ReleaseUpdates({ entries }: { entries: ChangelogEntry[] }) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [visibleEntries, setVisibleEntries] = useState<ChangelogEntry[]>([])
  const latest = entries[0]?.id

  useEffect(() => {
    if (!latest) return
    const unseen = findUnseen(entries, lsGet<string | null>(changelogStorageKey, null))
    if (unseen === null) {
      // Existing V2 browsers may have never visited the legacy changelog.
      const latestDay = entries[0].date
      const age = Date.now() - Date.parse(latestDay + 'T00:00:00Z')
      if (age >= 0 && age < newBrowserAnnouncementMs) {
        setVisibleEntries(entries.filter(entry => entry.date === latestDay))
      } else {
        lsSet(changelogStorageKey, latest)
      }
    } else if (unseen.length) {
      setVisibleEntries(unseen)
    }
  }, [entries, latest])

  useEffect(() => {
    if (visibleEntries.length && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [visibleEntries])

  if (!latest) return null

  function close() {
    lsSet(changelogStorageKey, latest)
    dialog.current?.close()
    setVisibleEntries([])
  }

  return <>
    <button type="button" className="g5-button g5-button--quiet v2-release-trigger" aria-haspopup="dialog"
      onClick={() => setVisibleEntries(entries.slice(0, 5))}>What&apos;s new</button>
    <dialog ref={dialog} className="g5-dialog v2-release-dialog" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); close() }}>
      <div className="g5-dialog-shell">
        <header className="g5-dialog-header v2-release-heading">
          <h2 className="g5-heading" id={titleId}>What&apos;s new</h2>
          <button type="button" className="g5-icon-button" aria-label="Close updates" onClick={close}>
            <X size={18} aria-hidden />
          </button>
        </header>
        <div className="g5-dialog-body v2-release-entries">
          {visibleEntries.map(entry => <article key={entry.id}>
            <time className="g5-caption g5-muted" dateTime={entry.date}>{dateFormat.format(new Date(entry.date + 'T00:00:00Z'))}</time>
            <h3>{entry.title}</h3>
            <p>{entry.body}</p>
          </article>)}
        </div>
        <footer className="g5-dialog-footer v2-release-footer">
          <button type="button" className="g5-button g5-button--primary" onClick={close}>Got it</button>
        </footer>
      </div>
    </dialog>
  </>
}
