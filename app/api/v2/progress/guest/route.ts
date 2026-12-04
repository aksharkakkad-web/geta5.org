import { guestFromRequest, guestRemaining } from '@/lib/v2/progress-guest'
import { evaluateProgressAnswer } from '@/lib/v2/progress-item'
import { getProgressSession, progressJson, respondToProgress } from '@/lib/v2/progress-server'
import { ProgressError } from '@/lib/v2/progress-validation'

export async function POST(request: Request) {
  return respondToProgress(async () => {
    const session = await getProgressSession()
    if (!session.configured) throw new ProgressError(503, 'persistence_unconfigured')
    if (session.userId) throw new ProgressError(409, 'already_signed_in')
    const guest = guestFromRequest(request)
    if (!guest) throw new ProgressError(409, 'guest_session_required')

    const { attempt, item, correct } = await evaluateProgressAnswer(request, true)
    const { data, error } = await session.db.rpc('v2_record_guest_attempt', {
      p_guest_id: guest.id,
      p_expires_at: guest.expiresAt,
      p_attempt_id: attempt.id,
      p_session_id: attempt.sessionId,
      p_item_id: item.id,
      p_item_version: item.version,
      p_activity: item.activity,
      p_answer: attempt.answer,
      p_correct: correct,
    })
    if (error || !data) throw new ProgressError(503, 'persistence_unavailable')
    if (data.status === 'attempt_conflict') throw new ProgressError(409, 'attempt_conflict')
    if (data.status === 'guest_limit') {
      return progressJson({ error: 'guest_limit', guestRemaining: 0 }, 409)
    }
    return progressJson({ correct: data.correct, guestRemaining: guestRemaining(data.guestRemaining) })
  })
}
