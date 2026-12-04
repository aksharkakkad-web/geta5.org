import { createClient } from '@/lib/supabase-server'

export async function mayReadRestrictedMaterial() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
    return process.env.NODE_ENV === 'development' && process.env.GETA5_V2_DEMO === '1'
  }
  const auth = await createClient()
  const { data } = await auth.auth.getUser()
  return Boolean(data.user && !data.user.is_anonymous)
}
