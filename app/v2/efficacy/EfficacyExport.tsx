'use client'

import { useState } from 'react'

/** Downloads the aggregate CSV the server built from the already authorized report. */
export default function EfficacyExport({ csv, filename }: { csv: string; filename: string }) {
  const [status, setStatus] = useState<'idle' | 'done' | 'failed'>('idle')

  function download() {
    try {
      const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      link.rel = 'noopener'
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setStatus('done')
    } catch {
      setStatus('failed')
    }
  }

  return <div className="efficacy-export">
    <button type="button" className="g5-button" onClick={download}>Download CSV</button>
    <p className={'g5-status' + (status === 'failed' ? ' g5-status--error' : '')} role="status">
      {status === 'done' ? `Saved ${filename}` : status === 'failed' ? 'Could not create the file. Try again.' : 'Aggregate counts only'}
    </p>
  </div>
}
