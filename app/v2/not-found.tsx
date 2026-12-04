import Link from 'next/link'
import { v2Route } from '@/lib/v2/routes'

export default function V2NotFound() {
  return <main className="v2-main">
    <section className="v2-panel">
      <h1 className="g5-title">This study page is unavailable</h1>
      <Link className="g5-button g5-button--primary" href={v2Route('/v2/dashboard')}>My courses</Link>
    </section>
  </main>
}
