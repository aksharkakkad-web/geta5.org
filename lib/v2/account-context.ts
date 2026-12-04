import { createHmac } from 'node:crypto'
import { ProgressError } from './progress-validation'

export const accountContextHeader = 'X-GetA5-Account'

export function accountContext(userId: string) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  return key ? createHmac('sha256', key).update('geta5:v2:actor:' + userId).digest('hex') : undefined
}

export function requireMatchingAccount(request: Request | undefined, userId: string) {
  const expected = request?.headers.get(accountContextHeader)
  if (expected !== null && expected !== undefined && expected !== accountContext(userId)) {
    throw new ProgressError(409, 'account_changed')
  }
}
