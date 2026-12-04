'use client'

import Link from 'next/link'
import { v2Route } from '@/lib/v2/routes'
import Script from 'next/script'
import { useEffect, useRef } from 'react'

export function Wordmark({ href = '/v2/dashboard' }: { href?: string }) {
  return <Link className="v2-wordmark" href={v2Route(href)} aria-label="GetA5">GetA<span>5</span></Link>
}

export function V2Header({ children, href }: { children?: React.ReactNode; href?: string }) {
  return <header className="v2-header"><div className="v2-header-inner">
    <Wordmark href={href} />
    <div className="v2-actions">{children ?? <Link className="g5-button" href={v2Route('/v2/account')}>Account</Link>}</div>
  </div></header>
}

declare global {
  interface Window { GetA5BambooBreeze?: { refresh: (host: HTMLElement | null) => void } }
}

export function V2Backdrop({ animated = false }: { animated?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!animated) return
    window.GetA5BambooBreeze?.refresh(host.current)
    return () => window.GetA5BambooBreeze?.refresh(null)
  }, [animated])
  return <>
    <div ref={host} className="v2-backdrop" aria-hidden="true" inert>
      <svg viewBox="0 0 1440 900" preserveAspectRatio="none">
        <path d="M0 130C200 150 300 40 480 70S780 160 960 40S1280 5 1440 80V0H0Z"/>
        <path d="M0 690C210 600 300 840 540 785S920 680 1110 760S1330 820 1440 690V900H0Z"/>
      </svg>
      {(['left', 'right'] as const).map(edge => <div className={`dashboard-bamboo v2-backdrop-edge v2-backdrop-edge--${edge}`} key={edge}>
        <span className="dashboard-bamboo-stem v2-bamboo-stem">
          <img src="/v2-assets/screens/dashboard/assets/bamboo-edge.png" alt="" />
          {animated && <canvas hidden />}
        </span>
      </div>)}
    </div>
    {animated && <Script src="/v2-assets/screens/dashboard/dashboard-breeze.js" onReady={() => window.GetA5BambooBreeze?.refresh(host.current)} />}
  </>
}
