'use client'

import { usePathname } from 'next/navigation'
import { V2PageLoading } from '@/components/v2/V2PageLoading'
import type { V2LoadingLayout } from '@/components/v2/V2Loading'

const layouts: Record<string, V2LoadingLayout> = {
  guide: 'guide', vocab: 'recall', numeric: 'recall',
  saq: 'writing', dbq: 'writing', leq: 'writing',
}

export default function LoadingStudy() {
  const activity = usePathname().split('/').at(-1) ?? ''
  return <V2PageLoading layout={layouts[activity] ?? 'study'} message="Loading your study session…" />
}
