import { evaluateProgressAnswer } from '@/lib/v2/progress-item'
import { progressJson, progressTotal, requireProgressSession, respondToProgress } from '@/lib/v2/progress-server'
import { ProgressError } from '@/lib/v2/progress-validation'
import { readCalcSelfGrade } from '@/lib/v2/study-types'

export async function POST(request: Request) {
  return respondToProgress(async () => {
    const { db, userId } = await requireProgressSession(request)
    const { attempt, item, correct, isExpression } = await evaluateProgressAnswer(request)
    const { data, error } = await db.rpc('v2_record_attempt', {
      p_user_id: userId,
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
    const result = { questionTotal: progressTotal(data.questionTotal), correct: data.correct }
    if (typeof data.correct === 'boolean' || (item.activity !== 'calc_self_check' && !isExpression)) {
      return progressJson(result)
    }

    if (data.status === 'replayed') {
      // Either mode may replay an earlier self-check for the same session and item.
      const receipt = await db.from('v2_practice_attempts').select('self_grade:answer->>selfGrade')
        .eq('user_id', userId).eq('session_id', attempt.sessionId).eq('item_id', item.id)
        .eq('source', 'practice').eq('activity', 'calc_self_check').maybeSingle()
      if (receipt.error || !receipt.data) throw new ProgressError(503, 'persistence_unavailable')
      return progressJson({ ...result, selfGrade: readCalcSelfGrade(receipt.data.self_grade) })
    }
    if (isExpression) throw new ProgressError(503, 'persistence_unavailable')
    return progressJson({ ...result, selfGrade: readCalcSelfGrade((attempt.answer as { selfGrade?: unknown }).selfGrade) })
  })
}
