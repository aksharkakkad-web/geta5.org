import { NextResponse } from 'next/server'
import { createClient as createDatabaseClient } from '@supabase/supabase-js'
import { createClient as createSessionClient } from '@/lib/supabase-server'
import { ProgressError } from './progress-validation'
import { requireMatchingAccount } from './account-context'

export const anonymousProgress = {
  authenticated: false,
  questionTotal: null,
  courses: null,
}

export async function getProgressSession() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey || !process.env.SUPABASE_ANON_KEY) {
    return { configured: false as const }
  }

  const session = await createSessionClient()
  const { data: { user }, error } = await session.auth.getUser()
  if (error && error.name !== 'AuthSessionMissingError' && error.status !== 401 && error.status !== 403) {
    throw new ProgressError(503, 'authentication_unavailable')
  }

  return {
    configured: true as const,
    userId: user && !user.is_anonymous ? user.id : null,
    db: createDatabaseClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    }),
  }
}

export async function requireProgressSession(request?: Request) {
  const session = await getProgressSession()
  if (!session.configured) throw new ProgressError(503, 'persistence_unconfigured')
  if (!session.userId) throw new ProgressError(401, 'sign_in_required')
  requireMatchingAccount(request, session.userId)
  return { db: session.db, userId: session.userId }
}

export function progressTotal(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ProgressError(503, 'persistence_unavailable')
  }
  return value
}

export function progressJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function respondToProgress(run: () => Promise<Response>) {
  try {
    return await run()
  } catch (error) {
    if (error instanceof ProgressError) return progressJson({ error: error.code }, error.status)
    console.error('V2 progress request failed', error instanceof Error ? error.name : 'unknown')
    return progressJson({ error: 'persistence_unavailable' }, 503)
  }
}
