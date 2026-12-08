'use client'

import type { ReactNode } from 'react'
import { V2Loading } from '@/components/v2/V2Loading'
import { useV2, V2AuthGate } from '@/components/v2/V2Provider'

export function UnitWrittenGate({ href, children }: { href: string; children: ReactNode }) {
  const { ready, authenticated } = useV2()
  if (!ready) return <V2Loading layout="writing" message="Loading written practice…" />
  if (!authenticated) return <V2AuthGate href={href} />
  return children ?? <section className="v2-panel" role="alert">
    <h2 className="g5-heading">Could not load written practice</h2>
    <a className="g5-button" href={href}>Try again</a>
  </section>
}
