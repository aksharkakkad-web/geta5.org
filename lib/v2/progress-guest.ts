import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import type { NextResponse } from 'next/server'
import { ProgressError } from './progress-validation'

const NAME = 'geta5-v2-guest'
const MAX_AGE = 7 * 24 * 60 * 60
const COOKIE_PATTERN = /^([0-9a-f-]{36})\.(\d{10})\.([0-9a-f]{64})$/

function sign(data: string): Buffer {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) throw new ProgressError(503, 'persistence_unconfigured')
  return createHmac('sha256', key).update('geta5:v2:guest:v1\n').update(data).digest()
}

export function guestFromRequest(request: Request) {
  const token = request.headers.get('cookie')?.split(';').map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(NAME + '='))?.slice(NAME.length + 1)
  const result = token ? COOKIE_PATTERN.exec(token) : null
  if (!result) return null
  const [, id, expires, signature] = result
  const expiry = Number(expires)
  if (expiry <= Math.floor(Date.now() / 1000)) return null
  const expected = sign(`${id}.${expires}`)
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return null
  return { id, expiresAt: new Date(expiry * 1000).toISOString() }
}

export function attachGuestCookie(request: Request, response: NextResponse) {
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE
  const data = `${randomUUID()}.${expires}`
  response.cookies.set(NAME, `${data}.${sign(data).toString('hex')}`, {
    maxAge: MAX_AGE,
    httpOnly: true,
    secure: new URL(request.url).protocol === 'https:',
    sameSite: 'lax',
    path: '/api/v2/progress',
  })
}

export function guestRemaining(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 3) {
    throw new ProgressError(503, 'persistence_unavailable')
  }
  return value
}
