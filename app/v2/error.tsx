'use client'

import Link from 'next/link'
import { v2Route } from '@/lib/v2/routes'

export default function V2Error({ reset }: { error: Error; reset: () => void }) {
  return <main className="v2-main">
    <section className="v2-panel">
      <h1 className="g5-title">This page couldn’t load</h1>
      <div className="v2-actions">
        <button className="g5-button g5-button--primary" onClick={reset}>Try again</button>
        <Link className="g5-button" href={v2Route('/v2/dashboard')}>My courses</Link>
      </div>
    </section>
  </main>
}
