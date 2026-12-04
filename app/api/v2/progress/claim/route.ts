import { guestFromRequest } from '@/lib/v2/progress-guest'
import { progressJson, progressTotal, requireProgressSession, respondToProgress } from '@/lib/v2/progress-server'
import { ProgressError, readProgressJson } from '@/lib/v2/progress-validation'

export async function POST(request: Request) {
  return respondToProgress(async () => {
    const payload = await readProgressJson(request)
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).length) {
      throw new ProgressError(400, 'invalid_payload')
    }
    const { db, userId } = await requireProgressSession(request)
    const guest = guestFromRequest(request)
    if (!guest) {
      const { data, error } = await db.rpc('v2_get_progress', { p_user_id: userId })
      if (error || !data) throw new ProgressError(503, 'persistence_unavailable')
      return progressJson({ questionTotal: progressTotal(data.questionTotal), claimedIds: [] })
    }

    const { data, error } = await db.rpc('v2_claim_guest', { p_user_id: userId, p_guest_id: guest.id })
    if (error?.code === '22023') throw new ProgressError(409, 'guest_receipt_conflict')
    if (error || !data) throw new ProgressError(503, 'persistence_unavailable')
    if (data.status === 'guest_already_claimed') throw new ProgressError(409, 'guest_already_claimed')
    return progressJson({ questionTotal: progressTotal(data.questionTotal), claimedIds: data.claimedIds })
  })
}
