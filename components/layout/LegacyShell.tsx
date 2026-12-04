'use client'

import { useSelectedLayoutSegment } from 'next/navigation'
import type { ReactNode } from 'react'
import { Providers } from '@/components/Providers'
import { Header } from '@/components/layout/Header'
import { PageTransition } from '@/components/ui/PageTransition'
import { AuthProvider } from '@/contexts/AuthContext'
import { AdiProvider } from '@/components/adi/AdiProvider'
import { AdiBubble } from '@/components/adi/AdiBubble'
import { AdiChatPanel } from '@/components/adi/AdiChatPanel'
import ActiveTimeTracker from '@/components/ActiveTimeTracker'
import { ChangelogModal } from '@/components/Changelog/ChangelogModal'

export function LegacyShell({ children }: { children: ReactNode }) {
  // Use the matched route so the two versions of the root get their own shell.
  const segment = useSelectedLayoutSegment()
  if (segment === 'v2') return children
  return <Providers>
    <AuthProvider>
      <AdiProvider>
        <Header />
        <main style={{ paddingTop: '56px' }}>
          <PageTransition>{children}</PageTransition>
        </main>
        <AdiBubble />
        <AdiChatPanel />
        <ActiveTimeTracker />
        <ChangelogModal />
      </AdiProvider>
    </AuthProvider>
  </Providers>
}
