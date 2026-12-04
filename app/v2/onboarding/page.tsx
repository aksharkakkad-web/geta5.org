import { V2Onboarding } from '@/components/v2/V2Onboarding'
import { getServerStudyPackages } from '@/lib/v2/study-server'
import { isFullSwitch } from '@/lib/v2/full-switch'

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ edit?: string; returnTo?: string }> }) {
  const { edit, returnTo } = await searchParams
  const worldOnly = !isFullSwitch()
  // In the all-course rollout, Comparative Government needs approved or explicit staging material.
  const comparative = !worldOnly && (await getServerStudyPackages()).some(packet => packet.course === 'comp-gov')
  return <V2Onboarding edit={edit === '1'} returnTo={returnTo} comparative={comparative} worldOnly={worldOnly} />
}
