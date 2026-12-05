import { createClient } from '@/lib/supabase-browser'
import { v2AccountCallback } from '@/lib/v2/routes'
import { safeV2Return } from '@/lib/v2/shell'

export function v2AccountCallbackUrl(returnTo: string, mode?: 'confirm' | 'reset') {
  const callback = new URL(v2AccountCallback, window.location.origin)
  callback.searchParams.set('returnTo', safeV2Return(returnTo))
  if (mode) callback.searchParams.set('mode', mode)
  return callback.href
}

export async function startV2GoogleSignIn(returnTo: string) {
  const result = await createClient().auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: v2AccountCallbackUrl(returnTo),
      queryParams: { prompt: 'select_account' },
    },
  })
  if (result.error) throw result.error
}
