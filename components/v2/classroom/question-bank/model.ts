export const choiceLetters = ['A', 'B', 'C', 'D', 'E', 'F'] as const
export const maxDraftQuestions = 100
export type ChoiceLetter = typeof choiceLetters[number]

type QuestionText = {
  prompt: string
  stimulus: string | null
}
export type QuestionBody = QuestionText & (
  | { kind: 'mcq'; choices: readonly string[]; answer: ChoiceLetter | null }
  | { kind: 'frq' }
)
export type BankQuestion = QuestionBody & {
  id: string
  version: string
  topic: string
  label: string
}
export type DraftQuestion = {
  slot: number
  question: QuestionBody
  origin: { type: 'bank'; item: BankQuestion } | { type: 'worksheet'; title: string; number: number } | { type: 'teacher' }
  edited: boolean
}
export type RemovedQuestion = { item: DraftQuestion; index: number }

export function questionCopy(question: QuestionBody): QuestionBody {
  const { prompt, stimulus } = question
  return question.kind === 'mcq'
    ? { kind: 'mcq', prompt, stimulus, choices: [...question.choices], answer: question.answer }
    : { kind: 'frq', prompt, stimulus }
}

export function fromBank(item: BankQuestion, slot: number): DraftQuestion {
  return { slot, question: questionCopy(item), origin: { type: 'bank', item }, edited: false }
}

export function isInDraft(draft: readonly DraftQuestion[], question: BankQuestion) {
  return draft.some(item => item.origin.type === 'bank' && item.origin.item.id === question.id)
}

export function replaceQuestion(draft: DraftQuestion[], slot: number, question: BankQuestion): DraftQuestion[] {
  if (isInDraft(draft, question)) return draft
  return draft.map(item => item.slot === slot && item.question.kind === question.kind ? fromBank(question, slot) : item)
}

export function restoreRemoved(draft: DraftQuestion[], { item, index }: RemovedQuestion): DraftQuestion[] {
  if (draft.length >= maxDraftQuestions || draft.some(current => current.slot === item.slot)) return draft
  if (item.origin.type === 'bank' && isInDraft(draft, item.origin.item)) return draft
  return [...draft.slice(0, index), item, ...draft.slice(index)]
}

export function filterBank(bank: readonly BankQuestion[], topic: string, query: string, kind?: QuestionBody['kind']) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  return bank.filter(item => {
    if ((topic && item.topic !== topic) || (kind && item.kind !== kind)) return false
    const choices = item.kind === 'mcq' ? item.choices : []
    const text = [item.topic, item.label, item.prompt, item.stimulus, ...choices].join(' ').toLowerCase()
    return terms.every(term => text.includes(term))
  })
}

export function questionError(question: QuestionBody, requireAnswer: boolean) {
  if (!question.prompt.trim()) return 'Enter a question prompt.'
  if (question.kind === 'frq') return null
  const choices = question.choices.map(choice => choice.trim().replace(/\s+/g, ' ').toLowerCase())
  if (choices.length < 2 || choices.length > choiceLetters.length) return 'Include 2 to 6 choices.'
  if (choices.some(choice => !choice)) return 'Enter text for each choice.'
  if (new Set(choices).size !== choices.length) return 'Each choice needs different text.'
  if (question.answer === null) return requireAnswer ? 'Select an answer key.' : null
  if (!choiceLetters.slice(0, choices.length).includes(question.answer)) return 'The answer key must match a listed choice.'
  return null
}
