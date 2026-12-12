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

export const signupMessage = 'Check your inbox for a confirmation link if you’re new to GetA5. Already have an account? Sign in or reset your password below.'

export async function authenticateV2WithEmail(
  mode: 'signup' | 'login', email: string, password: string, returnTo: string,
): Promise<'authenticated' | 'confirmation' | 'invalid-credentials'> {
  const client = createClient()
  if (mode === 'signup') {
    const result = await client.auth.signUp({
      email, password, options: { emailRedirectTo: v2AccountCallbackUrl(returnTo, 'confirm') },
    })
    // Keep the same confirmation response for new and existing accounts.
    if (result.error && result.error.code !== 'user_already_exists' && result.error.code !== 'email_exists') {
      throw new Error('Could not create the account. Try again or sign in.')
    }
    return result.data?.session ? 'authenticated' : 'confirmation'
  }

  const result = await client.auth.signInWithPassword({ email, password })
  if (result.error?.code === 'invalid_credentials') return 'invalid-credentials'
  if (result.error?.status === 429) throw new Error('Too many attempts. Wait a moment and try again.')
  if (result.error) throw new Error('Could not sign in. Try again or reset your password.')
  return 'authenticated'
}
