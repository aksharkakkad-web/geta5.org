import type { Metadata } from 'next'
import { LegacyCourseIndex } from '@/components/landing/LegacyCourseIndex'
import { usesCleanV2Routes } from '@/lib/v2/routes'

export function generateMetadata(): Metadata {
  return {
    title: 'Browse AP courses | GetA5',
    description: 'Find AP practice questions, drills, and study guides by course.',
    ...(usesCleanV2Routes() ? { alternates: { canonical: '/courses' } } : { robots: { index: false } }),
  }
}

export default LegacyCourseIndex
