import { v2RequestOrigin } from '@/lib/v2/http'
import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { checkRecoveryMarker, recoveryCookie } from '@/lib/v2/recovery-server'
import { legacyV2AccountPath, v2Route } from '@/lib/v2/routes'

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== v2RequestOrigin(request)) {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 403 })
  }
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
    return NextResponse.json({ error: 'Recovery is unavailable.' }, { status: 503 })
  }
  const marker = request.cookies.get(recoveryCookie)?.value
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const { data: { session } } = await supabase.auth.getSession()
  if (!user || !session || !checkRecoveryMarker(marker, user.id, session.access_token)) {
    return NextResponse.json({ error: 'This reset link has expired. Request a new one.' }, { status: 401 })
  }
  let password: unknown
  try { ({ password } = await request.json()) } catch { /* Invalid payload below. */ }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return NextResponse.json({ error: 'Use between 8 and 128 characters.' }, { status: 400 })
  }
  const { error } = await supabase.auth.updateUser({ password })
  if (error) {
    return NextResponse.json({ error: 'Could not set your password. Try again or request a new link.' }, { status: 400 })
  }
  const response = NextResponse.json({ ok: true })
  response.cookies.set(recoveryCookie, '', { path: v2Route(legacyV2AccountPath), maxAge: 0 })
  return response
}
