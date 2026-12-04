import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { V2Provider } from '@/components/v2/V2Provider'
import './v2.css'

export const metadata: Metadata = {
  title: 'GetA5 V2',
  robots: { index: false, follow: false },
}
export const dynamic = 'force-dynamic'

export default function V2Layout({ children }: { children: ReactNode }) {
  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  const demoAllowed = !configured && process.env.NODE_ENV === 'development' && process.env.GETA5_V2_DEMO === '1'
  return <div className="v2-shell">
    <link rel="stylesheet" href="/v2-assets/system/tokens.css" />
    <link rel="stylesheet" href="/v2-assets/system/components.css" />
    <V2Provider configured={configured} demoAllowed={demoAllowed}>
      {children}
    </V2Provider>
  </div>
}
