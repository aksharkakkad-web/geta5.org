'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { BookOpen, Check, Sparkles, Wrench, X } from 'lucide-react'
import { changelogStorageKey, findUnseen, type ChangelogEntry } from '@/utils/changelog'
import { lsGet, lsSet } from '@/utils/localStorage'

const newBrowserAnnouncementMs = 7 * 24 * 60 * 60 * 1000
const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
})

const entryIcons = { feature: Sparkles, content: BookOpen, improvement: Check, fix: Wrench }

export function V2ReleaseUpdates({ entries }: { entries: ChangelogEntry[] }) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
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
    if (visibleEntries.length && dialog.current && !dialog.current.open) {
      dialog.current.showModal()
      heading.current?.focus({ preventScroll: true })
    }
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
          <div className="v2-release-heading-copy">
            {visibleEntries[0] && <time dateTime={visibleEntries[0].date}>
              {dateFormat.format(new Date(visibleEntries[0].date + 'T00:00:00Z'))}
            </time>}
            <h2 className="g5-heading" id={titleId} ref={heading} tabIndex={-1}>What&apos;s new</h2>
          </div>
          <div className="v2-release-mascot" aria-hidden="true">
            <img src="/release-updates/ollie-delivers.webp" alt="" width={360} height={360} draggable={false} />
          </div>
          <button type="button" className="g5-icon-button v2-release-close" aria-label="Close updates" onClick={close}>
            <X size={18} aria-hidden />
          </button>
        </header>
        <div className="g5-dialog-body v2-release-entries">
          {visibleEntries.map((entry, index) => {
            const Icon = entryIcons[entry.type]
            const startsEarlierDate = index > 0 && entry.date !== visibleEntries[index - 1].date
            return <article key={entry.id}>
              {startsEarlierDate && <time className="g5-caption g5-muted v2-release-earlier" dateTime={entry.date}>
                {dateFormat.format(new Date(entry.date + 'T00:00:00Z'))}
              </time>}
              <h3 className="v2-release-entry-title">
                <span className="v2-release-icon"><Icon size={19} aria-hidden /></span>
                <span>{entry.title}</span>
              </h3>
              <div className="v2-release-entry-copy">
                {entry.highlights?.length
                  ? <ul>{entry.highlights.map(highlight => <li key={highlight}>{highlight}</li>)}</ul>
                  : <p>{entry.body}</p>}
              </div>
            </article>
          })}
        </div>
        <footer className="g5-dialog-footer v2-release-footer">
          <button type="button" className="g5-button g5-button--primary" onClick={close}>Got it</button>
        </footer>
      </div>
    </dialog>
  </>
}
