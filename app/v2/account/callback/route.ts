import { v2RequestOrigin } from '@/lib/v2/http'
import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { safeV2Return } from '@/lib/v2/shell'
import { legacyV2AccountPath, v2Route } from '@/lib/v2/routes'
import { createRecoveryMarker, recoveryCookie, recoveryMaxAge } from '@/lib/v2/recovery-server'

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const returnTo = safeV2Return(searchParams.get('returnTo'))
  const mode = searchParams.get('mode')
  const type = searchParams.get('type')
  const recovery = mode === 'reset'
  const confirmation = mode === 'confirm' || type === 'signup' || type === 'email'
  const accountPath = v2Route(legacyV2AccountPath)
  const account = new URL(accountPath, v2RequestOrigin(request))
  account.searchParams.set('returnTo', returnTo)

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
    account.searchParams.set('error', 'unavailable')
    return NextResponse.redirect(account)
  }

  const supabase = await createClient()
  const code = searchParams.get('code')
  const tokenHash = searchParams.get('token_hash')
  const result = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : tokenHash && recovery
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
      : tokenHash && (type === 'email' || type === 'signup')
        ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'email' })
        : null
  if (!result || result.error || !result.data.user || !result.data.session) {
    account.searchParams.set('error', recovery ? 'expired' : confirmation ? 'confirmation' : 'callback')
    if (recovery) account.searchParams.set('mode', 'forgot')
    return NextResponse.redirect(account)
  }
  const recoveryVerified = code
    ? 'redirectType' in result.data && (result.data.redirectType === 'PASSWORD_RECOVERY' || result.data.redirectType === 'recovery')
    : Boolean(tokenHash && recovery)
  if (!recovery && !recoveryVerified) return NextResponse.redirect(new URL(returnTo, v2RequestOrigin(request)))

  const marker = recoveryVerified ? createRecoveryMarker(result.data.user.id, result.data.session.access_token) : null
  if (!marker) {
    account.searchParams.set('error', 'expired')
    account.searchParams.set('mode', 'forgot')
    return NextResponse.redirect(account)
  }
  account.searchParams.set('mode', 'reset')
  const response = NextResponse.redirect(account)
  response.cookies.set(recoveryCookie, marker, {
    path: accountPath, httpOnly: true, sameSite: 'lax',
    secure: v2RequestOrigin(request).startsWith('https:'), maxAge: recoveryMaxAge,
  })
  return response
}
