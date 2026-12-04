import { createHmac, timingSafeEqual } from 'node:crypto'

export const recoveryCookie = 'geta5-v2-recovery'
export const recoveryMaxAge = 900
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function recoveryBasis(userId: string, accessToken: string) {
  try {
    const raw = accessToken.split('.')[1]
    if (!raw || !uuid.test(userId)) return null
    const claims = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
    return claims.sub === userId && typeof claims.session_id === 'string' && uuid.test(claims.session_id)
      ? userId + ':' + claims.session_id
      : null
  } catch {
    return null
  }
}

function signature(basis: string, expires: string) {
  return createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY!)
    .update('geta5:v2:recovery:v1\n' + basis + ':' + expires)
    .digest('hex')
}

export function createRecoveryMarker(userId: string, accessToken: string) {
  const basis = recoveryBasis(userId, accessToken)
  if (!basis || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null
  const expires = String(Math.floor(Date.now() / 1000) + recoveryMaxAge)
  return expires + '.' + signature(basis, expires)
}

export function checkRecoveryMarker(marker: string | undefined, userId: string, accessToken: string) {
  const match = /^(\d{10})\.([\da-f]{64})$/.exec(marker ?? '')
  const basis = recoveryBasis(userId, accessToken)
  if (!match || !basis || !process.env.SUPABASE_SERVICE_ROLE_KEY || Number(match[1]) <= Date.now() / 1000) return false
  return timingSafeEqual(Buffer.from(match[2], 'hex'), Buffer.from(signature(basis, match[1]), 'hex'))
}
