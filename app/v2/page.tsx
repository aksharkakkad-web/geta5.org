import type { Metadata } from 'next'
import { V2Welcome } from '@/components/v2/V2Welcome'
import { isFullSwitch } from '@/lib/v2/full-switch'
import { usesCleanV2Routes, v2Route } from '@/lib/v2/routes'

// The staged welcome stays private until it becomes the public entry point.
export function generateMetadata(): Metadata {
  if (!isFullSwitch() && !usesCleanV2Routes()) return {}
  return {
    title: 'geta5.app — Free AP Exam Prep',
    description: 'Free AP exam prep. Choose your AP courses and start learning.',
    alternates: { canonical: v2Route('/v2') },
    robots: { index: true, follow: true },
  }
}

export default async function V2Page({ searchParams }: { searchParams: Promise<{ replay?: string }> }) {
  return <V2Welcome replay={(await searchParams).replay === '1'} />
}
