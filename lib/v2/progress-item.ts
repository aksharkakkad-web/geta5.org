import { getServerStudyItem } from './study-server'
import { parseAttempt, ProgressError, readProgressJson } from './progress-validation'

export async function evaluateProgressAnswer(request: Request, guest = false) {
  const attempt = parseAttempt(await readProgressJson(request))
  const item = await getServerStudyItem(attempt.itemId, attempt.itemVersion)
  if (!item) throw new ProgressError(404, 'item_unavailable')
  if (guest && item.activity !== 'mcq' && item.activity !== 'vocab') {
    throw new ProgressError(403, 'sign_in_required')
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
  return { attempt, item, correct }
}
