import { cookies } from 'next/headers'
import { V2Account } from '@/components/v2/V2Account'
import { safeV2Return } from '@/lib/v2/shell'

export default async function AccountPage({ searchParams }: {
  searchParams: Promise<{ mode?: string; returnTo?: string; error?: string; notice?: string }>
}) {
  const params = await searchParams
  const recovery = (await cookies()).get('geta5-v2-recovery')?.value
  const demoAllowed = !process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NODE_ENV === 'development' && process.env.GETA5_V2_DEMO === '1'
  return <V2Account key={params.mode ?? ''} mode={params.mode} returnTo={safeV2Return(params.returnTo)}
    error={params.error} notice={params.notice} hasRecovery={Boolean(recovery)} demoAllowed={demoAllowed} />
}
