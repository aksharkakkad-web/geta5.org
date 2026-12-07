'use client'

import { useEffect, useMemo, type Dispatch, type SetStateAction } from 'react'
import { scramble } from '@/utils/scramble'

type Question = { id: string }

export function shufflePracticeQuestions(questions: readonly Question[]) {
  return scramble(questions.map(({ id }) => id))
}

export function restorePracticeQuestions<T extends Question>(questions: readonly T[], order?: readonly string[] | null): readonly T[] {
  if (!order?.length) return questions

  const remaining = new Map(questions.map(question => [question.id, question]))
  const result: T[] = []
  for (const id of order) {
    const question = remaining.get(id)
    if (!question) continue
    result.push(question)
    remaining.delete(id)
  }
  return [...result, ...remaining.values()]
}

export function usePracticeQuestions<T extends Question, Draft extends { questionOrder?: string[] | null }>(
  questions: readonly T[],
  { draft, setDraft, ready }: { draft: Draft; setDraft: Dispatch<SetStateAction<Draft>>; ready: boolean },
) {
  const { questionOrder } = draft
  useEffect(() => {
    if (!ready || questionOrder !== null) return
    setDraft(current => current.questionOrder === null
      ? { ...current, questionOrder: shufflePracticeQuestions(questions) }
      : current)
  }, [questionOrder, questions, ready, setDraft])

  // Drafts saved before shuffling use catalog order, so their saved positions still match.
  return useMemo(() => restorePracticeQuestions(questions, questionOrder), [questions, questionOrder])
}
