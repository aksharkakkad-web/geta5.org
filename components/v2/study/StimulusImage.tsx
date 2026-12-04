'use client'

import { useId, useRef, useState } from 'react'
import { Maximize2, X } from 'lucide-react'
import { isLabeledStimulusImage } from '@/lib/v2/study-types'

/**
 * A source image for study and classroom views. A failed image load leaves the description and attribution visible.
 */
export default function StimulusImage({ image, sourceHeadingId }: { image: unknown; sourceHeadingId?: string }) {
  const [failed, setFailed] = useState('')
  const [showImage, setShowImage] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const dialogTitle = useId()
  const sourceHeading = sourceHeadingId && <h2 className="study-source-heading" id={sourceHeadingId} ref={heading} tabIndex={-1}>Source</h2>
  if (!isLabeledStimulusImage(image)) return <>{sourceHeading}<p className="mcq-stimulus-missing" role="note">The source image for this question is unavailable.</p></>

  const broken = failed === image.src
  const missing = <p className="mcq-stimulus-missing" role="note">The source image didn’t load. Description: {image.alt}</p>
  const preview = <img className="mcq-stimulus-image" src={image.src} alt={image.alt} loading="lazy" decoding="async" referrerPolicy="no-referrer"
    onError={() => setFailed(image.src)} />
  const credit = <figcaption className="mcq-stimulus-credit">
    {image.credit && <span>{image.credit}</span>}
    <span className="study-source-links">
      {image.sourceUrl && <a href={image.sourceUrl} target="_blank" rel="noopener noreferrer">Original source<span className="course-sr-only"> (opens in a new tab)</span></a>}
      {image.licenseUrl && <a href={image.licenseUrl} target="_blank" rel="license noopener noreferrer">License<span className="course-sr-only"> (opens in a new tab)</span></a>}
      <a href={image.src} target="_blank" rel="noopener noreferrer">Open image<span className="course-sr-only"> (opens in a new tab)</span></a>
    </span>
  </figcaption>

  function enlarge(trigger: HTMLButtonElement) {
    opener.current = trigger
    dialog.current?.showModal()
    setShowImage(true)
  }

  function restoreFocus() {
    setShowImage(false)
    if (opener.current?.isConnected) opener.current.focus()
    else heading.current?.focus()
  }

  return <>
    {sourceHeadingId && <div className="study-source-header">
      {sourceHeading}
      {!broken && <button type="button" className="g5-button g5-button--quiet study-source-enlarge" aria-haspopup="dialog"
        onClick={(event) => enlarge(event.currentTarget)}>Enlarge <Maximize2 size={16} aria-hidden /></button>}
    </div>}
    <figure className="mcq-stimulus-figure">
      {broken ? missing : sourceHeadingId
        ? <button type="button" className="study-source-preview" aria-haspopup="dialog"
          aria-label={'Enlarge source image: ' + image.alt} onClick={(event) => enlarge(event.currentTarget)}>{preview}</button>
        : preview}
      {credit}
    </figure>
    {sourceHeadingId && <dialog ref={dialog} className="g5-dialog study-source-dialog v2-motion-dialog"
      aria-labelledby={dialogTitle} onClose={restoreFocus}>
      <div className="g5-dialog-shell">
        <header className="g5-dialog-header">
          <h2 className="g5-heading" id={dialogTitle}>Source image</h2>
          <button type="button" className="g5-icon-button" aria-label="Close source image" autoFocus
            onClick={() => dialog.current?.close()}><X size={20} aria-hidden /></button>
        </header>
        {showImage && <div className="g5-dialog-body">
          <figure className="mcq-stimulus-figure">
            {broken ? missing : <img className="study-source-dialog-image" src={image.src} alt={image.alt} decoding="async"
              referrerPolicy="no-referrer" onError={() => setFailed(image.src)} />}
            {credit}
          </figure>
        </div>}
      </div>
    </dialog>}
  </>
}
