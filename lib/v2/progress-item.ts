import { getServerStudyItem } from './study-server'
import { parseAttempt, ProgressError, readProgressJson } from './progress-validation'
import { checkAlgebraicAnswer } from './algebraic-answers'

export async function evaluateProgressAnswer(request: Request, guest = false) {
  const attempt = parseAttempt(await readProgressJson(request))
  const item = await getServerStudyItem(attempt.itemId, attempt.itemVersion)
  if (!item) throw new ProgressError(404, 'item_unavailable')
  if (guest && item.activity !== 'mcq' && item.activity !== 'vocab') {
    throw new ProgressError(403, 'sign_in_required')
  }
  if (item.activity === 'calc_self_check' && attempt.answer && typeof attempt.answer === 'object' &&
      Object.hasOwn(attempt.answer, 'expression')) {
    const { expression } = attempt.answer as { expression: unknown }
    if (Object.keys(attempt.answer).length !== 1 || typeof expression !== 'string' || !expression.trim() ||
        expression.length > 1500) throw new ProgressError(400, 'invalid_answer')
    if (!item.calcExpressionKey || attempt.itemVersion !== item.version) {
      throw new ProgressError(400, 'expression_not_supported')
    }
    const correct = checkAlgebraicAnswer(expression, item.calcExpressionKey)
    if (correct === null) throw new ProgressError(400, 'expression_not_supported')
    return { attempt, item: { ...item, activity: 'numeric' as const }, correct, isExpression: true }
  }
  let correct: boolean | null
  try {
    correct = item.check(attempt.answer)
  } catch {
    throw new ProgressError(400, 'invalid_answer')
  }
  const objectivelyGraded = item.activity === 'mcq' || item.activity === 'vocab' || item.activity === 'numeric'
  if ((objectivelyGraded && typeof correct !== 'boolean') || (!objectivelyGraded && correct !== null)) {
    throw new ProgressError(400, 'invalid_answer')
  }
  return { attempt, item, correct, isExpression: false }
}
