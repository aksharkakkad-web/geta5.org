import { v2Route } from '@/lib/v2/routes'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { loadOwnerReport, parseOwnerWindow } from '@/lib/v2/owner-report-server'
import OwnerReport from './OwnerReport'
import '../efficacy/efficacy.css'
import './owner.css'

export const metadata: Metadata = {
  title: 'Owner overview · GetA5 V2',
  robots: { index: false, follow: false },
}
export const dynamic = 'force-dynamic'

/**
 * Read-only owner overview. Authorization happens on the server for every request:
 * verified Supabase session + exact match in GETA5_V2_OWNER_USER_IDS. A signed-in
 * account that is not an owner, or any misconfiguration, receives a 404.
 */
export default async function OwnerPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const days = parseOwnerWindow(typeof params.window === 'string' ? params.window : undefined)
  const access = await loadOwnerReport(days)

  if (access.status === 'denied') notFound()
  if (access.status === 'unconfigured') return <Shell>
    <p>Connect the staged Supabase project to load owner reporting.</p>
  </Shell>
  if (access.status === 'signed_out') return <Shell>
    <p>Sign in with an owner account to view this overview.</p>
    <Link className="g5-button g5-button--primary"
      href={v2Route('/v2/account?returnTo=' + encodeURIComponent(v2Route('/v2/owner')))}>Sign in</Link>
  </Shell>
  if (access.status === 'unavailable') return <Shell>
    <p role="status">Could not load the owner overview. No figures are shown. Try again in a moment.</p>
  </Shell>
  return <Shell><OwnerReport report={access.report} /></Shell>
}

function Shell({ children }: { children: ReactNode }) {
  return <main className="g5-container g5-stack efficacy-page owner-page">
    <h1>Owner overview</h1>
    {children}
  </main>
}
