import nativeQuestions from '@/docs/content/ap-calculus-ab/released-frq/native-questions.json'
import type { ReleasedQuestion } from './released-question'

export const calcNativeQuestions = nativeQuestions as Partial<Record<string, ReleasedQuestion>>
