import worldNativeQuestions from '@/docs/content/ap-world-history/released-questions.json'
import type { ReleasedQuestion } from './released-question'
import type { ReleasedEntry } from './unit-written'

const reviewedQuestions: Partial<Record<string, ReleasedQuestion & { questionUrl: string; questionPage: number }>> = worldNativeQuestions

export function getWorldReleasedQuestion(entry: ReleasedEntry): ReleasedQuestion | undefined {
  const question = reviewedQuestions[entry.id]
  if (question?.questionUrl !== entry.questionUrl || question.questionPage !== entry.questionPage) return
  const { title, parts, sourceLinkLabel } = question
  return { title, parts, sourceLinkLabel }
}
